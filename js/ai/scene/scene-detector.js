export function computeFrameDifference(pixelsA, pixelsB) {
  if (!pixelsA || !pixelsB || pixelsA.length !== pixelsB.length) return 0;
  let totalDiff = 0;
  const pixelCount = pixelsA.length / 4;
  for (let i = 0; i < pixelsA.length; i += 4) {
    const lumA = 0.2126 * pixelsA[i] + 0.7152 * pixelsA[i + 1] + 0.0722 * pixelsA[i + 2];
    const lumB = 0.2126 * pixelsB[i] + 0.7152 * pixelsB[i + 1] + 0.0722 * pixelsB[i + 2];
    totalDiff += Math.abs(lumA - lumB) / 255;
  }
  return pixelCount > 0 ? totalDiff / pixelCount : 0;
}

export async function detectScenesInVideo({
  url,
  duration,
  threshold = 0.22,
  sampleInterval = 0.5,
  signal = null,
  onProgress = () => {},
}) {
  if (!url || typeof document === "undefined") {
    throw new Error("Không có nguồn video hợp lệ để phân tích cảnh.");
  }

  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;

  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 72;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  try {
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("Không đọc được video để phân tích cảnh"));
      video.src = url;
    });

    const totalDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : (duration || 5);
    const step = Math.max(0.25, sampleInterval);
    const scenes = [];
    let prevPixels = null;
    let sceneStart = 0;

    for (let t = 0; t <= totalDur; t += step) {
      if (signal?.aborted) throw new DOMException("Đã hủy phân tích cảnh", "AbortError");
      onProgress(Math.min(0.99, t / totalDur), `Đang quét cảnh tại ${t.toFixed(1)}s...`);

      await new Promise((resolve) => {
        const onSeeked = () => {
          video.removeEventListener("seeked", onSeeked);
          resolve();
        };
        video.addEventListener("seeked", onSeeked, { once: true });
        try {
          video.currentTime = Math.min(t, Math.max(0, totalDur - 0.05));
        } catch {
          resolve();
        }
      });

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const curPixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

      if (t === 0) {
        scenes.push({
          id: `scene-1`,
          start: 0,
          end: totalDur,
          kind: "scene_start",
          score: 0,
          thumbnail: canvas.toDataURL("image/jpeg", 0.65),
        });
      } else if (prevPixels) {
        const diff = computeFrameDifference(prevPixels, curPixels);
        if (diff >= threshold && t - sceneStart >= 0.5) {
          scenes[scenes.length - 1].end = Number(t.toFixed(2));
          scenes.push({
            id: `scene-${scenes.length + 1}`,
            start: Number(t.toFixed(2)),
            end: totalDur,
            kind: diff >= threshold * 1.6 ? "scene_cut" : "strong_motion",
            score: Number(diff.toFixed(3)),
            thumbnail: canvas.toDataURL("image/jpeg", 0.65),
          });
          sceneStart = t;
        }
      }
      prevPixels = new Uint8ClampedArray(curPixels);
    }

    return scenes;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}
