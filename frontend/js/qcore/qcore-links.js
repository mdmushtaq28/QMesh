/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-links.js
 * Description: Encrypted 3D communication beam lines connecting nodes and quantum core.
 */

window.QCoreLinks = {
    group: null,
    linksMap: new Map(), // linkKey -> { lineMesh, nodeObj }

    init(scene) {
        this.group = new THREE.Group();
        scene.add(this.group);
    },

    updateLinks(nodeMap) {
        const currentKeys = new Set();
        const corePos = new THREE.Vector3(0, 0, 0);

        nodeMap.forEach((nodeObj, nodeId) => {
            const key = `core-${nodeId}`;
            currentKeys.add(key);

            if (!this.linksMap.has(key)) {
                const lineMesh = this.createLinkLine(nodeObj.mesh.position, corePos, nodeObj.data.status);
                this.linksMap.set(key, { lineMesh, nodeObj });
                this.group.add(lineMesh);
            } else {
                const link = this.linksMap.get(key);
                this.updateLinkLine(link.lineMesh, nodeObj.mesh.position, corePos, nodeObj.data.status);
            }
        });

        // Remove stale link lines
        for (const [key, link] of this.linksMap.entries()) {
            if (!currentKeys.has(key)) {
                this.group.remove(link.lineMesh);
                this.linksMap.delete(key);
            }
        }
    },

    createLinkLine(startPos, endPos, status) {
        const points = [startPos.clone(), endPos.clone()];
        const geometry = new THREE.BufferGeometry().setFromPoints(points);

        let color = 0x00f2fe; // Cyan
        let opacity = 0.4;
        if (status === "degraded") {
            color = 0xf59e0b;
            opacity = 0.25;
        } else if (status === "partitioned") {
            color = 0xef4444;
            opacity = 0.05;
        }

        const material = new THREE.LineDashedMaterial({
            color: color,
            dashSize: 1.5,
            gapSize: 0.8,
            transparent: true,
            opacity: opacity,
            linewidth: 2
        });

        const line = new THREE.Line(geometry, material);
        line.computeLineDistances();
        return line;
    },

    updateLinkLine(lineMesh, startPos, endPos, status) {
        const positions = lineMesh.geometry.attributes.position.array;
        positions[0] = startPos.x;
        positions[1] = startPos.y;
        positions[2] = startPos.z;
        positions[3] = endPos.x;
        positions[4] = endPos.y;
        positions[5] = endPos.z;
        lineMesh.geometry.attributes.position.needsUpdate = true;
        lineMesh.computeLineDistances();

        let color = 0x00f2fe;
        let opacity = 0.4;
        if (status === "degraded") {
            color = 0xf59e0b;
            opacity = 0.25;
        } else if (status === "partitioned") {
            color = 0xef4444;
            opacity = 0.05;
        }

        lineMesh.material.color.setHex(color);
        lineMesh.material.opacity = opacity;
    },

    update(deltaTime) {
        if (window.QCoreState.settings.reducedMotion) return;

        // Animate line dashes to show dynamic traffic flow
        this.linksMap.forEach(link => {
            if (link.nodeObj.data.status !== "partitioned") {
                link.lineMesh.material.dashSize = 1.5 + Math.sin(Date.now() * 0.005) * 0.4;
            }
        });
    }
};
