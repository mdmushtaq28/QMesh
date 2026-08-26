/**
 * Q-CORE // QUANTUM RESILIENCE ORCHESTRATOR
 * Module: qcore-intro.js
 * Description: Cinematic startup initialization sequence with instant skip support.
 */

window.QCoreIntro = {
    overlayEl: null,
    stepEls: [],
    timer: null,

    init() {
        this.overlayEl = document.getElementById('intro-overlay');
        this.stepEls = Array.from(document.querySelectorAll('.intro-step'));

        document.getElementById('btn-skip-intro')?.addEventListener('click', () => {
            this.finishIntro();
        });

        this.startSequence();
    },

    startSequence() {
        if (!this.overlayEl || window.QCoreState.settings.reducedMotion) {
            this.finishIntro();
            return;
        }

        let idx = 0;
        const stepDelay = 650; // Total sequence ~4.5 seconds

        const nextStep = () => {
            if (idx >= this.stepEls.length) {
                setTimeout(() => this.finishIntro(), 600);
                return;
            }

            const el = this.stepEls[idx];
            el.classList.add('active');
            if (idx > 0) {
                this.stepEls[idx - 1].classList.add('done');
            }

            idx++;
            this.timer = setTimeout(nextStep, stepDelay);
        };

        nextStep();
    },

    finishIntro() {
        if (this.timer) clearTimeout(this.timer);
        if (this.overlayEl) {
            this.overlayEl.classList.add('hidden');
        }
        window.QCoreState.introActive = false;
        window.QCoreState.notify('intro_finished', {});
    }
};
