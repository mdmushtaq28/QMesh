/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-app.js
 * Description: Main application orchestrator & animation render loop.
 */

window.QCoreApp = {
    clock: new THREE.Clock(),
    containerEl: null,
    trafficTimer: 0,

    init() {
        console.log("[Q-CORE] Initializing Quantum Resilience Orchestrator 3D Environment...");

        this.containerEl = document.getElementById('qcore-canvas-container');

        // Initialize state & API layer
        window.QCoreAPI.init();

        // Initialize 3D Graphics Environment
        window.QCoreScene.init(this.containerEl);
        window.QCoreCamera.init(window.QCoreScene.camera, window.QCoreScene.renderer.domElement);

        // Initialize 3D Objects & Components
        window.QCoreQuantumCore.init(window.QCoreScene.scene);
        window.QCoreNodes.init(window.QCoreScene.scene);
        window.QCoreLinks.init(window.QCoreScene.scene);
        window.QCorePackets.init(window.QCoreScene.scene);
        window.QCoreEffects.init(window.QCoreScene.scene);
        window.QCoreAttacks.init(window.QCoreScene.scene);
        window.QCoreRecovery.init(window.QCoreScene.scene);
        window.QCoreTimeline.init(window.QCoreScene.scene);

        // Initialize HUD & UI Overlay Layer
        window.QCoreHUD.init();
        window.QCoreThreatRadar.init();
        window.QCoreAuditLedger.init();
        window.QCoreNodeInspector.init();
        window.QCoreIntro.init();
        window.QCoreDemo.init();

        // Subscribe to metrics update to sync 3D nodes & links
        window.QCoreState.subscribe((eventType, data) => {
            if (eventType === "metrics_updated" && data.current) {
                const nodesList = data.current.nodes || [];
                window.QCoreNodes.syncNodes(nodesList);
                window.QCoreLinks.updateLinks(window.QCoreNodes.nodeMeshMap);
            }
        });

        // Start animation loop
        this.animate();
    },

    animate() {
        requestAnimationFrame(() => this.animate());

        const deltaTime = Math.min(this.clock.getDelta(), 0.1);

        // Periodic ambient packet traffic generator
        this.trafficTimer += deltaTime;
        if (this.trafficTimer >= 0.8) {
            this.trafficTimer = 0;
            window.QCorePackets.triggerRandomNormalTraffic(window.QCoreNodes.nodeMeshMap);
        }

        // Update camera lerp
        window.QCoreCamera.update();

        // Update 3D components
        window.QCoreScene.update(deltaTime);
        window.QCoreQuantumCore.update(deltaTime);
        window.QCoreNodes.update(deltaTime);
        window.QCoreLinks.update(deltaTime);
        window.QCorePackets.update(deltaTime);
        window.QCoreEffects.update(deltaTime);
        window.QCoreAttacks.update(deltaTime);
        window.QCoreRecovery.update(deltaTime);
        window.QCoreTimeline.update(deltaTime);
        window.QCoreThreatRadar.update(deltaTime);

        // Render Frame
        window.QCoreScene.render();
    }
};

// Auto-start application when DOM is ready
window.addEventListener('DOMContentLoaded', () => {
    window.QCoreApp.init();
});
