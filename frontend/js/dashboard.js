/* ═══════════════════════════════════════════════════════════
   QuMesh Dashboard Logic — dashboard.js
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('dashboard', 'DASHBOARD', 'Quantum-Safe Fault-Tolerant IoT Mesh Overview');

    let isPolling = false;

    async function pollDashboard() {
        if (isPolling) return;
        isPolling = true;

        try {
            const data = await QuMeshAPI.getMetrics();
            updateMetricsUI(data);
        } catch (e) {
            console.warn('Dashboard polling warning:', e.message);
        }

        try {
            const devicesData = await QuMeshAPI.getDevices();
            updateNodesSummary(devicesData.devices || []);
        } catch (e) {}

        try {
            const auditData = await QuMeshAPI.getAuditLog();
            updateAuditSummary(auditData || []);
        } catch (e) {}

        isPolling = false;
    }

    function updateMetricsUI(data) {
        const sent = data.sent || 0;
        const received = data.received || 0;
        const lost = data.lost || 0;
        const erasure = data.erasure_recoveries || 0;

        const relTotal = received + lost;
        const rel = relTotal > 0 ? (received / relTotal * 100) : 100.0;

        const kemAvg = data.kem_handshake_ms?.length > 0
            ? (data.kem_handshake_ms.reduce((a, b) => a + b, 0) / data.kem_handshake_ms.length)
            : 0;

        const verifyAvg = data.verify_times?.length > 0
            ? (data.verify_times.reduce((a, b) => a + b, 0) / data.verify_times.length)
            : 0;

        document.getElementById('val-reliability').innerText = `${rel.toFixed(1)}%`;
        document.getElementById('val-sent').innerText = sent;
        document.getElementById('val-received').innerText = received;
        document.getElementById('val-lost').innerText = lost;
        document.getElementById('val-erasure').innerText = erasure;
        document.getElementById('val-kem-latency').innerText = `${kemAvg.toFixed(3)} ms`;

        document.getElementById('val-byzantine-detected').innerText = `${data.byzantine_detected || 0} / ${data.byzantine_injected || 0}`;
        document.getElementById('val-forged-heartbeats').innerText = `${data.forged_rejected || 0} / ${data.forged_sent || 0} / ${data.accepted_forgeries || 0}`;
        document.getElementById('val-verify-latency').innerText = `${verifyAvg.toFixed(3)} ms`;
    }

    function updateNodesSummary(devices) {
        const container = document.getElementById('dash-nodes-summary');
        if (!container) return;

        if (devices.length === 0) {
            container.innerHTML = `
                <div class="state-empty" style="grid-column: 1/-1;">
                    <div class="state-icon">◈</div>
                    <div class="state-title">No Devices Registered</div>
                    <div class="state-desc">Add nodes in the Node Swarm panel to begin monitoring.</div>
                </div>`;
            return;
        }

        let html = '';
        devices.slice(0, 4).forEach(dev => {
            const status = dev.status || 'offline';
            html += `
                <div class="node-card ${status}">
                    <div class="node-card-header">
                        <div class="node-name"><span class="badge badge-${status === 'online' ? 'success' : (status === 'connecting' ? 'warning' : 'neutral')}">${status}</span> ${dev.name}</div>
                        <span class="text-muted" style="font-size:11px;">${dev.type}</span>
                    </div>
                    <div class="node-info-grid">
                        <div class="node-info-item">
                            <span class="node-info-label">IP</span>
                            <span class="node-info-value">${dev.ip}</span>
                        </div>
                        <div class="node-info-item">
                            <span class="node-info-label">Handshake</span>
                            <span class="node-info-value">${dev.handshake_status || 'N/A'}</span>
                        </div>
                    </div>
                </div>`;
        });
        container.innerHTML = html;
    }

    function updateAuditSummary(log) {
        const container = document.getElementById('dash-audit-rows');
        if (!container) return;

        if (log.length === 0) {
            container.innerHTML = '<tr><td colspan="4" class="text-secondary" style="text-align:center;">No audit events.</td></tr>';
            return;
        }

        let html = '';
        log.slice(-5).reverse().forEach(entry => {
            const rec = entry.record || {};
            const hash = entry.hash ? entry.hash.substring(0, 10) + '...' : 'N/A';
            html += `
                <tr>
                    <td>#${rec.seq}</td>
                    <td><span class="badge badge-info">${rec.event_type}</span></td>
                    <td>${rec.node_addr}</td>
                    <td><code style="font-size:11px;">${hash}</code></td>
                </tr>`;
        });
        container.innerHTML = html;
    }

    window.triggerDashAttack = async function (type) {
        try {
            const res = await QuMeshAPI.triggerAttack(type);
            showToast('Attack Triggered', res.message || 'Simulation event injected.', 'warning');
            pollDashboard();
        } catch (e) {
            showToast('Attack Failed', e.message, 'danger');
        }
    };

    pollDashboard();
    setInterval(pollDashboard, 2000);
});
