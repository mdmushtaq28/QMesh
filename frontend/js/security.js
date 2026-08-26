/* ═══════════════════════════════════════════════════════════
   QuMesh Security & Cryptography Controller — security.js
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('security', 'SECURITY & CRYPTOGRAPHY', 'Post-Quantum Protocols & Cryptographic Telemetry');

    async function loadSecurityTelemetry() {
        try {
            const data = await QuMeshAPI.getMetrics();

            const kemTimes = data.kem_handshake_ms || [];
            const verifyTimes = data.verify_times || [];

            const kemCount = kemTimes.length;
            const kemAvg = kemCount > 0 ? (kemTimes.reduce((a, b) => a + b, 0) / kemCount) : 0;
            const verifyAvg = verifyTimes.length > 0 ? (verifyTimes.reduce((a, b) => a + b, 0) / verifyTimes.length) : 0;

            document.getElementById('sec-val-kem-count').innerText = kemCount;
            document.getElementById('sec-val-kem-avg').innerText = `${kemAvg.toFixed(3)} ms`;
            document.getElementById('sec-val-verify-avg').innerText = `${verifyAvg.toFixed(3)} ms`;
            document.getElementById('sec-val-byz').innerText = data.byzantine_detected || 0;
            document.getElementById('sec-val-forged').innerText = data.forged_rejected || 0;

            // Stages
            const stageKeygen = data.kem_keygen_ms?.length > 0 ? (data.kem_keygen_ms.reduce((a, b) => a + b, 0) / data.kem_keygen_ms.length) : 0;
            const stageSendPk = data.kem_send_pk_ms?.length > 0 ? (data.kem_send_pk_ms.reduce((a, b) => a + b, 0) / data.kem_send_pk_ms.length) : 0;
            const stageRecvCt = data.kem_recv_ct_ms?.length > 0 ? (data.kem_recv_ct_ms.reduce((a, b) => a + b, 0) / data.kem_recv_ct_ms.length) : 0;
            const stageDecap = data.kem_decap_ms?.length > 0 ? (data.kem_decap_ms.reduce((a, b) => a + b, 0) / data.kem_decap_ms.length) : 0;

            document.getElementById('stage-keygen').innerText = `${stageKeygen.toFixed(3)} ms`;
            document.getElementById('stage-send-pk').innerText = `${stageSendPk.toFixed(3)} ms`;
            document.getElementById('stage-recv-ct').innerText = `${stageRecvCt.toFixed(3)} ms`;
            document.getElementById('stage-decap').innerText = `${stageDecap.toFixed(3)} ms`;

        } catch (e) {
            console.warn('Failed to load security telemetry:', e.message);
        }
    }

    loadSecurityTelemetry();
    setInterval(loadSecurityTelemetry, 3000);
});
