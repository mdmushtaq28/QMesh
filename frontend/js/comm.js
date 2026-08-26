/* ═══════════════════════════════════════════════════════════
   QuMesh Communication Lab Engine — comm.js
   Full transmission state machine, noise simulation,
   QuMesh reliability mechanisms, and UI controller
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('comm', 'COMMUNICATION LAB', 'End-to-End Transmission Technology Comparison');

    // ── Canvas ──────────────────────────────────────────────
    const commCanvas = new CommCanvas('comm-canvas');

    // ══════════════════════════════════════════════════════════
    // APPLICATION STATE (Single Source of Truth)
    // ══════════════════════════════════════════════════════════
    const State = {
        step: 1,                    // 1–6 current wizard step
        channel: null,              // {id, device_a, device_b, status, created_at}
        originalMessage: '',        // immutable Device A message — NEVER OVERWRITTEN
        technology: null,           // 'present' | 'qumesh'
        noiseLevel: 0,              // 0–100
        transmitting: false,
        result: null,               // {receivedMessage, integrity, stats}

        // QuMesh packet tracking
        packets: [],                // [{seq, payload, status, retransmissions, acked}]
        nextSeq: 1,
        lastAck: 0,
        retransmissions: 0,

        // Event log (immutable append only)
        events: [],

        // Live heartbeat interval handle
        hbInterval: null,
        hbTick: 0,
    };

    // ══════════════════════════════════════════════════════════
    // EVENT LOG
    // ══════════════════════════════════════════════════════════
    function logEvent(msg, type = 'info') {
        const now = new Date();
        const ts = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
        State.events.push({ ts, msg, type });
        renderEventLog();
    }

    function renderEventLog() {
        const el = document.getElementById('comm-event-log');
        if (!el) return;
        const last20 = State.events.slice(-20);
        el.innerHTML = last20.map(e => {
            const cls = `event-log-msg-${e.type}`;
            return `<div class="event-log-entry">
                <span class="event-log-time">[${e.ts}]</span>
                <span class="${cls}">${e.msg}</span>
            </div>`;
        }).join('');
        el.scrollTop = el.scrollHeight;
    }

    // ══════════════════════════════════════════════════════════
    // STEP WIZARD CONTROLLER
    // ══════════════════════════════════════════════════════════
    function setStep(n) {
        State.step = n;
        // Update step indicators
        document.querySelectorAll('.comm-step').forEach((el, idx) => {
            el.classList.remove('active', 'done');
            if (idx + 1 === n) el.classList.add('active');
            else if (idx + 1 < n) el.classList.add('done');
        });
        // Show/hide step panels
        for (let i = 1; i <= 6; i++) {
            const panel = document.getElementById(`step-panel-${i}`);
            if (panel) panel.style.display = (i === n) ? 'block' : 'none';
        }
        updateGlobalControls();
    }

    function updateGlobalControls() {
        // SEND button only active after Apply (step 5 done)
        const sendBtn = document.getElementById('btn-send');
        if (sendBtn) {
            sendBtn.disabled = State.step < 5 || State.transmitting;
            sendBtn.style.opacity = (State.step >= 5 && !State.transmitting) ? '1' : '0.4';
        }
        // APPLY button active after step 3
        const applyBtn = document.getElementById('btn-apply');
        if (applyBtn) {
            applyBtn.disabled = State.step < 3 || !State.technology || !State.originalMessage;
        }
    }

    // ══════════════════════════════════════════════════════════
    // STEP 1 — CHANNEL
    // ══════════════════════════════════════════════════════════
    document.getElementById('btn-start-channel')?.addEventListener('click', async () => {
        logEvent('Requesting channel session from backend...', 'info');
        try {
            const res = await fetch(`${QuMeshAPI.BASE_URL}/api/channel/start`, { method: 'POST' });
            const data = await res.json();
            State.channel = data.channel;
        } catch (e) {
            // Fallback: generate client-side channel ID if backend unavailable
            const hex = () => Math.floor(Math.random() * 0xFFFFFF).toString(16).toUpperCase().padStart(6, '0');
            State.channel = {
                id: `QM-${hex().slice(0, 6)}`,
                device_a: 'DEVICE-A',
                device_b: 'DEVICE-B',
                status: 'ACTIVE',
                created_at: new Date().toISOString()
            };
            logEvent('Backend offline — using local channel ID', 'warning');
        }

        logEvent(`Channel ${State.channel.id} created`, 'success');
        logEvent('DEVICE-A connected as SENDER', 'success');
        logEvent('DEVICE-B connected as RECEIVER', 'success');
        renderChannelStatus();
        startHeartbeat();
        setStep(2);
        showToast('Channel Active', `${State.channel.id} established`, 'success');
    });

    function renderChannelStatus() {
        const el = document.getElementById('channel-status-bar');
        if (!el || !State.channel) return;
        el.innerHTML = `
            <span class="badge badge-success" style="font-size:11px;">CHANNEL ACTIVE</span>
            <span style="font-size:12px; color:var(--text-secondary); margin-left:12px;">
                ${State.channel.id} &nbsp;|&nbsp; DEVICE-A → DEVICE-B
            </span>`;
    }

    // ══════════════════════════════════════════════════════════
    // STEP 2 — MESSAGE INPUT
    // ══════════════════════════════════════════════════════════
    document.getElementById('msg-input')?.addEventListener('input', (e) => {
        const val = e.target.value;
        const charEl = document.getElementById('msg-char-count');
        if (charEl) charEl.innerText = `${val.length} characters · ${new Blob([val]).size} bytes`;

        // Advance to step 3 once there's content
        if (val.trim().length > 0 && State.step === 2) {
            const btn = document.getElementById('btn-set-message');
            if (btn) btn.disabled = false;
        }
    });

    document.getElementById('btn-set-message')?.addEventListener('click', () => {
        const val = document.getElementById('msg-input')?.value?.trim();
        if (!val) { showToast('Message Required', 'Enter a message first', 'warning'); return; }
        State.originalMessage = val;   // ← IMMUTABLE FROM HERE
        logEvent(`Message buffered: "${val.substring(0, 40)}${val.length > 40 ? '...' : ''}"`, 'info');
        setStep(3);
    });

    // ══════════════════════════════════════════════════════════
    // STEP 3 — TECHNOLOGY SELECTION
    // ══════════════════════════════════════════════════════════
    document.getElementById('tech-present')?.addEventListener('click', () => selectTech('present'));
    document.getElementById('tech-qumesh')?.addEventListener('click', () => selectTech('qumesh'));

    function selectTech(tech) {
        State.technology = tech;
        document.getElementById('tech-present')?.classList.toggle('selected-present', tech === 'present');
        document.getElementById('tech-qumesh')?.classList.toggle('selected-qumesh', tech === 'qumesh');
        document.getElementById('tech-present')?.classList.remove('selected-qumesh');
        document.getElementById('tech-qumesh')?.classList.remove('selected-present');
        logEvent(`${tech === 'present' ? 'PRESENT TECHNOLOGY' : 'QUMESH TECHNOLOGY'} selected`, 'info');
        setStep(4);
        updateGlobalControls();
    }

    // ══════════════════════════════════════════════════════════
    // STEP 4 — NOISE CONFIGURATION
    // ══════════════════════════════════════════════════════════
    document.getElementById('noise-slider')?.addEventListener('input', (e) => {
        State.noiseLevel = parseInt(e.target.value);
        updateNoiseDisplay();
    });

    function updateNoiseDisplay() {
        const pct = State.noiseLevel;
        const badge = document.getElementById('noise-value-badge');
        if (badge) badge.innerText = `${pct}%`;
        const slider = document.getElementById('noise-slider');
        if (slider) slider.style.setProperty('--noise-pct', `${pct}%`);

        // Highlight active preset
        document.querySelectorAll('.noise-preset').forEach(btn => {
            const v = parseInt(btn.dataset.value);
            btn.classList.toggle('active', v === pct);
        });
    }

    document.querySelectorAll('.noise-preset').forEach(btn => {
        btn.addEventListener('click', () => {
            State.noiseLevel = parseInt(btn.dataset.value);
            const slider = document.getElementById('noise-slider');
            if (slider) slider.value = State.noiseLevel;
            updateNoiseDisplay();
        });
    });

    // ══════════════════════════════════════════════════════════
    // STEP 5 — APPLY (TRANSMISSION PREVIEW)
    // ══════════════════════════════════════════════════════════
    document.getElementById('btn-apply')?.addEventListener('click', () => {
        if (!State.originalMessage) { showToast('Error', 'No message set', 'danger'); return; }
        if (!State.technology) { showToast('Error', 'Select a technology first', 'danger'); return; }

        renderTransmissionPreview();
        logEvent(`Transmission prepared — Technology: ${State.technology.toUpperCase()}, Noise: ${State.noiseLevel}%`, 'info');
        setStep(5);
    });

    function renderTransmissionPreview() {
        const el = document.getElementById('tx-preview-box');
        if (!el) return;
        const noiseColor = State.noiseLevel > 60 ? 'var(--color-danger)' :
                           State.noiseLevel > 30 ? 'var(--color-warning)' : 'var(--color-success)';
        el.innerHTML = `
            <div class="tx-preview-item">
                <div class="tx-preview-label">Source</div>
                <div class="tx-preview-value">DEVICE-A</div>
            </div>
            <div class="tx-preview-item">
                <div class="tx-preview-label">Destination</div>
                <div class="tx-preview-value">DEVICE-B</div>
            </div>
            <div class="tx-preview-item">
                <div class="tx-preview-label">Payload</div>
                <div class="tx-preview-value" style="font-size:11px;">"${State.originalMessage.substring(0, 30)}${State.originalMessage.length > 30 ? '...' : ''}"</div>
            </div>
            <div class="tx-preview-item">
                <div class="tx-preview-label">Technology</div>
                <div class="tx-preview-value" style="color:${State.technology === 'qumesh' ? 'var(--accent-cyan)' : 'var(--color-danger)'};">
                    ${State.technology === 'qumesh' ? 'QUMESH' : 'PRESENT TECH'}
                </div>
            </div>
            <div class="tx-preview-item">
                <div class="tx-preview-label">Network Noise</div>
                <div class="tx-preview-value" style="color:${noiseColor};">${State.noiseLevel}%</div>
            </div>
            <div class="tx-preview-item">
                <div class="tx-preview-label">Status</div>
                <div class="tx-preview-value" style="color:var(--color-success);">READY TO TRANSMIT</div>
            </div>`;
    }

    // ══════════════════════════════════════════════════════════
    // STEP 6 — SEND
    // ══════════════════════════════════════════════════════════
    document.getElementById('btn-send')?.addEventListener('click', () => {
        if (State.transmitting) return;
        State.transmitting = true;
        updateGlobalControls();
        setStep(6);

        // Reset monitors
        resetMonitors();
        commCanvas.setMode('transmitting');

        if (State.technology === 'present') {
            runPresentTechTransmission();
        } else {
            runQuMeshTransmission();
        }
    });

    // ══════════════════════════════════════════════════════════
    // NOISE SIMULATOR
    // ══════════════════════════════════════════════════════════
    function applyNoise(str, noisePct) {
        if (noisePct === 0) return str;

        const chars = str.split('');
        const numCorrupt = Math.max(1, Math.floor((noisePct / 100) * chars.length));
        const noiseChars = 'x1!?#@%0_~XZ*$';

        const indices = [];
        while (indices.length < numCorrupt) {
            const idx = Math.floor(Math.random() * chars.length);
            if (!indices.includes(idx)) indices.push(idx);
        }

        indices.forEach(idx => {
            if (Math.random() < 0.3) {
                // Drop the character entirely
                chars[idx] = '';
            } else {
                chars[idx] = noiseChars[Math.floor(Math.random() * noiseChars.length)];
            }
        });

        return chars.join('');
    }

    function packetLostByNoise(noisePct) {
        return Math.random() < (noisePct / 100) * 0.6;
    }

    // ══════════════════════════════════════════════════════════
    // PRESENT TECHNOLOGY TRANSMISSION
    // ══════════════════════════════════════════════════════════
    async function runPresentTechTransmission() {
        logEvent('PRESENT TECHNOLOGY selected — no reliability guarantees', 'warning');
        commCanvas.setMode(State.noiseLevel > 0 ? 'noisy' : 'transmitting');

        await delay(400);
        logEvent('Transmitting raw payload...', 'info');
        commCanvas.spawnDataPacket(State.noiseLevel > 0 ? '#f59e0b' : '#00f2fe', '◆');

        if (State.noiseLevel > 0) {
            await delay(500);
            commCanvas.spawnNoiseMarker();
            logEvent(`NETWORK NOISE ${State.noiseLevel}% — payload degraded`, 'danger');
        }

        await delay(1200);

        let receivedMessage;
        let integrity;

        if (State.noiseLevel === 0) {
            receivedMessage = State.originalMessage;
            integrity = true;
            logEvent('Payload delivered without corruption', 'success');
        } else {
            receivedMessage = applyNoise(State.originalMessage, State.noiseLevel);
            integrity = receivedMessage === State.originalMessage;
            if (!integrity) {
                logEvent(`DEVICE-B received CORRUPTED data: "${receivedMessage.substring(0, 30)}"`, 'danger');
                logEvent('INTEGRITY CHECK FAILED — no recovery mechanism', 'danger');
                commCanvas.setMode('noisy');
            }
        }

        State.result = {
            receivedMessage,
            integrity,
            stats: { retransmissions: 0, acksReceived: 0, packetsLost: !integrity ? 1 : 0 }
        };

        // Log transmission to backend audit chain
        try {
            await fetch(`${QuMeshAPI.BASE_URL}/api/transmission/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    channel_id: State.channel?.id || 'local',
                    technology: 'present',
                    noise_level: State.noiseLevel,
                    integrity
                })
            });
        } catch (e) { /* backend offline */ }

        State.transmitting = false;
        renderResult();
        renderComparisonTable();
        updateGlobalControls();
    }

    // ══════════════════════════════════════════════════════════
    // QUMESH TECHNOLOGY TRANSMISSION
    // ══════════════════════════════════════════════════════════
    async function runQuMeshTransmission() {
        logEvent('QUMESH TECHNOLOGY activated — initialising reliability stack', 'info');
        commCanvas.setMode('transmitting');

        // Packetize the message
        const words = State.originalMessage.split(' ');
        const chunkSize = Math.max(1, Math.ceil(words.length / 4));
        const chunks = [];
        for (let i = 0; i < words.length; i += chunkSize) {
            chunks.push(words.slice(i, i + chunkSize).join(' '));
        }
        if (chunks.length === 0) chunks.push(State.originalMessage);

        // Build packet list
        State.packets = chunks.map((chunk, idx) => ({
            seq: idx + 1,
            payload: chunk,
            status: 'pending',
            retransmissions: 0,
            acked: false
        }));
        State.nextSeq = State.packets.length + 1;
        State.lastAck = 0;
        State.retransmissions = 0;

        logEvent(`Message packetized into ${chunks.length} segments`, 'info');
        renderBuffer();
        updateSeqDisplay();
        await delay(400);

        // Process each packet
        for (let i = 0; i < State.packets.length; i++) {
            const pkt = State.packets[i];

            // Mark as transmitting
            pkt.status = 'transmitting';
            renderBuffer();
            logEvent(`SEQ ${String(pkt.seq).padStart(3,'0')} — transmitting: "${pkt.payload}"`, 'info');
            commCanvas.spawnDataPacket('#00f2fe', `◆${pkt.seq}`);
            await delay(700);

            // Noise / packet loss check
            const lost = packetLostByNoise(State.noiseLevel);

            if (lost) {
                commCanvas.spawnNoiseMarker();
                pkt.status = 'retrying';
                renderBuffer();
                logEvent(`SEQ ${String(pkt.seq).padStart(3,'0')} — PACKET LOST — ACK timeout, retransmitting...`, 'danger');
                commCanvas.setMode('noisy');
                await delay(900);

                // Retransmit
                pkt.retransmissions++;
                State.retransmissions++;
                updateRetransmitDisplay(pkt);
                commCanvas.spawnDataPacket('#f59e0b', `↺${pkt.seq}`);
                logEvent(`SEQ ${String(pkt.seq).padStart(3,'0')} — RETRANSMISSION #${pkt.retransmissions}`, 'warning');
                await delay(700);
                commCanvas.setMode('acked');
            }

            // ACK received
            pkt.status = 'acked';
            pkt.acked = true;
            State.lastAck = pkt.seq;
            commCanvas.spawnAckPacket(`ACK${pkt.seq}`);
            logEvent(`SEQ ${String(pkt.seq).padStart(3,'0')} — ACK received from DEVICE-B`, 'success');
            renderAcks();
            renderBuffer();
            updateSeqDisplay();
            await delay(500);
        }

        // Reassemble message at Device B from acknowledged packets
        await delay(300);
        logEvent('DEVICE-B reassembling message from acknowledged packets...', 'info');
        await delay(400);
        const receivedMessage = State.packets.map(p => p.payload).join(' ');

        // Mark all packets delivered
        State.packets.forEach(p => { p.status = 'delivered'; });
        renderBuffer();

        const integrity = receivedMessage === State.originalMessage;
        State.result = {
            receivedMessage,
            integrity,
            stats: {
                retransmissions: State.retransmissions,
                acksReceived: State.packets.length,
                packetsLost: State.retransmissions
            }
        };

        logEvent(`DEVICE-B received: "${receivedMessage.substring(0, 40)}"`, 'success');
        logEvent('MESSAGE INTEGRITY VERIFIED ✓', 'success');
        logEvent('DELIVERY SUCCESSFUL ✓', 'success');

        commCanvas.setMode('acked');

        // Log to backend
        try {
            await fetch(`${QuMeshAPI.BASE_URL}/api/transmission/send`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    channel_id: State.channel?.id || 'local',
                    technology: 'qumesh',
                    noise_level: State.noiseLevel,
                    integrity: true
                })
            });
        } catch (e) { /* backend offline */ }

        State.transmitting = false;
        renderResult();
        renderComparisonTable();
        updateGlobalControls();

        showToast('QuMesh Delivery', 'Message delivered with full integrity', 'success');
    }

    // ══════════════════════════════════════════════════════════
    // MONITOR PANEL RENDERERS
    // ══════════════════════════════════════════════════════════
    function resetMonitors() {
        const ackEl = document.getElementById('ack-list');
        if (ackEl) ackEl.innerHTML = '<div class="text-muted" style="font-size:11px;">Awaiting packets...</div>';
        const retEl = document.getElementById('retransmit-display');
        if (retEl) retEl.innerHTML = '<div style="font-size:11px; color:var(--text-muted);">None</div>';
        updateSeqDisplay();
        renderBuffer();
    }

    function renderAcks() {
        const el = document.getElementById('ack-list');
        if (!el) return;
        const ackedPkts = State.packets.filter(p => p.acked);
        el.innerHTML = ackedPkts.map(p =>
            `<div class="ack-row">
                <span style="color:var(--color-success);">✓</span>
                <span>SEQ ${String(p.seq).padStart(3,'0')}</span>
                <span class="badge badge-success" style="margin-left:auto;">ACK</span>
            </div>`
        ).join('');
    }

    function updateSeqDisplay() {
        const nextEl = document.getElementById('seq-next');
        const lastEl = document.getElementById('seq-last-ack');
        if (nextEl) nextEl.innerText = `SEQ ${String(State.nextSeq).padStart(3,'0')}`;
        if (lastEl) lastEl.innerText = State.lastAck > 0 ? `SEQ ${String(State.lastAck).padStart(3,'0')}` : '—';
    }

    function updateRetransmitDisplay(pkt) {
        const el = document.getElementById('retransmit-display');
        if (!el) return;
        el.innerHTML = `
            <div class="seq-item">
                <span>SEQ ${String(pkt.seq).padStart(3,'0')}</span>
                <span class="badge badge-warning">RETRANSMITTING</span>
            </div>
            <div style="font-size:10px; color:var(--text-muted); margin-top:4px;">
                Attempt #${pkt.retransmissions} · Reason: ACK TIMEOUT
            </div>`;
        const countEl = document.getElementById('retransmit-count');
        if (countEl) countEl.innerText = State.retransmissions;
    }

    function renderBuffer() {
        const pending   = State.packets.filter(p => p.status === 'pending' || p.status === 'transmitting').length;
        const acked     = State.packets.filter(p => p.status === 'acked').length;
        const retrying  = State.packets.filter(p => p.status === 'retrying').length;
        const delivered = State.packets.filter(p => p.status === 'delivered').length;

        const els = {
            'buf-pending': pending,
            'buf-acked': acked,
            'buf-retrying': retrying,
            'buf-delivered': delivered,
            'buf-total': State.packets.length
        };
        Object.entries(els).forEach(([id, val]) => {
            const el = document.getElementById(id);
            if (el) el.innerText = val;
        });

        const listEl = document.getElementById('buf-packet-list');
        if (!listEl) return;
        if (State.packets.length === 0) {
            listEl.innerHTML = '<div style="font-size:11px; color:var(--text-muted);">No packets yet</div>';
            return;
        }
        listEl.innerHTML = State.packets.map(p => {
            const statusIcon = {
                pending: '○', transmitting: '→', retrying: '↺', acked: '✓', delivered: '✓✓'
            }[p.status] || '?';
            const statusColor = {
                pending: 'var(--text-muted)', transmitting: 'var(--accent-cyan)',
                retrying: 'var(--color-danger)', acked: 'var(--color-success)',
                delivered: 'var(--accent-cyan)'
            }[p.status] || 'var(--text-muted)';
            return `<div class="buffer-packet ${p.status}">
                <span style="color:${statusColor};">${statusIcon}</span>
                <span>SEQ ${String(p.seq).padStart(3,'0')}</span>
                <span style="flex:1; color:var(--text-secondary); font-size:10px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">"${p.payload}"</span>
                ${p.retransmissions > 0 ? `<span class="badge badge-warning" style="font-size:9px;">↺${p.retransmissions}</span>` : ''}
            </div>`;
        }).join('');
    }

    // ══════════════════════════════════════════════════════════
    // RESULT PANEL
    // ══════════════════════════════════════════════════════════
    function renderResult() {
        const panel = document.getElementById('result-panel');
        if (!panel || !State.result) return;

        const { receivedMessage, integrity, stats } = State.result;
        panel.className = `result-panel ${integrity ? 'success' : 'failure'}`;

        const match = receivedMessage === State.originalMessage;
        const matchPct = match ? 100 : Math.max(0, Math.round(
            (State.originalMessage.split('').filter((c, i) => c === receivedMessage[i]).length /
            Math.max(State.originalMessage.length, 1)) * 100
        ));

        document.getElementById('result-title').innerText = integrity
            ? '✓ DELIVERY SUCCESSFUL'
            : '✕ DELIVERY FAILED — INTEGRITY COMPROMISED';
        document.getElementById('result-title').style.color = integrity
            ? 'var(--color-success)' : 'var(--color-danger)';

        document.getElementById('result-original-msg').innerText = `"${State.originalMessage}"`;
        document.getElementById('result-received-msg').innerText = `"${receivedMessage}"`;
        document.getElementById('result-received-msg').style.color = integrity ? 'var(--text-primary)' : 'var(--color-danger)';

        document.getElementById('result-integrity-badges').innerHTML = `
            <div class="integrity-badge" style="background:${integrity ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)'}; color:${integrity ? 'var(--color-success)' : 'var(--color-danger)'};">
                ${integrity ? '✓' : '✕'} MESSAGE INTEGRITY ${integrity ? 'VERIFIED' : 'FAILED'}
            </div>
            <div class="integrity-badge" style="background:rgba(0,242,254,0.1); color:var(--accent-cyan);">
                PAYLOAD MATCH: ${matchPct}%
            </div>
            <div class="integrity-badge" style="background:${integrity ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)'}; color:${integrity ? 'var(--color-success)' : 'var(--color-danger)'};">
                ${integrity ? '✓' : '✕'} DELIVERY ${integrity ? 'SUCCESSFUL' : 'FAILED'}
            </div>
            ${stats.retransmissions > 0 ? `<div class="integrity-badge" style="background:rgba(245,158,11,0.1); color:var(--color-warning);">
                ↺ ${stats.retransmissions} RETRANSMISSION${stats.retransmissions > 1 ? 'S' : ''} PERFORMED
            </div>` : ''}`;

        panel.style.display = 'block';
        renderComparisonTable();
    }

    // ══════════════════════════════════════════════════════════
    // COMPARISON TABLE
    // ══════════════════════════════════════════════════════════
    function renderComparisonTable() {
        const el = document.getElementById('comparison-table-body');
        if (!el) return;

        const r = State.result;
        const isQM = State.technology === 'qumesh';

        const rows = [
            ['Original Payload Preserved',
                '<span class="cmp-yes">✓</span>', '<span class="cmp-yes">✓</span>'],
            ['Network Noise Applied',
                `<span class="${State.noiseLevel > 0 ? 'cmp-no' : 'cmp-yes'}">${State.noiseLevel}%</span>`,
                `<span class="${State.noiseLevel > 0 ? 'cmp-limited' : 'cmp-yes'}">${State.noiseLevel}%</span>`],
            ['Corruption Detection',
                '<span class="cmp-limited">Limited</span>', '<span class="cmp-yes">✓ Per-packet</span>'],
            ['Acknowledgements',
                '<span class="cmp-na">—</span>',
                isQM ? `<span class="cmp-yes">✓ ${r?.stats?.acksReceived || 0} received</span>` : '<span class="cmp-na">—</span>'],
            ['Heartbeat Monitor',
                '<span class="cmp-na">—</span>', isQM ? '<span class="cmp-yes">✓ Active</span>' : '<span class="cmp-na">—</span>'],
            ['Sequence Numbers',
                '<span class="cmp-na">—</span>',
                isQM ? `<span class="cmp-yes">✓ ${State.packets.length} packets</span>` : '<span class="cmp-na">—</span>'],
            ['Retransmission',
                '<span class="cmp-na">—</span>',
                isQM && r?.stats?.retransmissions > 0
                    ? `<span class="cmp-yes">✓ ${r.stats.retransmissions}× triggered</span>`
                    : isQM ? '<span class="cmp-yes">✓ 0 needed</span>' : '<span class="cmp-na">—</span>'],
            ['Message Buffer',
                '<span class="cmp-na">—</span>',
                isQM ? `<span class="cmp-yes">✓ ${State.packets.length} segments</span>` : '<span class="cmp-na">—</span>'],
            ['Final Message Integrity',
                r ? (r.integrity ? '<span class="cmp-yes">✓ PASS</span>' : '<span class="cmp-no">✕ FAIL</span>') : '<span class="cmp-variable">VARIABLE</span>',
                isQM ? '<span class="cmp-yes">✓ VERIFIED</span>' : '<span class="cmp-variable">VARIABLE</span>'],
            ['Delivery Status',
                r && !isQM ? (r.integrity ? '<span class="cmp-yes">SUCCESSFUL</span>' : '<span class="cmp-no">CORRUPTED</span>') : '<span class="cmp-variable">VARIABLE</span>',
                isQM ? '<span class="cmp-reliable">RELIABLE ✓</span>' : '<span class="cmp-variable">VARIABLE</span>']
        ];

        el.innerHTML = rows.map(([metric, present, qumesh]) =>
            `<tr>
                <td class="metric-name">${metric}</td>
                <td>${present}</td>
                <td>${qumesh}</td>
            </tr>`
        ).join('');
    }

    // ══════════════════════════════════════════════════════════
    // HEARTBEAT MONITOR
    // ══════════════════════════════════════════════════════════
    function startHeartbeat() {
        if (State.hbInterval) clearInterval(State.hbInterval);
        State.hbTick = 0;
        State.hbInterval = setInterval(() => {
            State.hbTick++;
            renderHeartbeat();

            // Also try to get real metrics from backend
            QuMeshAPI.getMetrics().then(data => {
                const nodes = data.nodes || [];
                const anyOnline = nodes.length > 0;
                const statusEl = document.getElementById('hb-channel-health');
                if (statusEl) {
                    statusEl.innerText = anyOnline ? 'HEALTHY (+ REAL NODES)' : 'CHANNEL ACTIVE';
                    statusEl.style.color = 'var(--color-success)';
                }
            }).catch(() => {});
        }, 2000);
    }

    function renderHeartbeat() {
        if (!State.channel) return;
        const lastHbEl = document.getElementById('hb-last');
        if (lastHbEl) lastHbEl.innerText = `${State.hbTick * 2}s ago`;
    }

    // ══════════════════════════════════════════════════════════
    // CONTROLS
    // ══════════════════════════════════════════════════════════
    document.getElementById('btn-new-transmission')?.addEventListener('click', () => {
        // Keep channel alive, reset message/technology/result
        State.originalMessage = '';
        State.technology = null;
        State.noiseLevel = 0;
        State.result = null;
        State.packets = [];
        State.nextSeq = 1;
        State.lastAck = 0;
        State.retransmissions = 0;
        State.transmitting = false;

        const msgInput = document.getElementById('msg-input');
        if (msgInput) msgInput.value = '';

        document.getElementById('tech-present')?.classList.remove('selected-present', 'selected-qumesh');
        document.getElementById('tech-qumesh')?.classList.remove('selected-present', 'selected-qumesh');

        const slider = document.getElementById('noise-slider');
        if (slider) slider.value = 0;
        updateNoiseDisplay();

        const panel = document.getElementById('result-panel');
        if (panel) panel.style.display = 'none';

        commCanvas.setMode('idle');
        resetMonitors();
        logEvent('NEW TRANSMISSION — channel retained', 'info');
        setStep(2);
    });

    document.getElementById('btn-reset-channel')?.addEventListener('click', () => {
        if (State.hbInterval) { clearInterval(State.hbInterval); State.hbInterval = null; }
        Object.assign(State, {
            step: 1, channel: null, originalMessage: '', technology: null,
            noiseLevel: 0, transmitting: false, result: null,
            packets: [], nextSeq: 1, lastAck: 0, retransmissions: 0,
            hbTick: 0
        });
        const msgInput = document.getElementById('msg-input');
        if (msgInput) msgInput.value = '';
        const chEl = document.getElementById('channel-status-bar');
        if (chEl) chEl.innerHTML = '<span class="badge badge-neutral">NO CHANNEL</span>';

        const panel = document.getElementById('result-panel');
        if (panel) panel.style.display = 'none';

        commCanvas.setMode('idle');
        resetMonitors();
        logEvent('CHANNEL RESET — session terminated', 'warning');
        setStep(1);
    });

    // ══════════════════════════════════════════════════════════
    // DEMO MODE
    // ══════════════════════════════════════════════════════════
    document.getElementById('btn-demo-mode')?.addEventListener('click', async () => {
        logEvent('=== DEMO MODE STARTED ===', 'info');
        showToast('Demo Mode', 'Automated demonstration starting...', 'info');

        // Ensure fresh start
        document.getElementById('btn-reset-channel')?.click();
        await delay(600);

        // Step 1: Start Channel
        document.getElementById('btn-start-channel')?.click();
        await delay(1000);

        // Step 2: Set message
        const msgInput = document.getElementById('msg-input');
        if (msgInput) {
            msgInput.value = 'Hello from Device A to Device B';
            msgInput.dispatchEvent(new Event('input'));
        }
        await delay(600);
        document.getElementById('btn-set-message')?.click();
        await delay(800);

        // Step 3: Present technology first
        selectTech('present');
        await delay(800);

        // Step 4: Set 50% noise
        State.noiseLevel = 50;
        const slider = document.getElementById('noise-slider');
        if (slider) slider.value = 50;
        updateNoiseDisplay();
        await delay(600);

        // Step 5: Apply
        document.getElementById('btn-apply')?.click();
        await delay(800);

        // Step 6: Send
        document.getElementById('btn-send')?.click();
        // Wait for transmission to complete (watch State.transmitting)
        while (State.transmitting) await delay(300);
        await delay(1500);

        // Reset for QuMesh demo
        logEvent('=== DEMO: Switching to QuMesh Technology ===', 'info');
        document.getElementById('btn-new-transmission')?.click();
        await delay(600);

        if (msgInput) {
            msgInput.value = 'Hello from Device A to Device B';
            msgInput.dispatchEvent(new Event('input'));
        }
        await delay(600);
        document.getElementById('btn-set-message')?.click();
        await delay(800);

        selectTech('qumesh');
        await delay(800);

        State.noiseLevel = 50;
        if (slider) slider.value = 50;
        updateNoiseDisplay();
        await delay(600);

        document.getElementById('btn-apply')?.click();
        await delay(800);

        document.getElementById('btn-send')?.click();
        while (State.transmitting) await delay(300);

        showToast('Demo Complete', 'QuMesh vs Present Technology comparison finished', 'success');
        logEvent('=== DEMO MODE COMPLETE ===', 'success');
    });

    // ══════════════════════════════════════════════════════════
    // UTILITY
    // ══════════════════════════════════════════════════════════
    function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

    // ══════════════════════════════════════════════════════════
    // INIT
    // ══════════════════════════════════════════════════════════
    setStep(1);
    updateNoiseDisplay();
    resetMonitors();
    logEvent('QuMesh Communication Lab loaded', 'info');
    logEvent('Click "START CHANNEL" to begin', 'info');
});
