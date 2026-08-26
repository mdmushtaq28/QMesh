/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-camera.js
 * Description: Intelligent cinematic camera system built on OrbitControls.
 */

window.QCoreCamera = {
    camera: null,
    controls: null,

    // Focus Target State
    mode: "OVERVIEW", // FREE, OVERVIEW, FOLLOW_NODE, FOLLOW_ATTACK, FOLLOW_PACKET, FOLLOW_RECOVERY
    targetPosition: new THREE.Vector3(0, 35, 75),
    targetLookAt: new THREE.Vector3(0, 0, 0),
    
    // Smooth Lerp factor
    lerpFactor: 0.05,
    isTransitioning: false,
    
    // Tracking references
    trackedObject: null,

    init(camera, domElement) {
        this.camera = camera;
        this.controls = new THREE.OrbitControls(camera, domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.05;
        this.controls.maxDistance = 250;
        this.controls.minDistance = 5;
        this.controls.maxPolarAngle = Math.PI / 2 + 0.1; // Stay slightly above floor

        this.setOverview();

        // Listen for user interaction to switch to FREE mode if manually orbiting
        this.controls.addEventListener('start', () => {
            if (this.mode !== "FREE") {
                this.mode = "FREE";
            }
        });

        // Listen for ESC key to reset view
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.resetView();
            }
        });
    },

    update() {
        if (!this.camera || !this.controls) return;

        if (this.trackedObject && (this.mode === "FOLLOW_NODE" || this.mode === "FOLLOW_PACKET" || this.mode === "FOLLOW_ATTACK")) {
            const objPos = new THREE.Vector3();
            this.trackedObject.getWorldPosition(objPos);
            this.targetLookAt.copy(objPos);

            if (this.mode === "FOLLOW_NODE") {
                this.targetPosition.set(objPos.x + 12, objPos.y + 10, objPos.z + 18);
            } else if (this.mode === "FOLLOW_PACKET") {
                this.targetPosition.set(objPos.x + 5, objPos.y + 5, objPos.z + 8);
            }
        }

        if (this.mode !== "FREE" || this.isTransitioning) {
            this.camera.position.lerp(this.targetPosition, this.lerpFactor);
            this.controls.target.lerp(this.targetLookAt, this.lerpFactor);

            if (this.camera.position.distanceTo(this.targetPosition) < 0.2 &&
                this.controls.target.distanceTo(this.targetLookAt) < 0.2) {
                this.isTransitioning = false;
            }
        }

        this.controls.update();
    },

    setOverview() {
        this.mode = "OVERVIEW";
        this.trackedObject = null;
        this.targetPosition.set(0, 32, 70);
        this.targetLookAt.set(0, 0, 0);
        this.isTransitioning = true;
    },

    resetView() {
        this.setOverview();
        window.QCoreState.selectedNodeId = null;
        window.QCoreState.selectedEventId = null;
        window.QCoreState.notify("selection_cleared", {});
    },

    focusOnNode(nodeObject) {
        if (!nodeObject) return;
        this.mode = "FOLLOW_NODE";
        this.trackedObject = nodeObject;
        const pos = nodeObject.position;
        this.targetLookAt.copy(pos);
        this.targetPosition.set(pos.x + 10, pos.y + 8, pos.z + 16);
        this.isTransitioning = true;
    },

    focusOnPosition(pos, distance = 25) {
        this.mode = "FOLLOW_ATTACK";
        this.trackedObject = null;
        this.targetLookAt.copy(pos);
        this.targetPosition.set(pos.x, pos.y + distance * 0.4, pos.z + distance);
        this.isTransitioning = true;
    },

    focusOnPacket(packetMesh) {
        if (!packetMesh) return;
        this.mode = "FOLLOW_PACKET";
        this.trackedObject = packetMesh;
        this.isTransitioning = true;
    }
};
