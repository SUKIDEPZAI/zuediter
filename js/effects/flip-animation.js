export function captureFlipSnapshot(elements) {
  const map = new Map();
  for (const el of elements || []) {
    if (!el || typeof el.getBoundingClientRect !== "function") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      map.set(el, { left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    }
  }
  return map;
}

export function computeFlipDelta(firstRect, lastRect) {
  if (!firstRect || !lastRect || !lastRect.width || !lastRect.height) return null;
  const dx = firstRect.left - lastRect.left;
  const dy = firstRect.top - lastRect.top;
  const sx = firstRect.width / lastRect.width;
  const sy = firstRect.height / lastRect.height;
  const moved = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01;
  return moved ? { dx, dy, sx, sy } : null;
}

export function playFlipAnimation(elements, firstMap, {
  animationManager,
  group = "flip",
  duration = 320,
  easing = "cubic-bezier(0.22, 1, 0.36, 1)",
} = {}) {
  if (!firstMap || !firstMap.size) return 0;

  // Read all Last rects in one batch before writing animations (avoids layout thrashing)
  const deltas = [];
  for (const el of elements || []) {
    const first = firstMap.get(el);
    if (!first || typeof el.getBoundingClientRect !== "function") continue;
    const last = el.getBoundingClientRect();
    const delta = computeFlipDelta(first, last);
    if (delta) deltas.push({ el, delta });
  }

  for (const { el, delta } of deltas) {
    animationManager?.animate(el, "fadeIn", {
      group,
      duration,
      easing,
      customKeyframes: [
        {
          transformOrigin: "top left",
          transform: `translate3d(${delta.dx.toFixed(1)}px, ${delta.dy.toFixed(1)}px, 0) scale(${delta.sx.toFixed(3)}, ${delta.sy.toFixed(3)})`,
        },
        {
          transformOrigin: "top left",
          transform: "translate3d(0, 0, 0) scale(1, 1)",
        },
      ],
    });
  }

  return deltas.length;
}
