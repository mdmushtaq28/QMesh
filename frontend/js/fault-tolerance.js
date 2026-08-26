/* ═══════════════════════════════════════════════════════════
   QuMesh Fault Tolerance Controller — fault-tolerance.js
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('fault-tolerance', 'FAULT TOLERANCE', 'XOR Erasure Coding & Network Partition Telemetry');

    async function loadFaultTelemetry() {
        try {
            const data = await QuMeshAPI.getMetrics();
            const lost = data.lost || 0;
            const erasure = data.erasure_recoveries || 0;
            const received = data.received || 0;

            const recRate = lost > 0 ? Math.min(100.0, (erasure / lost * 100)) : 100.0;
            const totalRel = received + lost;
            const netRel = totalRel > 0 ? (received / totalRel * 100) : 100.0;

            const nodes = data.nodes || [];
            const failedNodes = nodes.filter(n => n.status === 'partitioned').length;

            document.getElementById('ft-lost-cnt').innerText = lost;
            document.getElementById('ft-erasure-cnt').innerText = erasure;
            document.getElementById('ft-rec-rate').innerText = `${recRate.toFixed(1)}%`;
            document.getElementById('ft-failed-nodes').innerText = failedNodes;
            document.getElementById('ft-net-rel').innerText = `${netRel.toFixed(1)}%`;
        } catch (e) {
            console.warn('Fault telemetry fetch error:', e.message);
        }
    }

    loadFaultTelemetry();
    setInterval(loadFaultTelemetry, 3000);
});

