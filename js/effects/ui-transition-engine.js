import { resolveContentTransition } from "./transition-presets.js";
import { animateStagger } from "./stagger-animation.js";
import { shouldReduceMotion } from "../utils/reduced-motion.js";

export class UITransitionEngine {
  constructor({ configStore, animationManager }) {
    this.configStore = configStore;
    this.anim = animationManager;
    this.currentPanel = "media";
  }

  transitionPanel(fromPanel, toPanel, panelEl, cardElements = []) {
    this.currentPanel = toPanel;
    const cfg = this.configStore?.get() || {};
    if (!cfg.tabTransition || shouldReduceMotion(cfg)) return;

    this.anim.cancelGroup("panel");
    this.anim.cancelGroup("stagger");

    const plan = resolveContentTransition(fromPanel, toPanel);
    if (panelEl) {
      this.anim.animate(panelEl, plan.enter, { group: "panel" });
    }
    if (cfg.cardAnimation !== false && cardElements.length) {
      animateStagger(cardElements, {
        animationManager: this.anim,
        preset: plan.cardPreset,
        group: "stagger",
        staggerMs: 38,
      });
    }
  }

  animateCardsReveal(cardElements = [], preset = "staggerReveal") {
    const cfg = this.configStore?.get() || {};
    if (!cfg.cardAnimation || shouldReduceMotion(cfg) || !cardElements.length) return;
    animateStagger(cardElements, {
      animationManager: this.anim,
      preset,
      group: "stagger",
      staggerMs: 35,
    });
  }

  animateModalOpen(modalCardEl) {
    const cfg = this.configStore?.get() || {};
    if (!modalCardEl || shouldReduceMotion(cfg)) return;
    this.anim.animate(modalCardEl, "morphTransition", { group: "modal", duration: 240 });
  }
}
