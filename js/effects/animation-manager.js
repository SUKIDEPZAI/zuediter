import { isTouchDevice, shouldReduceMotion } from "../utils/reduced-motion.js";
import { TRANSITION_PRESETS } from "./transition-presets.js";

export class AnimationManager {
  constructor({ configStore, maxConcurrent = 32 } = {}) {
    this.configStore = configStore;
    this.maxConcurrent = maxConcurrent;
    this.activeByGroup = new Map(); // group -> Set<Animation>
    this.activeCount = 0;
  }

  animate(el, presetName, {
    group = "default",
    delay = 0,
    duration = null,
    easing = null,
    customKeyframes = null,
  } = {}) {
    if (!el || typeof el.animate !== "function") {
      return { finished: Promise.resolve(), cancel() {} };
    }

    const cfg = this.configStore?.get() || { enabled: true, intensity: 1, speed: "normal" };
    if (shouldReduceMotion(cfg)) {
      return { finished: Promise.resolve(), cancel() {} };
    }

    if (this.activeCount >= this.maxConcurrent) {
      return { finished: Promise.resolve(), cancel() {} };
    }

    const preset = TRANSITION_PRESETS[presetName] || TRANSITION_PRESETS.fadeIn;
    const baseDur = duration ?? preset.duration;
    const finalDur = Math.max(16, this.configStore ? this.configStore.getDuration(baseDur) : baseDur);
    const mobile = isTouchDevice();
    const frames = customKeyframes || preset.keyframes(cfg.intensity ?? 1, mobile);

    const anim = el.animate(frames, {
      duration: finalDur,
      delay: Math.max(0, delay),
      easing: easing || preset.easing || "ease-out",
      fill: "both",
    });

    if (!this.activeByGroup.has(group)) {
      this.activeByGroup.set(group, new Set());
    }
    const set = this.activeByGroup.get(group);
    set.add(anim);
    this.activeCount++;

    const cleanup = () => {
      if (set.delete(anim)) {
        this.activeCount = Math.max(0, this.activeCount - 1);
      }
    };
    anim.finished.then(cleanup, cleanup);
    return anim;
  }

  cancelGroup(group) {
    const set = this.activeByGroup.get(group);
    if (!set) return;
    for (const anim of [...set]) {
      try {
        anim.cancel();
      } catch {}
    }
    this.activeCount = Math.max(0, this.activeCount - set.size);
    set.clear();
  }

  cancelAll() {
    for (const group of [...this.activeByGroup.keys()]) {
      this.cancelGroup(group);
    }
  }
}
