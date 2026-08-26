/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-audit-ledger.js
 * Description: 3D Cryptographic Audit Ledger visualizer displaying SHA-256 hash-chained event blocks.
 */

window.QCoreAuditLedger = {
    init() {
        this.bindEvents();
        window.QCoreState.subscribe((eventType, data) => {
            if (eventType === "audit_log_appended") {
                this.renderLedger(data.fullLog);
            }
        });
    },

    bindEvents() {
        document.getElementById('btn-open-ledger')?.addEventListener('click', () => {
            document.getElementById('modal-ledger')?.classList.add('active');
        });
        document.getElementById('modal-ledger-close')?.addEventListener('click', () => {
            document.getElementById('modal-ledger')?.classList.remove('active');
        });
    },

    renderLedger(auditLog) {
        const container = document.getElementById('ledger-block-list');
        if (!container || !Array.isArray(auditLog)) return;

        // Render latest 20 blocks in reverse order
        const recent = auditLog.slice(-20).reverse();
        container.innerHTML = recent.map(item => {
            const rec = item.record || {};
            const hash = item.hash || "0x00";
            const prevHash = rec.prev_hash || (hash.substring(0, 16) + "...");
            const isCritical = rec.event_type?.includes("byzantine") || rec.event_type?.includes("partition");

            return `
                <div class="ledger-item ${isCritical ? 'critical' : ''}">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span style="color:var(--cyan); font-weight:bold;">BLOCK #${rec.seq} — ${rec.event_type?.toUpperCase()}</span>
                        <span style="color:var(--text-muted); font-size:10px;">${rec.timestamp}</span>
                    </div>
                    <div style="color:var(--text-main); margin-top:4px;">NODE: ${rec.node_addr}</div>
                    <div class="hash">PREV HASH: ${prevHash}</div>
                    <div class="hash" style="color:var(--cyan);">CURR HASH: ${hash}</div>
                </div>
            `;
        }).join('');
    }
};
