import { isTouchDevice, shouldReduceMotion } from "../utils/reduced-motion.js";

export class InteractionEffects {
  constructor({ doc = globalThis.document, configStore } = {}) {
    this.doc = doc;
    this.configStore = configStore;
    this._bound = false;
    this._onPointerDown = (e) => this.handlePointerDown(e);
  }

  init() {
    if (this._bound || !this.doc) return;
    this._bound = true;
    this.doc.addEventListener("pointerdown", this._onPointerDown, { passive: true });
    this.syncDocumentAttribute();
    this.configStore?.subscribe(() => this.syncDocumentAttribute());
  }

  destroy() {
    if (!this._bound || !this.doc) return;
    this._bound = false;
    this.doc.removeEventListener("pointerdown", this._onPointerDown);
  }

  syncDocumentAttribute() {
    if (!this.doc?.documentElement) return;
    const cfg = this.configStore?.get() || {};
    if (!cfg.enabled || cfg.speed === "instant" || cfg.reducedMotion === "on") {
      this.doc.documentElement.setAttribute("data-ui-animations", "off");
    } else if (cfg.reducedMotion === "off") {
      this.doc.documentElement.setAttribute("data-ui-animations", "on");
    } else {
      this.doc.documentElement.setAttribute("data-ui-animations", "auto");
    }
  }

  handlePointerDown(event) {
    const cfg = this.configStore?.get() || {};
    if (cfg.cursorEffects === "off" || shouldReduceMotion(cfg)) return;
    // Do not add extra visual press feedback on touch devices if coarse pointer or during timeline clip drag
    if (event.target?.closest?.(".clip")) return;
    const target = event.target?.closest?.(".btn, .side-tab, .ai-tool-pill, .tool-btn, .inspector-tab");
    if (!target || target.disabled) return;
    if (isTouchDevice() && cfg.cursorEffects !== "subtle") return;

    target.classList.add("zu-press-active");
    setTimeout(() => target.classList.remove("zu-press-active"), 130);
  }
}
