export const AI_COLOR_STYLES = {
  cinematic: { label: "Cinematic", filterPreset: "cinematic", filterIntensity: 0.95, contrast: 0.18, saturation: -0.08, temperature: -0.05 },
  natural: { label: "Natural", filterPreset: "original", filterIntensity: 1, contrast: 0.06, saturation: 0.05, brightness: 0.03 },
  warm: { label: "Warm", filterPreset: "warm", filterIntensity: 0.9, temperature: 0.16, saturation: 0.1 },
  cool: { label: "Cool", filterPreset: "cool", filterIntensity: 0.9, temperature: -0.16, contrast: 0.08 },
  vivid: { label: "Vivid", filterPreset: "vivid", filterIntensity: 0.9, saturation: 0.25, contrast: 0.12 },
  film: { label: "Film", filterPreset: "film", filterIntensity: 0.95, contrast: 0.2, temperature: 0.06 },
  night: { label: "Night", filterPreset: "cool", filterIntensity: 0.7, exposure: 0.18, shadows: 0.25, contrast: 0.12 },
  portrait: { label: "Portrait", filterPreset: "soft", filterIntensity: 0.8, brightness: 0.06, temperature: 0.08, contrast: -0.04 },
};

export function analyzeCanvasColorStats(imageData) {
  const data = imageData?.data;
  if (!data?.length) {
    return { avgLuminance: 0.5, contrastSpread: 0.2, avgSaturation: 0.3, warmthBias: 0 };
  }
  let sumLum = 0;
  let sumLumSq = 0;
  let sumSat = 0;
  let sumWarmth = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 16) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

    sumLum += lum;
    sumLumSq += lum * lum;
    sumSat += sat;
    sumWarmth += r - b;
    count++;
  }

  const avgLuminance = sumLum / count;
  const variance = Math.max(0, sumLumSq / count - avgLuminance * avgLuminance);
  return {
    avgLuminance: Number(avgLuminance.toFixed(3)),
    contrastSpread: Number(Math.sqrt(variance).toFixed(3)),
    avgSaturation: Number((sumSat / count).toFixed(3)),
    warmthBias: Number((sumWarmth / count).toFixed(3)),
  };
}

export function recommendColorAdjustment(stats, targetStyle = "natural") {
  const base = AI_COLOR_STYLES[targetStyle] || AI_COLOR_STYLES.natural;
  const rec = {
    enabled: true,
    exposure: base.exposure || 0,
    brightness: base.brightness || 0,
    contrast: base.contrast || 0,
    saturation: base.saturation || 0,
    temperature: base.temperature || 0,
    shadows: base.shadows || 0,
    highlights: 0,
    filterPreset: base.filterPreset || "original",
    filterIntensity: base.filterIntensity ?? 1,
  };

  // Adaptive correction based on real pixel luminance/contrast/white-balance
  if (stats.avgLuminance < 0.32) {
    rec.brightness = Number((rec.brightness + 0.14).toFixed(2));
    rec.shadows = Number((rec.shadows + 0.2).toFixed(2));
  } else if (stats.avgLuminance > 0.72) {
    rec.brightness = Number((rec.brightness - 0.1).toFixed(2));
    rec.highlights = -0.18;
  }

  if (stats.contrastSpread < 0.16) {
    rec.contrast = Number((rec.contrast + 0.16).toFixed(2));
  }

  if (Math.abs(stats.warmthBias) > 0.12) {
    rec.temperature = Number((rec.temperature - stats.warmthBias * 0.45).toFixed(2));
  }

  return rec;
}
