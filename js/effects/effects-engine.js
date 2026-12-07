export const EFFECT_CATALOG = [
  { type: "gaussianBlur", label: "Gaussian Blur", category: "Blur" },
  { type: "softFocus", label: "Soft Focus", category: "Blur" },
  { type: "shake", label: "Rung lắc (Shake)", category: "Motion" },
  { type: "zoomIn", label: "Phóng to (Zoom In)", category: "Motion" },
  { type: "zoomOut", label: "Thu nhỏ (Zoom Out)", category: "Motion" },
  { type: "rotation", label: "Xoay (Rotation)", category: "Motion" },
  { type: "glow", label: "Phát sáng (Glow)", category: "Visual" },
  { type: "vignette", label: "Tối viền (Vignette)", category: "Visual" },
  { type: "grain", label: "Nhiễu hạt (Grain)", category: "Visual" },
  { type: "glitch", label: "Glitch", category: "Visual" },
  { type: "flash", label: "Chớp sáng (Flash)", category: "Visual" },
  { type: "rgbSplit", label: "Tách màu RGB", category: "Visual" },
];

export function createEffectItem(type) {
  const def = EFFECT_CATALOG.find((e) => e.type === type) || EFFECT_CATALOG[0];
  return {
    id: `eff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: def.type,
    name: def.label,
    enabled: true,
    intensity: 0.5,
  };
}

export function computeMotionEffectTransform(effects = [], localTime = 0, duration = 5) {
  let dx = 0;
  let dy = 0;
  let scale = 1;
  let angleDeg = 0;
  const progress = duration > 0 ? Math.max(0, Math.min(1, localTime / duration)) : 0;

  for (const eff of effects) {
    if (!eff.enabled) continue;
    const k = Math.max(0, Math.min(1, Number.isFinite(eff.intensity) ? eff.intensity : 0.5));
    if (eff.type === "shake") {
      dx += Math.sin(localTime * 38) * 18 * k;
      dy += Math.cos(localTime * 44) * 14 * k;
    } else if (eff.type === "zoomIn") {
      scale *= 1 + progress * 0.45 * k;
    } else if (eff.type === "zoomOut") {
      scale *= Math.max(0.4, 1 + (1 - progress) * 0.45 * k);
    } else if (eff.type === "rotation") {
      angleDeg += progress * 360 * k;
    }
  }
  return { dx, dy, scale, angleDeg };
}

export function applyPostEffectsToCanvas(ctx, width, height, effects = [], localTime = 0) {
  for (const eff of effects) {
    if (!eff.enabled) continue;
    const k = Math.max(0, Math.min(1, Number.isFinite(eff.intensity) ? eff.intensity : 0.5));

    if (eff.type === "vignette") {
      const grad = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.28,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.72
      );
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, `rgba(0,0,0,${(0.85 * k).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    } else if (eff.type === "flash") {
      const pulse = Math.max(0, Math.sin(localTime * 10)) * 0.65 * k;
      if (pulse > 0.01) {
        ctx.fillStyle = `rgba(255,255,255,${pulse.toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
    } else if (eff.type === "glow") {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = `rgba(255,245,220,${(0.24 * k).toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    } else if (eff.type === "softFocus") {
      ctx.save();
      ctx.globalAlpha = 0.22 * k;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    } else if (eff.type === "rgbSplit" || eff.type === "glitch") {
      const shift = Math.round(10 * k);
      if (shift > 0) {
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        ctx.fillStyle = `rgba(255,0,90,${(0.14 * k).toFixed(3)})`;
        ctx.fillRect(shift, 0, width, height);
        ctx.fillStyle = `rgba(0,235,255,${(0.14 * k).toFixed(3)})`;
        ctx.fillRect(-shift, 0, width, height);
        if (eff.type === "glitch") {
          const bandY = Math.floor(((localTime * 210) % Math.max(1, height - 24)));
          ctx.fillStyle = `rgba(255,255,255,${(0.2 * k).toFixed(3)})`;
          ctx.fillRect(0, bandY, width, 8);
        }
        ctx.restore();
      }
    } else if (eff.type === "grain") {
      ctx.save();
      ctx.fillStyle = `rgba(255,255,255,${(0.08 * k).toFixed(3)})`;
      const step = 18;
      const seed = Math.floor(localTime * 24);
      for (let y = (seed * 7) % step; y < height; y += step) {
        for (let x = (seed * 13) % step; x < width; x += step) {
          ctx.fillRect(x, y, 2, 2);
        }
      }
      ctx.restore();
    }
  }
}

export function getBlurFromEffects(effects = [], keyframedBlur = 0) {
  let blur = Math.max(0, keyframedBlur || 0);
  for (const eff of effects) {
    if (!eff.enabled) continue;
    const k = Math.max(0, Math.min(1, Number.isFinite(eff.intensity) ? eff.intensity : 0.5));
    if (eff.type === "gaussianBlur") blur += 16 * k;
    else if (eff.type === "softFocus") blur += 5 * k;
  }
  return blur;
}
