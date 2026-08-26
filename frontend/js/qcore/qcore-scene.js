/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-scene.js
 * Description: 3D Environment initialization, spatial lighting, volumetric haze, and bloom pipeline.
 */

window.QCoreScene = {
    scene: null,
    camera: null,
    renderer: null,
    composer: null,
    bloomPass: null,
    
    // Environment objects
    gridFloor: null,
    dustParticles: null,
    coreLight: null,

    init(containerElement) {
        // Scene setup
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x050811);
        this.scene.fog = new THREE.FogExp2(0x050811, 0.007);

        // Camera setup
        const aspect = containerElement.clientWidth / containerElement.clientHeight;
        this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 1000);
        this.camera.position.set(0, 35, 75);

        // WebGL Renderer setup
        this.renderer = new THREE.WebGLRenderer({
            canvas: document.getElementById('qcore-canvas'),
            antialias: true,
            alpha: false,
            powerPreference: "high-performance"
        });
        this.renderer.setSize(containerElement.clientWidth, containerElement.clientHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.25;

        // Lighting setup
        this.setupLighting();

        // Environment graphics
        this.createHolographicFloor();
        this.createAtmosphereHaze();

        // Postprocessing setup (Unreal Bloom)
        this.setupPostProcessing(containerElement);

        // Window resize event
        window.addEventListener('resize', () => this.onWindowResize(containerElement));
    },

    setupLighting() {
        // Ambient Navy fill light
        const ambientLight = new THREE.AmbientLight(0x0a1428, 1.8);
        this.scene.add(ambientLight);

        // Primary Cyan Key Light
        const keyLight = new THREE.DirectionalLight(0x00f2fe, 1.5);
        keyLight.position.set(30, 50, 40);
        this.scene.add(keyLight);

        // Rim Blue Spotlight
        const rimLight = new THREE.DirectionalLight(0x3b82f6, 1.0);
        rimLight.position.set(-40, -20, -30);
        this.scene.add(rimLight);

        // Quantum Core Inner Point Light
        this.coreLight = new THREE.PointLight(0x00f2fe, 3.5, 60);
        this.coreLight.position.set(0, 0, 0);
        this.scene.add(this.coreLight);
    },

    createHolographicFloor() {
        const group = new THREE.Group();

        // Grid lines geometry
        const size = 160;
        const divisions = 40;
        const gridHelper = new THREE.GridHelper(size, divisions, 0x00f2fe, 0x0a2240);
        gridHelper.position.y = -12;
        gridHelper.material.transparent = true;
        gridHelper.material.opacity = 0.35;
        group.add(gridHelper);

        // Concentric Holographic Ring Floor Mesh
        const ringGeo = new THREE.RingGeometry(1, 75, 64);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0x00f2fe,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.08,
            wireframe: true
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2;
        ringMesh.position.y = -11.9;
        group.add(ringMesh);

        this.gridFloor = group;
        this.scene.add(group);
    },

    createAtmosphereHaze() {
        const particleCount = 200;
        const geometry = new THREE.BufferGeometry();
        const positions = new Float32Array(particleCount * 3);

        for (let i = 0; i < particleCount * 3; i += 3) {
            positions[i] = (Math.random() - 0.5) * 160;
            positions[i + 1] = (Math.random() - 0.5) * 80;
            positions[i + 2] = (Math.random() - 0.5) * 160;
        }

        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

        const material = new THREE.PointsMaterial({
            color: 0x00f2fe,
            size: 0.6,
            transparent: true,
            opacity: 0.4,
            blending: THREE.AdditiveBlending
        });

        this.dustParticles = new THREE.Points(geometry, material);
        this.scene.add(this.dustParticles);
    },

    setupPostProcessing(containerElement) {
        try {
            const renderPass = new THREE.RenderPass(this.scene, this.camera);
            
            const aspect = containerElement.clientWidth / containerElement.clientHeight;
            const res = new THREE.Vector2(containerElement.clientWidth, containerElement.clientHeight);
            
            this.bloomPass = new THREE.UnrealBloomPass(res, 1.2, 0.4, 0.85);
            this.bloomPass.threshold = 0.2;
            this.bloomPass.strength = 0.9;
            this.bloomPass.radius = 0.5;

            this.composer = new THREE.EffectComposer(this.renderer);
            this.composer.addPass(renderPass);
            this.composer.addPass(this.bloomPass);
        } catch (e) {
            console.warn("[QCoreScene] Post-processing setup fallback:", e);
            this.composer = null;
        }
    },

    update(deltaTime) {
        // Slow atmosphere haze rotation
        if (this.dustParticles && !window.QCoreState.settings.reducedMotion) {
            this.dustParticles.rotation.y += deltaTime * 0.02;
        }

        // Pulse core light slightly based on state
        if (this.coreLight) {
            const threat = window.QCoreState.threatLevel;
            let targetColor = 0x00f2fe; // Cyan
            if (threat === "ATTACK" || threat === "PARTITION") targetColor = 0xef4444; // Red
            else if (threat === "DEGRADED") targetColor = 0xf59e0b; // Amber
            else if (threat === "RECOVERY") targetColor = 0x3b82f6; // Blue

            this.coreLight.color.lerp(new THREE.Color(targetColor), 0.05);
        }
    },

    render() {
        if (this.composer && window.QCoreState.settings.bloomEnabled) {
            this.composer.render();
        } else {
            this.renderer.render(this.scene, this.camera);
        }
    },

    onWindowResize(containerElement) {
        const width = containerElement.clientWidth;
        const height = containerElement.clientHeight;

        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();

        this.renderer.setSize(width, height);
        if (this.composer) {
            this.composer.setSize(width, height);
        }
    }
};
