export function formatTimecode(value, { includeFrames = false, fps = 30 } = {}) {
  const t = Number.isFinite(value) ? Math.max(0, value) : 0;
  const mins = Math.floor(t / 60);
  const secs = Math.floor(t % 60);
  const base = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  if (!includeFrames) return base;
  const frames = Math.floor((t - Math.floor(t)) * fps);
  return `${base}:${String(frames).padStart(2, "0")}`;
}

export function computeVisibleWindow({ scrollLeft = 0, viewportWidth = 1000, zoom = 70, bufferPx = 220 }) {
  const z = Math.max(10, zoom);
  const startPx = Math.max(0, scrollLeft - bufferPx);
  const endPx = Math.max(startPx + viewportWidth + bufferPx * 2, viewportWidth + bufferPx);
  return {
    startTime: startPx / z,
    endTime: endPx / z,
  };
}

export function filterVisibleClips(clips, startTime, endTime) {
  return (clips || []).filter((clip) => {
    const clipEnd = (clip.start || 0) + (clip.duration || 0);
    return clipEnd >= startTime && (clip.start || 0) <= endTime;
  });
}

export function computeRulerTicks(startTime, endTime, zoom) {
  const majorCandidates = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const minLabelGapPx = 76;
  const majorStep = majorCandidates.find((s) => s * zoom >= minLabelGapPx) || 300;
  const minorStep = majorStep >= 10 ? majorStep / 5 : majorStep / 4;

  const firstMajor = Math.floor(startTime / majorStep) * majorStep;
  const firstMinor = Math.floor(startTime / minorStep) * minorStep;

  const majors = [];
  for (let t = firstMajor; t <= endTime + majorStep; t += majorStep) {
    if (t >= 0) majors.push(Number(t.toFixed(4)));
  }

  const minors = [];
  for (let t = firstMinor; t <= endTime + minorStep; t += minorStep) {
    if (t >= 0) minors.push(Number(t.toFixed(4)));
  }

  return { majorStep, minorStep, majors, minors };
}

function getThemeRulerPalette() {
  if (typeof getComputedStyle === "function" && typeof document !== "undefined") {
    const cs = getComputedStyle(document.documentElement);
    return {
      minorTick: cs.getPropertyValue("--border").trim() || "#2d3345",
      majorTick: cs.getPropertyValue("--border-strong").trim() || "#4b536b",
      labelText: cs.getPropertyValue("--text-muted").trim() || "#8d96ab",
    };
  }
  return { minorTick: "#2d3345", majorTick: "#4b536b", labelText: "#8d96ab" };
}

export function renderRulerCanvas(canvas, {
  scrollLeft = 0,
  viewportWidth = 1000,
  zoom = 70,
  markers = [],
  fps = 30,
}) {
  if (!canvas) return;
  const w = Math.max(100, Math.floor(viewportWidth));
  const h = 28;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);

  const palette = getThemeRulerPalette();
  const startTime = Math.max(0, scrollLeft / zoom);
  const endTime = (scrollLeft + w) / zoom;
  const { majors, minors, majorStep } = computeRulerTicks(startTime, endTime, zoom);

  ctx.strokeStyle = palette.minorTick;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const t of minors) {
    const x = Math.round(t * zoom - scrollLeft) + 0.5;
    if (x < 0 || x > w) continue;
    ctx.moveTo(x, h - 6);
    ctx.lineTo(x, h);
  }
  ctx.stroke();

  ctx.strokeStyle = palette.majorTick;
  ctx.fillStyle = palette.labelText;
  ctx.font = "10px 'DM Sans', sans-serif";
  ctx.beginPath();
  for (const t of majors) {
    const x = Math.round(t * zoom - scrollLeft) + 0.5;
    if (x < -40 || x > w + 40) continue;
    ctx.moveTo(x, h - 12);
    ctx.lineTo(x, h);
    ctx.fillText(formatTimecode(t, { includeFrames: majorStep < 1, fps }), x + 4, 12);
  }
  ctx.stroke();

  for (const marker of markers || []) {
    const mx = Math.round(marker.time * zoom - scrollLeft);
    if (mx < -10 || mx > w + 10) continue;
    ctx.fillStyle = marker.color || "#57c8dc";
    ctx.beginPath();
    ctx.moveTo(mx - 4, 0);
    ctx.lineTo(mx + 4, 0);
    ctx.lineTo(mx, 7);
    ctx.closePath();
    ctx.fill();
  }
}
