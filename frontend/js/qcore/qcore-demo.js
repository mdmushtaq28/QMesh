/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-demo.js
 * Description: Interactive MISSION DEMO presentation controller reacting to live backend state changes.
 */

window.QCoreDemo = {
    isRunning: false,
    currentStepIndex: 0,
    bannerEl: null,
    stepTextEl: null,
    timer: null,

    demoSteps: [
        {
            name: "INITIALIZING DEMO",
            action: async () => {
                window.QCoreCamera.setOverview();
                return true;
            }
        },
        {
            name: "1/5 — OBSERVING HEALTHY MESH TOPOLOGY",
            action: async () => {
                await new Promise(r => setTimeout(r, 3000));
                return true;
            }
        },
        {
            name: "2/5 — INJECTING BYZANTINE PACKET ATTACK",
            action: async () => {
                const prevByz = window.QCoreState.metrics?.byzantine_injected || 0;
                await window.QCoreAPI.triggerAttack('byzantine');
                
                // Wait for backend metrics to update
                let attempts = 0;
                while (attempts < 10) {
                    await new Promise(r => setTimeout(r, 800));
                    if ((window.QCoreState.metrics?.byzantine_injected || 0) > prevByz) {
                        return true;
                    }
                    attempts++;
                }
                return true;
            }
        },
        {
            name: "3/5 — FORGING HMAC HEARTBEAT AUTHENTICATION",
            action: async () => {
                const prevForged = window.QCoreState.metrics?.forged_sent || 0;
                await window.QCoreAPI.triggerAttack('forged_heartbeat');

                let attempts = 0;
                while (attempts < 10) {
                    await new Promise(r => setTimeout(r, 800));
                    if ((window.QCoreState.metrics?.forged_sent || 0) > prevForged) {
                        return true;
                    }
                    attempts++;
                }
                return true;
            }
        },
        {
            name: "4/5 — TRIGGERING SWARM NETWORK PARTITION",
            action: async () => {
                await window.QCoreAPI.triggerAttack('partition');
                await new Promise(r => setTimeout(r, 5000));
                return true;
            }
        },
        {
            name: "5/5 — DEMONSTRATING ERASURE RECOVERY & RESILIENCE SCORE",
            action: async () => {
                window.QCoreHUD.openResilienceModal();
                await new Promise(r => setTimeout(r, 4000));
                return true;
            }
        }
    ],

    init() {
        this.bannerEl = document.getElementById('demo-banner');
        this.stepTextEl = document.getElementById('demo-step-text');
        document.getElementById('btn-stop-demo')?.addEventListener('click', () => this.stopDemo());
    },

    async startDemo() {
        if (this.isRunning) return;
        this.isRunning = true;
        window.QCoreState.demoMode = true;
        if (this.bannerEl) this.bannerEl.classList.add('active');

        for (let i = 0; i < this.demoSteps.length; i++) {
            if (!this.isRunning) break;
            this.currentStepIndex = i;
            const step = this.demoSteps[i];

            if (this.stepTextEl) this.stepTextEl.innerText = step.name;
            try {
                await step.action();
            } catch (e) {
                console.warn("[QCoreDemo] Demo step error:", e);
            }
        }

        this.stopDemo();
    },

    stopDemo() {
        this.isRunning = false;
        window.QCoreState.demoMode = false;
        if (this.bannerEl) this.bannerEl.classList.remove('active');
    }
};
