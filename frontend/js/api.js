/* ═══════════════════════════════════════════════════════════
   QuMesh API Service Layer — api.js
   Centralized network API wrapper for QuMesh Backend
   Falls back to realistic demo data when backend is offline
   (e.g. Vercel static deployment)
   ═══════════════════════════════════════════════════════════ */

const API_BASE = window.location.origin.startsWith('http') 
    ? window.location.origin 
    : "http://127.0.0.1:8000";

/* ── Demo Data (used when backend is unreachable) ───────── */
const DEMO_METRICS = {
    sent: 1284,
    received: 1271,
    lost: 13,
    erasure_recoveries: 9,
    kem_handshake_ms: [0.424, 0.389, 0.451, 0.412, 0.397],
    verify_times: [0.031, 0.028, 0.034, 0.029, 0.032],
    byzantine_detected: 3,
    byzantine_injected: 3,
    forged_rejected: 5,
    forged_sent: 5,
    accepted_forgeries: 0,
    nodes: [
        { addr: '10.83.59.192:9999', name: 'Node-Alpha', status: 'online', last_seen: new Date().toISOString() },
        { addr: '10.83.59.193:9999', name: 'Node-Beta', status: 'online', last_seen: new Date().toISOString() }
    ]
};

const DEMO_DEVICES = {
    devices: [
        { id: 'demo-001', name: 'Node-Alpha', ip: '10.83.59.192', port: 9999, type: 'ESP32', role: 'Client', pq_algorithm: 'ML-KEM-768', signature_algorithm: 'ML-DSA-44', status: 'online', registered_at: '2026-08-10T14:00:00', handshake_status: 'COMPLETE' },
        { id: 'demo-002', name: 'Node-Beta', ip: '10.83.59.193', port: 9999, type: 'Raspberry Pi', role: 'Gateway', pq_algorithm: 'ML-KEM-768', signature_algorithm: 'ML-DSA-44', status: 'online', registered_at: '2026-08-10T14:02:30', handshake_status: 'COMPLETE' },
        { id: 'demo-003', name: 'Node-Gamma', ip: '10.83.59.194', port: 9999, type: 'ESP32', role: 'Client', pq_algorithm: 'ML-KEM-768', signature_algorithm: 'ML-DSA-44', status: 'offline', registered_at: '2026-08-10T14:05:00', handshake_status: 'PENDING' }
    ]
};

const DEMO_AUDIT = [
    { hash: 'a3f1c9e8d7b6a5e4c3d2b1a0f9e8d7c6b5a4e3d2', prev_hash: '0000000000000000000000000000000000000000', record: { seq: 1, event_type: 'KEM_HANDSHAKE', node_addr: '10.83.59.192:9999', timestamp: '2026-08-10T14:00:01' } },
    { hash: 'b4e2d0f9c8a7b6d5e4f3c2a1b0e9d8c7a6b5d4e3', prev_hash: 'a3f1c9e8d7b6a5e4c3d2b1a0f9e8d7c6b5a4e3d2', record: { seq: 2, event_type: 'MESSAGE_VERIFIED', node_addr: '10.83.59.192:9999', timestamp: '2026-08-10T14:00:03' } },
    { hash: 'c5f3e1a0d9b8c7e6f5a4d3b2c1f0e9d8b7c6a5f4', prev_hash: 'b4e2d0f9c8a7b6d5e4f3c2a1b0e9d8c7a6b5d4e3', record: { seq: 3, event_type: 'BYZANTINE_DETECTED', node_addr: '10.83.59.193:9999', timestamp: '2026-08-10T14:01:12' } },
    { hash: 'd6a4f2b1e0c9d8f7a6b5e4c3d2a1f0e9c8d7b6a5', prev_hash: 'c5f3e1a0d9b8c7e6f5a4d3b2c1f0e9d8b7c6a5f4', record: { seq: 4, event_type: 'FORGED_HB_REJECTED', node_addr: '10.83.59.194:9999', timestamp: '2026-08-10T14:02:45' } },
    { hash: 'e7b5a3c2f1d0e9a8b7c6f5d4e3b2a1c0d9e8f7b6', prev_hash: 'd6a4f2b1e0c9d8f7a6b5e4c3d2a1f0e9c8d7b6a5', record: { seq: 5, event_type: 'KEM_HANDSHAKE', node_addr: '10.83.59.193:9999', timestamp: '2026-08-10T14:03:00' } }
];

let _backendOnline = null; // null = unknown, true/false after first check

async function _tryFetch(url, options) {
    try {
        const res = await fetch(url, { ...options, signal: AbortSignal.timeout(3000) });
        if (!res.ok) throw new Error(`API ${res.status}`);
        _backendOnline = true;
        return await res.json();
    } catch (e) {
        _backendOnline = false;
        throw e;
    }
}

const QuMeshAPI = {
    BASE_URL: API_BASE,

    /** True if we know the backend is online */
    get isBackendOnline() { return _backendOnline === true; },

    /**
     * Fetch current live metrics and connected node states
     */
    async getMetrics() {
        try {
            return await _tryFetch(`${API_BASE}/metrics`);
        } catch (e) {
            // Return demo data with slight randomization for liveliness
            const m = JSON.parse(JSON.stringify(DEMO_METRICS));
            m.sent += Math.floor(Math.random() * 10);
            m.received += Math.floor(Math.random() * 10);
            return m;
        }
    },

    /**
     * Fetch audit log hash chain events
     */
    async getAuditLog() {
        try {
            return await _tryFetch(`${API_BASE}/audit_log`);
        } catch (e) {
            return JSON.parse(JSON.stringify(DEMO_AUDIT));
        }
    },

    /**
     * Fetch registered devices list with live status
     */
    async getDevices() {
        try {
            return await _tryFetch(`${API_BASE}/api/devices`);
        } catch (e) {
            return JSON.parse(JSON.stringify(DEMO_DEVICES));
        }
    },

    /**
     * Register a new device node in persistence
     */
    async addDevice(deviceData) {
        try {
            return await _tryFetch(`${API_BASE}/api/devices`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(deviceData)
            });
        } catch (e) {
            // Simulate success in demo mode
            const newDev = {
                id: `demo-${Date.now()}`,
                ...deviceData,
                status: 'offline',
                registered_at: new Date().toISOString(),
                handshake_status: 'PENDING'
            };
            DEMO_DEVICES.devices.push(newDev);
            return { status: 'ok', device: newDev };
        }
    },

    /**
     * Remove a registered device node
     */
    async removeDevice(deviceId) {
        try {
            return await _tryFetch(`${API_BASE}/api/devices?id=${encodeURIComponent(deviceId)}`, {
                method: 'DELETE'
            });
        } catch (e) {
            const idx = DEMO_DEVICES.devices.findIndex(d => d.id === deviceId);
            if (idx >= 0) DEMO_DEVICES.devices.splice(idx, 1);
            return { status: 'ok' };
        }
    },

    /**
     * Trigger simulated attack scenario
     * @param {'byzantine'|'forged_heartbeat'|'partition'} attackType 
     */
    async triggerAttack(attackType) {
        try {
            return await _tryFetch(`${API_BASE}/attack`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: attackType })
            });
        } catch (e) {
            // Simulate in demo mode
            const m = DEMO_METRICS;
            if (attackType === 'byzantine') { m.byzantine_injected++; m.byzantine_detected++; }
            if (attackType === 'forged_heartbeat') { m.forged_sent++; m.forged_rejected++; }
            return { status: 'ok', message: `[DEMO] ${attackType} attack simulated` };
        }
    }
};
