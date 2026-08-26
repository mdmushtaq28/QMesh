/* ═══════════════════════════════════════════════════════════
   QuMesh Network Topology Controller — topology.js
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('topology', 'NETWORK TOPOLOGY', 'Real-Time IoT Mesh Connection Graph & Node Link Analysis');

    let currentNodes = [];
    let selectedNode = null;

    async function loadTopology() {
        try {
            const data = await QuMeshAPI.getDevices();
            currentNodes = data.devices || [];
            renderTopologyGraph();
        } catch (e) {
            console.warn('Topology fetch error:', e.message);
        }
    }

    function renderTopologyGraph() {
        const svgLinks = document.getElementById('topo-links');
        const svgNodes = document.getElementById('topo-nodes');
        if (!svgLinks || !svgNodes) return;

        svgLinks.innerHTML = '';
        svgNodes.innerHTML = '';

        // Center Gateway Node Position
        const centerX = 250;
        const centerY = 240;

        // Draw Central Gateway Node
        const gatewayG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        gatewayG.setAttribute('transform', `translate(${centerX}, ${centerY})`);
        gatewayG.innerHTML = `
            <circle r="32" fill="#0f1629" stroke="#00f2fe" stroke-width="2"/>
            <circle r="22" fill="url(#link-grad-online)" opacity="0.3"/>
            <text text-anchor="middle" dy="5" fill="#e8eaf0" font-weight="bold" font-size="12">GATEWAY</text>`;
        svgNodes.appendChild(gatewayG);

        if (currentNodes.length === 0) {
            const noNodesG = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            noNodesG.setAttribute('x', centerX);
            noNodesG.setAttribute('y', centerY + 70);
            noNodesG.setAttribute('text-anchor', 'middle');
            noNodesG.setAttribute('fill', 'rgba(232, 234, 240, 0.4)');
            noNodesG.setAttribute('font-size', '12');
            noNodesG.textContent = 'No registered devices connected to Gateway';
            svgNodes.appendChild(noNodesG);
            return;
        }

        // Arrange node layout in a radial circle around Gateway
        const radius = 160;
        const total = currentNodes.length;

        currentNodes.forEach((node, idx) => {
            const angle = (idx / total) * 2 * Math.PI - Math.PI / 2;
            const nx = centerX + radius * Math.cos(angle);
            const ny = centerY + radius * Math.sin(angle);

            const status = node.status || 'offline';
            let strokeColor = '#ef4444';
            let gradId = 'link-grad-offline';
            if (status === 'online') { strokeColor = '#22c55e'; gradId = 'link-grad-online'; }
            else if (status === 'connecting') { strokeColor = '#f59e0b'; gradId = 'link-grad-connecting'; }

            // Draw Link Line to Gateway
            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('x1', centerX);
            line.setAttribute('y1', centerY);
            line.setAttribute('x2', nx);
            line.setAttribute('y2', ny);
            line.setAttribute('stroke', `url(#${gradId})`);
            line.setAttribute('stroke-width', status === 'online' ? '2' : '1');
            if (status === 'offline') line.setAttribute('stroke-dasharray', '4 4');
            svgLinks.appendChild(line);

            // Draw Node Circle Group
            const nodeG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            nodeG.setAttribute('transform', `translate(${nx}, ${ny})`);
            nodeG.style.cursor = 'pointer';

            const isSelected = selectedNode && selectedNode.id === node.id;

            nodeG.innerHTML = `
                <circle r="22" fill="#0f1629" stroke="${strokeColor}" stroke-width="${isSelected ? '3' : '1.5'}"/>
                <circle r="14" fill="${strokeColor}" opacity="0.15"/>
                <text text-anchor="middle" dy="4" fill="#e8eaf0" font-size="10" font-weight="600">${node.name ? node.name.substring(0, 8) : 'Node'}</text>
            `;

            nodeG.addEventListener('click', () => {
                selectedNode = node;
                renderTopologyGraph();
                showNodeDetail(node);
            });

            svgNodes.appendChild(nodeG);
        });
    }

    function showNodeDetail(node) {
        const body = document.getElementById('topo-detail-body');
        if (!body) return;

        const status = node.status || 'offline';
        const badgeClass = status === 'online' ? 'success' : (status === 'connecting' ? 'warning' : 'neutral');

        body.innerHTML = `
            <div class="node-card-header mb-24">
                <div class="card-title">${node.name || 'Device'}</div>
                <span class="badge badge-${badgeClass}">${status}</span>
            </div>
            <div class="node-info-grid mb-24">
                <div class="node-info-item">
                    <span class="node-info-label">IP Address</span>
                    <span class="node-info-value">${node.ip}:${node.port}</span>
                </div>
                <div class="node-info-item">
                    <span class="node-info-label">Device Type</span>
                    <span class="node-info-value">${node.type || 'ESP32'}</span>
                </div>
                <div class="node-info-item">
                    <span class="node-info-label">Role</span>
                    <span class="node-info-value">${node.role || 'Client'}</span>
                </div>
                <div class="node-info-item">
                    <span class="node-info-label">Handshake</span>
                    <span class="node-info-value">${node.handshake_status || 'N/A'}</span>
                </div>
            </div>
            <div class="node-divider"></div>
            <div class="node-info-grid">
                <div class="node-info-item">
                    <span class="node-info-label">PQ KEM</span>
                    <span class="node-info-value">${node.pq_algorithm || 'ML-KEM-768'}</span>
                </div>
                <div class="node-info-item">
                    <span class="node-info-label">PQ Signature</span>
                    <span class="node-info-value">${node.signature_algorithm || 'ML-DSA-44'}</span>
                </div>
                <div class="node-info-item">
                    <span class="node-info-label">Packets Recv</span>
                    <span class="node-info-value">${node.live_received || 0}</span>
                </div>
                <div class="node-info-item">
                    <span class="node-info-label">Packets Sent</span>
                    <span class="node-info-value">${node.live_sent || 0}</span>
                </div>
            </div>`;
    }

    window.resetTopologyView = function () {
        selectedNode = null;
        loadTopology();
    };

    loadTopology();
    setInterval(loadTopology, 5000);
});
