/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-packets.js
 * Description: Object-pooled packet manager for data particles, ML-DSA signatures, and retries.
 */

window.QCorePackets = {
    group: null,
    activePackets: [],
    packetPool: [],

    init(scene) {
        this.group = new THREE.Group();
        scene.add(this.group);
        this.prefillPool(60);
    },

    prefillPool(count) {
        for (let i = 0; i < count; i++) {
            const pMesh = this.createPacketMesh();
            pMesh.visible = false;
            this.group.add(pMesh);
            this.packetPool.push(pMesh);
        }
    },

    createPacketMesh() {
        const group = new THREE.Group();

        // Core particle sphere
        const pGeo = new THREE.SphereGeometry(0.4, 12, 12);
        const pMat = new THREE.MeshBasicMaterial({ color: 0x00f2fe });
        const coreMesh = new THREE.Mesh(pGeo, pMat);
        group.add(coreMesh);

        // ML-DSA Signature Marker halo
        const sigGeo = new THREE.RingGeometry(0.6, 0.8, 16);
        const sigMat = new THREE.MeshBasicMaterial({
            color: 0x10b981,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.8
        });
        const sigMesh = new THREE.Mesh(sigGeo, sigMat);
        group.add(sigMesh);

        group.userData = { coreMesh, sigMesh };
        return group;
    },

    spawnPacket({ startPos, endPos, type = "VALID", speed = 0.5, onComplete = null, onShieldHit = null }) {
        let pMesh = this.packetPool.pop();
        if (!pMesh) {
            pMesh = this.createPacketMesh();
            this.group.add(pMesh);
        }

        pMesh.visible = true;
        pMesh.position.copy(startPos);

        const { coreMesh, sigMesh } = pMesh.userData;
        let color = 0x00f2fe; // Cyan
        if (type === "BYZANTINE") color = 0xef4444; // Red
        else if (type === "RETRY") color = 0xf59e0b; // Amber

        coreMesh.material.color.setHex(color);
        sigMesh.material.color.setHex(type === "BYZANTINE" ? 0xef4444 : 0x10b981);

        const packetData = {
            mesh: pMesh,
            startPos: startPos.clone(),
            endPos: endPos.clone(),
            type,
            progress: 0,
            speed: speed * (0.8 + Math.random() * 0.4),
            onComplete,
            onShieldHit
        };

        this.activePackets.push(packetData);
        return packetData;
    },

    update(deltaTime) {
        for (let i = this.activePackets.length - 1; i >= 0; i--) {
            const p = this.activePackets[i];
            p.progress += deltaTime * p.speed;

            if (p.progress >= 1.0) {
                // Completed trajectory
                if (p.type === "BYZANTINE" && p.onShieldHit) {
                    p.onShieldHit(p.endPos);
                } else if (p.onComplete) {
                    p.onComplete(p.endPos);
                }

                // Recycle packet back to pool
                p.mesh.visible = false;
                this.packetPool.push(p.mesh);
                this.activePackets.splice(i, 1);
            } else {
                // Interpolate along 3D arc position
                const currentPos = new THREE.Vector3().lerpVectors(p.startPos, p.endPos, p.progress);
                
                // Add slight parabolic arc height
                const arcHeight = Math.sin(p.progress * Math.PI) * 4;
                currentPos.y += arcHeight;
                
                p.mesh.position.copy(currentPos);

                // Rotate signature marker
                p.mesh.userData.sigMesh.rotation.z += deltaTime * 5;
            }
        }
    },

    triggerRandomNormalTraffic(nodeMap) {
        if (nodeMap.size === 0) return;
        const nodes = Array.from(nodeMap.values());
        const sourceNode = nodes[Math.floor(Math.random() * nodes.length)];
        const corePos = new THREE.Vector3(0, 0, 0);

        if (sourceNode && sourceNode.data.status !== "partitioned") {
            this.spawnPacket({
                startPos: sourceNode.mesh.position,
                endPos: corePos,
                type: "VALID",
                speed: 0.6
            });
        }
    }
};
