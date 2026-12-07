export class StateManager {
  constructor(core) {
    this.core = core;
    this.selectedClipId = null;
    this.selectedTransitionId = null;
    this.snapEnabled = true;
    this.snapThresholdPx = 10;
    this.rippleScope = "track";
    this.autoScrollEnabled = true;
    this.listeners = new Set();
    this._cache = {};
  }

  invalidateCache() {
    this._cache = {};
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(reason = "edit") {
    if (reason !== "playhead" && reason !== "selection") {
      this.invalidateCache();
    }
    for (const listener of this.listeners) {
      listener(reason, this);
    }
  }

  get clips() {
    if (!this.core) return [];
    if (!this._cache.clips) this._cache.clips = this.core.clips_json();
    return this._cache.clips;
  }

  get tracks() {
    if (!this.core) return [];
    if (!this._cache.tracks) this._cache.tracks = this.core.tracks_json();
    return this._cache.tracks;
  }

  get assets() {
    if (!this.core) return [];
    if (!this._cache.assets) this._cache.assets = this.core.assets_json();
    return this._cache.assets;
  }

  get markers() {
    if (!this.core) return [];
    if (!this._cache.markers) this._cache.markers = this.core.markers_json();
    return this._cache.markers;
  }

  get transitions() {
    if (!this.core) return [];
    if (!this._cache.transitions) this._cache.transitions = this.core.transitions_json?.() || [];
    return this._cache.transitions;
  }

  get settings() {
    if (!this.core) return { width: 1920, height: 1080, fps: 30, background: "#000000" };
    if (!this._cache.settings) {
      this._cache.settings = this.core.project_settings_json?.() || {
        width: 1920,
        height: 1080,
        fps: 30,
        background: "#000000",
      };
    }
    return this._cache.settings;
  }

  get projectName() {
    if (!this.core) return "Dự án chưa đặt tên";
    return this.core.project_name?.() || "Dự án chưa đặt tên";
  }

  get playhead() {
    return this.core ? this.core.playhead() : 0;
  }

  get duration() {
    return this.core ? this.core.duration() : 0;
  }

  get historyState() {
    return this.core
      ? this.core.history_state_json()
      : { canUndo: false, canRedo: false, undoCount: 0, redoCount: 0 };
  }

  get selectedClip() {
    if (this.selectedClipId === null) return null;
    return this.clips.find((c) => c.id === this.selectedClipId) || null;
  }

  get selectedTransition() {
    if (this.selectedTransitionId === null) return null;
    return this.transitions.find((t) => t.id === this.selectedTransitionId) || null;
  }

  selectClip(id) {
    const nextId = id ?? null;
    if (this.selectedClipId === nextId && this.selectedTransitionId === null) return;
    this.selectedClipId = nextId;
    this.selectedTransitionId = null;
    this.emit("selection");
  }

  selectTransition(id) {
    const nextId = id ?? null;
    this.selectedTransitionId = nextId;
    if (nextId !== null) this.selectedClipId = null;
    this.emit("selection");
  }

  setPlayhead(time) {
    if (!this.core) return;
    this.core.set_playhead(time);
    this.emit("playhead");
  }

  touch() {
    this.core?.touch_updated_at?.(new Date().toISOString());
  }

  registerAsset(assetRecord) {
    this.core.register_asset_json(JSON.stringify(assetRecord));
    this.touch();
    this.emit("edit");
  }

  unregisterAsset(assetId, force = false) {
    const ok = this.core.unregister_asset(assetId, force);
    if (ok) {
      if (this.selectedClipId !== null && !this.clips.some((c) => c.id === this.selectedClipId)) {
        this.selectedClipId = null;
      }
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  addTrack(trackType, name = "") {
    const id = this.core.add_track(trackType, name);
    if (id) {
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  removeTrack(trackId) {
    const ok = this.core.remove_track(trackId);
    if (ok) {
      this.invalidateCache();
      if (this.selectedClipId !== null && !this.clips.some((c) => c.id === this.selectedClipId)) {
        this.selectedClipId = null;
      }
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  duplicateTrack(trackId) {
    const id = this.core.duplicate_track(trackId);
    if (id) {
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  renameTrack(trackId, name) {
    const ok = this.core.rename_track(trackId, name);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  reorderTrack(trackId, newOrder) {
    const ok = this.core.reorder_track(trackId, newOrder);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  setTrackVisibility(trackId, visible) {
    const ok = this.core.set_track_visibility(trackId, visible);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  setTrackLock(trackId, locked) {
    const ok = this.core.set_track_lock(trackId, locked);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  setTrackMute(trackId, muted) {
    const ok = this.core.set_track_mute(trackId, muted);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  setTrackSolo(trackId, solo) {
    const ok = this.core.set_track_solo(trackId, solo);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  setTrackHeight(trackId, height) {
    const ok = this.core.set_track_height(trackId, Math.round(height));
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  addClip(assetId, name, kind, durationVal, color = "") {
    const id = this.core.add_clip(assetId, name, kind, durationVal, color);
    if (id) {
      this.selectedClipId = id;
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  addClipToTrack(assetId, name, trackId, start, durationVal, color = "") {
    const id = this.core.add_clip_to_track(assetId, name, trackId, start, durationVal, color);
    if (id) {
      this.selectedClipId = id;
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  removeClip(id) {
    const ok = this.core.remove_clip(id);
    if (ok) {
      if (this.selectedClipId === id) this.selectedClipId = null;
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  moveClip(id, start, { emitChange = true } = {}) {
    const ok = this.core.move_clip(id, start);
    if (ok) {
      this._cache.clips = null;
      if (emitChange) {
        this.touch();
        this.emit("edit");
      }
    }
    return ok;
  }

  moveClipToTrack(id, trackId, start, { emitChange = true } = {}) {
    const ok = this.core.move_clip_to_track(id, trackId, start);
    if (ok) {
      this._cache.clips = null;
      if (emitChange) {
        this.touch();
        this.emit("edit");
      }
    }
    return ok;
  }

  trimLeft(id, newStart, { emitChange = true } = {}) {
    const ok = this.core.trim_left(id, newStart);
    if (ok) {
      this._cache.clips = null;
      if (emitChange) {
        this.touch();
        this.emit("edit");
      }
    }
    return ok;
  }

  trimRight(id, newDuration, { emitChange = true } = {}) {
    const ok = this.core.trim_right(id, newDuration);
    if (ok) {
      this._cache.clips = null;
      if (emitChange) {
        this.touch();
        this.emit("edit");
      }
    }
    return ok;
  }

  renameClip(id, name) {
    const ok = this.core.rename_clip(id, name);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  splitClip(id, at) {
    const newId = this.core.split_clip(id, at);
    if (newId) {
      this.selectedClipId = newId;
      this.touch();
      this.emit("edit");
    }
    return newId;
  }

  setClipVisibility(id, visible) {
    const ok = this.core.set_clip_visibility(id, visible);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  setClipLock(id, locked) {
    const ok = this.core.set_clip_lock(id, locked);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  patchClip(id, patchObj, { emitChange = true } = {}) {
    const ok = this.core.patch_clip_json(id, JSON.stringify(patchObj));
    if (ok) {
      this._cache.clips = null;
      if (emitChange) {
        this.touch();
        this.emit("edit");
      }
    }
    return ok;
  }

  addTransition(transitionObj) {
    const id = this.core.add_transition_json(JSON.stringify(transitionObj));
    if (id) {
      this.selectedTransitionId = id;
      this.selectedClipId = null;
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  removeTransition(id) {
    const ok = this.core.remove_transition(id);
    if (ok) {
      if (this.selectedTransitionId === id) this.selectedTransitionId = null;
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  rippleDelete(clipId, scope = this.rippleScope) {
    const ok = this.core.ripple_delete(clipId, scope);
    if (ok) {
      if (this.selectedClipId === clipId) this.selectedClipId = null;
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  rippleTrimRight(clipId, newDuration, scope = this.rippleScope, { emitChange = true } = {}) {
    const ok = this.core.ripple_trim_right(clipId, newDuration, scope);
    if (ok) {
      this._cache.clips = null;
      if (emitChange) {
        this.touch();
        this.emit("edit");
      }
    }
    return ok;
  }

  rippleInsert(assetId, name, trackId, insertAt, durationVal, color = "", scope = this.rippleScope) {
    const id = this.core.ripple_insert_json(
      JSON.stringify({ assetId, name, trackId, insertAt, duration: durationVal, color, scope })
    );
    if (id) {
      this.selectedClipId = id;
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  computeSnap(excludeClipId, targetTime, clipDuration, zoom, mode = "move") {
    if (!this.snapEnabled || !this.core) {
      return { snapped: false, snappedTime: Math.max(0, targetTime), guideTime: null, edge: "none" };
    }
    const thresholdSec = this.snapThresholdPx / Math.max(10, zoom);
    return this.core.compute_snap_json(excludeClipId, targetTime, clipDuration, thresholdSec, mode);
  }

  addMarker(time, label = "Marker", color = "#57c8dc") {
    const id = this.core.add_marker(time, label, color);
    if (id) {
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  removeMarker(id) {
    const ok = this.core.remove_marker(id);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  setProjectName(name) {
    const ok = this.core.set_project_name(name);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  setProjectSettings(width, height, fps, background) {
    const ok = this.core.set_project_settings(width, height, fps, background);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  beginTransaction() {
    this.core.begin_transaction();
  }

  commitTransaction() {
    const committed = this.core.commit_transaction();
    if (committed) {
      this.touch();
      this.emit("edit");
    }
    return committed;
  }

  cancelTransaction() {
    const canceled = this.core.cancel_transaction();
    if (canceled) {
      this.emit("history");
    }
    return canceled;
  }

  undo() {
    const ok = this.core.undo();
    if (ok) {
      this.invalidateCache();
      if (this.selectedClipId !== null && !this.clips.some((c) => c.id === this.selectedClipId)) {
        this.selectedClipId = null;
      }
      this.touch();
      this.emit("history");
    }
    return ok;
  }

  redo() {
    const ok = this.core.redo();
    if (ok) {
      this.invalidateCache();
      if (this.selectedClipId !== null && !this.clips.some((c) => c.id === this.selectedClipId)) {
        this.selectedClipId = null;
      }
      this.touch();
      this.emit("history");
    }
    return ok;
  }
}
