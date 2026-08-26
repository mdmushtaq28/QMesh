/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-node-inspector.js
 * Description: Detailed spatial 3D Node Inspector modal panel.
 */

window.QCoreNodeInspector = {
    init() {
        this.bindEvents();
        window.QCoreState.subscribe((eventType, data) => {
            if (eventType === "node_selected") {
                this.openInspector(data.nodeId);
            }
        });
    },

    bindEvents() {
        document.getElementById('modal-inspector-close')?.addEventListener('click', () => {
            document.getElementById('modal-node-inspector')?.classList.remove('active');
        });
    },

    openInspector(nodeId) {
        const nodeObj = window.QCoreNodes.getNodeById(nodeId);
        if (!nodeObj) return;

        const data = nodeObj.data;
        document.getElementById('inspect-node-id').innerText = data.id;
        document.getElementById('inspect-node-status').innerText = (data.status || "CONNECTED").toUpperCase();
        document.getElementById('inspect-sent').innerText = data.sent || 0;
        document.getElementById('inspect-received').innerText = data.received || 0;
        document.getElementById('inspect-tampered').innerText = data.tampered || 0;
        document.getElementById('inspect-kem').innerText = "ML-KEM-768 ESTABLISHED";
        document.getElementById('inspect-dsa').innerText = "ML-DSA-44 ACTIVE";

        const modal = document.getElementById('modal-node-inspector');
        if (modal) {
            modal.classList.add('active');
        }

        window.QCoreCamera.focusOnNode(nodeObj.mesh);
    }
};
