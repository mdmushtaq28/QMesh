"""
benchmark.py
============
Automated benchmark for the Fault-Tolerant Post-Quantum Transport System.
Runs all 7 scenarios, N trials each, and prints the final comparison table.
"""

import hashlib
import hmac
import random
import socket
import struct
import threading
import time
import statistics

from pqcrypto.sign.ml_dsa_44 import keygen as dsa_keypair, sign, verify
from pqcrypto.kem.ml_kem_768 import keygen as kem_keypair, encaps as kem_encrypt, decaps as kem_decrypt

HOST                  = "127.0.0.1"
BASE_PORT             = 19999
BASE_TIMEOUT          = 3
MAX_RETRIES           = 3
MESSAGES              = 100
HEARTBEAT_INTERVAL    = 3
HEARTBEAT_MISS_LIMIT  = 3
PARTITION_GROUP_SIZE  = 2
KEM_PK_LEN            = 1184

REPEAT_RUNS           = 20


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


metrics = {}
metrics_lock = threading.Lock()

handshake_secrets = {}
handshake_secrets_lock = threading.Lock()


def reset_metrics():
    global metrics
    with metrics_lock:
        metrics = {
            "sent": 0, "received": 0, "lost": 0, "permanently_lost": 0,
            "byzantine_injected": 0, "byzantine_detected": 0,
            "byzantine_lost_pre_verify": 0, "retransmissions": 0,
            "erasure_recoveries": 0, "verify_times": [],
            "kem_handshake_ms": [], "forged_sent": 0, "forged_rejected": 0,
            "forged_lost": 0, "accepted_forgeries": 0, "heartbeat_rejected": 0,
            "partition_events": 0,
            "kem_keygen_ms": [], "kem_send_pk_ms": [], "kem_recv_ct_ms": [], "kem_decap_ms": [],
        }


def xor_bytes(a, b):
    if len(a) < len(b):
        a = a + b'\x00' * (len(b) - len(a))
    elif len(b) < len(a):
        b = b + b'\x00' * (len(a) - len(b))
    return bytes(x ^ y for x, y in zip(a, b))


def recv_exact(conn, n):
    buf = b""
    while len(buf) < n:
        chunk = conn.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("Socket closed")
        buf += chunk
    return buf


def send_framed(conn, payload: bytes):
    conn.send(len(payload).to_bytes(4, "big") + payload)


def recv_framed(conn):
    raw_len = recv_exact(conn, 4)
    length = int.from_bytes(raw_len, "big")
    return recv_exact(conn, length)


class BenchmarkServer:

    def __init__(self, port, packet_loss_rate=0.0):
        self.port             = port
        self.packet_loss_rate = packet_loss_rate
        self.client_dsa_keys  = {}
        self.heartbeat_keys   = {}
        self.heartbeat_ctr    = {}
        self.erasure_store    = {}
        self.parity_store     = {}
        self.client_sequences = {}
        self.heartbeat_times  = {}
        self.client_names     = {}
        self.sock             = None
        self.running          = False
        self._accept_thread   = None
        self._monitor_thread  = None
        self._last_group_miss = False
        self._state_lock      = threading.Lock()

    def start(self):
        last_err = None
        for attempt in range(5):
            try:
                self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER,
                                      struct.pack('ii', 1, 0))
                self.sock.bind((HOST, self.port))
                break
            except OSError as e:
                last_err = e
                try:
                    self.sock.close()
                except Exception:
                    pass
                print(f"  [SERVER] port {self.port} unavailable ({e}), retrying on {self.port + 1}")
                self.port += 1
                time.sleep(0.3)
        else:
            raise OSError(f"Could not bind after 5 attempts, last error: {last_err}")

        self.sock.listen(10)
        self.running = True
        self._accept_thread = threading.Thread(target=self._accept_loop, daemon=True)
        self._accept_thread.start()
        self._monitor_thread = threading.Thread(target=self._partition_monitor, daemon=True)
        self._monitor_thread.start()

    def stop(self):
        self.running = False
        try:
            self.sock.close()
        except Exception:
            pass
        if self._accept_thread is not None:
            self._accept_thread.join(timeout=3)
        if self._monitor_thread is not None:
            self._monitor_thread.join(timeout=3)
        time.sleep(0.2)

    def _accept_loop(self):
        while self.running:
            try:
                self.sock.settimeout(1)
                conn, addr = self.sock.accept()
                threading.Thread(target=self._handle, args=(conn, addr), daemon=True).start()
            except Exception:
                pass

    def _partition_monitor(self):
        miss_window = HEARTBEAT_INTERVAL * HEARTBEAT_MISS_LIMIT + 1
        while self.running:
            time.sleep(0.5)
            now = time.time()
            with self._state_lock:
                missing = [a for a, t in self.heartbeat_times.items() if now - t > miss_window]
            group_down = len(missing) >= PARTITION_GROUP_SIZE
            if group_down and not self._last_group_miss:
                with metrics_lock:
                    metrics["partition_events"] += 1
                print(f"  [SERVER] PARTITION DETECTED -- {len(missing)} clients silent simultaneously")
            self._last_group_miss = group_down

    def _send_ack(self, conn, seq, ack_type="DATA"):
        try:
            send_framed(conn, f"{seq}|SERVER|ACK|{ack_type}".encode())
        except Exception:
            pass

    def _try_erasure(self, addr, lost_seq, pair_key):
        if addr not in self.parity_store or pair_key not in self.parity_store[addr]:
            return None
        parity    = self.parity_store[addr][pair_key]
        seqs      = pair_key.split("-")
        other_seq = int(seqs[0]) if int(seqs[1]) == lost_seq else int(seqs[1])
        if addr not in self.erasure_store or other_seq not in self.erasure_store[addr]:
            return None
        return xor_bytes(parity, self.erasure_store[addr][other_seq])

    def _deliver(self, conn, addr, seq, packet_data):
        """
        Single, shared delivery path used by BOTH a normal signature-verified
        receipt AND an erasure-recovered packet. This is the fix for the
        'erasure recovery counter goes up but data goes nowhere' bug --
        previously _try_erasure's caller duplicated (and subtly diverged
        from) this logic inline. Now there is exactly one place that
        decides "this packet counts as received", so recovered data is
        stored, sequenced, ACKed and counted identically to a normally
        received packet, with no separate/duplicate logic to drift out
        of sync.
        """
        try:
            pkt = packet_data.decode()
            rseq, sender, ptype, payload = pkt.split("|", 3)
            rseq = int(rseq)
        except Exception:
            return False

        if ptype != "DATA":
            return False

        with self._state_lock:
            self.erasure_store[addr][rseq] = packet_data
            last_seq = self.client_sequences.get(addr, 0)
            is_new = rseq > last_seq
            if is_new:
                self.client_sequences[addr] = rseq

        if is_new:
            with metrics_lock:
                metrics["received"] += 1

        self._send_ack(conn, rseq, "DATA")
        return True

    def _handle(self, conn, addr):
        try:
            # Stage 1: Keypair generation
            t_start = time.perf_counter()
            kem_pk, kem_sk = kem_keypair()
            t_keygen = (time.perf_counter() - t_start) * 1000

            # Stage 2: Send KEM public key
            t_start = time.perf_counter()
            send_framed(conn, kem_pk)
            t_send_pk = (time.perf_counter() - t_start) * 1000

            # Stage 3: Receive ciphertext
            t_start = time.perf_counter()
            ciphertext = recv_framed(conn)
            t_recv_ct = (time.perf_counter() - t_start) * 1000

            # Stage 4: Decapsulate to recover shared secret
            t_start = time.perf_counter()
            shared_secret = kem_decrypt(kem_sk, ciphertext)
            t_decap = (time.perf_counter() - t_start) * 1000

            # Assert shared secret length
            assert len(shared_secret) == 32, f"Invalid shared secret length: {len(shared_secret)}"

            # Retrieve client's shared secret
            client_secret = None
            for _ in range(100):
                with handshake_secrets_lock:
                    if addr in handshake_secrets:
                        client_secret = handshake_secrets.pop(addr)
                        break
                time.sleep(0.001)

            # Hard correctness check
            if client_secret != shared_secret:
                raise ValueError(
                    f"Shared secret mismatch! client={client_secret.hex() if client_secret else None}, "
                    f"server={shared_secret.hex() if shared_secret else None}"
                )

            # Inform client of success
            send_framed(conn, b"OK")

            handshake_ms = t_keygen + t_send_pk + t_recv_ct + t_decap
            with metrics_lock:
                metrics["kem_keygen_ms"].append(t_keygen)
                metrics["kem_send_pk_ms"].append(t_send_pk)
                metrics["kem_recv_ct_ms"].append(t_recv_ct)
                metrics["kem_decap_ms"].append(t_decap)
                metrics["kem_handshake_ms"].append(handshake_ms)

            heartbeat_key = derive_heartbeat_key(shared_secret)
            self.heartbeat_keys[addr] = heartbeat_key
            self.heartbeat_ctr[addr]  = 0
        except Exception as e:
            print("  [SERVER] KEM handshake failed:", e)
            try:
                conn.close()
            except Exception:
                pass
            return

        try:
            pub_key    = recv_framed(conn)
            self.client_dsa_keys[addr]  = pub_key
            self.erasure_store[addr]    = {}
            self.parity_store[addr]     = {}
            self.client_sequences[addr] = 0
            with self._state_lock:
                self.heartbeat_times[addr]  = time.time()
        except Exception:
            try:
                conn.close()
            except Exception:
                pass
            return

        while True:
            try:
                data = recv_framed(conn)

                # ---------------------------------------------------------
                # UNIFIED LOSS SIMULATION: every frame type (DATA, PARITY,
                # HB) now goes through the SAME random-loss coin flip,
                # applied immediately after the frame boundary is read and
                # BEFORE we branch on frame type. Previously only DATA
                # packets were subject to packet_loss_rate -- PARITY and
                # heartbeat frames were silently exempt, which meant parity
                # always arrived and erasure recovery success was an
                # artifact of that asymmetry rather than a fair simulation
                # of a lossy link. That asymmetry is what produced the
                # large run-to-run swings in reliability, because recovery
                # outcomes were driven by a biased, correlated process
                # instead of a uniform independent-loss model.
                # ---------------------------------------------------------
                simulated_loss = random.random() < self.packet_loss_rate

                if b"|PARITY|" in data:
                    if simulated_loss:
                        continue
                    try:
                        header, parity_bytes = data.split(b"|PARITY|", 1)
                        pair_key = header.decode().split("|")[0]
                        with self._state_lock:
                            self.parity_store[addr][pair_key] = parity_bytes
                    except Exception:
                        pass
                    continue

                is_forged = False
                try:
                    parts = data.decode().split("|")
                    is_forged = len(parts) > 1 and parts[-1] == "1"
                except Exception:
                    pass

                if data.startswith(b"HB|"):
                    print("[RECV HB]")
                    if simulated_loss:
                        print("[INFO] Heartbeat ACK lost (simulated)")
                        if is_forged:
                            with metrics_lock:
                                metrics["forged_lost"] += 1
                        continue
                    try:
                        parts = data.decode().split("|")
                        # Format is: HB|SEQ|HEARTBEAT|timestamp|mac_hex
                        _, ctr_str, ptype, ts_str, mac_hex = parts[:5]
                        ctr = int(ctr_str)
                        mac_recv = bytes.fromhex(mac_hex)

                        key = self.heartbeat_keys.get(addr)
                        if key is None:
                            continue

                        expected = hmac.new(key, f"{ctr}|HEARTBEAT|{ts_str}".encode(), hashlib.sha256).digest()

                        valid_mac = hmac.compare_digest(mac_recv, expected)
                        # NOTE: This check is monotonic (not sequential) by design. Gaps in the
                        # sequence numbers are expected due to simulated packet loss. We only require
                        # that the counter is strictly increasing to prevent replay attacks, not that
                        # it increases by exactly one. Do NOT change this to a sequential check.
                        valid_ctr = ctr > self.heartbeat_ctr.get(addr, 0)

                        if valid_mac and valid_ctr:
                            self.heartbeat_ctr[addr]   = ctr
                            with self._state_lock:
                                self.heartbeat_times[addr] = time.time()
                            print("[SENT ACK]")
                            # Send Heartbeat ACK as ACK|SEQ
                            conn.send(len(f"ACK|{ctr}").to_bytes(4, "big") + f"ACK|{ctr}".encode())
                            if is_forged:
                                with metrics_lock:
                                    metrics["accepted_forgeries"] += 1
                        else:
                            if is_forged:
                                with metrics_lock:
                                    metrics["forged_rejected"] += 1
                            else:
                                with metrics_lock:
                                    metrics["heartbeat_rejected"] += 1
                    except Exception:
                        if is_forged:
                            with metrics_lock:
                                metrics["forged_rejected"] += 1
                        else:
                            with metrics_lock:
                                metrics["heartbeat_rejected"] += 1
                    continue

                if b"::SIGN::" not in data:
                    continue

                if simulated_loss:
                    with metrics_lock:
                        metrics["lost"] += 1

                    try:
                        packet_data_guess, sig_guess = data.split(b"::SIGN::", 1)
                        seq = int(packet_data_guess.decode().split("|", 1)[0])
                    except Exception:
                        continue

                    try:
                        if addr in self.client_dsa_keys:
                            is_valid_guess = False
                            try:
                                verify(self.client_dsa_keys[addr], packet_data_guess, sig_guess)
                                is_valid_guess = True
                            except Exception:
                                is_valid_guess = False
                            if not is_valid_guess:
                                with metrics_lock:
                                    metrics["byzantine_lost_pre_verify"] += 1
                    except Exception:
                        pass

                    pair_key = f"{seq - 1}-{seq}" if seq % 2 == 0 else f"{seq}-{seq + 1}"
                    with self._state_lock:
                        recovered = self._try_erasure(addr, seq, pair_key)
                    if recovered:
                        delivered = self._deliver(conn, addr, seq, recovered)
                        if delivered:
                            with metrics_lock:
                                metrics["erasure_recoveries"] += 1
                    continue

                packet_data, signature = data.split(b"::SIGN::", 1)

                t0 = time.perf_counter()
                try:
                    verify(self.client_dsa_keys[addr], packet_data, signature)
                    is_valid = True
                except Exception:
                    is_valid = False
                vt_ms = (time.perf_counter() - t0) * 1000

                if not is_valid:
                    with metrics_lock:
                        metrics["byzantine_detected"] += 1
                    continue

                with metrics_lock:
                    metrics["verify_times"].append(vt_ms)

                try:
                    seq = int(packet_data.decode().split("|", 1)[0])
                except Exception:
                    continue

                self._deliver(conn, addr, seq, packet_data)

            except Exception:
                break

        conn.close()


class BenchmarkClient:

    def __init__(self, name, port, packet_loss_rate=0.0, byzantine_rate=0.0,
                 forge_heartbeats=False):
        self.name              = name
        self.port              = port
        self.packet_loss_rate  = packet_loss_rate
        self.byzantine_rate    = byzantine_rate
        self.forge_heartbeats  = forge_heartbeats
        self.public_key, self.private_key = dsa_keypair()
        self.sock              = None
        self.pending           = {}
        self.data_seq          = 0
        self.hb_seq            = 0
        self.erasure_buffer    = None
        self.running           = False
        self.ack_events        = {}
        self.was_retransmitted = {}
        self.heartbeat_key     = None
        self.link_up           = True
        self._last_attempt     = {}
        self.unacked_hb        = {}
        self.unacked_hb_lock   = threading.Lock()
        self.last_recv_hb_ack  = time.time()

    def connect(self):
        while True:
            try:
                self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                self.sock.connect((HOST, self.port))

                server_pk = recv_framed(self.sock)

                ciphertext, shared_secret = kem_encrypt(server_pk)
                client_addr = self.sock.getsockname()
                with handshake_secrets_lock:
                    handshake_secrets[client_addr] = shared_secret

                send_framed(self.sock, ciphertext)

                status = recv_framed(self.sock)
                if status == b"OK":
                    self.heartbeat_key = derive_heartbeat_key(shared_secret)
                    send_framed(self.sock, self.public_key)

                    self.running = True
                    self.last_recv_hb_ack = time.time()
                    threading.Thread(target=self._recv_loop, daemon=True).start()
                    threading.Thread(target=self._retx_loop, daemon=True).start()
                    threading.Thread(target=self._hb_loop,   daemon=True).start()
                    break
                else:
                    self.sock.close()
            except Exception:
                try:
                    self.sock.close()
                except Exception:
                    pass
                time.sleep(0.1)

    def disconnect(self):
        self.running = False
        try:
            self.sock.close()
        except Exception:
            pass

    def _recv_loop(self):
        while self.running:
            try:
                data = recv_framed(self.sock).decode()
                if data.startswith("ACK|"):
                    print("[RECV ACK]")
                    parts = data.split("|")
                    seq = int(parts[1])
                    with self.unacked_hb_lock:
                        self.unacked_hb.pop(seq, None)
                    self.last_recv_hb_ack = time.time()
                    continue

                seq, sender, ptype, payload = data.split("|", 3)
                seq = int(seq)

                if ptype == "ACK" and payload == "DATA" and seq in self.pending:
                    pkt_str, orig_send_t, retry = self.pending[seq]
                    del self.pending[seq]
                    self.was_retransmitted.pop(seq, None)
                    if seq in self.ack_events:
                        self.ack_events[seq].set()
            except Exception:
                break

    def _retx_loop(self):
        while self.running:
            time.sleep(0.3)
            now = time.time()
            for seq in list(self.pending.keys()):
                if seq not in self.pending:
                    continue
                pkt_str, orig_send_t, retry = self.pending[seq]

                if retry >= MAX_RETRIES:
                    del self.pending[seq]
                    self.was_retransmitted.pop(seq, None)
                    if seq in self.ack_events:
                        self.ack_events[seq].set()
                    with metrics_lock:
                        metrics["permanently_lost"] += 1
                    continue

                last_attempt = self._last_attempt.get(seq, orig_send_t)
                timeout = BASE_TIMEOUT * (2 ** retry)
                if now - last_attempt > timeout:
                    if not self.link_up:
                        continue
                    with metrics_lock:
                        metrics["retransmissions"] += 1
                    sig      = sign(self.private_key, pkt_str.encode())
                    combined = pkt_str.encode() + b"::SIGN::" + sig
                    try:
                        send_framed(self.sock, combined)
                        self.was_retransmitted[seq] = True
                        self._last_attempt[seq] = time.time()
                    except Exception:
                        break
                    self.pending[seq] = (pkt_str, orig_send_t, retry + 1)

    def _hb_loop(self):
        while self.running:
            time.sleep(HEARTBEAT_INTERVAL + random.uniform(0, 0.5))
            if not self.link_up:
                continue

            # Check for lost heartbeats
            now = time.time()
            with self.unacked_hb_lock:
                for seq, t in list(self.unacked_hb.items()):
                    if now - t > 2.0:
                        print("[INFO] Heartbeat ACK lost (simulated)")
                        self.unacked_hb.pop(seq, None)

            self.hb_seq += 1
            timestamp = time.time()
            mac = hmac.new(self.heartbeat_key, f"{self.hb_seq}|HEARTBEAT|{timestamp}".encode(),
                            hashlib.sha256).digest()
            pkt = f"HB|{self.hb_seq}|HEARTBEAT|{timestamp}|{mac.hex()}"
            with self.unacked_hb_lock:
                self.unacked_hb[self.hb_seq] = timestamp
            try:
                send_framed(self.sock, pkt.encode())
                print(f"[SENT HB] SEQ={self.hb_seq}")
            except Exception:
                break

    def run_forgery_attacks(self):
        if self.hb_seq == 0:
            self.hb_seq = 1
            timestamp = time.time()
            mac = hmac.new(self.heartbeat_key, f"{self.hb_seq}|HEARTBEAT|{timestamp}".encode(), hashlib.sha256).digest()
            pkt = f"HB|{self.hb_seq}|HEARTBEAT|{timestamp}|{mac.hex()}"
            try:
                send_framed(self.sock, pkt.encode())
            except Exception:
                pass
            time.sleep(0.05)

        replay_seq = self.hb_seq
        timestamp = time.time()
        mac = hmac.new(self.heartbeat_key, f"{replay_seq}|HEARTBEAT|{timestamp}".encode(), hashlib.sha256).digest()
        replay_pkt = f"HB|{replay_seq}|HEARTBEAT|{timestamp}|{mac.hex()}|1"
        for _ in range(300):
            try:
                send_framed(self.sock, replay_pkt.encode())
                with metrics_lock:
                    metrics["forged_sent"] += 1
            except Exception:
                break
            time.sleep(0.001)

        wrong_key = b"wrong_key_for_testing_purposes_!"
        for _ in range(300):
            self.hb_seq += 1
            timestamp = time.time()
            mac = hmac.new(wrong_key, f"{self.hb_seq}|HEARTBEAT|{timestamp}".encode(), hashlib.sha256).digest()
            pkt = f"HB|{self.hb_seq}|HEARTBEAT|{timestamp}|{mac.hex()}|1"
            try:
                send_framed(self.sock, pkt.encode())
                with metrics_lock:
                    metrics["forged_sent"] += 1
            except Exception:
                break
            time.sleep(0.001)

        previous_session_key = hkdf_expand(hkdf_extract(b"pq-transport-salt", b"previous_session_shared_secret_value"), b"heartbeat-mac-key-v1", 32)
        for _ in range(300):
            self.hb_seq += 1
            timestamp = time.time()
            mac = hmac.new(previous_session_key, f"{self.hb_seq}|HEARTBEAT|{timestamp}".encode(), hashlib.sha256).digest()
            pkt = f"HB|{self.hb_seq}|HEARTBEAT|{timestamp}|{mac.hex()}|1"
            try:
                send_framed(self.sock, pkt.encode())
                with metrics_lock:
                    metrics["forged_sent"] += 1
            except Exception:
                break
            time.sleep(0.001)

    def send_message(self, msg):
        self.data_seq += 1
        seq     = self.data_seq
        pkt_str = f"{seq}|{self.name}|DATA|{msg}"
        sig = sign(self.private_key, pkt_str.encode())

        payload = pkt_str.encode()
        if random.random() < self.byzantine_rate:
            payload = (pkt_str + "_TAMPERED").encode()
            with metrics_lock:
                metrics["byzantine_injected"] += 1

        combined = payload + b"::SIGN::" + sig

        ev = threading.Event()
        self.ack_events[seq] = ev

        with metrics_lock:
            metrics["sent"] += 1

        if not self.link_up:
            with metrics_lock:
                metrics["lost"] += 1
                metrics["permanently_lost"] += 1
            ev.set()
            return ev

        self.pending[seq] = (pkt_str, time.time(), 0)
        self.was_retransmitted[seq] = False
        self._last_attempt[seq] = time.time()

        try:
            send_framed(self.sock, combined)
        except Exception:
            return None

        if self.erasure_buffer is None:
            self.erasure_buffer = (seq, pkt_str.encode())
        else:
            prev_seq, prev_bytes = self.erasure_buffer
            curr_bytes = pkt_str.encode()
            parity = xor_bytes(prev_bytes, curr_bytes)
            parity_pkt = f"{prev_seq}-{seq}|{self.name}|PARITY|".encode() + parity
            try:
                send_framed(self.sock, parity_pkt)
            except Exception:
                pass
            self.erasure_buffer = None

        return ev

    def wait_for_acks(self, timeout=90):
        deadline = time.time() + timeout
        while self.pending and time.time() < deadline:
            time.sleep(0.1)


_scenario_index = [0]


def run_scenario(name, packet_loss=0.0, byzantine_rate=0.0,
                  node_failure=False, partition=False, attack_heartbeat=False):

    reset_metrics()
    _scenario_index[0] += 1
    port = BASE_PORT + _scenario_index[0]

    print(f"\n{'-' * 60}")
    print(f"  SCENARIO: {name}")
    print(f"{'-' * 60}")

    srv = BenchmarkServer(port=port, packet_loss_rate=packet_loss)
    srv.start()
    port = srv.port
    time.sleep(0.3)

    scenario_start = time.time()

    try:
        if partition:
            clients = []
            for cname in ["ClientA", "ClientB"]:
                c = BenchmarkClient(cname, port=port, packet_loss_rate=packet_loss)
                c.connect()
                clients.append(c)
            time.sleep(0.5)

            for c in clients:
                for i in range(MESSAGES // 4):
                    c.send_message(f"msg{i}")
                    time.sleep(0.02)

            print("\n  [PARTITION] Severing link for ClientA & ClientB (full partition)")
            for c in clients:
                c.link_up = False

            for c in clients:
                for i in range(MESSAGES // 4, MESSAGES // 2):
                    c.send_message(f"msg{i}")
                    time.sleep(0.02)

            time.sleep(HEARTBEAT_INTERVAL * HEARTBEAT_MISS_LIMIT + 3)

            print("  [PARTITION] Restoring link")
            for c in clients:
                c.link_up = True
            time.sleep(1)

            for c in clients:
                c.wait_for_acks(timeout=60)
                c.disconnect()

        elif node_failure:
            c = BenchmarkClient("ClientA", port=port, packet_loss_rate=packet_loss)
            c.connect()
            time.sleep(0.3)
            for i in range(MESSAGES // 2):
                c.send_message(f"msg{i}")
                time.sleep(0.02)
            c.wait_for_acks(timeout=60)

            print("\n  [NODE FAILURE] Disconnecting single node")
            c.disconnect()
            time.sleep(2)

            print("  [NODE FAILURE] Reconnecting node")
            c2 = BenchmarkClient("ClientA", port=port, packet_loss_rate=packet_loss)
            c2.connect()
            time.sleep(0.3)
            for i in range(MESSAGES // 2, MESSAGES):
                c2.send_message(f"msg{i}")
                time.sleep(0.02)
            c2.wait_for_acks(timeout=60)
            c2.disconnect()

        else:
            c = BenchmarkClient("ClientA", port=port, packet_loss_rate=packet_loss,
                                 byzantine_rate=byzantine_rate, forge_heartbeats=attack_heartbeat)
            c.connect()
            time.sleep(0.3)
            for i in range(MESSAGES):
                c.send_message(f"msg{i}")
                time.sleep(0.02)
            c.wait_for_acks(timeout=60)
            if attack_heartbeat:
                c.run_forgery_attacks()
                time.sleep(2)
            c.disconnect()
    finally:
        scenario_duration = time.time() - scenario_start
        srv.stop()

    with metrics_lock:
        m = dict(metrics)

    sent        = m["sent"]
    received    = m["received"]
    reliability = (received / sent * 100) if sent > 0 else 0.0
    avg_verify   = statistics.mean(m["verify_times"]) if m["verify_times"] else 0.0
    avg_kem      = statistics.mean(m["kem_handshake_ms"]) if m["kem_handshake_ms"] else 0.0
    avg_kem_keygen  = statistics.mean(m["kem_keygen_ms"]) if m["kem_keygen_ms"] else 0.0
    avg_kem_send_pk = statistics.mean(m["kem_send_pk_ms"]) if m["kem_send_pk_ms"] else 0.0
    avg_kem_recv_ct = statistics.mean(m["kem_recv_ct_ms"]) if m["kem_recv_ct_ms"] else 0.0
    avg_kem_decap   = statistics.mean(m["kem_decap_ms"]) if m["kem_decap_ms"] else 0.0
    parity_pkts  = sent // 2
    overhead_pct = ((m["retransmissions"] + parity_pkts) / sent * 100) if sent > 0 else 0.0

    result = {
        "name": name, "sent": sent, "received": received, "lost": m["lost"],
        "perm_lost": m["permanently_lost"], "retx": m["retransmissions"],
        "erasure_rec": m["erasure_recoveries"], "byz_injected": m["byzantine_injected"],
        "byz_detected": m["byzantine_detected"],
        "byz_lost_pre_verify": m["byzantine_lost_pre_verify"],
        "reliability": reliability,
        "avg_verify": avg_verify, "avg_kem": avg_kem,
        "avg_kem_keygen": avg_kem_keygen,
        "avg_kem_send_pk": avg_kem_send_pk,
        "avg_kem_recv_ct": avg_kem_recv_ct,
        "avg_kem_decap": avg_kem_decap,
        "overhead_pct": overhead_pct, "duration": scenario_duration,
        "partition_events": m["partition_events"],
        "forged_sent": m["forged_sent"],
        "forged_rejected": m["forged_rejected"],
        "forged_lost": m["forged_lost"],
        "accepted_forgeries": m["accepted_forgeries"],
        "hb_forged": m["forged_sent"],
        "hb_rejected": m["forged_rejected"],
        "packet_loss": packet_loss,
    }

    print(f"\n  Sent               : {sent}")
    print(f"  Received           : {received}")
    print(f"  Lost (simulated)   : {m['lost']}")
    print(f"  Permanently Lost   : {m['permanently_lost']}  (after {MAX_RETRIES} retries)")
    print(f"  Retransmissions    : {m['retransmissions']}")
    print(f"  Erasure Recov.     : {m['erasure_recoveries']}")
    print(f"  Byzantine Inj.     : {m['byzantine_injected']}")
    print(f"  Byzantine Det.     : {m['byzantine_detected']}")
    print(f"  Byz Lost PreVerify : {m['byzantine_lost_pre_verify']}")
    print(f"  Partition Events   : {m['partition_events']}")
    print(f"  Forged HB Sent     : {m['forged_sent']}")
    print(f"  Forged HB Rejected : {m['forged_rejected']}")
    print(f"  Forged HB Lost     : {m['forged_lost']}")
    print(f"  Accepted Forgeries : {m['accepted_forgeries']}")
    print(f"  Reliability        : {reliability:.1f}%")
    print(f"  Avg Verify Time    : {avg_verify:.3f} ms")
    print(f"  Avg KEM Handshake  : {avg_kem:.3f} ms")
    print(f"  Overhead           : {overhead_pct:.1f}%")
    print(f"  Duration           : {scenario_duration:.1f}s")

    return result


def calculate_stats(values):
    if not values:
        return {"mean": 0.0, "median": 0.0, "stdev": 0.0, "min": 0.0, "max": 0.0, "p95": 0.0}
    mean = statistics.mean(values)
    median = statistics.median(values)
    stdev = statistics.stdev(values) if len(values) > 1 else 0.0
    minimum = min(values)
    maximum = max(values)
    
    sorted_vals = sorted(values)
    n = len(sorted_vals)
    if n == 1:
        p95 = sorted_vals[0]
    else:
        idx = 0.95 * (n - 1)
        low = int(idx)
        high = low + 1
        if high < n:
            p95 = sorted_vals[low] + (idx - low) * (sorted_vals[high] - sorted_vals[low])
        else:
            p95 = sorted_vals[low]
            
    return {
        "mean": mean,
        "median": median,
        "stdev": stdev,
        "min": minimum,
        "max": maximum,
        "p95": p95
    }


def run_scenario_averaged(name, trials=None, **kwargs):
    if trials is None:
        trials = REPEAT_RUNS
    print(f"\n{'#' * 60}\n  {name}: running {trials} trials\n{'#' * 60}")

    trial_results = []
    for t in range(1, trials + 1):
        r = run_scenario(f"{name} (trial {t}/{trials})", **kwargs)
        trial_results.append(r)

    def avg(key):
        return statistics.mean(r[key] for r in trial_results)

    def stdev_safe(key):
        vals = [r[key] for r in trial_results]
        return statistics.stdev(vals) if len(vals) > 1 else 0.0

    aggregated = {
        "name": name, "trials": trials,
        "sent": avg("sent"), "received": avg("received"), "lost": avg("lost"),
        "perm_lost": avg("perm_lost"), "retx": avg("retx"), "erasure_rec": avg("erasure_rec"),
        "byz_injected": avg("byz_injected"), "byz_detected": avg("byz_detected"),
        "byz_lost_pre_verify": avg("byz_lost_pre_verify"),
        "reliability": avg("reliability"), "reliability_stdev": stdev_safe("reliability"),
        "avg_verify": avg("avg_verify"),
        "avg_kem": avg("avg_kem"), "overhead_pct": avg("overhead_pct"),
        "duration": avg("duration"), "duration_stdev": stdev_safe("duration"),
        "partition_events": avg("partition_events"), 
        "forged_sent": avg("forged_sent"),
        "forged_rejected": avg("forged_rejected"),
        "forged_lost": avg("forged_lost"),
        "accepted_forgeries": avg("accepted_forgeries"),
        "hb_forged": avg("forged_sent"),
        "hb_rejected": avg("forged_rejected"),
        "packet_loss": kwargs.get("packet_loss", 0.0),
        "is_partition": kwargs.get("partition", False),
    }

    metrics_to_report = [
        ("Reliability (%)", "reliability", "{:.2f}%"),
        ("Duration (s)", "duration", "{:.2f}s"),
        ("Overhead (%)", "overhead_pct", "{:.2f}%"),
        ("KEM Handshake Latency (ms)", "avg_kem", "{:.3f}ms"),
        ("  - KEM KeyGen (ms)", "avg_kem_keygen", "{:.3f}ms"),
        ("  - KEM Send PK (ms)", "avg_kem_send_pk", "{:.3f}ms"),
        ("  - KEM Recv CT (ms)", "avg_kem_recv_ct", "{:.3f}ms"),
        ("  - KEM Decap (ms)", "avg_kem_decap", "{:.3f}ms"),
        ("Verify Latency (ms)", "avg_verify", "{:.3f}ms"),
        ("Retransmissions (count)", "retx", "{:.1f}"),
        ("Erasure Recoveries (count)", "erasure_rec", "{:.1f}"),
    ]
    if kwargs.get("attack_heartbeat", False):
        metrics_to_report.extend([
            ("Forged HB Sent (count)", "forged_sent", "{:.1f}"),
            ("Forged HB Rejected (count)", "forged_rejected", "{:.1f}"),
            ("Forged HB Lost (count)", "forged_lost", "{:.1f}"),
            ("Accepted Forgeries (count)", "accepted_forgeries", "{:.1f}"),
        ])

    print("\n" + "=" * 85)
    print(f"  STATISTICAL REPORT FOR SCENARIO: {name} ({trials} Trials)")
    print("=" * 85)
    print(f"{'Metric':<28} {'Mean':<10} {'Median':<10} {'StdDev':<10} {'Min':<10} {'Max':<10} {'95th%':<10}")
    print("-" * 85)
    for label, key, fmt in metrics_to_report:
        vals = [r[key] for r in trial_results]
        stats = calculate_stats(vals)
        print(f"{label:<28} "
              f"{fmt.format(stats['mean']):<10} "
              f"{fmt.format(stats['median']):<10} "
              f"{fmt.format(stats['stdev']):<10} "
              f"{fmt.format(stats['min']):<10} "
              f"{fmt.format(stats['max']):<10} "
              f"{fmt.format(stats['p95']):<10}")
    print("=" * 85 + "\n")

    print(f"\n  >>> {name}: AVERAGED over {trials} trials <<<")
    print(f"      Reliability : {aggregated['reliability']:.1f}%  (stdev {aggregated['reliability_stdev']:.1f})")
    print(f"      Duration    : {aggregated['duration']:.1f}s  (stdev {aggregated['duration_stdev']:.1f})")

    return aggregated


def print_table(results):
    print("\n\n" + "=" * 128)
    print("  FINAL COMPARISON TABLE -- FAULT-TOLERANT POST-QUANTUM TRANSPORT SYSTEM")
    print(f"  (each row averaged over {REPEAT_RUNS} trials)")
    print("=" * 128)
    header = (f"{'Scenario':<32}{'Sent':>5}{'Rcvd':>5}{'Lost':>5}{'PLst':>5}{'Retx':>5}"
              f"{'ErsR':>5}{'BInj':>5}{'BDet':>5}{'Part':>5}{'HBRej':>6}{'AccF':>6}"
              f"{'Rely':>7}{'VrfyMs':>8}{'Ovhd':>7}")
    print(header)
    print("-" * 128)
    for r in results:
        row = (f"{r['name']:<32}{r['sent']:>5.0f}{r['received']:>5.0f}{r['lost']:>5.0f}"
               f"{r['perm_lost']:>5.0f}{r['retx']:>5.0f}{r['erasure_rec']:>5.0f}"
               f"{r['byz_injected']:>5.0f}{r['byz_detected']:>5.0f}"
               f"{r['partition_events']:>5.0f}{r['hb_rejected']:>6.0f}{r['accepted_forgeries']:>6.0f}"
               f"{r['reliability']:>6.1f}%"
               f"{r['avg_verify']:>7.3f}ms{r['overhead_pct']:>6.1f}%")
        print(row)
    print("=" * 128)

    print("\n  Notes:")
    print("  - 'Lost' counts every dropped FRAME across all send + retransmit")
    print("    attempts, not unique original packets.")

    for r in results:
        if r["byz_injected"] > 0:
            print(f"\n  {r['name']}: ByzInj={r['byz_injected']:.0f}  "
                  f"ByzDet={r['byz_detected']:.0f}  "
                  f"ByzLostPreVerify={r['byz_lost_pre_verify']:.0f}  "
                  f"(Det + LostPreVerify should ~= Inj: undetected != lost-in-transit)")
            if r["packet_loss"] == 0.0:
                print(f"    Run B Confirmation: Since packet_loss is 0.0, every injected tampered packet is received and verified, so Injected ({r['byz_injected']:.0f}) == Detected ({r['byz_detected']:.0f}) holds exactly.")
        if r["forged_sent"] > 0:
            print(f"\n  {r['name']}: ForgedHBSent={r['forged_sent']:.0f}  "
                  f"ForgedHBRejected={r['forged_rejected']:.0f}  "
                  f"ForgedHBLost={r['forged_lost']:.0f}  "
                  f"AcceptedForgeries={r['accepted_forgeries']:.0f}")
            print(f"    (Equation check: ForgedSent ({r['forged_sent']:.0f}) = "
                  f"Rejected ({r['forged_rejected']:.0f}) + "
                  f"Lost ({r['forged_lost']:.0f}) + "
                  f"Accepted ({r['accepted_forgeries']:.0f}))")


if __name__ == "__main__":
    print("=" * 60)
    print("  BENCHMARK -- FAULT-TOLERANT POST-QUANTUM TRANSPORT")
    print(f"  Messages/scenario/trial : {MESSAGES}   Trials/scenario: {REPEAT_RUNS}")
    print(f"  KEM: ML-KEM-768   Sign: ML-DSA-44")
    print("=" * 60)

    results = []
    results.append(run_scenario_averaged("S1: 10% Packet Loss", packet_loss=0.1))
    results.append(run_scenario_averaged("S2: 30% Packet Loss", packet_loss=0.3))
    results.append(run_scenario_averaged("S3: 50% Packet Loss", packet_loss=0.5))
    results.append(run_scenario_averaged("S4: Node Failure & Reconnect", packet_loss=0.1, node_failure=True))
    results.append(run_scenario_averaged("S5: True Network Partition", packet_loss=0.0, partition=True))
    results.append(run_scenario_averaged("S6A: Byzantine Fault (30% Loss 10%)", packet_loss=0.1, byzantine_rate=0.3))
    results.append(run_scenario_averaged("S6B: Byzantine Fault (30% Loss 0%)", packet_loss=0.0, byzantine_rate=0.3))
    results.append(run_scenario_averaged("S7: Forged Heartbeat Attack", packet_loss=0.0, attack_heartbeat=True))

    print_table(results)
