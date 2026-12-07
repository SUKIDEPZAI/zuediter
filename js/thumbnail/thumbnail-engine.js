export function computeThumbnailTimestamps(sourceStart, duration, clipWidthPx, thumbWidthPx = 64) {
  const count = Math.max(1, Math.min(24, Math.ceil(clipWidthPx / thumbWidthPx)));
  const step = duration / count;
  const times = [];
  for (let i = 0; i < count; i++) {
    const t = sourceStart + i * step + step * 0.25;
    // Bucket to 0.25s for cache reuse across zoom levels
    times.push(Math.max(0, Math.round(t * 4) / 4));
  }
  return times;
}

export class ThumbnailEngine {
  constructor({ storage = null, maxMemoryFrames = 160, thumbWidth = 96, thumbHeight = 54 } = {}) {
    this.storage = storage;
    this.maxMemoryFrames = maxMemoryFrames;
    this.thumbWidth = thumbWidth;
    this.thumbHeight = thumbHeight;
    this.memoryCache = new Map();
    this.inFlight = new Map();
    this.queue = [];
    this.processing = false;
  }

  frameKey(asset, timeSec) {
    const bucket = Math.round(timeSec * 4) / 4;
    return `${asset.id}:${asset.size || 0}:${bucket.toFixed(2)}`;
  }

  getCachedFrame(asset, timeSec) {
    if (!asset) return null;
    const key = this.frameKey(asset, timeSec);
    if (this.memoryCache.has(key)) {
      const val = this.memoryCache.get(key);
      this.memoryCache.delete(key);
      this.memoryCache.set(key, val);
      return val;
    }
    return null;
  }

  setMemoryFrame(key, dataUrl) {
    if (this.memoryCache.has(key)) this.memoryCache.delete(key);
    this.memoryCache.set(key, dataUrl);
    while (this.memoryCache.size > this.maxMemoryFrames) {
      const oldest = this.memoryCache.keys().next().value;
      this.memoryCache.delete(oldest);
    }
  }

  async requestFrame(asset, timeSec) {
    if (!asset || asset.missing || !asset.url) return null;
    if (asset.type === "image") return asset.url;

    const key = this.frameKey(asset, timeSec);
    const mem = this.getCachedFrame(asset, timeSec);
    if (mem) return mem;
    if (this.inFlight.has(key)) return this.inFlight.get(key);

    const promise = new Promise((resolve) => {
      this.queue.push({ asset, timeSec, key, resolve });
      this.pumpQueue();
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  async pumpQueue() {
    if (this.processing) return;
    this.processing = true;

    while (this.queue.length > 0) {
      const job = this.queue.shift();
      try {
        if (this.storage) {
          const cached = await this.storage.getCachedItem("thumbnailCache", job.key);
          if (cached?.dataUrl) {
            this.setMemoryFrame(job.key, cached.dataUrl);
            job.resolve(cached.dataUrl);
            continue;
          }
        }
        const dataUrl = await this.extractVideoFrame(job.asset.url, job.timeSec);
        if (dataUrl) {
          this.setMemoryFrame(job.key, dataUrl);
          if (this.storage) {
            await this.storage.setCachedItem("thumbnailCache", {
              key: job.key,
              assetId: job.asset.id,
              updatedAt: Date.now(),
              dataUrl,
            });
          }
        }
        job.resolve(dataUrl);
      } catch {
        job.resolve(null);
      } finally {
        this.inFlight.delete(job.key);
      }
    }

    this.processing = false;
  }

  extractVideoFrame(url, timeSec) {
    if (typeof document === "undefined") return Promise.resolve(null);
    return new Promise((resolve) => {
      const video = document.createElement("video");
      video.preload = "auto";
      video.muted = true;
      video.playsInline = true;
      let settled = false;

      const timer = setTimeout(() => cleanup(null), 6000);
      const cleanup = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onseeked = null;
        video.onerror = null;
        video.removeAttribute("src");
        if (typeof video.load === "function") video.load();
        resolve(result);
      };

      const drawFrame = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = this.thumbWidth;
          canvas.height = this.thumbHeight;
          const ctx = canvas.getContext("2d");
          if (!ctx) return cleanup(null);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          cleanup(canvas.toDataURL("image/jpeg", 0.68));
        } catch {
          cleanup(null);
        }
      };

      video.onloadedmetadata = () => {
        const maxT = Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(0, video.duration - 0.05)
          : timeSec;
        video.onseeked = () => {
          if (typeof video.requestVideoFrameCallback === "function") {
            video.requestVideoFrameCallback(() => drawFrame());
          } else {
            drawFrame();
          }
        };
        try {
          video.currentTime = Math.max(0, Math.min(timeSec, maxT));
        } catch {
          cleanup(null);
        }
      };
      video.onerror = () => cleanup(null);
      video.src = url;
    });
  }

  clearAsset(assetId) {
    for (const key of this.memoryCache.keys()) {
      if (key.startsWith(`${assetId}:`)) this.memoryCache.delete(key);
    }
  }
}
