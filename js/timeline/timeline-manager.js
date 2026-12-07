export function formatTimecode(value) {
  const t = Number.isFinite(value) ? Math.max(0, value) : 0;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
}

export class TimelineManager {
  constructor({
    stateManager,
    rulerMarksEl,
    trackLanesEl,
    playheadLineEl,
    currentTimeEl,
    totalTimeEl,
    onSeek = () => {},
  }) {
    this.state = stateManager;
    this.rulerMarksEl = rulerMarksEl;
    this.trackLanesEl = trackLanesEl;
    this.playheadLineEl = playheadLineEl;
    this.currentTimeEl = currentTimeEl;
    this.totalTimeEl = totalTimeEl;
    this.onSeek = onSeek;

    this.zoom = 70;
    this.dragState = null;
    this.lastRenderKey = "";

    this.bindEvents();
  }

  setZoom(value) {
    const next = Math.max(35, Math.min(130, Number(value) || 70));
    if (next === this.zoom) return;
    this.zoom = next;
    this.render({ force: true });
  }

  bindEvents() {
    if (!this.trackLanesEl) return;

    this.trackLanesEl.addEventListener("click", (event) => {
      if (event.target.closest(".clip")) return;
      const rect = this.trackLanesEl.getBoundingClientRect();
      const targetTime = Math.max(0, (event.clientX - rect.left) / this.zoom);
      this.onSeek(targetTime);
    });

    this._onPointerMove = (event) => this.onPointerMove(event);
    this._onPointerUp = (event) => this.onPointerUp(event);
  }

  render({ force = false } = {}) {
    if (!this.state?.core || !this.trackLanesEl || !this.rulerMarksEl) return;

    const clips = this.state.clips;
    const total = Math.max(5, this.state.duration || 0);
    const renderKey = JSON.stringify({
      zoom: this.zoom,
      selected: this.state.selectedClipId,
      total,
      clips: clips.map((c) => [c.id, c.name, c.kind, c.start, c.duration, c.locked, c.visible]),
    });

    if (!force && renderKey === this.lastRenderKey) {
      this.updatePlayhead(this.state.playhead, this.state.duration);
      return;
    }
    this.lastRenderKey = renderKey;

    document.documentElement.style.setProperty("--scale", `${this.zoom}px`);
    const width = Math.max(1000, total * this.zoom + 250);
    this.rulerMarksEl.style.width = `${width}px`;
    this.trackLanesEl.style.width = `${width}px`;

    const rulerFrag = document.createDocumentFragment();
    for (let time = 0; time <= total + 0.001; time += 5) {
      const mark = document.createElement("span");
      mark.className = "ruler-mark";
      mark.style.left = `${time * this.zoom + 4}px`;
      mark.textContent = formatTimecode(time);
      rulerFrag.append(mark);
    }
    this.rulerMarksEl.replaceChildren(rulerFrag);

    const lanes = new Map();
    this.trackLanesEl.querySelectorAll(".lane").forEach((lane) => {
      lane.replaceChildren();
      lanes.set(lane.dataset.kind, lane);
    });

    for (const clip of clips) {
      const el = document.createElement("div");
      const classes = ["clip"];
      if (clip.kind === "audio") classes.push("audio");
      if (clip.kind === "text") classes.push("text");
      if (this.state.selectedClipId === clip.id) classes.push("selected");
      if (clip.locked) classes.push("locked");
      if (clip.visible === false) classes.push("hidden-clip");
      el.className = classes.join(" ");
      el.style.left = `${clip.start * this.zoom}px`;
      el.style.width = `${Math.max(25, clip.duration * this.zoom)}px`;
      el.dataset.id = String(clip.id);

      const leftHandle = document.createElement("div");
      leftHandle.className = "clip-handle left";
      leftHandle.title = "Cắt đầu clip";

      const rightHandle = document.createElement("div");
      rightHandle.className = "clip-handle right";
      rightHandle.title = "Cắt cuối clip";

      const name = document.createElement("div");
      name.className = "clip-name";
      name.textContent = clip.locked ? `🔒 ${clip.name}` : clip.name;

      const sub = document.createElement("div");
      sub.className = "clip-sub";
      sub.textContent = formatTimecode(clip.duration);

      el.append(leftHandle, name, sub, rightHandle);

      el.addEventListener("click", (e) => {
        e.stopPropagation();
        this.state.selectClip(clip.id);
      });

      el.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        this.state.selectClip(clip.id);
        if (clip.locked) return;

        let mode = "move";
        if (event.target.classList.contains("left")) mode = "trim-left";
        else if (event.target.classList.contains("right")) mode = "trim-right";

        this.state.beginTransaction();
        this.dragState = {
          id: clip.id,
          mode,
          pointerId: event.pointerId,
          originX: event.clientX,
          originStart: clip.start,
          originDuration: clip.duration,
          el,
        };
        window.addEventListener("pointermove", this._onPointerMove);
        window.addEventListener("pointerup", this._onPointerUp, { once: true });
        window.addEventListener("pointercancel", this._onPointerUp, { once: true });
      });

      lanes.get(clip.kind)?.append(el);
    }

    this.updatePlayhead(this.state.playhead, this.state.duration);
  }

  onPointerMove(event) {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    const dx = (event.clientX - this.dragState.originX) / this.zoom;

    if (this.dragState.mode === "move") {
      const next = Math.max(0, this.dragState.originStart + dx);
      this.state.moveClip(this.dragState.id, next, { emitChange: false });
    } else if (this.dragState.mode === "trim-left") {
      const nextStart = Math.max(0, this.dragState.originStart + dx);
      this.state.trimLeft(this.dragState.id, nextStart, { emitChange: false });
    } else if (this.dragState.mode === "trim-right") {
      const nextDuration = Math.max(0.1, this.dragState.originDuration + dx);
      this.state.trimRight(this.dragState.id, nextDuration, { emitChange: false });
    }

    const updated = this.state.clips.find((c) => c.id === this.dragState.id);
    if (updated && this.dragState.el) {
      this.dragState.el.style.left = `${updated.start * this.zoom}px`;
      this.dragState.el.style.width = `${Math.max(25, updated.duration * this.zoom)}px`;
      const sub = this.dragState.el.querySelector(".clip-sub");
      if (sub) sub.textContent = formatTimecode(updated.duration);
    }
    this.updatePlayhead(this.state.playhead, this.state.duration);
  }

  onPointerUp(event) {
    if (!this.dragState || (event.pointerId !== undefined && event.pointerId !== this.dragState.pointerId)) {
      return;
    }
    this.dragState = null;
    window.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointercancel", this._onPointerUp);
    this.state.commitTransaction();
    this.render({ force: true });
  }

  updatePlayhead(playheadTime, totalDuration) {
    if (this.playheadLineEl) {
      this.playheadLineEl.style.left = `${(playheadTime || 0) * this.zoom}px`;
    }
    if (this.currentTimeEl) {
      this.currentTimeEl.textContent = formatTimecode(playheadTime);
    }
    if (this.totalTimeEl) {
      this.totalTimeEl.textContent = formatTimecode(totalDuration);
    }
  }
}
