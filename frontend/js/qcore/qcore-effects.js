/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-effects.js
 * Description: GPU particle effects engine for explosions, shockwaves, and recovery waves.
 */

window.QCoreEffects = {
    group: null,
    activeEffects: [],

    init(scene) {
        this.group = new THREE.Group();
        scene.add(this.group);
    },

    spawnExplosion(pos, colorHex = 0xef4444, particleCount = 30) {
        const pGroup = new THREE.Group();
        pGroup.position.copy(pos);

        const geometry = new THREE.BufferGeometry();
        const positions = new Float32Array(particleCount * 3);
        const velocities = [];

        for (let i = 0; i < particleCount; i++) {
            positions[i * 3] = 0;
            positions[i * 3 + 1] = 0;
            positions[i * 3 + 2] = 0;

            const dir = new THREE.Vector3(
                (Math.random() - 0.5) * 2,
                (Math.random() - 0.5) * 2,
                (Math.random() - 0.5) * 2
            ).normalize().multiplyScalar(8 + Math.random() * 8);

            velocities.push(dir);
        }

        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

        const material = new THREE.PointsMaterial({
            color: colorHex,
            size: 0.8,
            transparent: true,
            opacity: 1.0,
            blending: THREE.AdditiveBlending
        });

        const pSystem = new THREE.Points(geometry, material);
        pGroup.add(pSystem);
        this.group.add(pGroup);

        this.activeEffects.push({
            group: pGroup,
            pSystem,
            velocities,
            positions,
            life: 1.0,
            decay: 1.8
        });
    },

    spawnShieldImpact(pos, colorHex = 0xef4444) {
        const ringGeo = new THREE.RingGeometry(0.1, 4.0, 32);
        const ringMat = new THREE.MeshBasicMaterial({
            color: colorHex,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.position.copy(pos);
        ringMesh.lookAt(window.QCoreCamera.camera.position);

        this.group.add(ringMesh);

        this.activeEffects.push({
            mesh: ringMesh,
            isRing: true,
            scale: 0.1,
            maxScale: 2.5,
            life: 1.0,
            decay: 2.2
        });
    },

    spawnRecoveryWave(centerPos = new THREE.Vector3(0, 0, 0)) {
        const waveGeo = new THREE.RingGeometry(0.5, 2.0, 64);
        const waveMat = new THREE.MeshBasicMaterial({
            color: 0x3b82f6, // Electric Blue
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.8
        });
        const waveMesh = new THREE.Mesh(waveGeo, waveMat);
        waveMesh.position.copy(centerPos);
        waveMesh.rotation.x = Math.PI / 2;

        this.group.add(waveMesh);

        this.activeEffects.push({
            mesh: waveMesh,
            isRing: true,
            scale: 1.0,
            maxScale: 25.0,
            life: 1.0,
            decay: 0.8
        });
    },

    update(deltaTime) {
        if (window.QCoreState.settings.reducedMotion) return;

        for (let i = this.activeEffects.length - 1; i >= 0; i--) {
            const fx = this.activeEffects[i];
            fx.life -= deltaTime * fx.decay;

            if (fx.life <= 0) {
                if (fx.group) this.group.remove(fx.group);
                if (fx.mesh) this.group.remove(fx.mesh);
                this.activeEffects.splice(i, 1);
                continue;
            }

            if (fx.isRing) {
                fx.scale += deltaTime * 12.0;
                fx.mesh.scale.set(fx.scale, fx.scale, fx.scale);
                fx.mesh.material.opacity = fx.life * 0.8;
            } else if (fx.pSystem) {
                const attr = fx.pSystem.geometry.attributes.position;
                const posArr = attr.array;

                for (let k = 0; k < fx.velocities.length; k++) {
                    const vel = fx.velocities[k];
                    posArr[k * 3] += vel.x * deltaTime;
                    posArr[k * 3 + 1] += vel.y * deltaTime;
                    posArr[k * 3 + 2] += vel.z * deltaTime;
                }
                attr.needsUpdate = true;
                fx.pSystem.material.opacity = fx.life;
            }
        }
    }
};
