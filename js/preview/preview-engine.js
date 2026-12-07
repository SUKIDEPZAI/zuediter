export function selectActiveVisualClip(clips, tracks, time) {
  const trackMap = new Map((tracks || []).map((t) => [t.id, t]));
  const candidates = (clips || []).filter((clip) => {
    const isVisual = clip.kind === "video" || clip.media_type === "video" || clip.media_type === "image";
    if (!isVisual || clip.visible === false) return false;
    const track = trackMap.get(clip.track_id);
    if (track && track.hidden) return false;
    return time >= clip.start && time < clip.start + clip.duration;
  });

  if (!candidates.length) return null;

  // Phase 1 rule: single active visual layer (no multi-layer compositing yet).
  // Priority: lowest track.order -> latest clip.start -> highest clip.id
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
    placeholderEl,
    assetManager,
    onAutoplayBlocked = () => {},
  }) {
    this.video = videoEl;
    this.image = imageEl;
    this.placeholder = placeholderEl;
    this.assets = assetManager;
    this.onAutoplayBlocked = onAutoplayBlocked;

    this.activeUrl = null;
    this.pendingSeekTime = null;
    this.isPlaying = false;
    this.lastTime = 0;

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
    if (this.placeholder) {
      const strongEl = this.placeholder.querySelector("strong");
      const spanEl = this.placeholder.querySelector("span");
      if (strongEl) strongEl.textContent = title;
      if (spanEl) spanEl.textContent = subtitle;
      this.placeholder.style.display = "flex";
    }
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
    } catch {
      // Ignore transient seek errors before media is ready
    }
  }

  sync(clips, tracks, time, playing) {
    this.isPlaying = Boolean(playing);
    this.lastTime = time;

    const active = selectActiveVisualClip(clips, tracks, time);
    if (!active) {
      this.showEmptyState(
        "Khoảng trống trên timeline",
        "Không có video hoặc hình ảnh tại vị trí đầu phát"
      );
      return { status: "empty", clip: null };
    }

    const asset = this.assets.get(active.asset_id);
    if (!asset || asset.missing || !asset.url) {
      this.showEmptyState(
        `Thiếu media: ${active.name}`,
        "Tệp media gốc bị thiếu hoặc đã bị xóa. Hãy liên kết lại tệp."
      );
      return { status: "missing_asset", clip: active };
    }

    if (asset.type === "image") {
      this.pendingSeekTime = null;
      if (this.video) {
        this.video.pause();
        this.video.style.display = "none";
      }
      if (this.placeholder) this.placeholder.style.display = "none";
      if (this.image) {
        if (this.image.getAttribute("src") !== asset.url) {
          this.image.src = asset.url;
        }
        this.image.style.display = "block";
      }
      return { status: "image", clip: active };
    }

    if (asset.type !== "video") {
      this.showEmptyState(asset.name, "Clip âm thanh");
      return { status: "non_visual", clip: active };
    }

    if (this.image) {
      this.image.style.display = "none";
      this.image.removeAttribute("src");
    }
    if (this.placeholder) this.placeholder.style.display = "none";
    if (!this.video) return { status: "video", clip: active };

    this.video.style.display = "block";
    const targetTime = Math.max(0, (active.source_start || 0) + (time - active.start));

    if (this.activeUrl !== asset.url) {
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
      return { status: "loading", clip: active };
    }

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

    return { status: "video", clip: active };
  }

  pause() {
    this.isPlaying = false;
    this.pendingSeekTime = null;
    if (this.video && !this.video.paused) {
      this.video.pause();
    }
  }
}
