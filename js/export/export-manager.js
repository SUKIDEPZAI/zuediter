import { RenderPipeline } from "../preview/render-pipeline.js";

export function computeExportDimensions(srcWidth, srcHeight, maxWidth = 1920, maxHeight = 1080) {
  const w = Number.isFinite(srcWidth) && srcWidth > 0 ? srcWidth : 1280;
  const h = Number.isFinite(srcHeight) && srcHeight > 0 ? srcHeight : 720;
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  const outW = Math.max(2, Math.round((w * scale) / 2) * 2);
  const outH = Math.max(2, Math.round((h * scale) / 2) * 2);
  return { width: outW, height: outH };
}

export function waitForMediaEvent(media, eventName, { timeoutMs = 15000, signal = null, trigger = null } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Người dùng đã hủy xuất video", "AbortError"));
      return;
    }

    if (eventName === "loadedmetadata" && media.readyState >= 1) {
      resolve();
      return;
    }

    let settled = false;
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Hết thời gian chờ sự kiện ${eventName}`));
    }, timeoutMs);

    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Không đọc được tệp media khi xuất"));
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException("Người dùng đã hủy xuất video", "AbortError"));
    };

    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      media.removeEventListener(eventName, onReady);
      media.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };

    media.addEventListener(eventName, onReady, { once: true });
    media.addEventListener("error", onError, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });

    if (typeof trigger === "function") {
      try {
        trigger();
      } catch (err) {
        cleanup();
        reject(err);
      }
    }
  });
}

export function pickSupportedWebmMimeType(isTypeSupported = (t) => globalThis.MediaRecorder?.isTypeSupported?.(t)) {
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  return candidates.find((type) => isTypeSupported(type)) || null;
}

export class ExportManager {
  constructor({ documentRef = globalThis.document } = {}) {
    this.documentRef = documentRef;
    this.activeAbort = null;
  }

  get isExporting() {
    return Boolean(this.activeAbort);
  }

  cancel() {
    if (this.activeAbort) {
      this.activeAbort.abort();
    }
  }

  async exportSelectedClip({ clip, asset, projectSettings = null, onProgress = () => {} }) {
    if (!clip || clip.kind !== "video" || !asset || asset.type !== "video" || asset.missing || !asset.url) {
      throw new Error("Hãy chọn một clip video hợp lệ trên timeline để xuất.");
    }
    if (!("MediaRecorder" in globalThis) || !globalThis.HTMLCanvasElement?.prototype?.captureStream) {
      throw new Error("Trình duyệt này chưa hỗ trợ xuất WebM.");
    }
    const mimeType = pickSupportedWebmMimeType();
    if (!mimeType) {
      throw new Error("Trình duyệt không hỗ trợ codec WebM (VP8/VP9).");
    }

    const controller = new AbortController();
    this.activeAbort = controller;
    const { signal } = controller;

    const source = this.documentRef.createElement("video");
    source.preload = "auto";
    source.muted = true;
    source.playsInline = true;

    const pipeline = new RenderPipeline();
    let stream = null;
    let recorder = null;
    let fallbackTimer = 0;

    try {
      onProgress(0, "Đang tải metadata video...");
      await waitForMediaEvent(source, "loadedmetadata", {
        signal,
        trigger: () => {
          source.src = asset.url;
        },
      });

      const speed = Math.max(0.25, Math.min(4.0, Number(clip.speed) || 1));
      source.playbackRate = speed;

      const maxStart = Number.isFinite(source.duration) && source.duration > 0
        ? Math.max(0, source.duration - 0.05)
        : 0;
      const startOffset = Math.min(Math.max(0, clip.source_start || 0), maxStart);
      const maxOutputBySource = Number.isFinite(source.duration) && source.duration > 0
        ? Math.max(0.1, (source.duration - startOffset) / speed)
        : clip.duration;
      const exportDuration = Math.min(clip.duration, maxOutputBySource);

      onProgress(0.05, "Đang tua đến điểm bắt đầu...");
      await waitForMediaEvent(source, "seeked", {
        signal,
        trigger: () => {
          source.currentTime = startOffset;
        },
      });

      if (source.readyState < 2) {
        await waitForMediaEvent(source, "canplay", { signal });
      }

      const targetW = projectSettings?.width || source.videoWidth || 1280;
      const targetH = projectSettings?.height || source.videoHeight || 720;
      const { width, height } = computeExportDimensions(targetW, targetH);

      const canvas = this.documentRef.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("Không tạo được canvas 2D context.");

      stream = canvas.captureStream(30);
      recorder = new MediaRecorder(stream, { mimeType });
      const chunks = [];
      const stopped = new Promise((resolve, reject) => {
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) chunks.push(event.data);
        };
        recorder.onerror = () => reject(recorder.error || new Error("MediaRecorder gặp lỗi"));
        recorder.onstop = resolve;
      });

      const drawCurrentFrame = (localOutTime) => {
        ctx.fillStyle = projectSettings?.background || "#000000";
        ctx.fillRect(0, 0, width, height);
        pipeline.renderVisualClipToContext(
          ctx,
          width,
          height,
          source,
          source.videoWidth || width,
          source.videoHeight || height,
          clip,
          localOutTime
        );
      };

      drawCurrentFrame(0);
      recorder.start(250);
      await source.play();

      const targetEndSourceTime = startOffset + exportDuration * speed;
      const startedAt = performance.now();
      const maxWallMs = exportDuration * 1000 + 2500;
      let lastRenderedOutTime = 0;

      await new Promise((resolve, reject) => {
        let done = false;
        const finish = (err = null) => {
          if (done) return;
          done = true;
          clearInterval(fallbackTimer);
          signal.removeEventListener("abort", onAbort);
          if (err) reject(err);
          else resolve();
        };

        const onAbort = () => finish(new DOMException("Người dùng đã hủy xuất video", "AbortError"));
        signal.addEventListener("abort", onAbort, { once: true });

        const step = () => {
          if (done || signal.aborted) return;
          const wallSec = (performance.now() - startedAt) / 1000;
          const localOutTime = Math.max(0, (source.currentTime - startOffset) / speed);
          lastRenderedOutTime = Math.max(lastRenderedOutTime, localOutTime);

          const reachedEnd = source.currentTime >= targetEndSourceTime - 0.02 || wallSec >= exportDuration;
          if (source.ended || reachedEnd) {
            drawCurrentFrame(exportDuration);
            finish();
            return;
          }
          if (performance.now() - startedAt >= maxWallMs) {
            finish(new Error("Quá thời gian xuất video; tiến trình bị gián đoạn."));
            return;
          }

          drawCurrentFrame(localOutTime);
          const pct = Math.min(0.99, Math.max(0.05, localOutTime / exportDuration));
          onProgress(pct, `Đang xuất video (${Math.round(pct * 100)}%)...`);

          if (typeof source.requestVideoFrameCallback === "function" && !document.hidden) {
            source.requestVideoFrameCallback(() => step());
          } else if (!document.hidden) {
            requestAnimationFrame(step);
          }
        };

        // Timer fallback keeps export progressing even when browser tab is hidden
        fallbackTimer = setInterval(() => {
          if (document.hidden && !done) step();
        }, 33);

        step();
      });

      source.pause();
      if (lastRenderedOutTime < exportDuration * 0.85 && exportDuration > 0.5) {
        throw new Error("Tệp xuất bị thiếu khung hình so với thời lượng clip.");
      }

      if (recorder.state !== "inactive") {
        recorder.stop();
      }
      await stopped;

      if (signal.aborted) {
        throw new DOMException("Người dùng đã hủy xuất video", "AbortError");
      }

      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size) {
        throw new Error("Tệp xuất ra bị rỗng (0 byte).");
      }

      onProgress(1, "Hoàn tất xuất WebM");
      return {
        blob,
        mimeType,
        width,
        height,
        duration: exportDuration,
        hasAudio: false,
      };
    } finally {
      this.activeAbort = null;
      clearInterval(fallbackTimer);
      pipeline.destroy();
      try {
        source.pause();
        source.removeAttribute("src");
        source.load();
      } catch {}
      if (recorder && recorder.state !== "inactive") {
        try { recorder.stop(); } catch {}
      }
      stream?.getTracks().forEach((t) => t.stop());
    }
  }
}
