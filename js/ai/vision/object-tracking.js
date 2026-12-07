export function findBestPatchMatch(frameGray, frameW, frameH, templateGray, tplW, tplH, searchBox) {
  const minX = Math.max(0, Math.floor(searchBox.x));
  const minY = Math.max(0, Math.floor(searchBox.y));
  const maxX = Math.min(frameW - tplW, Math.ceil(searchBox.x + searchBox.w));
  const maxY = Math.min(frameH - tplH, Math.ceil(searchBox.y + searchBox.h));

  let bestX = minX;
  let bestY = minY;
  let bestSad = Infinity;
  const step = 2;

  for (let y = minY; y <= maxY; y += step) {
    for (let x = minX; x <= maxX; x += step) {
      let sad = 0;
      for (let ty = 0; ty < tplH; ty += 2) {
        const rowOffset = (y + ty) * frameW + x;
        const tplOffset = ty * tplW;
        for (let tx = 0; tx < tplW; tx += 2) {
          sad += Math.abs(frameGray[rowOffset + tx] - templateGray[tplOffset + tx]);
        }
      }
      if (sad < bestSad) {
        bestSad = sad;
        bestX = x;
        bestY = y;
      }
    }
  }

  const samples = Math.ceil(tplW / 2) * Math.ceil(tplH / 2);
  const avgDiff = samples > 0 ? bestSad / (samples * 255) : 1;
  const confidence = Math.max(0, Math.min(1, 1 - avgDiff * 2.2));
  return { x: bestX, y: bestY, confidence: Number(confidence.toFixed(3)) };
}

export function toGrayscale(rgba) {
  const gray = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    gray[j] = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
  }
  return gray;
}

export async function trackObjectInVideo({
  url,
  startTime = 0,
  duration = 5,
  initialBox = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, // normalized 0..1
  sampleFps = 4,
  signal = null,
  onProgress = () => {},
}) {
  if (!url || typeof document === "undefined") {
    throw new Error("Không có video nguồn để theo dõi đối tượng.");
  }

  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;

  const w = 160;
  const h = 90;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  try {
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("Không đọc được video để tracking"));
      video.src = url;
    });

    const tplW = Math.max(12, Math.round(initialBox.w * w));
    const tplH = Math.max(12, Math.round(initialBox.h * h));
    let curX = Math.max(0, Math.min(w - tplW, Math.round(initialBox.x * w)));
    let curY = Math.max(0, Math.min(h - tplH, Math.round(initialBox.y * h)));

    const step = 1 / Math.max(1, sampleFps);
    const points = [];
    let templateGray = null;

    for (let localT = 0; localT <= duration; localT += step) {
      if (signal?.aborted) throw new DOMException("Đã hủy object tracking", "AbortError");
      onProgress(Math.min(0.99, localT / duration), `Đang theo dõi tại ${localT.toFixed(1)}s...`);

      await new Promise((resolve) => {
        video.addEventListener("seeked", resolve, { once: true });
        try {
          video.currentTime = Math.min(startTime + localT, Math.max(0, (video.duration || startTime + duration) - 0.05));
        } catch {
          resolve();
        }
      });

      ctx.drawImage(video, 0, 0, w, h);
      const fullGray = toGrayscale(ctx.getImageData(0, 0, w, h).data);

      if (!templateGray) {
        const tpl = new Uint8Array(tplW * tplH);
        for (let ty = 0; ty < tplH; ty++) {
          for (let tx = 0; tx < tplW; tx++) {
            tpl[ty * tplW + tx] = fullGray[(curY + ty) * w + (curX + tx)];
          }
        }
        templateGray = tpl;
        points.push({
          objectId: "obj-1",
          time: Number(localT.toFixed(2)),
          x: Number(((curX + tplW / 2) / w - 0.5).toFixed(3)),
          y: Number(((curY + tplH / 2) / h - 0.5).toFixed(3)),
          confidence: 1,
          status: "tracked",
        });
        continue;
      }

      const match = findBestPatchMatch(fullGray, w, h, templateGray, tplW, tplH, {
        x: curX - 20,
        y: curY - 16,
        w: 40,
        h: 32,
      });

      const status = match.confidence >= 0.45 ? "tracked" : "lost";
      if (status === "tracked") {
        curX = match.x;
        curY = match.y;
      }

      points.push({
        objectId: "obj-1",
        time: Number(localT.toFixed(2)),
        x: Number(((curX + tplW / 2) / w - 0.5).toFixed(3)),
        y: Number(((curY + tplH / 2) / h - 0.5).toFixed(3)),
        confidence: match.confidence,
        status,
      });
    }

    return points;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}

export function trackingPointsToKeyframes(points, projectWidth = 1920, projectHeight = 1080) {
  const kfs = [];
  for (const pt of points) {
    if (pt.status !== "tracked") continue;
    kfs.push({
      id: `kf-tx-${pt.time}`,
      time: pt.time,
      property: "positionX",
      value: Math.round(pt.x * projectWidth),
      easing: "linear",
    });
    kfs.push({
      id: `kf-ty-${pt.time}`,
      time: pt.time,
      property: "positionY",
      value: Math.round(pt.y * projectHeight),
      easing: "linear",
    });
  }
  return kfs;
}
