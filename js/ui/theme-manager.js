export const THEME_STORAGE_KEY = "zu-editer-theme";
export const VALID_THEMES = new Set(["dark", "light"]);

const THEME_COLORS = {
  dark: "#080D16",
  light: "#F2F7FC",
};

export class ThemeManager {
  constructor({
    storage = globalThis.localStorage,
    doc = globalThis.document,
    onChange = null,
  } = {}) {
    this.storage = storage;
    this.doc = doc;
    this.listeners = new Set();
    if (typeof onChange === "function") this.listeners.add(onChange);
    this.theme = "dark";
  }

  init() {
    this.restorePreference();
    this.applyTheme(this.theme);
    return this.theme;
  }

  getTheme() {
    return this.theme;
  }

  setTheme(nextTheme) {
    const normalized = VALID_THEMES.has(nextTheme) ? nextTheme : "dark";
    this.theme = normalized;
    this.savePreference(normalized);
    this.applyTheme(normalized);
    for (const fn of this.listeners) {
      try {
        fn(normalized);
      } catch {}
    }
    return normalized;
  }

  toggleTheme() {
    return this.setTheme(this.theme === "dark" ? "light" : "dark");
  }

  savePreference(theme) {
    try {
      this.storage?.setItem(THEME_STORAGE_KEY, theme);
    } catch {}
  }

  restorePreference() {
    try {
      const saved = this.storage?.getItem(THEME_STORAGE_KEY) || this.storage?.getItem("bk-edit-theme");
      this.theme = VALID_THEMES.has(saved) ? saved : "dark";
    } catch {
      this.theme = "dark";
    }
    return this.theme;
  }

  applyTheme(theme) {
    if (!this.doc?.documentElement) return;
    this.doc.documentElement.setAttribute("data-theme", theme);
    const meta = this.doc.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", THEME_COLORS[theme] || THEME_COLORS.dark);
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
