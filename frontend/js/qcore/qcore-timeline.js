/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-timeline.js
 * Description: Circular 3D spatial event timeline surrounding the network topology.
 */

window.QCoreTimeline = {
    group: null,
    ringRadius: 52,
    eventMarkers: [],

    init(scene) {
        this.group = new THREE.Group();
        scene.add(this.group);

        this.createTimelineRing();

        // Subscribe to audit events
        window.QCoreState.subscribe((eventType, data) => {
            if (eventType === "audit_log_appended" && data.newEvents) {
                data.newEvents.forEach(evt => this.addEventMarker(evt));
            }
        });
    },

    createTimelineRing() {
        // Spatial 3D Timeline Ring Geometry
        const ringGeo = new THREE.TorusGeometry(this.ringRadius, 0.08, 12, 120);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0x00f2fe,
            transparent: true,
            opacity: 0.25
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2;
        ringMesh.position.y = -8;
        this.group.add(ringMesh);
    },

    addEventMarker(auditItem) {
        const record = auditItem.record;
        const seq = record.seq;
        const eventType = record.event_type;
        const nodeAddr = record.node_addr;

        // Calculate position along timeline ring
        const angle = (seq % 40 / 40) * Math.PI * 2;
        const posX = Math.cos(angle) * this.ringRadius;
        const posZ = Math.sin(angle) * this.ringRadius;
        const posY = -8;

        const mGroup = new THREE.Group();
        mGroup.position.set(posX, posY, posZ);

        // Marker color based on event type
        let color = 0x00f2fe; // Cyan default
        if (eventType.includes("byzantine") || eventType.includes("partition")) color = 0xef4444; // Red
        else if (eventType.includes("forged") || eventType.includes("rejected")) color = 0xf59e0b; // Amber
        else if (eventType.includes("recovery") || eventType.includes("started")) color = 0x3b82f6; // Blue

        const markerGeo = new THREE.OctahedronGeometry(1.0, 0);
        const markerMat = new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.5
        });
        const markerMesh = new THREE.Mesh(markerGeo, markerMat);
        markerMesh.userData = { eventId: seq, auditItem };
        mGroup.add(markerMesh);

        // Floating label
        const labelSprite = this.createTimelineLabelSprite(eventType, nodeAddr);
        labelSprite.position.set(0, 2.5, 0);
        mGroup.add(labelSprite);

        this.group.add(mGroup);
        this.eventMarkers.push({ group: mGroup, mesh: markerMesh, seq });

        // Keep maximum 40 spatial event markers to maintain smooth performance
        if (this.eventMarkers.length > 40) {
            const oldest = this.eventMarkers.shift();
            this.group.remove(oldest.group);
        }
    },

    createTimelineLabelSprite(eventType, nodeAddr) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = 'rgba(6, 12, 25, 0.85)';
        ctx.strokeStyle = '#00f2fe';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(4, 4, 248, 56, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#00f2fe';
        ctx.font = 'bold 16px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(eventType.toUpperCase(), 128, 28);

        ctx.fillStyle = '#7e8eab';
        ctx.font = '12px "Share Tech Mono", monospace';
        ctx.fillText(nodeAddr, 128, 48);

        const texture = new THREE.CanvasTexture(canvas);
        const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.scale.set(5, 1.25, 1);
        return sprite;
    },

    update(deltaTime) {
        if (window.QCoreState.settings.reducedMotion) return;

        // Rotate event markers slowly along Y axis
        this.eventMarkers.forEach(m => {
            m.mesh.rotation.y += deltaTime * 0.8;
        });
    }
};
