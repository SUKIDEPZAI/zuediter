import { RenderPipeline } from "./render-pipeline.js";

export function selectActiveVisualClip(clips, tracks, time) {
  const trackMap = new Map((tracks || []).map((t) => [t.id, t]));
  const candidates = (clips || []).filter((clip) => {
    const isVisual = clip.kind === "video" || clip.media_type === "video" || clip.media_type === "image" || clip.media_type === "overlay";
    if (!isVisual || clip.visible === false) return false;
    const track = trackMap.get(clip.track_id);
    if (track && (track.visible === false || track.hidden)) return false;
    return time >= clip.start && time < clip.start + clip.duration;
  });

  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    const orderA = trackMap.get(a.track_id)?.order ?? 0;
    const orderB = trackMap.get(b.track_id)?.order ?? 0;
    if (orderA !== orderB) return orderA - orderB;
    if (b.start !== a.start) return b.start - a.start;
    return b.id - a.id;
  });

  return candidates[0];
}

export class PreviewEngine {
  constructor({
    videoEl,
    imageEl,
    canvasEl = null,
    placeholderEl,
    assetManager,
    onAutoplayBlocked = () => {},
    onTextBoxesUpdated = () => {},
  }) {
    this.video = videoEl;
    this.image = imageEl;
    this.canvas = canvasEl;
    this.placeholder = placeholderEl;
    this.assets = assetManager;
    this.onAutoplayBlocked = onAutoplayBlocked;
    this.onTextBoxesUpdated = onTextBoxesUpdated;

    this.pipeline = new RenderPipeline();
    this.imageCache = new Map();
    this.activeUrl = null;
    this.pendingSeekTime = null;
    this.isPlaying = false;
    this.lastSettings = { width: 1920, height: 1080, background: "#000000" };

    if (this.video) {
      this.video.addEventListener("seeked", () => {
        if (this.pendingSeekTime !== null) {
          const nextTarget = this.pendingSeekTime;
          this.pendingSeekTime = null;
          this.applyVideoSeek(nextTarget);
        } else if (this.isPlaying && this.video.paused && this.video.readyState >= 2) {
          this.video.play().catch(() => this.onAutoplayBlocked());
        }
      });

      this.video.addEventListener("canplay", () => {
        if (this.isPlaying && this.video.paused && !this.video.seeking && this.video.readyState >= 2) {
          this.video.play().catch(() => this.onAutoplayBlocked());
        }
      });
    }
  }

  setBeforeAfterRaw(raw) {
    this.pipeline.beforeAfterRaw = Boolean(raw);
  }

  getImageEl(url) {
    if (!url || typeof Image === "undefined") return null;
    let img = this.imageCache.get(url);
    if (!img) {
      img = new Image();
      img.src = url;
      this.imageCache.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  showEmptyState(title = "Khung hình xem trước", subtitle = "Nhập video hoặc hình ảnh để bắt đầu sáng tạo") {
    this.pendingSeekTime = null;
    if (this.video) {
      this.video.pause();
      this.video.style.display = "none";
      if (this.activeUrl !== null) {
        this.video.removeAttribute("src");
        this.video.load();
        this.activeUrl = null;
      }
    }
    if (this.image) {
      this.image.style.display = "none";
      this.image.removeAttribute("src");
    }
    if (this.canvas) {
      this.canvas.style.display = "none";
    }
    if (this.placeholder) {
      const strongEl = this.placeholder.querySelector("strong");
      const spanEl = this.placeholder.querySelector("span");
      if (strongEl) strongEl.textContent = title;
      if (spanEl) spanEl.textContent = subtitle;
      this.placeholder.style.display = "flex";
    }
    this.onTextBoxesUpdated([]);
  }

  applyVideoSeek(targetTime) {
    if (!this.video || this.video.readyState < 1) return;
    const maxTime = Number.isFinite(this.video.duration) && this.video.duration > 0
      ? Math.max(0, this.video.duration - 0.02)
      : targetTime;
    const clamped = Math.max(0, Math.min(targetTime, maxTime));

    if (this.video.seeking) {
      this.pendingSeekTime = clamped;
      return;
    }

    try {
      this.video.currentTime = clamped;
    } catch {}
  }

  sync(clips, tracks, time, playing, { transitions = [], settings = null } = {}) {
    this.isPlaying = Boolean(playing);
    if (settings) this.lastSettings = settings;

    const active = selectActiveVisualClip(clips, tracks, time);
    const trackMap = new Map((tracks || []).map((t) => [t.id, t]));
    const hasActiveText = (clips || []).some((c) => {
      if (c.media_type !== "text" && c.media_type !== "subtitle") return false;
      if (c.visible === false) return false;
      const tr = trackMap.get(c.track_id);
      if (tr && tr.visible === false) return false;
      return time >= c.start && time < c.start + c.duration;
    });

    if (!active && !hasActiveText) {
      this.showEmptyState(
        "Khoảng trống trên timeline",
        "Không có video, hình ảnh hoặc văn bản tại vị trí đầu phát"
      );
      return { status: "empty", clip: null };
    }

    let asset = null;
    if (active) {
      asset = this.assets.get(active.asset_id);
      if (!asset || asset.missing || !asset.url) {
        this.showEmptyState(
          `Thiếu media: ${active.name}`,
          "Tệp media gốc bị thiếu hoặc đã bị xóa. Hãy liên kết lại tệp."
        );
        return { status: "missing_asset", clip: active };
      }
    }

    let isLoadingNewSrc = false;
    // Sync hidden video decoder element when active clip is video
    if (active && asset?.type === "video" && this.video) {
      const targetTime = Math.max(0, (active.source_start || 0) + (time - active.start) * (active.speed || 1));
      this.video.playbackRate = active.speed || 1;

      if (this.activeUrl !== asset.url) {
        isLoadingNewSrc = true;
        this.activeUrl = asset.url;
        this.pendingSeekTime = targetTime;
        this.video.pause();
        this.video.src = asset.url;
        this.video.addEventListener(
          "loadedmetadata",
          () => {
            if (this.activeUrl === asset.url) {
              this.applyVideoSeek(this.pendingSeekTime ?? targetTime);
              this.pendingSeekTime = null;
            }
          },
          { once: true }
        );
      } else {
        const threshold = this.isPlaying ? 0.3 : 0.04;
        if (this.video.readyState >= 1 && Math.abs(this.video.currentTime - targetTime) > threshold) {
          this.applyVideoSeek(targetTime);
        }
        if (this.isPlaying) {
          if (this.video.paused && !this.video.seeking && this.video.readyState >= 2) {
            this.video.play().catch(() => this.onAutoplayBlocked());
          }
        } else if (!this.video.paused) {
          this.video.pause();
        }
      }
    } else if (this.video) {
      this.video.pause();
    }

    // Render through unified Canvas/WebGL pipeline when previewCanvas is mounted
    if (this.canvas) {
      if (this.placeholder) this.placeholder.style.display = "none";
      if (this.video) this.video.style.display = "none";
      if (this.image) this.image.style.display = "none";
      this.canvas.style.display = "block";

      const w = this.lastSettings.width || 1280;
      const h = this.lastSettings.height || 720;
      if (this.canvas.width !== w) this.canvas.width = w;
      if (this.canvas.height !== h) this.canvas.height = h;
      const ctx = this.canvas.getContext("2d");
      if (ctx) {
        const boxes = this.pipeline.renderComposite({
          ctx,
          width: w,
          height: h,
          background: this.lastSettings.background || "#000000",
          clips,
          tracks,
          transitions,
          time,
          resolveSource: (clip) => {
            const a = this.assets.get(clip.asset_id);
            if (!a || a.missing || !a.url) return null;
            if (a.type === "video" && this.video && this.activeUrl === a.url && this.video.readyState >= 2) {
              return { el: this.video, w: this.video.videoWidth || w, h: this.video.videoHeight || h };
            }
            if (a.type === "image") {
              const img = this.getImageEl(a.url);
              if (img) return { el: img, w: img.naturalWidth, h: img.naturalHeight };
            }
            return null;
          },
        });
        this.onTextBoxesUpdated(boxes);
      }
      return { status: active ? asset.type : "text", clip: active };
    }

    // Fallback DOM-only mode (for unit tests without canvasEl)
    if (!active) return { status: "text", clip: null };
    if (asset.type === "image") {
      if (this.video) { this.video.pause(); this.video.style.display = "none"; }
      if (this.placeholder) this.placeholder.style.display = "none";
      if (this.image) {
        if (this.image.getAttribute("src") !== asset.url) this.image.src = asset.url;
        this.image.style.display = "block";
      }
      return { status: "image", clip: active };
    }
    if (this.image) { this.image.style.display = "none"; this.image.removeAttribute("src"); }
    if (this.placeholder) this.placeholder.style.display = "none";
    if (this.video) this.video.style.display = "block";
    return { status: isLoadingNewSrc ? "loading" : "video", clip: active };
  }

  pause() {
    this.isPlaying = false;
    this.pendingSeekTime = null;
    if (this.video && !this.video.paused) {
      this.video.pause();
    }
  }
}
