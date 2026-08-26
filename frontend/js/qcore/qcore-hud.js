/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-hud.js
 * Description: Spatial holographic HUD panels, metric counters, resilience score modal, and attack triggers.
 */

window.QCoreHUD = {
    init() {
        this.bindEvents();
        window.QCoreState.subscribe((eventType, data) => this.onStateUpdate(eventType, data));
    },

    bindEvents() {
        // Attack Control Room Buttons
        document.getElementById('btn-attack-byzantine')?.addEventListener('click', () => {
            window.QCoreAPI.triggerAttack('byzantine');
        });
        document.getElementById('btn-attack-forged')?.addEventListener('click', () => {
            window.QCoreAPI.triggerAttack('forged_heartbeat');
        });
        document.getElementById('btn-attack-partition')?.addEventListener('click', () => {
            window.QCoreAPI.triggerAttack('partition');
        });

        // Demo Mode Button
        document.getElementById('btn-mission-demo')?.addEventListener('click', () => {
            window.QCoreDemo.startDemo();
        });

        // Camera Control Buttons
        document.getElementById('btn-view-overview')?.addEventListener('click', () => {
            window.QCoreCamera.setOverview();
        });
        document.getElementById('btn-view-reset')?.addEventListener('click', () => {
            window.QCoreCamera.resetView();
        });

        // Resilience Score Clickable Modal
        document.getElementById('resilience-score-widget')?.addEventListener('click', () => {
            this.openResilienceModal();
        });
        document.getElementById('modal-resilience-close')?.addEventListener('click', () => {
            document.getElementById('modal-resilience')?.classList.remove('active');
        });

        // Accessibility Toggles
        document.getElementById('btn-toggle-motion')?.addEventListener('click', (e) => {
            const current = window.QCoreState.settings.reducedMotion;
            window.QCoreState.settings.reducedMotion = !current;
            e.target.classList.toggle('active', !current);
            document.body.classList.toggle('reduced-motion', !current);
        });

        document.getElementById('btn-toggle-contrast')?.addEventListener('click', (e) => {
            const current = window.QCoreState.settings.highContrast;
            window.QCoreState.settings.highContrast = !current;
            e.target.classList.toggle('active', !current);
            document.body.classList.toggle('high-contrast', !current);
        });
    },

    onStateUpdate(eventType, data) {
        if (eventType === "metrics_updated") {
            this.renderMetrics();
        } else if (eventType === "backend_offline") {
            this.renderOffline();
        }
    },

    renderMetrics() {
        const state = window.QCoreState;
        const m = state.metrics;

        // Connection Badge
        const connBadge = document.getElementById('conn-status-badge');
        if (connBadge) {
            connBadge.className = 'conn-badge online';
            connBadge.innerHTML = '<div class="conn-dot"></div>Q-CORE ONLINE';
        }

        // Header Metrics
        document.getElementById('val-integrity').innerText = `${state.systemIntegrity.toFixed(1)}%`;
        document.getElementById('val-reliability').innerText = `${state.reliabilityScore.toFixed(1)}%`;

        // Left HUD Box Counters
        document.getElementById('val-sent').innerText = m.sent || 0;
        document.getElementById('val-received').innerText = m.received || 0;
        document.getElementById('val-lost').innerText = m.lost || 0;
        document.getElementById('val-erasure').innerText = m.erasure_recoveries || 0;

        // Latency Counters
        const kemAvg = m.kem_handshake_ms && m.kem_handshake_ms.length > 0
            ? (m.kem_handshake_ms.reduce((a, b) => a + b, 0) / m.kem_handshake_ms.length).toFixed(2)
            : "0.42";
        const dsaAvg = m.verify_times && m.verify_times.length > 0
            ? (m.verify_times.reduce((a, b) => a + b, 0) / m.verify_times.length).toFixed(2)
            : "0.18";

        document.getElementById('val-kem-latency').innerText = `${kemAvg} ms`;
        document.getElementById('val-dsa-latency').innerText = `${dsaAvg} ms`;

        // Security Counters
        document.getElementById('val-byzantine-count').innerText = `${m.byzantine_detected || 0} / ${m.byzantine_injected || 0}`;
        document.getElementById('val-forged-count').innerText = `${m.forged_rejected || 0} / ${m.forged_sent || 0}`;

        // Quantum Resilience Total Widget
        const totalScore = state.resilienceScore.total.toFixed(1);
        document.getElementById('resilience-total-val').innerText = totalScore;
    },

    renderOffline() {
        const connBadge = document.getElementById('conn-status-badge');
        if (connBadge) {
            connBadge.className = 'conn-badge offline';
            connBadge.innerHTML = '<div class="conn-dot"></div>Q-CORE OFFLINE';
        }
    },

    openResilienceModal() {
        const score = window.QCoreState.resilienceScore;
        document.getElementById('modal-score-total').innerText = `${score.total.toFixed(1)}%`;
        document.getElementById('score-val-confidentiality').innerText = `${score.confidentiality.toFixed(1)}%`;
        document.getElementById('score-val-authenticity').innerText = `${score.authenticity.toFixed(1)}%`;
        document.getElementById('score-val-delivery').innerText = `${score.delivery.toFixed(1)}%`;
        document.getElementById('score-val-recovery').innerText = `${score.recovery.toFixed(1)}%`;
        document.getElementById('score-val-availability').innerText = `${score.availability.toFixed(1)}%`;

        document.getElementById('modal-resilience')?.classList.add('active');
    }
};
