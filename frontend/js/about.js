/* ═══════════════════════════════════════════════════════════
   QuMesh "What is QuMesh?" Engine — about.js
   Floating Hero Canvas, Live Channel Flow Animation,
   Interactive Message Simulator, and Scroll Animations
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('about', 'WHAT IS QUMESH?', 'Fault-Tolerant Communication for Lightweight IoT Networks');

    initHeroCanvas();
    initHeroFlowCanvas();
    initInteractiveSimulator();
    initScrollObserver();

    /* ─────────────────────────────────────────────────────────
       1. HERO FLOATING NETWORK CANVAS
       ───────────────────────────────────────────────────────── */
    function initHeroCanvas() {
        const canvas = document.getElementById('hero-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        let width = canvas.width = canvas.parentElement.clientWidth;
        let height = canvas.height = canvas.parentElement.clientHeight || 480;

        window.addEventListener('resize', () => {
            if (!canvas.parentElement) return;
            width = canvas.width = canvas.parentElement.clientWidth;
            height = canvas.height = canvas.parentElement.clientHeight || 480;
        });

        // 22 Floating Mesh Nodes
        const nodes = Array.from({ length: 22 }, () => ({
            x: Math.random() * width,
            y: Math.random() * height,
            vx: (Math.random() - 0.5) * 0.7,
            vy: (Math.random() - 0.5) * 0.7,
            radius: Math.random() * 2 + 2,
            pulse: Math.random() * Math.PI * 2
        }));

        const packets = [];
        let animationFrameId;

        function render() {
            ctx.clearRect(0, 0, width, height);

            // Subtle Grid
            ctx.strokeStyle = 'rgba(0, 242, 254, 0.025)';
            ctx.lineWidth = 1;
            for (let x = 0; x < width; x += 40) {
                ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
            }
            for (let y = 0; y < height; y += 40) {
                ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
            }

            // Update & Draw Nodes
            nodes.forEach((node, i) => {
                node.x += node.vx;
                node.y += node.vy;

                if (node.x < 0 || node.x > width) node.vx *= -1;
                if (node.y < 0 || node.y > height) node.vy *= -1;

                node.pulse += 0.03;
                const glow = Math.sin(node.pulse) * 1.5 + node.radius;

                ctx.beginPath();
                ctx.arc(node.x, node.y, Math.max(1, glow), 0, Math.PI * 2);
                ctx.fillStyle = '#00f2fe';
                ctx.shadowColor = '#00f2fe';
                ctx.shadowBlur = 8;
                ctx.fill();
                ctx.shadowBlur = 0;

                // Links between close nodes
                for (let j = i + 1; j < nodes.length; j++) {
                    const other = nodes[j];
                    const dx = node.x - other.x;
                    const dy = node.y - other.y;
                    const dist = Math.sqrt(dx * dx + dy * dy);

                    if (dist < 130) {
                        const alpha = (1 - dist / 130) * 0.3;
                        ctx.beginPath();
                        ctx.moveTo(node.x, node.y);
                        ctx.lineTo(other.x, other.y);
                        ctx.strokeStyle = `rgba(0, 242, 254, ${alpha})`;
                        ctx.lineWidth = 1;
                        ctx.stroke();

                        if (Math.random() < 0.003 && packets.length < 10) {
                            packets.push({ from: node, to: other, progress: 0, speed: 0.015 });
                        }
                    }
                }
            });

            // Update & Draw Packets
            for (let i = packets.length - 1; i >= 0; i--) {
                const p = packets[i];
                p.progress += p.speed;

                if (p.progress >= 1) {
                    packets.splice(i, 1);
                    continue;
                }

                const px = p.from.x + (p.to.x - p.from.x) * p.progress;
                const py = p.from.y + (p.to.y - p.from.y) * p.progress;

                ctx.beginPath();
                ctx.arc(px, py, 3, 0, Math.PI * 2);
                ctx.fillStyle = '#7b61ff';
                ctx.shadowColor = '#7b61ff';
                ctx.shadowBlur = 8;
                ctx.fill();
                ctx.shadowBlur = 0;
            }

            animationFrameId = requestAnimationFrame(render);
        }

        render();
    }

    /* ─────────────────────────────────────────────────────────
       2. LIVE HERO FLOW CANVAS (Device A -> Channel -> Device B)
       ───────────────────────────────────────────────────────── */
    function initHeroFlowCanvas() {
        const canvas = document.getElementById('hero-flow-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        let width = canvas.width = canvas.parentElement.clientWidth;
        let height = canvas.height = 180;

        window.addEventListener('resize', () => {
            if (!canvas.parentElement) return;
            width = canvas.width = canvas.parentElement.clientWidth;
        });

        let frame = 0;

        function renderFlow() {
            frame++;
            ctx.clearRect(0, 0, width, height);

            const devA = { x: 70, y: height / 2 };
            const devB = { x: width - 70, y: height / 2 };
            const mid = { x: width / 2, y: height / 2 };

            // Channel Line
            ctx.beginPath();
            ctx.moveTo(devA.x + 20, devA.y);
            ctx.lineTo(devB.x - 20, devB.y);
            ctx.strokeStyle = 'rgba(0, 242, 254, 0.2)';
            ctx.lineWidth = 2;
            ctx.stroke();

            // ACK Return Line
            ctx.beginPath();
            ctx.moveTo(devB.x - 20, devB.y + 16);
            ctx.lineTo(devA.x + 20, devA.y + 16);
            ctx.strokeStyle = 'rgba(34, 197, 94, 0.2)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.stroke();
            ctx.setLineDash([]);

            // Device A Node
            drawDevice(ctx, devA.x, devA.y, 'DEVICE A (SENDER)', '#00f2fe');

            // QuMesh Channel Box
            ctx.fillStyle = 'rgba(15, 22, 41, 0.92)';
            ctx.strokeStyle = 'rgba(0, 242, 254, 0.4)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.roundRect(mid.x - 95, mid.y - 42, 190, 84, 8);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#00f2fe';
            ctx.font = 'bold 11px Share Tech Mono, monospace';
            ctx.textAlign = 'center';
            ctx.fillText('QUMESH CHANNEL', mid.x, mid.y - 24);

            ctx.fillStyle = '#64748b';
            ctx.font = '9px Share Tech Mono, monospace';
            ctx.fillText('SEQ • ACK • BUFFER • RETRY', mid.x, mid.y + 32);

            // Device B Node
            drawDevice(ctx, devB.x, devB.y, 'DEVICE B (RECEIVER)', '#7b61ff');

            // Animated Packet Flow Cycle (160 frames total loop)
            const cycle = frame % 200;

            if (cycle < 60) {
                // Packet 1: Normal Travel Device A -> Device B
                const p = cycle / 60;
                const px = (devA.x + 20) + ((devB.x - 20) - (devA.x + 20)) * p;
                drawPacket(ctx, px, devA.y, '#00f2fe', 'SEQ 001');

                // Return ACK
                if (cycle > 40) {
                    const ackP = (cycle - 40) / 20;
                    const ackX = (devB.x - 20) - ((devB.x - 20) - (devA.x + 20)) * ackP;
                    drawPacket(ctx, ackX, devA.y + 16, '#22c55e', 'ACK 001');
                }
            } else if (cycle < 130) {
                // Packet 2: Lost Mid-air -> ACK Timeout -> Retransmit
                const p = (cycle - 60) / 70;
                if (p < 0.4) {
                    // Moving towards mid
                    const px = (devA.x + 20) + (mid.x - (devA.x + 20)) * (p / 0.4);
                    drawPacket(ctx, px, devA.y, '#f59e0b', 'SEQ 002');
                } else if (p < 0.65) {
                    // Lost / Noise X marker
                    ctx.font = 'bold 16px monospace';
                    ctx.fillStyle = '#ef4444';
                    ctx.textAlign = 'center';
                    ctx.fillText('× PACKET LOST', mid.x, devA.y - 12);
                } else {
                    // Retransmission
                    const retP = (p - 0.65) / 0.35;
                    const px = (devA.x + 20) + ((devB.x - 20) - (devA.x + 20)) * retP;
                    drawPacket(ctx, px, devA.y, '#22c55e', '↺ RETRY 002');
                }
            } else {
                // Return ACK 002
                const p = (cycle - 130) / 70;
                const ackX = (devB.x - 20) - ((devB.x - 20) - (devA.x + 20)) * p;
                drawPacket(ctx, ackX, devA.y + 16, '#22c55e', 'ACK 002');
            }

            requestAnimationFrame(renderFlow);
        }

        function drawDevice(ctx, x, y, label, color) {
            ctx.beginPath();
            ctx.arc(x, y, 16, 0, Math.PI * 2);
            ctx.fillStyle = '#0f1629';
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.shadowColor = color;
            ctx.shadowBlur = 10;
            ctx.fill();
            ctx.stroke();
            ctx.shadowBlur = 0;

            ctx.font = '10px Share Tech Mono, monospace';
            ctx.fillStyle = color;
            ctx.textAlign = 'center';
            ctx.fillText(label, x, y + 32);
        }

        function drawPacket(ctx, x, y, color, label) {
            ctx.beginPath();
            ctx.arc(x, y, 5, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.shadowColor = color;
            ctx.shadowBlur = 8;
            ctx.fill();
            ctx.shadowBlur = 0;

            ctx.font = '9px monospace';
            ctx.fillStyle = color;
            ctx.textAlign = 'center';
            ctx.fillText(label, x, y - 10);
        }

        renderFlow();
    }

    /* ─────────────────────────────────────────────────────────
       3. INTERACTIVE TRANSMISSION STORY SIMULATOR
       ───────────────────────────────────────────────────────── */
    function initInteractiveSimulator() {
        const btnRun = document.getElementById('btn-run-sim');
        const inputMsg = document.getElementById('sim-input-msg');
        const term = document.getElementById('sim-terminal');
        if (!btnRun || !term) return;

        let isRunning = false;

        btnRun.addEventListener('click', async () => {
            if (isRunning) return;
            const msg = inputMsg ? inputMsg.value.trim() || 'Hello Device B' : 'Hello Device B';

            isRunning = true;
            btnRun.disabled = true;
            btnRun.innerText = 'TRANSMITTING...';
            term.innerHTML = '';

            const log = (str, type = 'info') => {
                const colors = {
                    info: 'var(--accent-cyan)',
                    success: 'var(--color-success)',
                    warning: 'var(--color-warning)',
                    danger: 'var(--color-danger)'
                };
                const div = document.createElement('div');
                div.style.color = colors[type] || 'var(--text-secondary)';
                div.innerText = `[${new Date().toLocaleTimeString()}] ${str}`;
                term.appendChild(div);
                term.scrollTop = term.scrollHeight;
            };

            log(`Initiating transmission of payload: "${msg}"`, 'info');
            await delay(400);

            log(`01. START CHANNEL: Session QM-${Math.floor(Math.random()*90000+10000)} active (Device A → Device B)`, 'info');
            await delay(500);

            log(`04. MESSAGE BUFFERED: "${msg}" stored in RAM (32 bytes)`, 'info');
            await delay(500);

            log(`05. ASSIGNED SEQUENCE NUMBER: SEQ 001`, 'info');
            await delay(500);

            log(`06. TRANSMITTING SEQ 001 over noisy wireless medium...`, 'info');
            await delay(700);

            log(`⚠ SIMULATED RF NOISE: SEQ 001 packet corrupted mid-flight!`, 'danger');
            await delay(600);

            log(`07. ACK TIMEOUT: Device B did not send ACK 001 within 500ms limit`, 'warning');
            await delay(600);

            log(`10. RETRANSMITTING SEQ 001 (Attempt #1 from Buffer)...`, 'warning');
            await delay(800);

            log(`07. ACK RECEIVED: Device B confirmed ACK 001 ✓`, 'success');
            await delay(500);

            log(`11. REASSEMBLY: Device B payload reconstructed: "${msg}"`, 'info');
            await delay(500);

            log(`12. INTEGRITY VERIFICATION: Device A Hash == Device B Hash (100% Match) ✓`, 'success');
            await delay(400);

            log(`13. DELIVERED: Payload delivered to Device B successfully!`, 'success');

            btnRun.disabled = false;
            btnRun.innerText = 'SEND THROUGH QUMESH ▶';
            isRunning = false;
        });

        function delay(ms) { return new Promise(r => setTimeout(r, ms)); }
    }

    /* ─────────────────────────────────────────────────────────
       4. SCROLL OBSERVER (Viewport Animations)
       ───────────────────────────────────────────────────────── */
    function initScrollObserver() {
        const animatedElements = document.querySelectorAll('.animate-on-scroll');
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('visible');
                }
            });
        }, { threshold: 0.15 });

        animatedElements.forEach(el => observer.observe(el));
    }
});
