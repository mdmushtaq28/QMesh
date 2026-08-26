/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-recovery.js
 * Description: Spatial Partition Boundary Wall and Network Synchronization Recovery Visualizer.
 */

window.QCoreRecovery = {
    group: null,
    partitionWallMesh: null,
    isPartitionActive: false,

    init(scene) {
        this.group = new THREE.Group();
        scene.add(this.group);

        this.createPartitionWallMesh();

        // Subscribe to state events
        window.QCoreState.subscribe((eventType, data) => this.onStateEvent(eventType, data));
    },

    createPartitionWallMesh() {
        const wallGeo = new THREE.PlaneGeometry(80, 40);
        const wallMat = new THREE.MeshBasicMaterial({
            color: 0xef4444, // Red
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.25,
            wireframe: true
        });

        this.partitionWallMesh = new THREE.Mesh(wallGeo, wallMat);
        this.partitionWallMesh.position.set(0, 5, 0);
        this.partitionWallMesh.rotation.y = Math.PI / 4;
        this.partitionWallMesh.visible = false;

        this.group.add(this.partitionWallMesh);
    },

    onStateEvent(eventType, data) {
        if (eventType === "event_partition") {
            this.triggerPartition();
        } else if (eventType === "metrics_updated") {
            const hasPartitionedNode = window.QCoreState.metrics?.nodes?.some(n => n.status === "partitioned");
            if (hasPartitionedNode && !this.isPartitionActive) {
                this.triggerPartition();
            } else if (!hasPartitionedNode && this.isPartitionActive) {
                this.triggerRecovery();
            }
        }
    },

    triggerPartition() {
        this.isPartitionActive = true;
        if (this.partitionWallMesh) {
            this.partitionWallMesh.visible = true;
        }

        window.QCoreCamera.focusOnPosition(new THREE.Vector3(0, 10, 0), 60);

        // Show Incident Banner
        const banner = document.getElementById('incident-banner');
        if (banner) {
            document.getElementById('incident-title').innerText = "NETWORK PARTITION DETECTED";
            document.getElementById('incident-detail').innerText = "ISOLATED SWARM CLUSTER — TIMEOUT WINDOW ACTIVE";
            banner.classList.add('active');
            setTimeout(() => banner.classList.remove('active'), 5000);
        }
    },

    triggerRecovery() {
        this.isPartitionActive = false;
        if (this.partitionWallMesh) {
            this.partitionWallMesh.visible = false;
        }

        // Spawn massive blue synchronization wave from Quantum Core
        window.QCoreEffects.spawnRecoveryWave(new THREE.Vector3(0, 0, 0));

        // Show Incident Banner
        const banner = document.getElementById('incident-banner');
        if (banner) {
            document.getElementById('incident-title').innerText = "PARTITION HEALED";
            document.getElementById('incident-detail').innerText = "SWARM RE-SYNCHRONIZED — ALL NODES RESTORED";
            banner.classList.add('active');
            setTimeout(() => banner.classList.remove('active'), 4000);
        }
    },

    update(deltaTime) {
        if (this.partitionWallMesh && this.partitionWallMesh.visible && !window.QCoreState.settings.reducedMotion) {
            // Pulse partition wall opacity
            this.partitionWallMesh.material.opacity = 0.2 + Math.sin(Date.now() * 0.006) * 0.1;
        }
    }
};
