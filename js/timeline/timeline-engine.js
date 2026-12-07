import {
  computeVisibleWindow,
  filterVisibleClips,
  formatTimecode,
  renderRulerCanvas,
} from "./virtual-renderer.js";
import { computeThumbnailTimestamps } from "../thumbnail/thumbnail-engine.js";
import { renderWaveformToCanvas } from "../audio/waveform-engine.js";

const TRACK_ICONS = {
  video: "▣",
  audio: "♫",
  image: "🖼",
  text: "T",
  subtitle: "CC",
  overlay: "◫",
  effect: "✧",
};

export class TimelineEngine {
  constructor({
    stateManager,
    assetManager,
    waveformEngine,
    thumbnailEngine,
    zoomController,
    contextMenu,
    scrollEl,
    rulerCanvasEl,
    rulerTrackEl,
    trackLabelsEl,
    trackLanesEl,
    playheadLineEl,
    snapGuideEl,
    trimTooltipEl,
    currentTimeEl,
    totalTimeEl,
    onSeek = () => {},
    onToast = () => {},
  }) {
    this.state = stateManager;
    this.assets = assetManager;
    this.waveforms = waveformEngine;
    this.thumbnails = thumbnailEngine;
    this.zoomCtrl = zoomController;
    this.contextMenu = contextMenu;

    this.scrollEl = scrollEl;
    this.rulerCanvasEl = rulerCanvasEl;
    this.rulerTrackEl = rulerTrackEl;
    this.trackLabelsEl = trackLabelsEl;
    this.trackLanesEl = trackLanesEl;
    this.playheadLineEl = playheadLineEl;
    this.snapGuideEl = snapGuideEl;
    this.trimTooltipEl = trimTooltipEl;
    this.currentTimeEl = currentTimeEl;
    this.totalTimeEl = totalTimeEl;

    this.onSeek = onSeek;
    this.onToast = onToast;

    this.rippleTrimMode = false;
    this.dragState = null;
    this.scrollRaf = 0;

    this.bindEvents();
  }

  get zoom() {
    return this.zoomCtrl ? this.zoomCtrl.zoom : 70;
  }

  bindEvents() {
    if (this.scrollEl) {
      this.scrollEl.addEventListener("scroll", () => {
        if (this.scrollRaf) return;
        this.scrollRaf = requestAnimationFrame(() => {
          this.scrollRaf = 0;
          this.renderRuler();
          this.renderLanesOnly();
        });
      });
    }

    if (this.rulerTrackEl) {
      this.rulerTrackEl.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        const rect = this.rulerTrackEl.getBoundingClientRect();
        const t = Math.max(0, (event.clientX - rect.left) / this.zoom);
        this.onSeek(t);
      });
    }

    if (this.trackLanesEl) {
      this.trackLanesEl.addEventListener("click", (event) => {
        if (event.target.closest(".clip") || event.target.closest(".transition-badge")) return;
        const rect = this.trackLanesEl.getBoundingClientRect();
        const t = Math.max(0, (event.clientX - rect.left) / this.zoom);
        this.onSeek(t);
      });

      this.trackLanesEl.addEventListener("dragover", (event) => {
        if (event.dataTransfer?.types?.includes("asset-id")) {
          event.preventDefault();
          const lane = event.target.closest(".lane");
          this.trackLanesEl.querySelectorAll(".lane.drag-over").forEach((l) => l.classList.remove("drag-over"));
          lane?.classList.add("drag-over");
        }
      });

      this.trackLanesEl.addEventListener("dragleave", (event) => {
        event.target.closest(".lane")?.classList.remove("drag-over");
      });

      this.trackLanesEl.addEventListener("drop", (event) => {
        this.trackLanesEl.querySelectorAll(".lane.drag-over").forEach((l) => l.classList.remove("drag-over"));
        const assetId = event.dataTransfer?.getData("asset-id");
        if (!assetId) return;
        event.preventDefault();
        const asset = this.assets.get(assetId);
        if (!asset || asset.missing) {
          this.onToast("Media không khả dụng để kéo vào timeline.");
          return;
        }
        const lane = event.target.closest(".lane");
        const trackId = lane?.dataset.trackId;
        const rect = this.trackLanesEl.getBoundingClientRect();
        const dropTime = Math.max(0, (event.clientX - rect.left) / this.zoom);
        const dur = asset.metadata?.duration || asset.metadata?.defaultClipDuration || 5;

        const id = trackId
          ? this.state.addClipToTrack(asset.id, asset.name, trackId, dropTime, dur, "")
          : this.state.addClip(asset.id, asset.name, asset.type, dur, "");
        if (!id) {
          this.onToast("Track này không tương thích với loại media hoặc đang bị khóa.");
        }
      });
    }
  }

  updateSelectionOnly() {
    if (!this.trackLanesEl) return;
    this.trackLanesEl.querySelectorAll(".clip").forEach((el) => {
      el.classList.toggle("selected", Number(el.dataset.id) === this.state.selectedClipId);
    });
    this.trackLanesEl.querySelectorAll(".transition-badge").forEach((el) => {
      el.classList.toggle("selected", el.dataset.id === this.state.selectedTransitionId);
    });
  }

  render() {
    if (!this.state?.core) return;
    const total = Math.max(10, this.state.duration || 0);
    const viewportW = this.scrollEl ? Math.max(600, this.scrollEl.clientWidth - 190) : 1000;
    const width = Math.max(viewportW, total * this.zoom + 320);

    document.documentElement.style.setProperty("--scale", `${this.zoom}px`);
    if (this.rulerTrackEl) this.rulerTrackEl.style.width = `${width}px`;
    if (this.trackLanesEl) this.trackLanesEl.style.width = `${width}px`;

    this.renderTrackHeaders();
    this.renderRuler();
    this.renderLanesOnly();
    this.updatePlayhead(this.state.playhead, this.state.duration, false);
  }

  renderRuler() {
    if (!this.rulerCanvasEl || !this.scrollEl) return;
    const scrollLeft = this.scrollEl.scrollLeft;
    const viewportWidth = Math.max(300, this.scrollEl.clientWidth - 190);
    this.rulerCanvasEl.style.transform = `translateX(${scrollLeft}px)`;
    renderRulerCanvas(this.rulerCanvasEl, {
      scrollLeft,
      viewportWidth,
      zoom: this.zoom,
      markers: this.state.markers,
      fps: this.state.settings?.fps || 30,
    });
  }

  renderTrackHeaders() {
    if (!this.trackLabelsEl) return;
    const tracks = this.state.tracks;
    const frag = document.createDocumentFragment();

    for (const track of tracks) {
      const header = document.createElement("div");
      header.className = `track-label${track.locked ? " locked" : ""}${!track.visible ? " hidden-track" : ""}`;
      header.style.height = `${track.height || 76}px`;
      header.dataset.trackId = track.id;

      const icon = document.createElement("span");
      icon.className = `track-icon type-${track.track_type}`;
      icon.textContent = TRACK_ICONS[track.track_type] || "▣";

      const title = document.createElement("span");
      title.className = "track-name";
      title.textContent = track.name;
      title.title = `${track.name} (Nhấp đúp để đổi tên)`;
      title.ondblclick = () => {
        if (track.locked) return this.onToast("Track đang bị khóa.");
        const next = window.prompt("Đổi tên track:", track.name);
        if (next && next.trim()) this.state.renameTrack(track.id, next.trim());
      };

      const controls = document.createElement("div");
      controls.className = "track-controls";

      const lockBtn = document.createElement("button");
      lockBtn.className = `track-btn${track.locked ? " active" : ""}`;
      lockBtn.title = track.locked ? "Mở khóa track" : "Khóa track";
      lockBtn.textContent = track.locked ? "🔒" : "🔓";
      lockBtn.onclick = () => this.state.setTrackLock(track.id, !track.locked);

      const visBtn = document.createElement("button");
      visBtn.className = `track-btn${!track.visible ? " active" : ""}`;
      visBtn.title = track.visible ? "Ẩn track" : "Hiện track";
      visBtn.textContent = track.visible ? "👁" : "🚫";
      visBtn.onclick = () => this.state.setTrackVisibility(track.id, !track.visible);

      controls.append(lockBtn, visBtn);

      if (track.track_type === "audio") {
        const muteBtn = document.createElement("button");
        muteBtn.className = `track-btn${track.muted ? " active" : ""}`;
        muteBtn.title = track.muted ? "Bật tiếng" : "Tắt tiếng (Mute)";
        muteBtn.textContent = track.muted ? "🔇" : "🔊";
        muteBtn.onclick = () => this.state.setTrackMute(track.id, !track.muted);

        const soloBtn = document.createElement("button");
        soloBtn.className = `track-btn${track.solo ? " active-solo" : ""}`;
        soloBtn.title = "Solo track";
        soloBtn.textContent = "S";
        soloBtn.onclick = () => this.state.setTrackSolo(track.id, !track.solo);

        controls.append(muteBtn, soloBtn);
      }

      const menuBtn = document.createElement("button");
      menuBtn.className = "track-btn";
      menuBtn.title = "Tùy chọn track";
      menuBtn.textContent = "⋯";
      menuBtn.onclick = (e) => {
        e.stopPropagation();
        this.openTrackContextMenu(e.clientX, e.clientY, track);
      };
      controls.append(menuBtn);

      const resizeHandle = document.createElement("div");
      resizeHandle.className = "track-resize-handle";
      resizeHandle.title = "Kéo để chỉnh chiều cao track";
      resizeHandle.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        const startY = e.clientY;
        const startH = track.height || 76;
        let finalH = startH;
        resizeHandle.setPointerCapture?.(e.pointerId);
        const onMove = (me) => {
          finalH = Math.max(44, Math.min(240, startH + (me.clientY - startY)));
          header.style.height = `${finalH}px`;
          const lane = this.trackLanesEl?.querySelector(`.lane[data-track-id="${track.id}"]`);
          if (lane) lane.style.height = `${finalH}px`;
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          this.state.setTrackHeight(track.id, finalH);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp, { once: true });
      });

      header.append(icon, title, controls, resizeHandle);
      frag.append(header);
    }

    this.trackLabelsEl.replaceChildren(frag);
  }

  renderLanesOnly() {
    if (!this.trackLanesEl) return;
    const tracks = this.state.tracks;
    const allClips = this.state.clips;
    const transitions = this.state.transitions || [];
    const scrollLeft = this.scrollEl ? this.scrollEl.scrollLeft : 0;
    const viewportW = this.scrollEl ? Math.max(400, this.scrollEl.clientWidth - 190) : 1200;
    const { startTime, endTime } = computeVisibleWindow({
      scrollLeft,
      viewportWidth: viewportW,
      zoom: this.zoom,
      bufferPx: 260,
    });
    const visibleClips = filterVisibleClips(allClips, startTime, endTime);

    this.trackLanesEl.querySelectorAll(".lane").forEach((el) => el.remove());

    for (const track of tracks) {
      const lane = document.createElement("div");
      lane.className = `lane type-${track.track_type}${track.locked ? " locked" : ""}${!track.visible ? " hidden-track" : ""}`;
      lane.dataset.trackId = track.id;
      lane.dataset.kind = track.track_type;
      lane.style.height = `${track.height || 76}px`;

      const trackClips = visibleClips.filter((c) => c.track_id === track.id);
      for (const clip of trackClips) {
        lane.append(this.buildClipElement(clip, track));
      }

      // Render transition badges on this track
      const trackClipIds = new Set(trackClips.map((c) => c.id));
      for (const tr of transitions) {
        if (!trackClipIds.has(tr.fromClipId)) continue;
        const fromClip = trackClips.find((c) => c.id === tr.fromClipId);
        if (!fromClip) continue;
        const badge = document.createElement("button");
        badge.className = `transition-badge${this.state.selectedTransitionId === tr.id ? " selected" : ""}`;
        badge.dataset.id = tr.id;
        badge.style.left = `${(fromClip.start + fromClip.duration) * this.zoom - 11}px`;
        badge.title = `Chuyển cảnh: ${tr.type} (${tr.duration}s)`;
        badge.textContent = "⇄";
        badge.onclick = (e) => {
          e.stopPropagation();
          this.state.selectTransition(tr.id);
        };
        lane.append(badge);
      }

      this.trackLanesEl.insertBefore(lane, this.playheadLineEl);
    }
  }

  buildClipElement(clip, track) {
    const el = document.createElement("div");
    const widthPx = Math.max(26, clip.duration * this.zoom);
    const classes = ["clip", `type-${clip.kind}`];
    if (this.state.selectedClipId === clip.id) classes.push("selected");
    if (clip.locked || track.locked) classes.push("locked");
    if (clip.visible === false || !track.visible) classes.push("hidden-clip");

    el.className = classes.join(" ");
    el.style.left = `${clip.start * this.zoom}px`;
    el.style.width = `${widthPx}px`;
    el.dataset.id = String(clip.id);

    const asset = this.assets.get(clip.asset_id);

    if ((clip.media_type === "video" || clip.media_type === "image") && asset && !asset.missing) {
      const strip = document.createElement("div");
      strip.className = "clip-thumbs";
      const times = computeThumbnailTimestamps(clip.source_start || 0, clip.duration, widthPx, 64);
      for (const t of times) {
        const slot = document.createElement("div");
        slot.className = "clip-thumb-slot";
        const cached = this.thumbnails.getCachedFrame(asset, t);
        if (cached) {
          const img = document.createElement("img");
          img.src = cached;
          img.alt = "";
          slot.append(img);
        } else {
          this.thumbnails.requestFrame(asset, t).then((dataUrl) => {
            if (dataUrl && slot.isConnected) {
              const img = document.createElement("img");
              img.src = dataUrl;
              img.alt = "";
              slot.replaceChildren(img);
            }
          }).catch(() => {});
        }
        strip.append(slot);
      }
      el.append(strip);
    } else if (clip.media_type === "audio" && asset && !asset.missing) {
      const waveCanvas = document.createElement("canvas");
      waveCanvas.className = "clip-waveform";
      const cs = getComputedStyle(document.documentElement);
      const waveColor = track.muted
        ? (cs.getPropertyValue("--text-muted").trim() || "#6e7a8a")
        : (cs.getPropertyValue("--cyan").trim() || "#57c8dc");
      const drawWave = (peaks) => {
        if (!waveCanvas.isConnected) return;
        renderWaveformToCanvas(waveCanvas, peaks, {
          sourceStart: clip.source_start || 0,
          duration: clip.duration,
          width: Math.min(2048, widthPx),
          height: Math.max(20, (track.height || 58) - 16),
          color: waveColor,
        });
      };
      const cachedWave = this.waveforms.getCached(asset);
      if (cachedWave) {
        drawWave(cachedWave);
      } else if (!this.waveforms.hasError(asset)) {
        this.waveforms.getWaveform(asset).then((peaks) => {
          if (peaks) drawWave(peaks);
        }).catch(() => {});
      }
      el.append(waveCanvas);
    }

    // Keyframe diamond markers on clip
    if (clip.keyframes?.length) {
      const seenTimes = new Set();
      for (const kf of clip.keyframes) {
        const key = kf.time.toFixed(2);
        if (seenTimes.has(key)) continue;
        seenTimes.add(key);
        const dot = document.createElement("button");
        dot.className = "clip-kf-dot";
        dot.style.left = `${Math.max(4, Math.min(widthPx - 8, kf.time * this.zoom))}px`;
        dot.title = `Keyframe ${kf.property} @ ${kf.time.toFixed(2)}s`;
        dot.onclick = (e) => {
          e.stopPropagation();
          this.onSeek(clip.start + kf.time);
        };
        el.append(dot);
      }
    }

    const leftHandle = document.createElement("div");
    leftHandle.className = "clip-handle left";
    leftHandle.title = "Kéo để cắt đầu clip";

    const rightHandle = document.createElement("div");
    rightHandle.className = "clip-handle right";
    rightHandle.title = "Kéo để cắt cuối clip";

    const label = document.createElement("div");
    label.className = "clip-label";
    label.textContent = `${clip.locked ? "🔒 " : ""}${clip.name} (${formatTimecode(clip.duration)})`;

    el.append(leftHandle, label, rightHandle);

    el.addEventListener("click", (e) => {
      e.stopPropagation();
      this.state.selectClip(clip.id);
    });

    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.state.selectClip(clip.id);
      this.openClipContextMenu(e.clientX, e.clientY, clip, track);
    });

    el.addEventListener("pointerdown", (event) => this.onClipPointerDown(event, clip, track, el));
    return el;
  }

  onClipPointerDown(event, clip, track, el) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    if (clip.locked || track.locked) {
      this.state.selectClip(clip.id);
      this.onToast("Clip hoặc track đang bị khóa.");
      return;
    }

    // Pointer capture BEFORE selection state change so DOM element stays mounted
    try {
      el.setPointerCapture?.(event.pointerId);
    } catch {}
    this.state.selectClip(clip.id);

    let mode = "move";
    if (event.target.classList.contains("left")) mode = "trim-left";
    else if (event.target.classList.contains("right")) mode = "trim-right";

    this.state.beginTransaction();

    this.dragState = {
      id: clip.id,
      mode,
      pointerId: event.pointerId,
      originX: event.clientX,
      originY: event.clientY,
      originStart: clip.start,
      originDuration: clip.duration,
      originTrackId: clip.track_id,
      el,
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onEsc);
    };

    const onMove = (e) => this.onPointerMove(e);
    const onUp = (e) => {
      cleanup();
      this.onPointerUp(e);
    };
    const onCancel = (e) => {
      cleanup();
      this.onPointerCancel(e);
    };
    const onEsc = (e) => {
      if (e.key === "Escape") {
        cleanup();
        this.onPointerCancel(e);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onEsc);
  }

  onPointerMove(event) {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    const dx = (event.clientX - this.dragState.originX) / this.zoom;
    let snapGuide = null;

    if (this.dragState.mode === "move") {
      let targetStart = Math.max(0, this.dragState.originStart + dx);
      const snapRes = this.state.computeSnap(
        this.dragState.id,
        targetStart,
        this.dragState.originDuration,
        this.zoom,
        "move"
      );
      if (snapRes.snapped) {
        targetStart = snapRes.snappedTime;
        snapGuide = snapRes.guideTime;
      }

      const targetLane = this.findLaneAtClientY(event.clientY);
      const targetTrackId = targetLane?.dataset.trackId;
      if (targetTrackId && targetTrackId !== this.dragState.originTrackId) {
        const moved = this.state.moveClipToTrack(this.dragState.id, targetTrackId, targetStart, { emitChange: false });
        if (moved) {
          this.dragState.originTrackId = targetTrackId;
        } else {
          this.state.moveClip(this.dragState.id, targetStart, { emitChange: false });
        }
      } else {
        this.state.moveClip(this.dragState.id, targetStart, { emitChange: false });
      }
    } else if (this.dragState.mode === "trim-left") {
      let nextStart = Math.max(0, this.dragState.originStart + dx);
      const snapRes = this.state.computeSnap(
        this.dragState.id,
        nextStart,
        this.dragState.originDuration,
        this.zoom,
        "trim-left"
      );
      if (snapRes.snapped) {
        nextStart = snapRes.snappedTime;
        snapGuide = snapRes.guideTime;
      }
      this.state.trimLeft(this.dragState.id, nextStart, { emitChange: false });
    } else if (this.dragState.mode === "trim-right") {
      let nextEnd = this.dragState.originStart + Math.max(0.1, this.dragState.originDuration + dx);
      const snapRes = this.state.computeSnap(
        this.dragState.id,
        nextEnd,
        this.dragState.originDuration,
        this.zoom,
        "trim-right"
      );
      if (snapRes.snapped) {
        nextEnd = snapRes.snappedTime;
        snapGuide = snapRes.guideTime;
      }
      const nextDur = Math.max(0.1, nextEnd - this.dragState.originStart);
      if (this.rippleTrimMode) {
        this.state.rippleTrimRight(this.dragState.id, nextDur, this.state.rippleScope, { emitChange: false });
      } else {
        this.state.trimRight(this.dragState.id, nextDur, { emitChange: false });
      }
    }

    const updated = this.state.clips.find((c) => c.id === this.dragState.id);
    if (updated && this.dragState.el) {
      this.dragState.el.style.left = `${updated.start * this.zoom}px`;
      this.dragState.el.style.width = `${Math.max(26, updated.duration * this.zoom)}px`;
      const lbl = this.dragState.el.querySelector(".clip-label");
      if (lbl) lbl.textContent = `${updated.name} (${formatTimecode(updated.duration)})`;
      this.showTrimTooltip(event.clientX, event.clientY, updated);
    }

    this.updateSnapGuide(snapGuide);
    this.autoScrollNearEdges(event.clientX);
    this.updatePlayhead(this.state.playhead, this.state.duration, false);
  }

  onPointerUp(event) {
    if (!this.dragState || (event.pointerId !== undefined && event.pointerId !== this.dragState.pointerId)) {
      return;
    }
    try { this.dragState.el?.releasePointerCapture?.(event.pointerId); } catch {}
    this.dragState = null;
    this.updateSnapGuide(null);
    this.hideTrimTooltip();
    this.state.commitTransaction();
    this.render();
  }

  onPointerCancel(event) {
    if (!this.dragState) return;
    try {
      if (event?.pointerId !== undefined) {
        this.dragState.el?.releasePointerCapture?.(event.pointerId);
      }
    } catch {}
    this.dragState = null;
    this.updateSnapGuide(null);
    this.hideTrimTooltip();
    this.state.cancelTransaction();
    this.render();
  }

  findLaneAtClientY(clientY) {
    if (!this.trackLanesEl) return null;
    for (const lane of this.trackLanesEl.querySelectorAll(".lane")) {
      const r = lane.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) return lane;
    }
    return null;
  }

  autoScrollNearEdges(clientX) {
    if (!this.scrollEl) return;
    const rect = this.scrollEl.getBoundingClientRect();
    const edgeMargin = 48;
    if (clientX > rect.right - edgeMargin) {
      this.scrollEl.scrollLeft += 18;
    } else if (clientX < rect.left + 190 + edgeMargin) {
      this.scrollEl.scrollLeft = Math.max(0, this.scrollEl.scrollLeft - 18);
    }
  }

  updateSnapGuide(guideTime) {
    if (!this.snapGuideEl) return;
    if (guideTime === null || guideTime === undefined) {
      this.snapGuideEl.hidden = true;
      return;
    }
    this.snapGuideEl.hidden = false;
    this.snapGuideEl.style.left = `${guideTime * this.zoom}px`;
  }

  showTrimTooltip(x, y, clip) {
    if (!this.trimTooltipEl) return;
    this.trimTooltipEl.hidden = false;
    this.trimTooltipEl.style.left = `${Math.min(window.innerWidth - 180, x + 12)}px`;
    this.trimTooltipEl.style.top = `${Math.max(10, y - 38)}px`;
    this.trimTooltipEl.textContent = `${formatTimecode(clip.start)} → ${formatTimecode(clip.start + clip.duration)} (${clip.duration.toFixed(2)}s)`;
  }

  hideTrimTooltip() {
    if (this.trimTooltipEl) this.trimTooltipEl.hidden = true;
  }

  updatePlayhead(playheadTime, totalDuration, isPlaying = false) {
    const x = (playheadTime || 0) * this.zoom;
    if (this.playheadLineEl) {
      this.playheadLineEl.style.left = `${x}px`;
    }
    if (this.currentTimeEl) {
      this.currentTimeEl.textContent = formatTimecode(playheadTime);
    }
    if (this.totalTimeEl) {
      this.totalTimeEl.textContent = formatTimecode(totalDuration);
    }
    if (isPlaying && this.state.autoScrollEnabled && this.scrollEl && !this.dragState) {
      const viewW = Math.max(200, this.scrollEl.clientWidth - 190);
      const scrollLeft = this.scrollEl.scrollLeft;
      if (x > scrollLeft + viewW - 40) {
        this.scrollEl.scrollLeft = Math.max(0, x - viewW * 0.25);
      } else if (x < scrollLeft) {
        this.scrollEl.scrollLeft = Math.max(0, x - 40);
      }
    }
  }

  openClipContextMenu(x, y, clip, track) {
    if (!this.contextMenu) return;
    const nextClipOnTrack = this.state.clips
      .filter((c) => c.track_id === clip.track_id && c.id !== clip.id && c.start >= clip.start + clip.duration - 0.1)
      .sort((a, b) => a.start - b.start)[0];

    this.contextMenu.show(x, y, [
      {
        label: "✂ Tách clip tại đầu phát",
        disabled: clip.locked || track.locked,
        action: () => {
          if (!this.state.splitClip(clip.id, this.state.playhead)) {
            this.onToast("Đặt đầu phát cách hai mép clip ít nhất 0,1 giây.");
          }
        },
      },
      {
        label: "⇄ Thêm chuyển cảnh tới clip kế tiếp",
        disabled: !nextClipOnTrack || clip.locked || track.locked,
        action: () => {
          this.state.addTransition({
            id: "",
            fromClipId: clip.id,
            toClipId: nextClipOnTrack.id,
            type: "fade",
            duration: 0.5,
            direction: "left",
            intensity: 1.0,
          });
          this.onToast("Đã thêm chuyển cảnh Fade");
        },
      },
      {
        label: "⌫ Xóa clip (giữ khoảng trống)",
        disabled: clip.locked || track.locked,
        action: () => this.state.removeClip(clip.id),
      },
      {
        label: "⇇ Ripple Delete (xóa & dồn timeline)",
        danger: true,
        disabled: clip.locked || track.locked,
        action: () => this.state.rippleDelete(clip.id, this.state.rippleScope),
      },
      { separator: true },
      {
        label: clip.locked ? "🔓 Mở khóa clip" : "🔒 Khóa clip",
        action: () => this.state.setClipLock(clip.id, !clip.locked),
      },
      {
        label: clip.visible === false ? "👁 Hiện clip" : "🚫 Ẩn clip",
        action: () => this.state.setClipVisibility(clip.id, clip.visible === false),
      },
    ]);
  }

  openTrackContextMenu(x, y, track) {
    if (!this.contextMenu) return;
    this.contextMenu.show(x, y, [
      {
        label: "↑ Di chuyển track lên",
        disabled: track.order <= 0,
        action: () => this.state.reorderTrack(track.id, Math.max(0, track.order - 1)),
      },
      {
        label: "↓ Di chuyển track xuống",
        action: () => this.state.reorderTrack(track.id, track.order + 1),
      },
      {
        label: "❐ Nhân bản track",
        action: () => this.state.duplicateTrack(track.id),
      },
      {
        label: "✎ Đổi tên track",
        disabled: track.locked,
        action: () => {
          const next = window.prompt("Tên track mới:", track.name);
          if (next && next.trim()) this.state.renameTrack(track.id, next.trim());
        },
      },
      { separator: true },
      {
        label: "🗑 Xóa track",
        danger: true,
        disabled: track.locked || this.state.tracks.length <= 1,
        action: () => {
          if (!this.state.removeTrack(track.id)) {
            this.onToast("Không thể xóa track đang bị khóa hoặc track cuối cùng.");
          }
        },
      },
    ]);
  }
}
