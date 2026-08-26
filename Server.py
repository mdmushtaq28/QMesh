import hashlib
import hmac
import json
import os
import random
import socket
import sys
import threading
import time

from pqcrypto.sign.ml_dsa_44 import verify
from pqcrypto.kem.ml_kem_768 import keygen as generate_keypair, encaps as encrypt, decaps as decrypt
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# ── Configuration ──────────────────────────────────────────
HOST              = "0.0.0.0"
PORT              = 9999
HEARTBEAT_TIMEOUT = 10    # seconds before client is considered dead
PACKET_LOSS_RATE  = 0.1   # Change to 0.1 / 0.3 / 0.5 for scenarios
PARTITION_WINDOW  = 5     # seconds window to detect simultaneous timeouts
PARTITION_COUNT   = 2     # min clients timing out together to flag partition

if len(sys.argv) > 1:
    HOST = sys.argv[1]
if len(sys.argv) > 2:
    PORT = int(sys.argv[2])

# ── Shared State ───────────────────────────────────────────
clients          = []   # active connection sockets
client_sequences = {}   # addr -> last accepted DATA seq number
heartbeat_times  = {}   # addr -> last heartbeat timestamp
client_keys      = {}   # addr -> ML-DSA public key
timeout_log      = []   # (timestamp, addr) for partition detection
heartbeat_keys   = {}   # addr -> session heartbeat key
heartbeat_ctr    = {}   # addr -> last accepted heartbeat seq number

# ── Locks & Metrics ─────────────────────────────────────────
state_lock = threading.Lock()
metrics_lock = threading.Lock()
metrics = {
    "sent": 0, "received": 0, "lost": 0, "permanently_lost": 0,
    "byzantine_injected": 0, "byzantine_detected": 0,
    "byzantine_lost_pre_verify": 0, "retransmissions": 0,
    "erasure_recoveries": 0, "verify_times": [],
    "kem_handshake_ms": [], "forged_sent": 0, "forged_rejected": 0,
    "forged_lost": 0, "accepted_forgeries": 0, "heartbeat_rejected": 0,
    "partition_events": 0,
    "kem_keygen_ms": [], "kem_send_pk_ms": [], "kem_recv_ct_ms": [], "kem_decap_ms": []
}
node_stats = {}   # addr -> {"sent": 0, "received": 0, "tampered": 0}

# ── Audit Log ──────────────────────────────────────────────
audit_lock = threading.Lock()
audit_log = []

# ── Attack Control State ───────────────────────────────────
active_byzantine_attack = False
active_forged_heartbeat_attack = False
partition_until = 0.0

# ── Communication Lab Session State ──────────────────────
channel_sessions = {}       # channel_id -> {id, device_a, device_b, status, created_at}
channel_lock = threading.Lock()
transmission_log = []       # list of transmission event records
transmission_lock = threading.Lock()

# ── Device Registry (for Node Swarm View) ──────────────────
DEVICES_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "devices.json")
device_registry = []   # list of {id, name, ip, port, type, role, ...}
device_registry_lock = threading.Lock()

def load_device_registry():
    """Load registered devices from JSON file if it exists."""
    global device_registry
    try:
        if os.path.exists(DEVICES_FILE):
            with open(DEVICES_FILE, "r") as f:
                data = json.load(f)
                device_registry = data.get("devices", [])
    except Exception as e:
        print(f"Warning: Could not load device registry: {e}")

def save_device_registry():
    """Persist registered devices to JSON file."""
    try:
        os.makedirs(os.path.dirname(DEVICES_FILE), exist_ok=True)
        with open(DEVICES_FILE, "w") as f:
            json.dump({"devices": device_registry}, f, indent=2)
    except Exception as e:
        print(f"Warning: Could not save device registry: {e}")

load_device_registry()

def append_audit_event(event_type, node_addr):
    """Append a record to a running, hash-chained list of security/reliability-relevant events."""
    with audit_lock:
        timestamp_str = f"{time.time():.4f}"
        record = {
            "seq": len(audit_log),
            "event_type": event_type,
            "node_addr": f"{node_addr[0]}:{node_addr[1]}" if isinstance(node_addr, tuple) else str(node_addr),
            "timestamp": timestamp_str
        }
        prev_hash = audit_log[-1]["hash"] if audit_log else "0"
        record_json = json.dumps(record, sort_keys=True, separators=(',', ':'))
        data_to_hash = (prev_hash + record_json).encode('utf-8')
        curr_hash = hashlib.sha256(data_to_hash).hexdigest()
        
        audit_log.append({
            "record": record,
            "hash": curr_hash
        })

# ── Dashboard HTTP API ─────────────────────────────────────
class DashboardAPIHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass  # suppress HTTP logs to stdout to keep terminal output clean

    def send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_cors_headers()
        self.end_headers()

    def do_GET(self):
        base_dir = os.path.dirname(os.path.abspath(__file__))

        if self.path in ("/", "/index.html"):
            self.send_response(302)
            self.send_header("Location", "/frontend/index.html")
            self.end_headers()
            return

        if self.path in ("/Dashboard.html", "/dashboard"):
            try:
                html_path = os.path.join(base_dir, "Dashboard.html")
                with open(html_path, "rb") as f:
                    content = f.read()
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(content)
            except Exception as e:
                self.send_response(500)
                self.end_headers()
                self.wfile.write(str(e).encode())
            return

        if self.path.startswith("/frontend/"):
            rel_path = self.path[len("/frontend/"):].split("?")[0]
            file_path = os.path.normpath(os.path.join(base_dir, "frontend", rel_path))
            if not os.path.isfile(file_path) and os.path.isfile(file_path + ".html"):
                file_path = file_path + ".html"
            # Security check against path traversal
            if not file_path.startswith(os.path.join(base_dir, "frontend")) or not os.path.isfile(file_path):
                self.send_response(404)
                self.send_cors_headers()
                self.end_headers()
                return

            ext = os.path.splitext(file_path)[1].lower()
            content_types = {
                ".html": "text/html; charset=utf-8",
                ".css": "text/css; charset=utf-8",
                ".js": "application/javascript; charset=utf-8",
                ".json": "application/json",
                ".png": "image/png",
                ".jpg": "image/jpeg",
                ".svg": "image/svg+xml"
            }
            mime_type = content_types.get(ext, "application/octet-stream")

            try:
                with open(file_path, "rb") as f:
                    content = f.read()
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", mime_type)
                self.end_headers()
                self.wfile.write(content)
            except Exception as e:
                self.send_response(500)
                self.end_headers()
                self.wfile.write(str(e).encode())
            return

        if self.path == "/metrics":
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            
            nodes_list = []
            now = time.time()
            with state_lock:
                for addr in list(client_keys.keys()):
                    node_id = f"{addr[0]}:{addr[1]}"
                    last_hb = heartbeat_times.get(addr)
                    stats = node_stats.get(addr, {"sent": 0, "received": 0, "tampered": 0})
                    if last_hb is None:
                        status = "partitioned"
                    else:
                        elapsed = now - last_hb
                        if elapsed > HEARTBEAT_TIMEOUT:
                            status = "partitioned"
                        elif elapsed > 5 or stats["tampered"] > 0:
                            status = "degraded"
                        else:
                            status = "connected"
                            
                    nodes_list.append({
                        "id": node_id,
                        "status": status,
                        "sent": stats["sent"],
                        "received": stats["received"],
                        "tampered": stats["tampered"]
                    })
            
            with metrics_lock:
                response_data = dict(metrics)
            response_data["nodes"] = nodes_list
            self.wfile.write(json.dumps(response_data).encode("utf-8"))
            
        elif self.path == "/audit_log":
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            
            with audit_lock:
                response_data = list(audit_log)
            self.wfile.write(json.dumps(response_data).encode("utf-8"))
        elif self.path == "/api/devices":
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()

            now = time.time()
            # Snapshot live client state
            live_clients = {}
            with state_lock:
                for addr in list(client_keys.keys()):
                    ip = addr[0]
                    last_hb = heartbeat_times.get(addr)
                    stats = node_stats.get(addr, {"sent": 0, "received": 0, "tampered": 0})
                    live_clients[ip] = (last_hb, stats)

            with device_registry_lock:
                devices_out = []
                for dev in device_registry:
                    dev_out = dict(dev)
                    ip = dev.get("ip")
                    if ip in live_clients:
                        last_hb, stats = live_clients[ip]
                        dev_out["live_sent"] = stats["sent"]
                        dev_out["live_received"] = stats["received"]
                        dev_out["live_tampered"] = stats["tampered"]
                        dev_out["handshake_status"] = "ESTABLISHED"
                        if last_hb is None:
                            dev_out["status"] = "offline"
                            dev_out["last_seen"] = None
                        else:
                            elapsed = now - last_hb
                            dev_out["last_seen"] = last_hb
                            if elapsed > HEARTBEAT_TIMEOUT:
                                dev_out["status"] = "offline"
                            elif elapsed > 5 or stats["tampered"] > 0:
                                dev_out["status"] = "connecting"
                            else:
                                dev_out["status"] = "online"
                    else:
                        dev_out["status"] = "offline"
                        dev_out["handshake_status"] = "N/A"
                        dev_out["last_seen"] = None
                        dev_out["live_sent"] = 0
                        dev_out["live_received"] = 0
                        dev_out["live_tampered"] = 0

                    devices_out.append(dev_out)
            self.wfile.write(json.dumps({"devices": devices_out}).encode("utf-8"))

        else:
            self.send_response(404)
            self.send_cors_headers()
            self.end_headers()

    def do_POST(self):
        if self.path == "/attack":
            content_length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(content_length).decode("utf-8")
            try:
                data = json.loads(body)
                attack_type = data.get("type")
                
                if attack_type == "byzantine":
                    global active_byzantine_attack
                    with metrics_lock:
                        metrics["byzantine_injected"] += 1
                    active_byzantine_attack = True
                    append_audit_event("byzantine_injected", "system")
                    status_msg = "Byzantine packet injection scheduled."
                    
                elif attack_type == "forged_heartbeat":
                    global active_forged_heartbeat_attack
                    with metrics_lock:
                        metrics["forged_sent"] += 1
                    active_forged_heartbeat_attack = True
                    append_audit_event("forged_heartbeat_injected", "system")
                    status_msg = "Forged heartbeat injection scheduled."
                    
                elif attack_type == "partition":
                    global partition_until
                    partition_until = time.time() + 12.0
                    with metrics_lock:
                        metrics["partition_events"] += 1
                    append_audit_event("partition_attack_triggered", "system")
                    status_msg = "Swarm network partition triggered for 12 seconds."
                    
                else:
                    self.send_response(400)
                    self.send_cors_headers()
                    self.end_headers()
                    self.wfile.write(json.dumps({"error": f"Unknown attack type: {attack_type}"}).encode("utf-8"))
                    return
                
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"status": "success", "message": status_msg}).encode("utf-8"))
            except Exception as e:
                self.send_response(400)
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
        elif self.path == "/api/devices":
            content_length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(content_length).decode("utf-8")
            try:
                data = json.loads(body)
                name = data.get("name", "").strip()
                ip = data.get("ip", "").strip()
                port = data.get("port")
                dev_type = data.get("type", "").strip()
                role = data.get("role", "").strip()

                if not name or not ip or port is None or not dev_type or not role:
                    self.send_response(400)
                    self.send_cors_headers()
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(json.dumps({"error": "Missing required fields"}).encode("utf-8"))
                    return

                device = {
                    "id": f"nsv-{int(time.time()*1000)}",
                    "name": name,
                    "ip": ip,
                    "port": int(port),
                    "type": dev_type,
                    "role": role,
                    "pq_algorithm": "ML-KEM-768",
                    "signature_algorithm": "ML-DSA-44",
                    "registered_at": time.strftime("%Y-%m-%dT%H:%M:%S")
                }

                with device_registry_lock:
                    device_registry.append(device)
                    save_device_registry()

                self.send_response(201)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"status": "success", "device": device}).encode("utf-8"))
            except Exception as e:
                self.send_response(400)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))

        elif self.path == "/api/channel/start":
            # Communication Lab: create a new channel session
            content_length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(content_length).decode("utf-8") if content_length else "{}"
            try:
                import uuid
                channel_id = "QM-" + uuid.uuid4().hex[:6].upper()
                session = {
                    "id": channel_id,
                    "device_a": "DEVICE-A",
                    "device_b": "DEVICE-B",
                    "status": "ACTIVE",
                    "created_at": time.strftime("%Y-%m-%dT%H:%M:%S")
                }
                with channel_lock:
                    channel_sessions[channel_id] = session
                append_audit_event("channel_started", channel_id)
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"status": "success", "channel": session}).encode("utf-8"))
            except Exception as e:
                self.send_response(500)
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))

        elif self.path == "/api/transmission/send":
            # Communication Lab: log a transmission event to the audit chain
            content_length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(content_length).decode("utf-8") if content_length else "{}"
            try:
                data = json.loads(body)
                channel_id = data.get("channel_id", "unknown")
                technology = data.get("technology", "present")
                noise_level = data.get("noise_level", 0)
                integrity = data.get("integrity", False)
                event_label = f"transmission_{technology}_noise{noise_level}_integrity{'ok' if integrity else 'fail'}"
                append_audit_event(event_label, channel_id)
                record = {
                    "channel_id": channel_id,
                    "technology": technology,
                    "noise_level": noise_level,
                    "integrity": integrity,
                    "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S")
                }
                with transmission_lock:
                    transmission_log.append(record)
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"status": "logged", "record": record}).encode("utf-8"))
            except Exception as e:
                self.send_response(500)
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))

        else:
            self.send_response(404)
            self.send_cors_headers()
            self.end_headers()

    def do_DELETE(self):
        if self.path.startswith("/api/devices"):
            try:
                from urllib.parse import urlparse, parse_qs
                query = parse_qs(urlparse(self.path).query)
                device_id = query.get("id", [None])[0]

                if not device_id:
                    self.send_response(400)
                    self.send_cors_headers()
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(json.dumps({"error": "Missing device id"}).encode("utf-8"))
                    return

                with device_registry_lock:
                    before = len(device_registry)
                    device_registry[:] = [d for d in device_registry if d.get("id") != device_id]
                    removed = len(device_registry) < before
                    if removed:
                        save_device_registry()

                if removed:
                    self.send_response(200)
                    self.send_cors_headers()
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(json.dumps({"status": "success"}).encode("utf-8"))
                else:
                    self.send_response(404)
                    self.send_cors_headers()
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(json.dumps({"error": "Device not found"}).encode("utf-8"))
            except Exception as e:
                self.send_response(400)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
        else:
            self.send_response(404)
            self.send_cors_headers()
            self.end_headers()

def start_http_api():
    try:
        http_server = ThreadingHTTPServer(("0.0.0.0", 8000), DashboardAPIHandler)
        print("HTTP API Dashboard Server running on http://0.0.0.0:8000")
        http_server.serve_forever()
    except Exception as e:
        print(f"Failed to start HTTP API Dashboard Server: {e}")

threading.Thread(target=start_http_api, daemon=True).start()

# ── Erasure Coding State (per client) ──────────────────────
erasure_store    = {}   # addr -> { seq: bytes }
parity_store     = {}   # addr -> { "prev_seq-curr_seq": parity_bytes }

# ── Shared-state lock ───────────────────────────────────────
# All the dicts above are written from each client's own handler thread
# and read from the heartbeat monitor thread. A single lock protects
# them so partition detection / cleanup can't race with an in-flight
# packet on another client's thread.
state_lock = threading.Lock()

# ── Server Socket ──────────────────────────────────────────
server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
server.bind((HOST, PORT))
server.listen()

print("=" * 60)
print("FAULT TOLERANT POST-QUANTUM SERVER")
print(f"Listening on         : {HOST}:{PORT}")
print(f"Packet Loss Rate     : {PACKET_LOSS_RATE * 100:.0f}%")
print("=" * 60)


# ── Helpers ────────────────────────────────────────────────
def recv_exact(conn, n):
    """Read exactly n bytes — needed for reliable key/ciphertext reception."""
    buf = b""
    while len(buf) < n:
        chunk = conn.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("Connection closed while reading")
        buf += chunk
    return buf


def send_framed(conn, payload: bytes):
    conn.send(len(payload).to_bytes(4, "big") + payload)


def recv_framed(conn):
    raw_len = recv_exact(conn, 4)
    length = int.from_bytes(raw_len, "big")
    return recv_exact(conn, length)


def xor_bytes(a, b):
    """XOR two byte strings, padding the shorter one with zeros."""
    if len(a) < len(b):
        a = a + b'\x00' * (len(b) - len(a))
    elif len(b) < len(a):
        b = b + b'\x00' * (len(a) - len(b))
    return bytes(x ^ y for x, y in zip(a, b))


def hkdf_extract(salt, ikm):
    if salt is None:
        salt = b"\x00" * 32
    return hmac.new(salt, ikm, hashlib.sha256).digest()


def hkdf_expand(prk, info, length=32):
    t = b""
    okm = b""
    counter = 1
    while len(okm) < length:
        t = hmac.new(prk, t + info + bytes([counter]), hashlib.sha256).digest()
        okm += t
        counter += 1
    return okm[:length]


def derive_heartbeat_key(shared_secret):
    prk = hkdf_extract(b"pq-transport-salt", shared_secret)
    return hkdf_expand(prk, b"heartbeat-mac-key-v1", 32)


def broadcast(message, sender_conn):
    for c in clients:
        if c != sender_conn:
            try:
                send_framed(c, message)
                with metrics_lock:
                    metrics["sent"] += 1
                try:
                    dest_addr = c.getpeername()
                    with state_lock:
                        if dest_addr in node_stats:
                            node_stats[dest_addr]["received"] += 1
                except Exception:
                    pass
            except Exception:
                pass


def send_ack(conn, seq, ack_type="DATA"):
    pkt = f"{seq}|SERVER|ACK|{ack_type}"
    try:
        send_framed(conn, pkt.encode())
        with metrics_lock:
            metrics["sent"] += 1
    except Exception:
        pass


def deliver(conn, addr, seq, packet_data):
    """
    Single, shared delivery path used by BOTH a normal signature-verified
    receipt AND an erasure-recovered packet. Whichever path calls this,
    the recovered/received payload is stored, sequenced, printed, ACKed,
    and broadcast identically — there is no separate "erasure counted but
    not delivered" branch.
    """
    try:
        pkt = packet_data.decode()
        rseq, sender, ptype, payload = pkt.split("|", 3)
        rseq = int(rseq)
    except Exception as e:
        print(f"\nError decoding packet: {e}")
        return False

    if ptype != "DATA":
        return False

    with state_lock:
        if addr not in erasure_store:
            erasure_store[addr] = {}
        erasure_store[addr][rseq] = packet_data

        last_seq = client_sequences.get(addr, 0)
        # If it is a duplicate, we still ACK it but don't broadcast/re-print
        if rseq == last_seq:
            send_ack(conn, rseq, "DATA")
            return True
        if rseq < last_seq:
            return True

        client_sequences[addr] = rseq
        if addr in node_stats:
            node_stats[addr]["sent"] += 1
        with metrics_lock:
            metrics["received"] += 1

    # Deliver to application (print / broadcast)
    print(f"\n[SEQ={rseq}] {sender}: {payload}")
    send_ack(conn, rseq, "DATA")
    with state_lock:
        if addr in node_stats:
            node_stats[addr]["received"] += 1
    broadcast(packet_data, conn)
    return True


# ── Network Partition Detection ────────────────────────────
def record_timeout(addr):
    """
    Log client timeout.
    If PARTITION_COUNT+ clients timeout within PARTITION_WINDOW seconds
    → network partition.
    Otherwise → individual failure.
    """
    now = time.time()
    timeout_log.append((now, addr))

    recent = [
        (t, a) for (t, a) in timeout_log
        if now - t <= PARTITION_WINDOW
    ]
    timeout_log.clear()
    timeout_log.extend(recent)

    if len(recent) >= PARTITION_COUNT:
        affected = [f"{a[0]}:{a[1]}" if isinstance(a, tuple) else str(a) for (_, a) in recent]
        affected_str = ", ".join(affected)
        print(
            f"\n{'=' * 60}"
            f"\nNETWORK PARTITION DETECTED"
            f"\nClients affected : {affected_str}"
            f"\nTimeout window   : {PARTITION_WINDOW}s"
            f"\n{'=' * 60}"
        )
        with metrics_lock:
            metrics["partition_events"] += 1
        append_audit_event("partition_events", affected_str)
    else:
        print(f"\nHEARTBEAT TIMEOUT — individual client: {addr}")
        append_audit_event("node_timeout", addr)


# ── Heartbeat Monitor ──────────────────────────────────────
def monitor_heartbeats():
    while True:
        current_time = time.time()
        with state_lock:
            stale = [a for a, t in heartbeat_times.items()
                     if current_time - t > HEARTBEAT_TIMEOUT]
        for addr in stale:
            record_timeout(addr)
            with state_lock:
                heartbeat_times.pop(addr, None)
        time.sleep(2)


# ── Erasure Coding: Try to Recover a Lost Packet ───────────
def try_erasure_recovery(addr, lost_seq, pair_key):
    """
    pair_key format: "prev_seq-curr_seq"  e.g. "1-2"
    If we have the parity and the other packet, reconstruct the lost one.
    """
    with state_lock:
        if addr not in parity_store or pair_key not in parity_store[addr]:
            return None
        parity = parity_store[addr][pair_key]

        seqs      = pair_key.split("-")
        other_seq = int(seqs[0]) if int(seqs[1]) == lost_seq else int(seqs[1])

        if addr not in erasure_store or other_seq not in erasure_store[addr]:
            return None
        other_bytes = erasure_store[addr][other_seq]

    recovered_bytes = xor_bytes(parity, other_bytes)

    print(
        f"\n[ERASURE RECOVERY] Recovered lost SEQ={lost_seq} "
        f"using parity of pair {pair_key}"
    )
    with metrics_lock:
        metrics["erasure_recoveries"] += 1
    append_audit_event("erasure_recoveries", addr)
    return recovered_bytes


# ── Client Handler ─────────────────────────────────────────
def handle_client(conn, addr):

    # ── Step 1: ML-KEM-768 Handshake ──────────────────────
    try:
        # Stage 1: Keypair generation
        t_start = time.perf_counter()
        kem_public_key, kem_secret_key = generate_keypair()
        t_keygen = (time.perf_counter() - t_start) * 1000

        # Stage 2: Send KEM public key
        t_start = time.perf_counter()
        send_framed(conn, kem_public_key)
        t_send_pk = (time.perf_counter() - t_start) * 1000

        # Stage 3: Receive ciphertext
        t_start = time.perf_counter()
        ciphertext = recv_framed(conn)
        t_recv_ct = (time.perf_counter() - t_start) * 1000

        # Stage 4: Decapsulate to recover shared secret
        t_start = time.perf_counter()
        shared_secret = decrypt(kem_secret_key, ciphertext)
        t_decap = (time.perf_counter() - t_start) * 1000

        # Assert shared secret length
        assert len(shared_secret) == 32, f"Invalid shared secret length: {len(shared_secret)}"

        total_kem_time = t_keygen + t_send_pk + t_recv_ct + t_decap

        print(
            f"\nConnected            : {addr}"
            f"\nML-KEM-768 Handshake : SUCCESS"
            f"\nKEM Public Key Size  : {len(kem_public_key)} bytes"
            f"\nCiphertext Size      : {len(ciphertext)} bytes"
            f"\nShared Secret Size   : {len(shared_secret)} bytes"
            f"\n  - KeyGen Time      : {t_keygen:.3f} ms"
            f"\n  - Send PK Time     : {t_send_pk:.3f} ms"
            f"\n  - Recv CT Time     : {t_recv_ct:.3f} ms"
            f"\n  - Decap Time       : {t_decap:.3f} ms"
            f"\nTotal Handshake Time : {total_kem_time:.3f} ms"
        )
        
        with metrics_lock:
            metrics["kem_keygen_ms"].append(t_keygen)
            metrics["kem_send_pk_ms"].append(t_send_pk)
            metrics["kem_recv_ct_ms"].append(t_recv_ct)
            metrics["kem_decap_ms"].append(t_decap)
            metrics["kem_handshake_ms"].append(total_kem_time)

    except Exception as e:
        print(f"\nML-KEM handshake failed for {addr}: {e}")
        try:
            conn.close()
        except Exception:
            pass
        return

    # ── Step 2: Receive ML-DSA signing public key ──────────
    try:
        pub_key = recv_framed(conn)
        with state_lock:
            client_keys[addr] = pub_key
        print(
            f"\nML-DSA Signing Key   : received ({len(pub_key)} bytes)"
        )
    except Exception as e:
        print(f"\nFailed to receive ML-DSA public key from {addr}: {e}")
        conn.close()
        return

    with state_lock:
        heartbeat_times[addr] = time.time()
        erasure_store[addr]   = {}
        parity_store[addr]    = {}
        heartbeat_keys[addr]  = derive_heartbeat_key(shared_secret)
        heartbeat_ctr[addr]   = 0
        node_stats[addr]      = {"sent": 0, "received": 0, "tampered": 0}
        
    append_audit_event("node_connected", addr)

    # ── Packet receive loop ────────────────────────────────
    while True:

        try:
            # ── Network Partition Simulation ───────────────────
            if time.time() < partition_until:
                # Read from socket to prevent buffer overflow, then drop
                try:
                    data = recv_framed(conn)
                    if not data:
                        break
                except Exception:
                    break
                print(f"[PARTITION] Dropping incoming packet from {addr}")
                with metrics_lock:
                    metrics["lost"] += 1
                continue

            data = recv_framed(conn)

            if not data:
                break

            # ── Real packet loss simulation ────────────────────
            # Applied uniformly to every frame type (DATA, PARITY, HB)
            # immediately after the frame boundary is read and BEFORE
            # branching on frame type, so no frame type gets an unfair
            # pass through the lossy link.
            simulated_loss = random.random() < PACKET_LOSS_RATE

            # ── PARITY packet (erasure coding, no signature) ──
            if b"|PARITY|" in data:
                if simulated_loss:
                    with metrics_lock:
                        metrics["lost"] += 1
                    continue
                try:
                    header, parity_bytes = data.split(b"|PARITY|", 1)
                    parts    = header.decode().split("|")
                    pair_key = parts[0]
                    sender   = parts[1]

                    with state_lock:
                        if addr not in parity_store:
                            parity_store[addr] = {}
                        parity_store[addr][pair_key] = parity_bytes

                    print(
                        f"\n[ERASURE] Parity stored "
                        f"for pair {pair_key} from {sender}"
                    )
                except Exception as e:
                    print(f"\nPARITY parse error: {e}")
                continue

            # ── HEARTBEAT packet (authenticated) ────────────────
            if data.startswith(b"HB|"):
                print("[RECV HB]")
                
                global active_forged_heartbeat_attack
                if active_forged_heartbeat_attack:
                    data = data + b"_FORGED"
                    active_forged_heartbeat_attack = False
                    with metrics_lock:
                        metrics["forged_sent"] += 1
                    append_audit_event("forged_sent", addr)

                if simulated_loss:
                    print("[INFO] Heartbeat ACK lost (simulated)")
                    with metrics_lock:
                        metrics["lost"] += 1
                    continue
                try:
                    parts = data.decode().split("|")
                    # Format is: HB|SEQ|HEARTBEAT|timestamp|mac_hex
                    _, ctr_str, ptype, ts_str, mac_hex = parts[:5]
                    ctr = int(ctr_str)
                    mac_recv = bytes.fromhex(mac_hex)

                    key = heartbeat_keys.get(addr)
                    if key is not None:
                        expected = hmac.new(key, f"{ctr}|HEARTBEAT|{ts_str}".encode(), hashlib.sha256).digest()
                        valid_mac = hmac.compare_digest(mac_recv, expected)
                        # NOTE: This check is monotonic (not sequential) by design. Gaps in the
                        # sequence numbers are expected due to simulated packet loss. We only require
                        # that the counter is strictly increasing to prevent replay attacks, not that
                        # it increases by exactly one. Do NOT change this to a sequential check.
                        valid_ctr = ctr > heartbeat_ctr.get(addr, 0)

                        if valid_mac and valid_ctr:
                            with state_lock:
                                heartbeat_ctr[addr] = ctr
                                heartbeat_times[addr] = time.time()
                                if addr in node_stats:
                                    node_stats[addr]["sent"] += 1
                            print("[SENT ACK]")
                            # Send Heartbeat ACK as ACK|SEQ
                            pkt = f"ACK|{ctr}".encode()
                            conn.send(len(pkt).to_bytes(4, "big") + pkt)
                            with state_lock:
                                if addr in node_stats:
                                    node_stats[addr]["received"] += 1
                            with metrics_lock:
                                metrics["sent"] += 1
                        else:
                            print(f"\nINVALID HEARTBEAT (mac_ok={valid_mac}, ctr_ok={valid_ctr}) — REJECTED")
                            with metrics_lock:
                                metrics["forged_rejected"] += 1
                                metrics["heartbeat_rejected"] += 1
                            append_audit_event("forged_rejected", addr)
                    else:
                        print(f"\nNo heartbeat key found for {addr}")
                        with metrics_lock:
                            metrics["forged_rejected"] += 1
                        append_audit_event("forged_rejected", addr)
                except Exception as e:
                    print(f"\nError processing heartbeat (rejected): {e}")
                    with metrics_lock:
                        metrics["forged_rejected"] += 1
                        metrics["heartbeat_rejected"] += 1
                    append_audit_event("forged_rejected", addr)
                continue

            # ── DATA packet (signed) ───────────────────────────
            if b"::SIGN::" not in data:
                print(f"\nUNSIGNED DATA PACKET from {addr} — rejected")
                continue

            packet_data, signature = data.split(b"::SIGN::", 1)
            
            global active_byzantine_attack
            if active_byzantine_attack:
                packet_data = packet_data + b"_TAMPERED"
                active_byzantine_attack = False
                with metrics_lock:
                    metrics["byzantine_injected"] += 1
                append_audit_event("byzantine_injected", addr)

            try:
                seq = int(packet_data.decode().split("|", 1)[0])
            except Exception:
                print(f"\nMALFORMED PACKET from {addr} — rejected")
                continue

            if simulated_loss:
                print(f"\nPACKET LOST (SEQ={seq})")
                with metrics_lock:
                    metrics["lost"] += 1
                pair_key = f"{seq - 1}-{seq}" if seq % 2 == 0 else f"{seq}-{seq + 1}"
                recovered = try_erasure_recovery(addr, seq, pair_key)
                if recovered:
                    print(f"\n[ERASURE RECOVERED] SEQ={seq}")
                    deliver(conn, addr, seq, recovered)
                else:
                    print(
                        f"\n[ERASURE] No parity available yet "
                        f"for SEQ={seq} — waiting for retransmission"
                    )
                continue

            # ML-DSA Verification
            verify_start = time.perf_counter()
            try:
                verify(client_keys[addr], packet_data, signature)
                is_valid = True
            except Exception:
                is_valid = False

            if not is_valid:
                verify_time = (
                    time.perf_counter() - verify_start
                ) * 1000
                print(
                    f"\n{'!' * 60}"
                    f"\nBYZANTINE FAULT DETECTED"
                    f"\nSource            : {addr}"
                    f"\nVerification Time : {verify_time:.3f} ms"
                    f"\nPacket REJECTED"
                    f"\n{'!' * 60}"
                )
                with metrics_lock:
                    metrics["byzantine_detected"] += 1
                    metrics["verify_times"].append(verify_time)
                with state_lock:
                    if addr in node_stats:
                        node_stats[addr]["tampered"] += 1
                append_audit_event("byzantine_detected", addr)
                continue

            verify_time = (
                time.perf_counter() - verify_start
            ) * 1000
            with metrics_lock:
                metrics["verify_times"].append(verify_time)
            deliver(conn, addr, seq, packet_data)

        except Exception as e:
            print(f"\nError handling {addr}: {e}")
            break

    # ── Cleanup on disconnect ──────────────────────────────
    append_audit_event("node_disconnected", addr)
    if conn in clients:
        clients.remove(conn)
    with state_lock:
        node_stats.pop(addr, None)
        for d in [
            client_sequences,
            heartbeat_times,
            client_keys,
            erasure_store,
            parity_store,
            heartbeat_keys,
            heartbeat_ctr
        ]:
            d.pop(addr, None)

    print(f"\nClient disconnected: {addr}")
    conn.close()


# ── Start Heartbeat Monitor ────────────────────────────────
threading.Thread(target=monitor_heartbeats, daemon=True).start()

# ── Accept Loop ───────────────────────────────────────────
while True:
    conn, addr = server.accept()
    clients.append(conn)
    threading.Thread(
        target=handle_client,
        args=(conn, addr),
        daemon=True
    ).start()