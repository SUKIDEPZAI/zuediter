export const KEYFRAME_PROPERTIES = [
  { key: "positionX", label: "Vị trí X", defaultValue: 0, min: -1920, max: 1920, step: 1 },
  { key: "positionY", label: "Vị trí Y", defaultValue: 0, min: -1080, max: 1080, step: 1 },
  { key: "scaleX", label: "Tỷ lệ X", defaultValue: 1, min: 0.1, max: 5, step: 0.05 },
  { key: "scaleY", label: "Tỷ lệ Y", defaultValue: 1, min: 0.1, max: 5, step: 0.05 },
  { key: "rotation", label: "Xoay (°)", defaultValue: 0, min: -360, max: 360, step: 1 },
  { key: "opacity", label: "Độ mờ", defaultValue: 1, min: 0, max: 1, step: 0.02 },
  { key: "volume", label: "Âm lượng", defaultValue: 1, min: 0, max: 2, step: 0.05 },
  { key: "blur", label: "Làm mờ", defaultValue: 0, min: 0, max: 40, step: 0.5 },
];

export const EASING_OPTIONS = [
  { value: "linear", label: "Linear" },
  { value: "easeIn", label: "Ease In" },
  { value: "easeOut", label: "Ease Out" },
  { value: "easeInOut", label: "Ease In Out" },
  { value: "cubicBezier", label: "Cubic Bezier" },
];

export function applyEasing(t, easing = "linear") {
  const u = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  switch (easing) {
    case "easeIn":
      return u * u;
    case "easeOut":
      return 1 - (1 - u) * (1 - u);
    case "easeInOut":
      return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    case "cubicBezier":
      return u * u * (3 - 2 * u);
    default:
      return u;
  }
}

export function evaluateKeyframeProperty(keyframes, property, localTime, defaultValue) {
  const matching = (keyframes || [])
    .filter((kf) => kf.property === property && Number.isFinite(kf.time) && Number.isFinite(kf.value))
    .sort((a, b) => a.time - b.time);

  if (!matching.length) return defaultValue;
  if (localTime <= matching[0].time) return matching[0].value;
  const last = matching[matching.length - 1];
  if (localTime >= last.time) return last.value;

  for (let i = 0; i < matching.length - 1; i++) {
    const k0 = matching[i];
    const k1 = matching[i + 1];
    if (localTime >= k0.time && localTime <= k1.time) {
      const span = k1.time - k0.time;
      if (span <= 1e-9) return k1.value;
      const rawT = (localTime - k0.time) / span;
      const eased = applyEasing(rawT, k1.easing || "linear");
      return k0.value + (k1.value - k0.value) * eased;
    }
  }
  return defaultValue;
}

export function evaluateClipAnimatedValues(clip, localTime) {
  const tr = clip.transform || {};
  const kfs = clip.keyframes || [];
  return {
    positionX: evaluateKeyframeProperty(kfs, "positionX", localTime, tr.x ?? 0),
    positionY: evaluateKeyframeProperty(kfs, "positionY", localTime, tr.y ?? 0),
    scaleX: evaluateKeyframeProperty(kfs, "scaleX", localTime, tr.scaleX ?? 1),
    scaleY: evaluateKeyframeProperty(kfs, "scaleY", localTime, tr.scaleY ?? 1),
    rotation: evaluateKeyframeProperty(kfs, "rotation", localTime, tr.rotation ?? 0),
    opacity: evaluateKeyframeProperty(kfs, "opacity", localTime, clip.opacity ?? 1),
    volume: evaluateKeyframeProperty(kfs, "volume", localTime, clip.volume ?? 1),
    blur: evaluateKeyframeProperty(kfs, "blur", localTime, 0),
  };
}

export function upsertKeyframe(keyframes = [], { time, property, value, easing = "easeInOut" }) {
  const cleanTime = Math.max(0, Number(time.toFixed(3)));
  const next = [...keyframes];
  const idx = next.findIndex((kf) => kf.property === property && Math.abs(kf.time - cleanTime) < 0.03);
  if (idx >= 0) {
    next[idx] = { ...next[idx], value, easing };
  } else {
    next.push({
      id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      time: cleanTime,
      property,
      value,
      easing,
    });
  }
  return next.sort((a, b) => a.time - b.time);
}

export function removeKeyframeById(keyframes = [], id) {
  return keyframes.filter((kf) => kf.id !== id);
}

export function findAdjacentKeyframe(keyframes = [], property, localTime, direction = 1) {
  const matching = keyframes
    .filter((kf) => kf.property === property)
    .sort((a, b) => a.time - b.time);
  if (direction < 0) {
    return [...matching].reverse().find((kf) => kf.time < localTime - 0.02) || null;
  }
  return matching.find((kf) => kf.time > localTime + 0.02) || null;
}
