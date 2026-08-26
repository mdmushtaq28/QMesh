/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-quantum-core.js
 * Description: 3D Central Quantum Security Core with 5 rotating cryptographic rings and floating metrics.
 */

window.QCoreQuantumCore = {
    group: null,
    innerSphere: null,
    rings: [],
    metricSprite: null,
    canvasCtx: null,
    canvasTexture: null,

    init(scene) {
        this.group = new THREE.Group();
        this.group.position.set(0, 0, 0);

        // Inner glowing core sphere
        const coreGeo = new THREE.SphereGeometry(3.5, 32, 32);
        const coreMat = new THREE.MeshStandardMaterial({
            color: 0x00f2fe,
            emissive: 0x00f2fe,
            emissiveIntensity: 0.8,
            roughness: 0.2,
            metalness: 0.8
        });
        this.innerSphere = new THREE.Mesh(coreGeo, coreMat);
        this.group.add(this.innerSphere);

        // Outer wireframe cage
        const cageGeo = new THREE.IcosahedronGeometry(4.8, 2);
        const cageMat = new THREE.MeshBasicMaterial({
            color: 0x00f2fe,
            wireframe: true,
            transparent: true,
            opacity: 0.35
        });
        const cageMesh = new THREE.Mesh(cageGeo, cageMat);
        this.group.add(cageMesh);

        // 5 Concentric Rotating Cryptographic Rings
        const ringConfigs = [
            { radius: 6.5, color: 0x00f2fe, speed: 0.4, axis: new THREE.Vector3(1, 0.2, 0), label: "Post-Quantum Encryption" },
            { radius: 8.0, color: 0x10b981, speed: -0.3, axis: new THREE.Vector3(0.2, 1, 0.2), label: "ML-KEM-768 Handshake" },
            { radius: 9.5, color: 0x3b82f6, speed: 0.25, axis: new THREE.Vector3(0.5, 0.5, 1), label: "ML-DSA-44 Verification" },
            { radius: 11.0, color: 0x8b5cf6, speed: -0.35, axis: new THREE.Vector3(1, 1, 0.2), label: "Fault-Tolerance Ring" },
            { radius: 12.5, color: 0x00f2fe, speed: 0.15, axis: new THREE.Vector3(0.1, 1, 0.8), label: "Network Resilience Ring" }
        ];

        ringConfigs.forEach(cfg => {
            const ringGroup = new THREE.Group();
            
            // Torus Geometry for Ring
            const torusGeo = new THREE.TorusGeometry(cfg.radius, 0.12, 16, 100);
            const torusMat = new THREE.MeshStandardMaterial({
                color: cfg.color,
                emissive: cfg.color,
                emissiveIntensity: 0.5,
                roughness: 0.3,
                metalness: 0.9
            });
            const torusMesh = new THREE.Mesh(torusGeo, torusMat);
            ringGroup.add(torusMesh);

            // Adding tiny node markers along ring
            const markerCount = 6;
            for (let i = 0; i < markerCount; i++) {
                const angle = (i / markerCount) * Math.PI * 2;
                const mGeo = new THREE.SphereGeometry(0.25, 8, 8);
                const mMat = new THREE.MeshBasicMaterial({ color: cfg.color });
                const marker = new THREE.Mesh(mGeo, mMat);
                marker.position.set(Math.cos(angle) * cfg.radius, Math.sin(angle) * cfg.radius, 0);
                ringGroup.add(marker);
            }

            // Set initial axis orientation
            ringGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), cfg.axis.clone().normalize());

            this.group.add(ringGroup);
            this.rings.push({ group: ringGroup, speed: cfg.speed, axis: cfg.axis });
        });

        // Create Physical 3D Metric Sprite floating inside/above Core
        this.createPhysical3DMetrics();

        scene.add(this.group);
    },

    createPhysical3DMetrics() {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 256;
        this.canvasCtx = canvas.getContext('2d');

        this.canvasTexture = new THREE.CanvasTexture(canvas);
        const spriteMat = new THREE.SpriteMaterial({
            map: this.canvasTexture,
            transparent: true,
            depthTest: false
        });
        this.metricSprite = new THREE.Sprite(spriteMat);
        this.metricSprite.position.set(0, 7.5, 0);
        this.metricSprite.scale.set(12, 6, 1);
        this.group.add(this.metricSprite);

        this.updateMetricCanvas(98.7);
    },

    updateMetricCanvas(integrityVal) {
        if (!this.canvasCtx) return;
        const ctx = this.canvasCtx;
        ctx.clearRect(0, 0, 512, 256);

        // Draw translucent background panel
        ctx.fillStyle = 'rgba(5, 12, 25, 0.85)';
        ctx.strokeStyle = '#00f2fe';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(10, 10, 492, 236, 16);
        ctx.fill();
        ctx.stroke();

        // Title
        ctx.fillStyle = '#7e8eab';
        ctx.font = 'bold 24px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('QUANTUM CORE // INTEGRITY', 256, 60);

        // Value
        const valStr = `${(integrityVal || 100.0).toFixed(1)}%`;
        ctx.fillStyle = integrityVal < 80 ? '#ef4444' : (integrityVal < 95 ? '#f59e0b' : '#00f2fe');
        ctx.font = 'bold 72px "Outfit", sans-serif';
        ctx.fillText(valStr, 256, 145);

        // Subtitle
        ctx.fillStyle = '#10b981';
        ctx.font = 'bold 22px "Share Tech Mono", monospace';
        ctx.fillText('POST-QUANTUM SECURED', 256, 195);

        this.canvasTexture.needsUpdate = true;
    },

    update(deltaTime) {
        if (window.QCoreState.settings.reducedMotion) return;

        // Rotate core inner sphere & cage
        if (this.innerSphere) {
            this.innerSphere.rotation.y += deltaTime * 0.3;
        }

        // Rotate rings along their axes
        this.rings.forEach(r => {
            r.group.rotation.z += deltaTime * r.speed;
        });

        // Dynamic integrity color transition
        const integrity = window.QCoreState.systemIntegrity;
        this.updateMetricCanvas(integrity);

        // Pulse core light according to integrity
        if (this.innerSphere && this.innerSphere.material) {
            const emissiveInt = 0.6 + Math.sin(Date.now() * 0.003) * 0.25;
            this.innerSphere.material.emissiveIntensity = emissiveInt;
        }
    }
};
