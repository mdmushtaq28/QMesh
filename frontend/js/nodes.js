/* ═══════════════════════════════════════════════════════════
   QuMesh Node Swarm Logic — nodes.js
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('nodes', 'NODE SWARM', 'IoT Mesh Device Management & Live Telemetry');

    let currentDevices = [];
    let pendingRemoveId = null;

    async function loadDevices() {
        try {
            const data = await QuMeshAPI.getDevices();
            currentDevices = data.devices || [];
            renderSwarm();
        } catch (e) {
            renderError(e.message);
        }
    }

    function renderSwarm() {
        // Update stats
        const total = currentDevices.length;
        const online = currentDevices.filter(d => d.status === 'online').length;
        const connecting = currentDevices.filter(d => d.status === 'connecting').length;
        const offline = total - online - connecting;

        document.getElementById('cnt-total').innerText = total;
        document.getElementById('cnt-online').innerText = online;
        document.getElementById('cnt-connecting').innerText = connecting;
        document.getElementById('cnt-offline').innerText = offline;

        const container = document.getElementById('nodes-card-grid');
        if (!container) return;

        if (total === 0) {
            container.innerHTML = `
                <div class="state-empty" style="grid-column: 1/-1;">
                    <div class="state-icon">◈</div>
                    <div class="state-title">No Devices Added</div>
                    <div class="state-desc">Add an ESP32 or simulator node to start monitoring the QuMesh swarm.</div>
                    <button class="btn btn-primary mt-24" onclick="openAddModal()">＋ Add Device</button>
                </div>`;
            return;
        }

        let html = '';
        currentDevices.forEach(dev => {
            const status = dev.status || 'offline';
            let badgeType = 'neutral';
            let statusLabel = 'OFFLINE';
            if (status === 'online') {
                badgeType = 'success';
                statusLabel = 'ONLINE';
            } else if (status === 'connecting') {
                badgeType = 'warning';
                statusLabel = 'DEGRADED';
            } else {
                statusLabel = 'OFFLINE (Awaiting socket)';
            }

            const safeName = (dev.name || 'Unknown').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const safeId = dev.id || '';

            let lastSeen = 'N/A';
            if (dev.last_seen) {
                const ago = Math.max(0, Math.floor(Date.now() / 1000 - dev.last_seen));
                lastSeen = ago < 60 ? `${ago}s ago` : `${Math.floor(ago / 60)}m ago`;
            }

            html += `
                <div class="node-card ${status}" style="cursor:pointer;" onclick="openNodeDetail('${safeId}')">
                    <div class="node-card-header">
                        <div class="node-name">${safeName}</div>
                        <span class="badge badge-${badgeType}">${statusLabel}</span>
                    </div>

                    <div class="node-info-grid">
                        <div class="node-info-item">
                            <span class="node-info-label">IP Address</span>
                            <span class="node-info-value">${dev.ip}:${dev.port}</span>
                        </div>
                        <div class="node-info-item">
                            <span class="node-info-label">Device Type</span>
                            <span class="node-info-value">${dev.type}</span>
                        </div>
                        <div class="node-info-item">
                            <span class="node-info-label">Role</span>
                            <span class="node-info-value">${dev.role}</span>
                        </div>
                        <div class="node-info-item">
                            <span class="node-info-label">Handshake</span>
                            <span class="node-info-value" style="color:${dev.handshake_status === 'ESTABLISHED' ? 'var(--color-success)' : 'var(--text-secondary)'}">${dev.handshake_status || 'N/A'}</span>
                        </div>
                    </div>

                    <div class="node-divider"></div>

                    <div class="node-info-grid">
                        <div class="node-info-item">
                            <span class="node-info-label">PQ Algorithm</span>
                            <span class="node-info-value">${dev.pq_algorithm || 'ML-KEM-768'}</span>
                        </div>
                        <div class="node-info-item">
                            <span class="node-info-label">Signature</span>
                            <span class="node-info-value">${dev.signature_algorithm || 'ML-DSA-44'}</span>
                        </div>
                        <div class="node-info-item">
                            <span class="node-info-label">Last Seen</span>
                            <span class="node-info-value">${lastSeen}</span>
                        </div>
                        <div class="node-info-item">
                            <span class="node-info-label">Live Recv/Sent</span>
                            <span class="node-info-value">${dev.live_received || 0} / ${dev.live_sent || 0}</span>
                        </div>
                    </div>

                    <div class="node-actions" onclick="event.stopPropagation();">
                        <button class="btn btn-ghost btn-sm" onclick="openNodeDetail('${safeId}')">Inspect Telemetry</button>
                        <button class="btn btn-ghost btn-sm btn-danger" onclick="promptRemove('${safeId}', '${safeName}')">Remove</button>
                    </div>
                </div>`;
        });
        container.innerHTML = html;
    }

    function renderError(msg) {
        const container = document.getElementById('nodes-card-grid');
        if (container) {
            container.innerHTML = `
                <div class="state-error" style="grid-column: 1/-1;">
                    <div class="state-title">Unable to load node swarm</div>
                    <div class="state-desc">${msg}</div>
                    <button class="btn btn-ghost btn-sm mt-24" onclick="loadDevices()">Retry</button>
                </div>`;
        }
    }

    // Modal controls
    window.openAddModal = function () {
        document.getElementById('err-name').innerText = '';
        document.getElementById('err-ip').innerText = '';
        document.getElementById('err-port').innerText = '';
        document.getElementById('modal-add-device').classList.add('show');
    };
    window.closeAddModal = function () {
        document.getElementById('modal-add-device').classList.remove('show');
    };

    function validateIPv4(ip) {
        const regex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
        return regex.test(ip);
    }

    window.submitAddDevice = async function () {
        const nameInput = document.getElementById('f-name');
        const ipInput = document.getElementById('f-ip');
        const portInput = document.getElementById('f-port');

        const name = nameInput.value.trim();
        const ip = ipInput.value.trim();
        const port = parseInt(portInput.value.trim(), 10);
        const type = document.getElementById('f-type').value;
        const role = document.getElementById('f-role').value;

        let hasError = false;
        document.getElementById('err-name').innerText = '';
        document.getElementById('err-ip').innerText = '';
        document.getElementById('err-port').innerText = '';

        if (!name) {
            document.getElementById('err-name').innerText = 'Device name is required.';
            hasError = true;
        }

        if (!ip || !validateIPv4(ip)) {
            document.getElementById('err-ip').innerText = 'Valid IPv4 address required (e.g. 192.168.1.100).';
            hasError = true;
        }

        if (isNaN(port) || port < 1 || port > 65535) {
            document.getElementById('err-port').innerText = 'Port must be an integer between 1 and 65535.';
            hasError = true;
        }

        if (hasError) return;

        // Optimistic UI insert
        const tempId = `temp-${Date.now()}`;
        currentDevices.push({
            id: tempId, name, ip, port, type, role, status: 'offline', handshake_status: 'N/A'
        });
        closeAddModal();
        renderSwarm();

        try {
            await QuMeshAPI.addDevice({ name, ip, port, type, role });
            showToast('Device Registered', `${name} registered in QuMesh swarm persistence.`, 'success');
            loadDevices();
        } catch (e) {
            currentDevices = currentDevices.filter(d => d.id !== tempId);
            renderSwarm();
            showToast('Registration Failed', e.message, 'danger');
        }
    };

    window.openNodeDetail = function (id) {
        const dev = currentDevices.find(d => d.id === id);
        if (!dev) return;

        document.getElementById('detail-node-title').innerText = dev.name || 'Device Detail';
        document.getElementById('detail-node-sub').innerText = `ID: ${dev.id} | IP: ${dev.ip}:${dev.port}`;

        const status = dev.status || 'offline';
        const badgeClass = status === 'online' ? 'success' : (status === 'connecting' ? 'warning' : 'neutral');

        let lastSeenStr = 'Never / Offline';
        if (dev.last_seen) {
            const ago = Math.max(0, Math.floor(Date.now() / 1000 - dev.last_seen));
            lastSeenStr = `${ago} seconds ago`;
        }

        document.getElementById('detail-node-content').innerHTML = `
            <div class="card mb-16" style="background:rgba(255,255,255,0.02); border-color:var(--border-subtle);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <span class="badge badge-${badgeClass}">${status.toUpperCase()}</span>
                    <span style="font-size:11px; color:var(--text-muted);">Registered: ${dev.registered_at || 'N/A'}</span>
                </div>
                <div class="node-info-grid mb-16">
                    <div class="node-info-item">
                        <span class="node-info-label">IPv4 Address</span>
                        <span class="node-info-value">${dev.ip}</span>
                    </div>
                    <div class="node-info-item">
                        <span class="node-info-label">TCP Port</span>
                        <span class="node-info-value">${dev.port}</span>
                    </div>
                    <div class="node-info-item">
                        <span class="node-info-label">Device Type</span>
                        <span class="node-info-value">${dev.type}</span>
                    </div>
                    <div class="node-info-item">
                        <span class="node-info-label">Role</span>
                        <span class="node-info-value">${dev.role}</span>
                    </div>
                </div>
                <div class="node-divider"></div>
                <div class="node-info-grid mt-16">
                    <div class="node-info-item">
                        <span class="node-info-label">KEM Handshake</span>
                        <span class="node-info-value">${dev.pq_algorithm || 'ML-KEM-768'}</span>
                    </div>
                    <div class="node-info-item">
                        <span class="node-info-label">Digital Signature</span>
                        <span class="node-info-value">${dev.signature_algorithm || 'ML-DSA-44'}</span>
                    </div>
                    <div class="node-info-item">
                        <span class="node-info-label">Handshake State</span>
                        <span class="node-info-value" style="color:${dev.handshake_status === 'ESTABLISHED' ? 'var(--color-success)' : 'var(--text-secondary)'}">${dev.handshake_status || 'N/A'}</span>
                    </div>
                    <div class="node-info-item">
                        <span class="node-info-label">Last Seen</span>
                        <span class="node-info-value">${lastSeenStr}</span>
                    </div>
                    <div class="node-info-item">
                        <span class="node-info-label">Live Packets Recv</span>
                        <span class="node-info-value">${dev.live_received || 0}</span>
                    </div>
                    <div class="node-info-item">
                        <span class="node-info-label">Live Packets Sent</span>
                        <span class="node-info-value">${dev.live_sent || 0}</span>
                    </div>
                </div>
            </div>`;

        document.getElementById('modal-node-detail').classList.add('show');
    };

    window.closeDetailModal = function () {
        document.getElementById('modal-node-detail').classList.remove('show');
    };

    window.promptRemove = function (id, name) {
        pendingRemoveId = id;
        document.getElementById('confirm-remove-msg').innerText = `Remove "${name}" from persistence registry? (Will not tear down socket if active)`;
        document.getElementById('modal-confirm-remove').classList.add('show');
    };

    window.closeConfirmModal = function () {
        document.getElementById('modal-confirm-remove').classList.remove('show');
        pendingRemoveId = null;
    };

    window.executeRemoveDevice = async function () {
        if (!pendingRemoveId) return;
        const id = pendingRemoveId;
        closeConfirmModal();

        const backup = [...currentDevices];
        currentDevices = currentDevices.filter(d => d.id !== id);
        renderSwarm();

        try {
            await QuMeshAPI.removeDevice(id);
            showToast('Device Removed', 'Node removed from registry.', 'info');
        } catch (e) {
            currentDevices = backup;
            renderSwarm();
            showToast('Removal Failed', e.message, 'danger');
        }
    };

    loadDevices();
    setInterval(loadDevices, 5000);
});

