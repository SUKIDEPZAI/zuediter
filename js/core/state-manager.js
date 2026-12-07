export class StateManager {
  constructor(core) {
    this.core = core;
    this.selectedClipId = null;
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

  addClip(assetId, name, kind, durationVal, color) {
    const id = this.core.add_clip(assetId, name, kind, durationVal, color);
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

  setProjectName(name) {
    const ok = this.core.set_project_name(name);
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
