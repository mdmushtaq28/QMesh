/* ═══════════════════════════════════════════════════════════
   QuMesh Cryptographic Audit Controller — audit.js
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('audit', 'CRYPTOGRAPHIC AUDIT', 'SHA-256 Hash Chain Integrity & Immutable Security Logs');

    let fullAuditLog = [];

    async function loadAuditLog() {
        try {
            fullAuditLog = await QuMeshAPI.getAuditLog();
            renderAuditTable(fullAuditLog);
        } catch (e) {
            console.warn('Audit log fetch error:', e.message);
            const banner = document.getElementById('chain-status-banner');
            if (banner) {
                banner.className = 'badge badge-warning';
                banner.innerText = 'Verification endpoint unavailable';
            }
        }
    }

    function renderAuditTable(entries) {
        const body = document.getElementById('audit-table-body');
        if (!body) return;

        if (entries.length === 0) {
            body.innerHTML = `
                <tr>
                    <td colspan="7" class="text-secondary" style="text-align:center; padding:30px;">
                        Audit log is currently empty.
                    </td>
                </tr>`;
            return;
        }

        let html = '';
        // Calculate previous hash for each entry based on position in fullAuditLog
        const entriesWithPrev = entries.map((entry, idx) => {
            const originalIndex = fullAuditLog.indexOf(entry);
            const prevHash = (originalIndex > 0 && fullAuditLog[originalIndex - 1]) 
                ? fullAuditLog[originalIndex - 1].hash 
                : "0";
            return { entry, prevHash };
        });

        entriesWithPrev.slice().reverse().forEach(({ entry, prevHash }) => {
            const rec = entry.record || {};
            const ts = rec.timestamp ? new Date(parseFloat(rec.timestamp) * 1000).toLocaleString() : 'N/A';
            const hash = entry.hash ? (entry.hash.substring(0, 12) + '...') : 'N/A';
            const prev = prevHash !== "0" ? (prevHash.substring(0, 12) + '...') : '0 (GENESIS)';

            html += `
                <tr>
                    <td>#${rec.seq}</td>
                    <td style="font-size:11px;">${ts}</td>
                    <td><span class="badge badge-info">${rec.event_type}</span></td>
                    <td><code style="font-size:11px;">${rec.node_addr}</code></td>
                    <td><code style="font-size:11px; color:var(--accent-cyan);" title="${entry.hash}">${hash}</code></td>
                    <td><code style="font-size:11px; color:var(--text-secondary);" title="${prevHash}">${prev}</code></td>
                    <td><span class="badge badge-success">✓ CHAINED</span></td>
                </tr>`;
        });
        body.innerHTML = html;
    }

    window.filterAuditTable = function () {
        const q = document.getElementById('audit-search').value.toLowerCase().trim();
        if (!q) {
            renderAuditTable(fullAuditLog);
            return;
        }
        const filtered = fullAuditLog.filter(e => {
            const rec = e.record || {};
            return (rec.event_type || '').toLowerCase().includes(q) ||
                   (rec.node_addr || '').toLowerCase().includes(q) ||
                   (e.hash || '').toLowerCase().includes(q);
        });
        renderAuditTable(filtered);
    };

    /**
     * Compute SHA-256 in browser using Web Crypto API
     */
    async function sha256Hex(str) {
        const encoder = new TextEncoder();
        const data = encoder.encode(str);
        const hashBuf = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuf));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    window.verifyChainIntegrity = async function () {
        const banner = document.getElementById('chain-status-banner');
        if (!banner) return;

        if (fullAuditLog.length === 0) {
            banner.className = 'badge badge-neutral';
            banner.innerText = 'Status: Audit log is empty.';
            return;
        }

        banner.innerText = 'Verifying SHA-256 hash chain...';

        let isValid = true;
        let prevHash = '0';

        for (let i = 0; i < fullAuditLog.length; i++) {
            const entry = fullAuditLog[i];
            const rec = entry.record;

            // Reconstruct canonical JSON matching backend format
            const recordJson = JSON.stringify({
                event_type: rec.event_type,
                node_addr: rec.node_addr,
                seq: rec.seq,
                timestamp: rec.timestamp
            });

            const dataToHash = prevHash + recordJson;
            const computedHash = await sha256Hex(dataToHash);

            if (computedHash !== entry.hash) {
                isValid = false;
                break;
            }
            prevHash = entry.hash;
        }

        if (isValid) {
            banner.className = 'badge badge-success';
            banner.innerText = `✓ CHAIN INTEGRITY VALID — Verified ${fullAuditLog.length} chained events without tamper.`;
            showToast('Audit Verified', 'All audit log hashes match canonical SHA-256 chain.', 'success');
        } else {
            banner.className = 'badge badge-danger';
            banner.innerText = '✕ CHAIN INTEGRITY FAILED — Hash chain discrepancy detected!';
            showToast('Tamper Alert', 'Audit log hash validation failed!', 'danger');
        }
    };

    window.loadAuditLog = loadAuditLog;

    loadAuditLog();
    setInterval(loadAuditLog, 5000);
});

