export function downsampleAudioChannels(channelDataList, sampleRate, peaksPerSecond = 100) {
  if (!channelDataList?.length || !sampleRate) {
    return { peaksPerSecond, duration: 0, channels: [] };
  }
  const totalSamples = channelDataList[0].length;
  const duration = totalSamples / sampleRate;
  const bucketSize = Math.max(1, Math.floor(sampleRate / peaksPerSecond));
  const bucketCount = Math.max(1, Math.ceil(totalSamples / bucketSize));

  const channels = channelDataList.slice(0, 2).map((samples) => {
    const mins = new Array(bucketCount);
    const maxs = new Array(bucketCount);
    for (let b = 0; b < bucketCount; b++) {
      const start = b * bucketSize;
      const end = Math.min(totalSamples, start + bucketSize);
      let min = 1.0;
      let max = -1.0;
      for (let i = start; i < end; i++) {
        const s = samples[i];
        if (s < min) min = s;
        if (s > max) max = s;
      }
      mins[b] = min > max ? 0 : min;
      maxs[b] = max < min ? 0 : max;
    }
    return { mins, maxs };
  });

  return { peaksPerSecond, duration, channels };
}

export function renderWaveformToCanvas(canvas, waveformData, {
  sourceStart = 0,
  duration = 5,
  width = 200,
  height = 44,
  color = "#68d8f0",
} = {}) {
  if (!canvas || !waveformData?.channels?.length) return false;
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(12, Math.floor(height));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;

  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = color;

  const { peaksPerSecond, channels } = waveformData;
  const channelCount = channels.length;
  const laneH = h / channelCount;
  const startBucket = Math.max(0, sourceStart * peaksPerSecond);
  const visibleBuckets = Math.max(1, duration * peaksPerSecond);

  for (let ch = 0; ch < channelCount; ch++) {
    const { mins, maxs } = channels[ch];
    const centerY = ch * laneH + laneH / 2;
    const halfH = laneH * 0.44;

    for (let x = 0; x < w; x++) {
      const bucketStart = Math.floor(startBucket + (x / w) * visibleBuckets);
      const bucketEnd = Math.min(
        mins.length - 1,
        Math.max(bucketStart, Math.floor(startBucket + ((x + 1) / w) * visibleBuckets))
      );
      if (bucketStart >= mins.length) break;

      let minVal = 1;
      let maxVal = -1;
      for (let b = bucketStart; b <= bucketEnd; b++) {
        if (mins[b] < minVal) minVal = mins[b];
        if (maxs[b] > maxVal) maxVal = maxs[b];
      }
      if (minVal > maxVal) continue;

      const yTop = centerY - maxVal * halfH;
      const yBot = centerY - minVal * halfH;
      const barH = Math.max(1, yBot - yTop);
      ctx.fillRect(x, yTop, 1, barH);
    }
  }
  return true;
}

export class WaveformEngine {
  constructor({ storage = null, maxMemoryEntries = 40, peaksPerSecond = 100 } = {}) {
    this.storage = storage;
    this.maxMemoryEntries = maxMemoryEntries;
    this.peaksPerSecond = peaksPerSecond;
    this.memoryCache = new Map();
    this.inFlight = new Map();
    this.errors = new Map();
  }

  cacheKey(asset) {
    return `${asset.id}:${asset.size || 0}:${asset.name || ""}`;
  }

  getCached(asset) {
    if (!asset) return null;
    const key = this.cacheKey(asset);
    if (this.memoryCache.has(key)) {
      const val = this.memoryCache.get(key);
      this.memoryCache.delete(key);
      this.memoryCache.set(key, val);
      return val;
    }
    return null;
  }

  hasError(asset) {
    return asset ? this.errors.has(this.cacheKey(asset)) : false;
  }

  setMemoryCache(key, data) {
    if (this.memoryCache.has(key)) this.memoryCache.delete(key);
    this.memoryCache.set(key, data);
    while (this.memoryCache.size > this.maxMemoryEntries) {
      const oldest = this.memoryCache.keys().next().value;
      this.memoryCache.delete(oldest);
    }
  }

  async getWaveform(asset) {
    if (!asset || asset.missing || !asset.blob) return null;
    const key = this.cacheKey(asset);

    const mem = this.getCached(asset);
    if (mem) return mem;
    if (this.errors.has(key)) return null;
    if (this.inFlight.has(key)) return this.inFlight.get(key);

    const task = (async () => {
      try {
        if (this.storage) {
          const cached = await this.storage.getCachedItem("waveformCache", key);
          if (cached?.data?.channels?.length) {
            this.setMemoryCache(key, cached.data);
            return cached.data;
          }
        }

        const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AudioCtx) throw new Error("Web Audio API không khả dụng");

        const ctx = new AudioCtx();
        try {
          const arrayBuffer = await asset.blob.arrayBuffer();
          const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
          const channelDataList = [];
          for (let i = 0; i < Math.min(2, audioBuffer.numberOfChannels); i++) {
            channelDataList.push(audioBuffer.getChannelData(i));
          }
          const peaks = downsampleAudioChannels(
            channelDataList,
            audioBuffer.sampleRate,
            this.peaksPerSecond
          );
          this.setMemoryCache(key, peaks);
          if (this.storage) {
            await this.storage.setCachedItem("waveformCache", {
              key,
              assetId: asset.id,
              updatedAt: Date.now(),
              data: peaks,
            });
          }
          return peaks;
        } finally {
          ctx.close().catch(() => {});
        }
      } catch (err) {
        this.errors.set(key, err?.message || "Không thể giải mã âm thanh");
        return null;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, task);
    return task;
  }

  clearAsset(assetId) {
    for (const key of this.memoryCache.keys()) {
      if (key.startsWith(`${assetId}:`)) this.memoryCache.delete(key);
    }
    for (const key of this.errors.keys()) {
      if (key.startsWith(`${assetId}:`)) this.errors.delete(key);
    }
  }
}
