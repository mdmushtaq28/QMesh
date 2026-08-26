/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-nodes.js
 * Description: Living Security Mesh node manager with 3D reactor models and visual states.
 */

window.QCoreNodes = {
    group: null,
    nodeMeshMap: new Map(), // nodeId -> { mesh, data, basePos, targetPos, ring, shield, halo, textSprite }
    raycaster: new THREE.Raycaster(),
    mouse: new THREE.Vector2(),

    init(scene) {
        this.group = new THREE.Group();
        scene.add(this.group);

        // Raycasting mouse interaction setup
        window.addEventListener('mousemove', (e) => this.onPointerMove(e));
        window.addEventListener('click', (e) => this.onPointerClick(e));
        window.addEventListener('dblclick', (e) => this.onPointerDblClick(e));
    },

    getNodePosition(nodeId, index, total) {
        // Deterministic position based on nodeId string hash & ring placement
        let hash = 0;
        for (let i = 0; i < nodeId.length; i++) {
            hash = (hash << 5) - hash + nodeId.charCodeAt(i);
            hash |= 0;
        }

        const radius = 28 + (Math.abs(hash) % 10);
        const angle = (index / Math.max(total, 1)) * Math.PI * 2 + ((hash % 100) / 100) * 0.5;
        const height = ((hash % 15) - 7);

        return new THREE.Vector3(
            Math.cos(angle) * radius,
            height,
            Math.sin(angle) * radius
        );
    },

    syncNodes(nodesList) {
        if (!Array.isArray(nodesList)) return;

        const currentIds = new Set(nodesList.map(n => n.id));

        // Remove stale node meshes
        for (const [id, nodeObj] of this.nodeMeshMap.entries()) {
            if (!currentIds.has(id)) {
                this.group.remove(nodeObj.mesh);
                this.nodeMeshMap.delete(id);
            }
        }

        // Add or update node meshes
        nodesList.forEach((nodeData, idx) => {
            if (!this.nodeMeshMap.has(nodeData.id)) {
                const basePos = this.getNodePosition(nodeData.id, idx, nodesList.length);
                const nodeObj = this.createNodeMesh(nodeData, basePos);
                this.nodeMeshMap.set(nodeData.id, nodeObj);
            } else {
                const nodeObj = this.nodeMeshMap.get(nodeData.id);
                this.updateNodeMeshState(nodeObj, nodeData);
            }
        });
    },

    createNodeMesh(data, basePos) {
        const nodeGroup = new THREE.Group();
        nodeGroup.position.copy(basePos);

        // Core reactor sphere
        const coreGeo = new THREE.SphereGeometry(1.5, 24, 24);
        const coreMat = new THREE.MeshStandardMaterial({
            color: 0x00f2fe,
            emissive: 0x00f2fe,
            emissiveIntensity: 0.6,
            roughness: 0.2,
            metalness: 0.8
        });
        const coreMesh = new THREE.Mesh(coreGeo, coreMat);
        coreMesh.userData = { nodeId: data.id };
        nodeGroup.add(coreMesh);

        // Cryptographic Ring
        const ringGeo = new THREE.TorusGeometry(2.4, 0.08, 12, 48);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0x00f2fe });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 3;
        nodeGroup.add(ringMesh);

        // Health Halo Ring
        const haloGeo = new THREE.RingGeometry(2.8, 3.2, 32);
        const haloMat = new THREE.MeshBasicMaterial({
            color: 0x10b981,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.4
        });
        const haloMesh = new THREE.Mesh(haloGeo, haloMat);
        haloMesh.rotation.x = Math.PI / 2;
        nodeGroup.add(haloMesh);

        // Security Shield Mesh
        const shieldGeo = new THREE.IcosahedronGeometry(3.2, 2);
        const shieldMat = new THREE.MeshStandardMaterial({
            color: 0x00f2fe,
            transparent: true,
            opacity: 0.15,
            wireframe: true,
            roughness: 0.1
        });
        const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
        nodeGroup.add(shieldMesh);

        // Label Sprite
        const sprite = this.createNodeLabelSprite(data.id);
        sprite.position.set(0, 4.2, 0);
        nodeGroup.add(sprite);

        this.group.add(nodeGroup);

        const nodeObj = {
            mesh: nodeGroup,
            core: coreMesh,
            ring: ringMesh,
            halo: haloMesh,
            shield: shieldMesh,
            label: sprite,
            data: data,
            basePos: basePos.clone(),
            targetPos: basePos.clone(),
            pulsePhase: Math.random() * Math.PI * 2
        };

        this.updateNodeMeshState(nodeObj, data);
        return nodeObj;
    },

    updateNodeMeshState(nodeObj, data) {
        nodeObj.data = data;
        const status = data.status || "connected";

        let statusColor = 0x00f2fe; // Cyan (connected)
        let haloColor = 0x10b981; // Green
        let shieldOpacity = 0.2;

        if (status === "degraded") {
            statusColor = 0xf59e0b; // Amber
            haloColor = 0xf59e0b;
            shieldOpacity = 0.1;
            nodeObj.targetPos.copy(nodeObj.basePos);
        } else if (status === "partitioned") {
            statusColor = 0xef4444; // Red
            haloColor = 0xef4444;
            shieldOpacity = 0.05;
            // Shift partitioned node outwards away from cluster
            const dir = nodeObj.basePos.clone().normalize();
            nodeObj.targetPos.copy(nodeObj.basePos).add(dir.multiplyScalar(15));
        } else {
            // Connected
            nodeObj.targetPos.copy(nodeObj.basePos);
        }

        // Apply colors
        nodeObj.core.material.color.setHex(statusColor);
        nodeObj.core.material.emissive.setHex(statusColor);
        nodeObj.ring.material.color.setHex(statusColor);
        nodeObj.halo.material.color.setHex(haloColor);
        nodeObj.shield.material.color.setHex(statusColor);
        nodeObj.shield.material.opacity = shieldOpacity;
    },

    createNodeLabelSprite(nodeId) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = 'rgba(8, 14, 28, 0.8)';
        ctx.strokeStyle = '#00f2fe';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(4, 4, 248, 56, 8);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 20px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(nodeId, 128, 38);

        const texture = new THREE.CanvasTexture(canvas);
        const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.scale.set(6, 1.5, 1);
        return sprite;
    },

    update(deltaTime) {
        if (window.QCoreState.settings.reducedMotion) return;

        this.nodeMeshMap.forEach(nodeObj => {
            // Smooth lerp node position (handles partition displacement)
            nodeObj.mesh.position.lerp(nodeObj.targetPos, 0.04);

            // Orbit ring rotation
            nodeObj.ring.rotation.z += deltaTime * 0.8;

            // Heartbeat pulse animation
            nodeObj.pulsePhase += deltaTime * (nodeObj.data.status === "degraded" ? 1.5 : 3.0);
            const scale = 1.0 + Math.sin(nodeObj.pulsePhase) * 0.08;
            nodeObj.core.scale.set(scale, scale, scale);
        });
    },

    getNodeById(nodeId) {
        return this.nodeMeshMap.get(nodeId);
    },

    onPointerMove(event) {
        this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

        this.raycaster.setFromCamera(this.mouse, window.QCoreCamera.camera);
        const intersects = this.raycaster.intersectObjects(this.group.children, true);

        const tooltipEl = document.getElementById('qcore-tooltip');
        if (intersects.length > 0) {
            let hitObj = intersects[0].object;
            while (hitObj && !hitObj.userData?.nodeId && hitObj.parent) {
                hitObj = hitObj.parent;
            }
            const nodeId = hitObj?.userData?.nodeId;
            if (nodeId && tooltipEl) {
                const nodeData = this.nodeMeshMap.get(nodeId)?.data;
                document.getElementById('tooltip-id').innerText = nodeId;
                document.getElementById('tooltip-status').innerText = `STATUS: ${(nodeData?.status || "UNKNOWN").toUpperCase()}`;
                tooltipEl.style.left = `${event.clientX + 15}px`;
                tooltipEl.style.top = `${event.clientY + 15}px`;
                tooltipEl.classList.add('active');
                return;
            }
        }
        if (tooltipEl) tooltipEl.classList.remove('active');
    },

    onPointerClick(event) {
        if (event.target.tagName !== 'CANVAS') return;
        this.raycaster.setFromCamera(this.mouse, window.QCoreCamera.camera);
        const intersects = this.raycaster.intersectObjects(this.group.children, true);

        if (intersects.length > 0) {
            let hitObj = intersects[0].object;
            while (hitObj && !hitObj.userData?.nodeId && hitObj.parent) {
                hitObj = hitObj.parent;
            }
            const nodeId = hitObj?.userData?.nodeId;
            if (nodeId) {
                window.QCoreState.selectedNodeId = nodeId;
                window.QCoreState.notify("node_selected", { nodeId });
            }
        }
    },

    onPointerDblClick(event) {
        if (event.target.tagName !== 'CANVAS') return;
        this.raycaster.setFromCamera(this.mouse, window.QCoreCamera.camera);
        const intersects = this.raycaster.intersectObjects(this.group.children, true);

        if (intersects.length > 0) {
            let hitObj = intersects[0].object;
            while (hitObj && !hitObj.userData?.nodeId && hitObj.parent) {
                hitObj = hitObj.parent;
            }
            const nodeId = hitObj?.userData?.nodeId;
            if (nodeId) {
                const nodeObj = this.nodeMeshMap.get(nodeId);
                if (nodeObj) {
                    window.QCoreCamera.focusOnNode(nodeObj.mesh);
                }
            }
        }
    }
};
