import { captureFlipSnapshot, playFlipAnimation } from "./flip-animation.js";
import { animateStagger } from "./stagger-animation.js";
import { shouldReduceMotion } from "../utils/reduced-motion.js";

export class VisibilityManager {
  constructor({
    doc = globalThis.document,
    configStore,
    animationManager,
    getUiState = () => ({}),
    restoreUiState = () => {},
    getCardElements = () => [],
    getReturnContainer = () => null,
    isBusy = () => false,
    minAwayMs = 250,
  } = {}) {
    this.doc = doc;
    this.configStore = configStore;
    this.anim = animationManager;
    this.getUiState = getUiState;
    this.restoreUiState = restoreUiState;
    this.getCardElements = getCardElements;
    this.getReturnContainer = getReturnContainer;
    this.isBusy = isBusy;
    this.minAwayMs = minAwayMs;

    this.hiddenAt = null;
    this.snapshot = null;
    this.firstRects = null;
    this.isReturning = false;
    this._bound = false;
    this._onVisibilityChange = () => this.handleVisibilityChange();
  }

  init() {
    if (this._bound || !this.doc) return;
    this._bound = true;
    this.doc.addEventListener("visibilitychange", this._onVisibilityChange);
  }

  destroy() {
    if (!this._bound || !this.doc) return;
    this._bound = false;
    this.doc.removeEventListener("visibilitychange", this._onVisibilityChange);
  }

  handleVisibilityChange() {
    if (!this.doc) return;
    if (this.doc.visibilityState === "hidden") {
      this.onHidden();
    } else if (this.doc.visibilityState === "visible") {
      this.onVisible();
    }
  }

  onHidden() {
    this.hiddenAt = Date.now();
    this.snapshot = this.getUiState();
    this.firstRects = captureFlipSnapshot(this.getCardElements());
    // Cancel non-essential UI animations while leaving video/audio/export untouched
    this.anim?.cancelGroup("visibility");
    this.anim?.cancelGroup("stagger");
  }

  onVisible() {
    if (this.isReturning || this.hiddenAt === null) return;
    const awayDuration = Date.now() - this.hiddenAt;
    this.hiddenAt = null;

    if (awayDuration < this.minAwayMs) return;

    const cfg = this.configStore?.get() || {};
    if (!cfg.visibilityReturnAnimation || shouldReduceMotion(cfg)) {
      if (this.snapshot) this.restoreUiState(this.snapshot);
      return;
    }

    if (this.isBusy()) {
      return;
    }

    this.isReturning = true;
    try {
      if (this.snapshot) {
        this.restoreUiState(this.snapshot);
      }

      const container = this.getReturnContainer();
      if (container) {
        this.anim?.animate(container, "blurIn", { group: "visibility", duration: 280 });
      }

      const cards = this.getCardElements();
      const flipMovedCount = this.firstRects
        ? playFlipAnimation(cards, this.firstRects, { animationManager: this.anim, group: "visibility" })
        : 0;

      // If layout didn't change, play a subtle stagger reveal on visible cards without scrambling order
      if (flipMovedCount === 0 && cfg.cardAnimation !== false && cards.length) {
        animateStagger(cards, {
          animationManager: this.anim,
          preset: "staggerReveal",
          group: "visibility",
          staggerMs: 40,
          duration: 260,
        });
      }
    } finally {
      this.firstRects = null;
      this.snapshot = null;
      setTimeout(() => {
        this.isReturning = false;
      }, 360);
    }
  }
}
