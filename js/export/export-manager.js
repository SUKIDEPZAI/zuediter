export function computeExportDimensions(srcWidth, srcHeight, maxWidth = 1920, maxHeight = 1080) {
  const w = Number.isFinite(srcWidth) && srcWidth > 0 ? srcWidth : 1280;
  const h = Number.isFinite(srcHeight) && srcHeight > 0 ? srcHeight : 720;
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  // Ensure even dimensions for VP8/VP9 encoders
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

  async exportSelectedClip({ clip, asset, onProgress = () => {} }) {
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

    let stream = null;
    let recorder = null;

    try {
      onProgress(0, "Đang tải metadata video...");
      await waitForMediaEvent(source, "loadedmetadata", {
        signal,
        trigger: () => {
          source.src = asset.url;
        },
      });

      const maxStart = Number.isFinite(source.duration) && source.duration > 0
        ? Math.max(0, source.duration - 0.05)
        : 0;
      const startOffset = Math.min(Math.max(0, clip.source_start || 0), maxStart);
      const exportDuration = Math.min(
        clip.duration,
        Number.isFinite(source.duration) && source.duration > 0
          ? Math.max(0.1, source.duration - startOffset)
          : clip.duration
      );

      onProgress(0.05, "Đang tua đến điểm bắt đầu...");
      await waitForMediaEvent(source, "seeked", {
        signal,
        trigger: () => {
          source.currentTime = startOffset;
        },
      });

      // Ensure at least HAVE_CURRENT_DATA before drawing the first frame
      if (source.readyState < 2) {
        await waitForMediaEvent(source, "canplay", { signal });
      }

      const { width, height } = computeExportDimensions(source.videoWidth, source.videoHeight);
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

      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(source, 0, 0, width, height);

      recorder.start(250);
      await source.play();

      const targetEndSourceTime = startOffset + exportDuration;
      const startedAt = performance.now();
      const maxWallMs = exportDuration * 1000 + 500;

      await new Promise((resolve, reject) => {
        const onAbort = () => reject(new DOMException("Người dùng đã hủy xuất video", "AbortError"));
        signal.addEventListener("abort", onAbort, { once: true });

        const drawLoop = () => {
          if (signal.aborted) return;
          const elapsed = performance.now() - startedAt;
          const reachedSourceEnd = source.currentTime >= targetEndSourceTime - 0.02;
          if (source.ended || source.paused || reachedSourceEnd || elapsed >= maxWallMs) {
            signal.removeEventListener("abort", onAbort);
            resolve();
            return;
          }
          ctx.drawImage(source, 0, 0, width, height);
          const pct = Math.min(0.99, Math.max(0.05, (source.currentTime - startOffset) / exportDuration));
          onProgress(pct, `Đang xuất video (${Math.round(pct * 100)}%)...`);
          requestAnimationFrame(drawLoop);
        };
        requestAnimationFrame(drawLoop);
      });

      source.pause();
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
        hasAudio: false, // Phase 1: video-only WebM single-clip export
      };
    } finally {
      this.activeAbort = null;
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
