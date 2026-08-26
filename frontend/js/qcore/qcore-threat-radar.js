/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-threat-radar.js
 * Description: Circular 3D Threat Radar canvas widget.
 */

window.QCoreThreatRadar = {
    canvas: null,
    ctx: null,
    sweepAngle: 0,

    init() {
        this.canvas = document.getElementById('radar-canvas');
        if (this.canvas) {
            this.ctx = this.canvas.getContext('2d');
        }
        window.QCoreState.subscribe((eventType) => {
            if (eventType === "metrics_updated") {
                this.updateStatusText();
            }
        });
    },

    updateStatusText() {
        const threat = window.QCoreState.threatLevel;
        const statusEl = document.getElementById('radar-status-text');
        const scoreEl = document.getElementById('radar-score-text');

        if (!statusEl) return;

        statusEl.innerText = threat;
        if (threat === "NORMAL") {
            statusEl.style.color = "#10b981";
        } else if (threat === "DEGRADED") {
            statusEl.style.color = "#f59e0b";
        } else if (threat === "ATTACK" || threat === "PARTITION") {
            statusEl.style.color = "#ef4444";
        } else if (threat === "RECOVERY") {
            statusEl.style.color = "#3b82f6";
        }

        if (scoreEl) {
            scoreEl.innerText = `THREAT LEVEL: ${threat === "NORMAL" ? "LOW" : (threat === "DEGRADED" ? "MED" : "CRITICAL")}`;
        }
    },

    update(deltaTime) {
        if (!this.ctx || window.QCoreState.settings.reducedMotion) return;

        const ctx = this.ctx;
        const w = this.canvas.width;
        const h = this.canvas.height;
        const cx = w / 2;
        const cy = h / 2;
        const radius = cx - 2;

        ctx.clearRect(0, 0, w, h);

        // Draw radar background circles
        ctx.strokeStyle = 'rgba(0, 242, 254, 0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.arc(cx, cy, radius * 0.6, 0, Math.PI * 2);
        ctx.arc(cx, cy, radius * 0.3, 0, Math.PI * 2);
        ctx.stroke();

        // Crosshairs
        ctx.beginPath();
        ctx.moveTo(cx, 2); ctx.lineTo(cx, h - 2);
        ctx.moveTo(2, cy); ctx.lineTo(w - 2, cy);
        ctx.stroke();

        // Rotating Sweep Line
        this.sweepAngle += deltaTime * 2.5;
        const sweepX = cx + Math.cos(this.sweepAngle) * radius;
        const sweepY = cy + Math.sin(this.sweepAngle) * radius;

        let sweepColor = '#00f2fe';
        if (window.QCoreState.threatLevel === 'ATTACK' || window.QCoreState.threatLevel === 'PARTITION') {
            sweepColor = '#ef4444';
        }

        ctx.strokeStyle = sweepColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(sweepX, sweepY);
        ctx.stroke();

        // Draw node blips on radar
        const nodes = window.QCoreState.metrics?.nodes || [];
        nodes.forEach((n, idx) => {
            const blipAngle = (idx / Math.max(nodes.length, 1)) * Math.PI * 2;
            const blipDist = radius * 0.7;
            const bx = cx + Math.cos(blipAngle) * blipDist;
            const by = cy + Math.sin(blipAngle) * blipDist;

            ctx.fillStyle = n.status === 'partitioned' ? '#ef4444' : (n.status === 'degraded' ? '#f59e0b' : '#10b981');
            ctx.beginPath();
            ctx.arc(bx, by, 3, 0, Math.PI * 2);
            ctx.fill();
        });
    }
};
