export const TRANSITION_CATALOG = [
  { type: "fade", label: "Fade" },
  { type: "dissolve", label: "Dissolve" },
  { type: "crossfade", label: "Crossfade" },
  { type: "slideLeft", label: "Slide Left" },
  { type: "slideRight", label: "Slide Right" },
  { type: "slideUp", label: "Slide Up" },
  { type: "slideDown", label: "Slide Down" },
  { type: "zoom", label: "Zoom" },
  { type: "wipe", label: "Wipe" },
  { type: "flash", label: "Flash" },
];

export function evaluateActiveTransition(transitions = [], clips = [], time = 0) {
  const clipMap = new Map(clips.map((c) => [c.id, c]));
  for (const tr of transitions) {
    const fromClip = clipMap.get(tr.fromClipId);
    const toClip = clipMap.get(tr.toClipId);
    if (!fromClip || !toClip) continue;
    const dur = Math.max(0.1, Math.min(tr.duration || 0.5, fromClip.duration, toClip.duration));
    const boundary = fromClip.start + fromClip.duration;
    const half = dur / 2;
    const startT = Math.max(0, boundary - half);
    const endT = boundary + half;
    if (time >= startT && time <= endT) {
      const progress = Math.max(0, Math.min(1, (time - startT) / dur));
      return { transition: tr, fromClip, toClip, progress };
    }
  }
  return null;
}

export function renderTransitionComposite(ctx, width, height, fromCanvas, toCanvas, transition, progress) {
  const p = Math.max(0, Math.min(1, progress));
  const type = transition?.type || "fade";

  ctx.save();
  if (type === "fade" || type === "crossfade" || type === "dissolve") {
    if (fromCanvas) {
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(fromCanvas, 0, 0, width, height);
    }
    if (toCanvas) {
      ctx.globalAlpha = p;
      ctx.drawImage(toCanvas, 0, 0, width, height);
    }
  } else if (type === "slideLeft") {
    if (fromCanvas) ctx.drawImage(fromCanvas, -width * p, 0, width, height);
    if (toCanvas) ctx.drawImage(toCanvas, width * (1 - p), 0, width, height);
  } else if (type === "slideRight") {
    if (fromCanvas) ctx.drawImage(fromCanvas, width * p, 0, width, height);
    if (toCanvas) ctx.drawImage(toCanvas, -width * (1 - p), 0, width, height);
  } else if (type === "slideUp") {
    if (fromCanvas) ctx.drawImage(fromCanvas, 0, -height * p, width, height);
    if (toCanvas) ctx.drawImage(toCanvas, 0, height * (1 - p), width, height);
  } else if (type === "slideDown") {
    if (fromCanvas) ctx.drawImage(fromCanvas, 0, height * p, width, height);
    if (toCanvas) ctx.drawImage(toCanvas, 0, -height * (1 - p), width, height);
  } else if (type === "zoom") {
    if (fromCanvas) {
      const s = 1 + p * 0.35;
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(fromCanvas, (width * (1 - s)) / 2, (height * (1 - s)) / 2, width * s, height * s);
    }
    if (toCanvas) {
      const s = 0.7 + p * 0.3;
      ctx.globalAlpha = p;
      ctx.drawImage(toCanvas, (width * (1 - s)) / 2, (height * (1 - s)) / 2, width * s, height * s);
    }
  } else if (type === "wipe") {
    if (fromCanvas) ctx.drawImage(fromCanvas, 0, 0, width, height);
    if (toCanvas) {
      ctx.beginPath();
      ctx.rect(0, 0, width * p, height);
      ctx.clip();
      ctx.drawImage(toCanvas, 0, 0, width, height);
    }
  } else if (type === "flash") {
    const src = p < 0.5 ? fromCanvas : toCanvas;
    if (src) ctx.drawImage(src, 0, 0, width, height);
    const flashAlpha = 1 - Math.abs(p - 0.5) * 2;
    ctx.fillStyle = `rgba(255,255,255,${Math.max(0, flashAlpha).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}
