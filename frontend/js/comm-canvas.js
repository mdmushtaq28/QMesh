/* ═══════════════════════════════════════════════════════════
   QuMesh Communication Canvas — comm-canvas.js
   Animated Device A ↔ Channel ↔ Device B Topology
   ═══════════════════════════════════════════════════════════ */

class CommCanvas {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext('2d');
        this.packets = [];
        this.noiseMarkers = [];
        this.mode = 'idle';   // idle | transmitting | noisy | acked | retransmit
        this.animFrame = null;
        this.resize();
        window.addEventListener('resize', () => this.resize());
        this.render();
    }

    resize() {
        if (!this.canvas) return;
        this.canvas.width = this.canvas.parentElement.clientWidth;
        this.canvas.height = 180;
    }

    setMode(mode) { this.mode = mode; }

    /** Spawn a data packet traveling Device A → Device B */
    spawnDataPacket(color = '#00f2fe', label = '◆') {
        this.packets.push({
            type: 'data',
            x: this._devA().x + 20,
            y: this._mid().y,
            targetX: this._devB().x - 20,
            speed: 3.5,
            color,
            label,
            alpha: 1,
            trail: []
        });
    }

    /** Spawn an ACK packet traveling Device B → Device A */
    spawnAckPacket(label = 'ACK') {
        this.packets.push({
            type: 'ack',
            x: this._devB().x - 20,
            y: this._mid().y + 18,
            targetX: this._devA().x + 20,
            speed: 3,
            color: '#22c55e',
            label,
            alpha: 1,
            trail: []
        });
    }

    /** Spawn a noise-corrupted packet */
    spawnNoisyPacket() {
        const p = {
            type: 'noisy',
            x: this._devA().x + 20,
            y: this._mid().y,
            targetX: this._devB().x - 20,
            speed: 3,
            color: '#ef4444',
            label: '✕',
            alpha: 1,
            trail: [],
            corruptAt: 0.5  // fraction of journey at which corruption occurs
        };
        this.packets.push(p);
    }

    /** Drop a noise × marker mid-channel */
    spawnNoiseMarker() {
        const mx = (this._devA().x + this._devB().x) / 2;
        this.noiseMarkers.push({ x: mx, y: this._mid().y - 6, alpha: 1, life: 80 });
    }

    _devA() { return { x: 60, y: this.canvas ? this.canvas.height / 2 : 90 }; }
    _devB() { return { x: this.canvas ? this.canvas.width - 60 : 740, y: this.canvas ? this.canvas.height / 2 : 90 }; }
    _mid() { return { x: this.canvas ? this.canvas.width / 2 : 400, y: this.canvas ? this.canvas.height / 2 : 90 }; }

    render() {
        if (!this.canvas) return;
        const ctx = this.ctx;
        const W = this.canvas.width;
        const H = this.canvas.height;
        const A = this._devA();
        const B = this._devB();
        const mid = this._mid();

        ctx.clearRect(0, 0, W, H);

        // Grid
        ctx.strokeStyle = 'rgba(0,242,254,0.03)';
        ctx.lineWidth = 1;
        for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
        for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

        // Channel line
        const channelColor = this.mode === 'noisy' ? 'rgba(239,68,68,0.25)' :
                             this.mode === 'acked'  ? 'rgba(34,197,94,0.25)' :
                             'rgba(0,242,254,0.15)';
        ctx.beginPath();
        ctx.moveTo(A.x + 22, A.y);
        ctx.lineTo(B.x - 22, B.y);
        ctx.strokeStyle = channelColor;
        ctx.lineWidth = 2;
        ctx.stroke();

        // ACK channel line (slightly below)
        if (this.mode === 'acked' || this.mode === 'retransmit') {
            ctx.beginPath();
            ctx.moveTo(B.x - 22, B.y + 18);
            ctx.lineTo(A.x + 22, A.y + 18);
            ctx.strokeStyle = 'rgba(34,197,94,0.2)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // Device A
        this._drawDevice(ctx, A.x, A.y, 'DEVICE A', '#00f2fe', true);
        // Device B
        this._drawDevice(ctx, B.x, B.y, 'DEVICE B', '#7b61ff', false);

        // Channel label
        ctx.fillStyle = 'rgba(0,242,254,0.5)';
        ctx.font = '10px Share Tech Mono, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('NETWORK CHANNEL [SIMULATION]', mid.x, 18);

        // Data label
        ctx.fillStyle = 'rgba(0,242,254,0.5)';
        ctx.fillText('DATA →', mid.x, A.y - 14);

        // ACK label
        if (this.mode === 'acked' || this.mode === 'retransmit') {
            ctx.fillStyle = 'rgba(34,197,94,0.6)';
            ctx.fillText('← ACK', mid.x, B.y + 32);
        }

        // Update & draw noise markers
        for (let i = this.noiseMarkers.length - 1; i >= 0; i--) {
            const nm = this.noiseMarkers[i];
            nm.life--;
            nm.alpha = nm.life / 80;
            if (nm.life <= 0) { this.noiseMarkers.splice(i, 1); continue; }
            ctx.font = 'bold 16px monospace';
            ctx.fillStyle = `rgba(239,68,68,${nm.alpha})`;
            ctx.fillText('×', nm.x, nm.y);
        }

        // Update & draw packets
        for (let i = this.packets.length - 1; i >= 0; i--) {
            const p = this.packets[i];
            const dir = p.type === 'ack' ? -1 : 1;
            p.x += p.speed * dir;

            // Store trail
            p.trail.push({ x: p.x, y: p.y });
            if (p.trail.length > 12) p.trail.shift();

            // Check if noisy packet should corrupt
            if (p.type === 'noisy') {
                const progress = (p.x - (this._devA().x + 20)) / (this._devB().x - this._devA().x - 40);
                if (progress >= p.corruptAt && p.color !== '#ef4444') {
                    p.color = '#ef4444';
                    p.label = '✕';
                }
            }

            // Remove when arrived
            const arrived = p.type === 'ack' ? p.x <= p.targetX : p.x >= p.targetX;
            if (arrived) { this.packets.splice(i, 1); continue; }

            // Draw trail
            p.trail.forEach((t, idx) => {
                const ta = (idx / p.trail.length) * 0.3;
                ctx.beginPath();
                ctx.arc(t.x, t.y, 2, 0, Math.PI * 2);
                ctx.fillStyle = p.color.replace(')', `,${ta})`).replace('rgb', 'rgba');
                ctx.fill();
            });

            // Draw packet
            ctx.beginPath();
            ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
            ctx.fillStyle = p.color;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 10;
            ctx.fill();
            ctx.shadowBlur = 0;

            ctx.font = '10px monospace';
            ctx.fillStyle = p.color;
            ctx.textAlign = 'center';
            ctx.fillText(p.label, p.x, p.y - 10);
        }

        this.animFrame = requestAnimationFrame(() => this.render());
    }

    _drawDevice(ctx, x, y, label, color, isLeft) {
        // Outer glow
        ctx.beginPath();
        ctx.arc(x, y, 18, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10, 14, 26, 0.9)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Label
        ctx.font = 'bold 10px Share Tech Mono, monospace';
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.fillText(label, x, y + 34);

        // Online dot
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
    }

    destroy() {
        if (this.animFrame) cancelAnimationFrame(this.animFrame);
    }
}
