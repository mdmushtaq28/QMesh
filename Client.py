import hashlib
import hmac
import os
import random
import socket
import sys
import threading
import time

from pqcrypto.sign.ml_dsa_44 import keygen as generate_keypair, sign
from pqcrypto.kem.ml_kem_768 import encaps as kem_encrypt

# ── Configuration ──────────────────────────────────────────
BASE_TIMEOUT      = 3
MAX_RETRIES       = 3
HOST              = "127.0.0.1"
PORT              = 9999
BYZANTINE_RATE    = 0.1   # 10% of DATA packets injected as Byzantine
name              = "ClientA"
HEARTBEAT_TIMEOUT = 10

if len(sys.argv) > 1:
    HOST = sys.argv[1]
if len(sys.argv) > 2:
    PORT = int(sys.argv[2])
if len(sys.argv) > 3:
    name = sys.argv[3]

# ── ML-DSA Key Generation (for signing DATA packets) ───────
public_key, private_key = generate_keypair()

# ── Sequence Counters (separate for DATA and HEARTBEAT) ────
data_sequence      = 0
heartbeat_sequence = 0

# ── Heartbeat Tracking ─────────────────────────────────────
last_heartbeat_time = None

# ── Erasure Coding Buffer ──────────────────────────────────
# Every 2 DATA packets, a XOR parity packet is sent.
erasure_buffer = None   # stores (seq, packet_bytes) of previous packet

# ── Pending (unacknowledged) DATA packets ──────────────────
# BUG FIX: this dict was referenced (in receive_messages,
# retransmission_monitor, and the main send loop) but never defined
# anywhere in the module. That made every DATA send raise a NameError,
# which was silently swallowed by the bare `except Exception: break` in
# the main loop -- so the client would appear to "run", then die after
# the very first message, having never actually completed send_data().
# A lock is added because this dict is written from the main thread and
# read/mutated from receive_messages() and retransmission_monitor().
pending_packets      = {}
pending_packets_lock = threading.Lock()

# ── Connection State & Graceful Teardown ──────────────────
client_running = True
unacked_hb = {}
unacked_hb_lock = threading.Lock()
last_recv_hb_ack = time.time()
disconnect_lock = threading.Lock()

def handle_disconnect():
    global client_running
    with disconnect_lock:
        if not client_running:
            return
        client_running = False
    try:
        client.close()
    except Exception:
        pass
    print("\n[INFO] Server disconnected.")
    print("[INFO] Cleaning up...")
    print("[INFO] Client terminated gracefully.")
    os._exit(0)

# ── Socket Setup ───────────────────────────────────────────
client = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
try:
    client.connect((HOST, PORT))
except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
    handle_disconnect()


# ── Helpers ────────────────────────────────────────────────
def recv_exact(conn, n):
    """Read exactly n bytes from socket."""
    buf = b""
    while len(buf) < n:
        try:
            chunk = conn.recv(n - len(buf))
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            handle_disconnect()
        if not chunk:
            handle_disconnect()
        buf += chunk
    return buf


def send_framed(conn, payload: bytes):
    try:
        conn.send(len(payload).to_bytes(4, "big") + payload)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
        handle_disconnect()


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


# ── ML-KEM-768 Handshake ───────────────────────────────────
heartbeat_key = None

def perform_kem_handshake():
    global heartbeat_key
    recovery_start = time.perf_counter()

    for attempt in range(1, MAX_RETRIES + 1):

        print(f"\nHandshake Attempt {attempt}")

        try:
            # Receive server KEM public key
            kem_public_key = recv_framed(client)

            # Encapsulate: generates ciphertext + shared secret
            encap_start              = time.perf_counter()
            ciphertext, shared_secret = kem_encrypt(kem_public_key)
            encap_time               = (time.perf_counter() - encap_start) * 1000

            # Send ciphertext to server
            send_framed(client, ciphertext)

            # Derive heartbeat key
            heartbeat_key = derive_heartbeat_key(shared_secret)

            recovery_time = (time.perf_counter() - recovery_start) * 1000

            print(f"\nHandshake Success")
            print(f"KEM Public Key Size  : {len(kem_public_key)} bytes")
            print(f"Ciphertext Size      : {len(ciphertext)} bytes")
            print(f"Shared Secret Size   : {len(shared_secret)} bytes")
            print(f"Encapsulation Time   : {encap_time:.3f} ms")
            print(f"Recovery Time        : {recovery_time:.3f} ms")

            # Send client ML-DSA public key
            send_framed(client, public_key)
            break
        except Exception as e:
            print(f"Handshake attempt {attempt} failed: {e}")
            if attempt == MAX_RETRIES:
                raise e
            time.sleep(1)


# ── Heartbeat Sender (signed, with jitter) ─────────────────
def heartbeat_sender():

    global heartbeat_sequence
    global last_recv_hb_ack

    while client_running:
        # Sleep in small steps to remain highly responsive to shutdowns/timeouts
        for _ in range(30):
            if not client_running:
                return
            time.sleep(0.1 + random.uniform(0, 0.01))

        # Check for timeouts / consecutive missed heartbeats
        now = time.time()
        with unacked_hb_lock:
            for seq, t in list(unacked_hb.items()):
                if now - t > 2.0:
                    print("[INFO] Heartbeat ACK lost (simulated)")
                    unacked_hb.pop(seq, None)

        if now - last_recv_hb_ack > HEARTBEAT_TIMEOUT:
            print(f"\n[INFO] Peer dead (HEARTBEAT_TIMEOUT exceeded)")
            handle_disconnect()

        try:
            heartbeat_sequence += 1
            current_time = time.time()

            # HMAC calculation using the session heartbeat key
            mac = hmac.new(heartbeat_key, f"{heartbeat_sequence}|HEARTBEAT|{current_time}".encode(), hashlib.sha256).digest()
            packet = f"HB|{heartbeat_sequence}|HEARTBEAT|{current_time}|{mac.hex()}"

            with unacked_hb_lock:
                unacked_hb[heartbeat_sequence] = current_time

            send_framed(client, packet.encode())
            print(f"[SENT HB] SEQ={heartbeat_sequence}")

        except Exception as e:
            print(f"\n[INFO] heartbeat_sender error: {e}")
            handle_disconnect()
            break


# ── Receive Messages ───────────────────────────────────────
def receive_messages():
    global last_recv_hb_ack

    while client_running:
        try:
            data = recv_framed(client).decode()
            
            # Check for Heartbeat ACK
            if data.startswith("ACK|"):
                print("[RECV ACK]")
                parts = data.split("|")
                seq = int(parts[1])
                with unacked_hb_lock:
                    unacked_hb.pop(seq, None)
                last_recv_hb_ack = time.time()
                continue

            seq, sender, ptype, payload = data.split("|", 3)
            seq = int(seq)

            if ptype == "ACK":
                with pending_packets_lock:
                    if seq in pending_packets:
                        del pending_packets[seq]
                print(f"\nACK RECEIVED (SEQ={seq}) TYPE={payload}")
                continue

            if ptype == "DATA":
                print(f"\n[{sender}] {payload}")

        except Exception as e:
            print(f"\n[INFO] receive_messages error: {e}")
            handle_disconnect()
            break


# ── Retransmission Monitor (Exponential Backoff) ───────────
def retransmission_monitor():

    while client_running:

        time.sleep(1)

        current_time = time.time()

        with pending_packets_lock:
            pending_snapshot = list(pending_packets.items())

        for seq, (packet_str, timestamp, retry) in pending_snapshot:

            # 3s → 6s → 12s
            timeout = BASE_TIMEOUT * (2 ** retry)

            if current_time - timestamp > timeout:
                if retry >= MAX_RETRIES:
                    with pending_packets_lock:
                        pending_packets.pop(seq, None)
                    print(f"\n[PERMANENT LOSS] SEQ={seq} failed after {MAX_RETRIES} attempts")
                    continue

                print(f"\nACK TIMEOUT (SEQ={seq})")
                print(f"Retry #{retry + 1}  |  Timeout was {timeout}s")

                # Re-sign the clean original packet and retransmit
                signature = sign(private_key, packet_str.encode())
                combined  = packet_str.encode() + b"::SIGN::" + signature

                try:
                    send_framed(client, combined)
                except Exception:
                    break

                with pending_packets_lock:
                    # Only bump the retry count if the packet is still
                    # pending (an ACK may have arrived while we signed).
                    if seq in pending_packets:
                        pending_packets[seq] = (
                            packet_str,
                            time.time(),
                            retry + 1
                        )


# ── Send a DATA packet with signing and erasure coding ─────
def send_data(packet_str):
    global erasure_buffer

    # Sign the clean packet
    signature = sign(private_key, packet_str.encode())

    # Byzantine fault injection: tamper AFTER signing
    # so the signature becomes invalid and server detects it
    send_payload = packet_str.encode()
    if random.random() < BYZANTINE_RATE:
        send_payload = (packet_str + "_TAMPERED").encode()
        print("\n[BYZANTINE INJECTION] Packet tampered after signing")

    combined = send_payload + b"::SIGN::" + signature
    send_framed(client, combined)

    seq = int(packet_str.split("|")[0])
    print(f"\n[SENT] DATA SEQ={seq}")

    # ── Erasure Coding (XOR Parity) ────────────────────────
    if erasure_buffer is None:
        erasure_buffer = (seq, packet_str.encode())
        print(f"[ERASURE] Buffered SEQ={seq}, waiting for pair")

    else:
        prev_seq, prev_bytes = erasure_buffer
        curr_bytes           = packet_str.encode()
        parity_bytes         = xor_bytes(prev_bytes, curr_bytes)

        parity_packet = (
            f"{prev_seq}-{seq}"
            f"|{name}"
            f"|PARITY"
            f"|"
        ).encode() + parity_bytes

        send_framed(client, parity_packet)
        print(f"[ERASURE] Parity sent for SEQ={prev_seq} & SEQ={seq}")

        erasure_buffer = None


# ── ML-KEM Handshake execution ─────────────────────────────
perform_kem_handshake()

# ── Start Background Threads ───────────────────────────────
threading.Thread(target=receive_messages,       daemon=True).start()
threading.Thread(target=heartbeat_sender,       daemon=True).start()
threading.Thread(target=retransmission_monitor, daemon=True).start()


# ── Main Send Loop ─────────────────────────────────────────
while True:
    try:

        msg = input()

        data_sequence += 1

        packet_str = (
            f"{data_sequence}"
            f"|{name}"
            f"|DATA"
            f"|{msg}"
        )

        # Store clean packet for retransmission BEFORE sending
        with pending_packets_lock:
            pending_packets[data_sequence] = (
                packet_str,
                time.time(),
                0
            )

        # Send with signing, Byzantine injection, and erasure coding
        send_data(packet_str)

    except Exception as e:
        print(f"\n[FATAL] Send loop exiting: {e}")
        handle_disconnect()
        break