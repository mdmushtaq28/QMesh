/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-api.js
 * Description: Centralized API communication layer for Server.py endpoints.
 */

window.QCoreAPI = {
    baseUrl: window.location.origin,
    pollIntervalMs: 1500,
    pollTimer: null,
    isPolling: false,

    init() {
        this.startPolling();
    },

    startPolling() {
        if (this.isPolling) return;
        this.isPolling = true;
        this.poll();
        this.pollTimer = setInterval(() => this.poll(), this.pollIntervalMs);
    },

    stopPolling() {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }
        this.isPolling = false;
    },

    async poll() {
        try {
            await Promise.all([
                this.fetchMetrics(),
                this.fetchAuditLog(),
                this.fetchDevices()
            ]);
        } catch (e) {
            console.warn("[QCoreAPI] Polling warning:", e.message || e);
            window.QCoreState.setOffline();
        }
    },

    async fetchMetrics() {
        try {
            const res = await fetch(`${this.baseUrl}/metrics`, { cache: 'no-store' });
            if (!res.ok) throw new Error(`Metrics HTTP ${res.status}`);
            const data = await res.json();
            window.QCoreState.updateMetrics(data);
            return data;
        } catch (e) {
            window.QCoreState.setOffline();
            throw e;
        }
    },

    async fetchAuditLog() {
        try {
            const res = await fetch(`${this.baseUrl}/audit_log`, { cache: 'no-store' });
            if (!res.ok) throw new Error(`AuditLog HTTP ${res.status}`);
            const data = await res.json();
            window.QCoreState.updateAuditLog(data);
            return data;
        } catch (e) {
            // Keep existing state if offline
            throw e;
        }
    },

    async fetchDevices() {
        try {
            const res = await fetch(`${this.baseUrl}/api/devices`, { cache: 'no-store' });
            if (!res.ok) throw new Error(`Devices HTTP ${res.status}`);
            const data = await res.json();
            window.QCoreState.updateDevices(data?.devices || []);
            return data?.devices || [];
        } catch (e) {
            throw e;
        }
    },

    async triggerAttack(type) {
        if (!["byzantine", "forged_heartbeat", "partition"].includes(type)) {
            console.error("[QCoreAPI] Invalid attack type:", type);
            return { status: "error", message: "Invalid attack type" };
        }

        try {
            const res = await fetch(`${this.baseUrl}/attack`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type })
            });

            const data = await res.json();
            if (!res.ok) {
                throw new Error(data?.error || `Attack HTTP ${res.status}`);
            }

            // Immediately poll to refresh state
            setTimeout(() => this.poll(), 200);

            return data;
        } catch (e) {
            console.error(`[QCoreAPI] Trigger attack '${type}' failed:`, e);
            throw e;
        }
    }
};
