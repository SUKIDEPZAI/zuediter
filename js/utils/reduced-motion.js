export function getOsReducedMotion() {
  if (typeof globalThis.matchMedia !== "function") return false;
  try {
    return globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function isTouchDevice() {
  if (typeof globalThis.matchMedia !== "function") return false;
  try {
    return globalThis.matchMedia("(hover: none) and (pointer: coarse)").matches;
  } catch {
    return false;
  }
}

export function shouldReduceMotion(config = {}) {
  if (config.enabled === false) return true;
  if (config.speed === "instant") return true;
  if (config.reducedMotion === "on") return true;
  if (config.reducedMotion === "off") return false;
  return getOsReducedMotion();
}
