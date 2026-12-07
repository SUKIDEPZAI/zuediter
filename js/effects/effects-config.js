export const UI_EFFECTS_STORAGE_KEY = "zu-editer-ui-effects";

export const SPEED_MULTIPLIERS = {
  slow: 1.5,
  normal: 1.0,
  fast: 0.6,
  instant: 0,
};

export const DEFAULT_UI_EFFECTS_CONFIG = {
  enabled: true,
  speed: "normal", // "slow" | "normal" | "fast" | "instant"
  intensity: 1.0, // 0.2 .. 1.4
  cardAnimation: true,
  tabTransition: true,
  visibilityReturnAnimation: true,
  cursorEffects: "subtle", // "off" | "subtle"
  reducedMotion: "auto", // "auto" | "on" | "off"
};

export class UIEffectsConfigStore {
  constructor({ storage = globalThis.localStorage } = {}) {
    this.storage = storage;
    this.config = this.load();
    this.listeners = new Set();
  }

  load() {
    try {
      const raw = this.storage?.getItem(UI_EFFECTS_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_UI_EFFECTS_CONFIG };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_UI_EFFECTS_CONFIG,
        ...parsed,
        intensity: Number.isFinite(parsed.intensity)
          ? Math.max(0.2, Math.min(1.4, parsed.intensity))
          : 1.0,
      };
    } catch {
      return { ...DEFAULT_UI_EFFECTS_CONFIG };
    }
  }

  save(patch = {}) {
    this.config = {
      ...this.config,
      ...patch,
      intensity: Number.isFinite(patch.intensity ?? this.config.intensity)
        ? Math.max(0.2, Math.min(1.4, patch.intensity ?? this.config.intensity))
        : 1.0,
    };
    try {
      this.storage?.setItem(UI_EFFECTS_STORAGE_KEY, JSON.stringify(this.config));
    } catch {}
    for (const fn of this.listeners) {
      try {
        fn(this.config);
      } catch {}
    }
    return this.config;
  }

  get() {
    return this.config;
  }

  getDuration(baseMs) {
    const mult = SPEED_MULTIPLIERS[this.config.speed] ?? 1.0;
    return Math.round(baseMs * mult);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
