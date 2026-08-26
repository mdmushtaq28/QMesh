/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-attacks.js
 * Description: Attack visualizer for Byzantine injection, Forged Heartbeats, and XOR Erasure Recovery.
 */

window.QCoreAttacks = {
    group: null,
    attackerMesh: null,

    init(scene) {
        this.group = new THREE.Group();
        scene.add(this.group);

        // Create external Attacker Entity node mesh
        this.createAttackerMesh();

        // Subscribe to state events
        window.QCoreState.subscribe((eventType, data) => this.onStateEvent(eventType, data));
    },

    createAttackerMesh() {
        const attGroup = new THREE.Group();
        attGroup.position.set(-45, 12, -30);

        // Dark red spike mesh
        const attGeo = new THREE.ConeGeometry(2.5, 5, 8);
        const attMat = new THREE.MeshStandardMaterial({
            color: 0xef4444,
            emissive: 0xef4444,
            emissiveIntensity: 0.6,
            roughness: 0.3,
            metalness: 0.8
        });
        const attMesh = new THREE.Mesh(attGeo, attMat);
        attMesh.rotation.x = Math.PI;
        attGroup.add(attMesh);

        // Attacker ID Sprite
        const sprite = this.createAttackerLabelSprite();
        sprite.position.set(0, 4.0, 0);
        attGroup.add(sprite);

        attGroup.visible = false;
        this.attackerMesh = attGroup;
        this.group.add(attGroup);
    },

    createAttackerLabelSprite() {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = 'rgba(30, 5, 5, 0.9)';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(4, 4, 248, 56, 8);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ef4444';
        ctx.font = 'bold 18px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('BYZANTINE ATTACKER', 128, 38);

        const texture = new THREE.CanvasTexture(canvas);
        const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.scale.set(6, 1.5, 1);
        return sprite;
    },

    onStateEvent(eventType, data) {
        if (eventType === "event_byzantine_attack") {
            this.visualizeByzantineAttack();
        } else if (eventType === "event_forged_heartbeat") {
            this.visualizeForgedHeartbeat();
        } else if (eventType === "event_erasure_recovery") {
            this.visualizeErasureRecovery();
        }
    },

    visualizeByzantineAttack() {
        if (!this.attackerMesh) return;

        this.attackerMesh.visible = true;
        window.QCoreCamera.focusOnPosition(this.attackerMesh.position, 35);

        // Target core position
        const corePos = new THREE.Vector3(0, 0, 0);

        // Spawn red corrupted packet
        window.QCorePackets.spawnPacket({
            startPos: this.attackerMesh.position,
            endPos: corePos,
            type: "BYZANTINE",
            speed: 0.8,
            onShieldHit: (impactPos) => {
                // Trigger shield impact flash & explosion
                window.QCoreEffects.spawnShieldImpact(impactPos, 0xef4444);
                window.QCoreEffects.spawnExplosion(impactPos, 0xef4444, 40);

                // Show alert banner
                this.showIncidentBanner("ATTACK DETECTED", "ML-DSA-44 SIGNATURE INVALID — PACKET REJECTED");
            }
        });
    },

    visualizeForgedHeartbeat() {
        // Pick target node
        const nodeMap = window.QCoreNodes.nodeMeshMap;
        if (nodeMap.size === 0) return;
        const targetNode = Array.from(nodeMap.values())[0];

        if (targetNode) {
            window.QCoreCamera.focusOnNode(targetNode.mesh);
            window.QCoreEffects.spawnShieldImpact(targetNode.mesh.position, 0xf59e0b);

            this.showIncidentBanner("AUTHENTICATION FAILED", "FORGED HEARTBEAT REJECTED — HMAC MAC MISMATCH");
        }
    },

    visualizeErasureRecovery() {
        const corePos = new THREE.Vector3(0, 0, 0);
        window.QCoreEffects.spawnRecoveryWave(corePos);
        this.showIncidentBanner("ERASURE RECOVERY", "XOR PARITY RECONSTRUCTION SUCCESSFUL");
    },

    showIncidentBanner(title, detail) {
        const banner = document.getElementById('incident-banner');
        if (!banner) return;

        document.getElementById('incident-title').innerText = title;
        document.getElementById('incident-detail').innerText = detail;

        banner.classList.add('active');
        setTimeout(() => {
            banner.classList.remove('active');
        }, 4500);
    },

    update(deltaTime) {
        if (this.attackerMesh && this.attackerMesh.visible && !window.QCoreState.settings.reducedMotion) {
            this.attackerMesh.rotation.y += deltaTime * 1.5;
        }
    }
};
