export class StateManager {
  constructor(core) {
    this.core = core;
    this.selectedClipId = null;
    this.snapEnabled = true;
    this.snapThresholdPx = 10;
    this.rippleScope = "track"; // "track" | "linked" | "all"
    this.autoScrollEnabled = true;
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(reason = "edit") {
    for (const listener of this.listeners) {
      listener(reason, this);
    }
  }

  get clips() {
    return this.core ? this.core.clips_json() : [];
  }

  get tracks() {
    return this.core ? this.core.tracks_json() : [];
  }

  get assets() {
    return this.core ? this.core.assets_json() : [];
  }

  get markers() {
    return this.core ? this.core.markers_json() : [];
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

  selectClip(id) {
    const nextId = id ?? null;
    if (this.selectedClipId === nextId) return;
    this.selectedClipId = nextId;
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

  unregisterAsset(assetId) {
    const ok = this.core.unregister_asset(assetId);
    if (ok) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  // Dynamic Track operations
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
      this.emit("layout");
    }
    return ok;
  }

  // Clip operations
  addClip(assetId, name, kind, durationVal, color) {
    const id = this.core.add_clip(assetId, name, kind, durationVal, color);
    if (id) {
      this.selectedClipId = id;
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  addClipToTrack(assetId, name, trackId, start, durationVal, color) {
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
    if (ok && emitChange) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  moveClipToTrack(id, trackId, start, { emitChange = true } = {}) {
    const ok = this.core.move_clip_to_track(id, trackId, start);
    if (ok && emitChange) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  trimLeft(id, newStart, { emitChange = true } = {}) {
    const ok = this.core.trim_left(id, newStart);
    if (ok && emitChange) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  trimRight(id, newDuration, { emitChange = true } = {}) {
    const ok = this.core.trim_right(id, newDuration);
    if (ok && emitChange) {
      this.touch();
      this.emit("edit");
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

  // Ripple Editing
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
    if (ok && emitChange) {
      this.touch();
      this.emit("edit");
    }
    return ok;
  }

  rippleInsert(assetId, name, trackId, insertAt, durationVal, color, scope = this.rippleScope) {
    const id = this.core.ripple_insert(assetId, name, trackId, insertAt, durationVal, color, scope);
    if (id) {
      this.selectedClipId = id;
      this.touch();
      this.emit("edit");
    }
    return id;
  }

  // Snap
  computeSnap(excludeClipId, targetTime, clipDuration, zoom, mode = "move") {
    if (!this.snapEnabled || !this.core) {
      return { snapped: false, snappedTime: Math.max(0, targetTime), guideTime: null, edge: "none" };
    }
    const thresholdSec = this.snapThresholdPx / Math.max(10, zoom);
    return this.core.compute_snap_json(excludeClipId, targetTime, clipDuration, thresholdSec, mode);
  }

  // Markers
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

  undo() {
    const ok = this.core.undo();
    if (ok) {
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
      if (this.selectedClipId !== null && !this.clips.some((c) => c.id === this.selectedClipId)) {
        this.selectedClipId = null;
      }
      this.touch();
      this.emit("history");
    }
    return ok;
  }
}
