/* ═══════════════════════════════════════════════════════════
   QuMesh Attack Simulator Controller — attacks.js
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('attacks', 'ATTACK SIMULATOR', 'Controlled Fault Injection & Detection Telemetry');

    window.triggerAttack = async function (type) {
        try {
            const res = await QuMeshAPI.triggerAttack(type);
            showToast('Simulation Triggered', res.message || `${type} attack scheduled.`, 'warning');
            loadAttackLog();
        } catch (e) {
            showToast('Simulation Failed', e.message, 'danger');
        }
    };

    window.loadAttackLog = async function () {
        const stream = document.getElementById('attack-event-stream');
        if (!stream) return;

        try {
            const log = await QuMeshAPI.getAuditLog();

            if (log.length === 0) {
                stream.innerHTML = `
                    <div class="state-empty" style="padding:20px 0;">
                        <div class="state-title">No Events Recorded</div>
                        <div class="state-desc">Trigger an attack simulation above to populate event telemetry.</div>
                    </div>`;
                return;
            }

            let html = '';
            log.slice(-15).reverse().forEach(entry => {
                const rec = entry.record || {};
                const type = rec.event_type || 'UNKNOWN';

                let icon = 'ℹ️';
                let badgeClass = 'badge-info';

                if (type.includes('byzantine')) { icon = '⚡'; badgeClass = 'badge-danger'; }
                else if (type.includes('forged')) { icon = '🛡'; badgeClass = 'badge-warning'; }
                else if (type.includes('partition')) { icon = '✂'; badgeClass = 'badge-warning'; }
                else if (type.includes('connected')) { icon = '🔗'; badgeClass = 'badge-success'; }
                else if (type.includes('disconnected') || type.includes('timeout')) { icon = '🔌'; badgeClass = 'badge-neutral'; }

                const ts = rec.timestamp ? new Date(parseFloat(rec.timestamp) * 1000).toLocaleTimeString() : 'N/A';

                html += `
                    <div class="event-item">
                        <span class="event-icon">${icon}</span>
                        <span class="event-time">${ts}</span>
                        <span class="badge ${badgeClass}">${type}</span>
                        <span class="event-node">Node: ${rec.node_addr}</span>
                    </div>`;
            });
            stream.innerHTML = html;
        } catch (e) {
            console.warn('Attack log fetch error:', e.message);
        }
    };

    loadAttackLog();
    setInterval(loadAttackLog, 3000);
});
