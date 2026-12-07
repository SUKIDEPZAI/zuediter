export function hexToRgb(hex) {
  const clean = String(hex || "#00b140").replace("#", "");
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, "$1$1") : clean, 16);
  if (!Number.isFinite(num)) return { r: 0, g: 177, b: 64 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function applyChromaKeyToImageData(imageData, {
  targetHex = "#00b140",
  threshold = 0.28,
  feather = 0.12,
  bgColor = "#080D16",
  transparent = false,
} = {}) {
  const data = imageData.data;
  const target = hexToRgb(targetHex);
  const bg = hexToRgb(bgColor);
  const maxDist = 441.67; // sqrt(255^2 * 3)
  const low = Math.max(0.01, threshold - feather);
  const high = Math.max(low + 0.01, threshold + feather);

  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - target.r;
    const dg = data[i + 1] - target.g;
    const db = data[i + 2] - target.b;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db) / maxDist;

    if (dist <= low) {
      if (transparent) {
        data[i + 3] = 0;
      } else {
        data[i] = bg.r;
        data[i + 1] = bg.g;
        data[i + 2] = bg.b;
        data[i + 3] = 255;
      }
    } else if (dist < high) {
      const alpha = (dist - low) / (high - low);
      if (transparent) {
        data[i + 3] = Math.round(data[i + 3] * alpha);
      } else {
        data[i] = Math.round(bg.r * (1 - alpha) + data[i] * alpha);
        data[i + 1] = Math.round(bg.g * (1 - alpha) + data[i + 1] * alpha);
        data[i + 2] = Math.round(bg.b * (1 - alpha) + data[i + 2] * alpha);
      }
    }
  }
  return imageData;
}

export async function removeBackgroundFromCanvasFrame({
  sourceCanvas,
  options = {},
  providerManager = null,
  signal = null,
}) {
  if (!sourceCanvas || typeof document === "undefined") {
    throw new Error("Không có khung hình nguồn để tách nền.");
  }

  const cfg = providerManager?.config?.vision;
  if (cfg?.mode === "custom-http" && cfg.endpoint) {
    const blob = await new Promise((resolve) => sourceCanvas.toBlob(resolve, "image/png"));
    const form = new FormData();
    form.append("image", blob, "frame.png");
    const resp = await providerManager.fetchWithTimeout(
      cfg.endpoint,
      {
        method: "POST",
        headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
        body: form,
      },
      { timeoutMs: 45000, signal }
    );
    const outBlob = await resp.blob();
    return { mode: "external-api", blob: outBlob };
  }

  const w = Math.min(960, sourceCanvas.width || 640);
  const h = Math.min(540, sourceCanvas.height || 360);
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  applyChromaKeyToImageData(imgData, options);
  ctx.putImageData(imgData, 0, 0);

  const blob = await new Promise((resolve) => out.toBlob(resolve, "image/png"));
  return { mode: "local-chroma-key", canvas: out, blob };
}
