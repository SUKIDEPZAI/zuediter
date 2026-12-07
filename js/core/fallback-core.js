// Pure JS fallback implementing the exact EditorCore WASM API
// Used ONLY when ./pkg/bk_edit_core.js (WASM) is not built or blocked by the browser.

const MIN_DURATION = 0.1;
const MAX_TIME = 86400;

function safeTime(v) {
  return Number.isFinite(v) ? Math.max(0, Math.min(MAX_TIME, v)) : 0;
}
function safeDuration(v) {
  return Number.isFinite(v) ? Math.max(MIN_DURATION, Math.min(MAX_TIME, v)) : 5;
}
function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function defaultTracks() {
  return [
    { id: "track-video-1", type: "video", name: "Video 1", order: 0, visible: true, muted: false, hidden: false, locked: false, solo: false, height: 76 },
    { id: "track-audio-1", type: "audio", name: "Âm thanh 1", order: 1, visible: true, muted: false, hidden: false, locked: false, solo: false, height: 58 },
    { id: "track-text-1", type: "text", name: "Văn bản 1", order: 2, visible: true, muted: false, hidden: false, locked: false, solo: false, height: 46 },
  ];
}

export class JsEditorCore {
  constructor() {
    this.reset_project("project-default", "Dự án chưa đặt tên", new Date().toISOString());
  }

  reset_project(id, name, timestamp) {
    this.state = {
      id: id || "project-default",
      name: (name || "").trim() || "Dự án chưa đặt tên",
      schemaVersion: 3,
      createdAt: timestamp || new Date().toISOString(),
      updatedAt: timestamp || new Date().toISOString(),
      settings: { width: 1920, height: 1080, fps: 30, background: "#000000" },
      assets: [],
      tracks: defaultTracks(),
      clips: [],
      markers: [],
      transitions: [],
      nextId: 1,
      nextTrackNum: 4,
      playhead: 0,
    };
    this.undoStack = [];
    this.redoStack = [];
    this.pendingBefore = null;
    this.inTransaction = false;
  }

  _record(before) {
    if (this.undoStack.length >= 100) this.undoStack.shift();
    this.undoStack.push(before);
    this.redoStack = [];
  }

  _mutate(fn) {
    const before = clone(this.state);
    const res = fn();
    if (res && !this.inTransaction) this._record(before);
    return res;
  }

  project_name() { return this.state.name; }
  project_settings_json() { return clone(this.state.settings); }

  set_project_name(name) {
    const next = (name || "").trim() || "Dự án chưa đặt tên";
    if (next === this.state.name) return false;
    return this._mutate(() => { this.state.name = next; return true; });
  }

  set_project_settings(width, height, fps, background) {
    return this._mutate(() => {
      this.state.settings = {
        width: Math.max(64, Math.min(7680, Number(width) || 1920)),
        height: Math.max(64, Math.min(4320, Number(height) || 1080)),
        fps: Math.max(1, Math.min(120, Number(fps) || 30)),
        background: (background || "").trim() || "#000000",
      };
      return true;
    });
  }

  touch_updated_at(ts) {
    if (ts && ts.trim()) this.state.updatedAt = ts.trim();
  }

  register_asset_json(assetJson) {
    const asset = JSON.parse(assetJson);
    if (!asset?.id) throw new Error("Asset ID không được để trống");
    this._mutate(() => {
      const idx = this.state.assets.findIndex((a) => a.id === asset.id);
      if (idx >= 0) this.state.assets[idx] = asset;
      else this.state.assets.push(asset);
      return true;
    });
  }

  unregister_asset(assetId, force = false) {
    const used = this.state.clips.some((c) => c.asset_id === assetId);
    if (used && !force) return false;
    return this._mutate(() => {
      const beforeA = this.state.assets.length;
      const removedIds = this.state.clips.filter((c) => c.asset_id === assetId).map((c) => c.id);
      this.state.clips = this.state.clips.filter((c) => c.asset_id !== assetId);
      this.state.transitions = this.state.transitions.filter(
        (t) => !removedIds.includes(t.fromClipId) && !removedIds.includes(t.toClipId)
      );
      this.state.assets = this.state.assets.filter((a) => a.id !== assetId);
      return this.state.assets.length !== beforeA || removedIds.length > 0;
    });
  }

  add_track(trackType, name = "") {
    const before = clone(this.state);
    const num = this.state.nextTrackNum++;
    const id = `track-${trackType}-${num}`;
    const order = this.state.tracks.reduce((m, t) => Math.max(m, t.order + 1), 0);
    const height = trackType === "audio" ? 58 : ["video", "image", "overlay"].includes(trackType) ? 76 : 46;
    this.state.tracks.push({
      id,
      type: trackType,
      name: (name || "").trim() || `${trackType.toUpperCase()} ${num}`,
      order,
      visible: true,
      muted: false,
      hidden: false,
      locked: false,
      solo: false,
      height,
    });
    if (!this.inTransaction) this._record(before);
    return id;
  }

  remove_track(trackId) {
    if (this.state.tracks.length <= 1) return false;
    const tr = this.state.tracks.find((t) => t.id === trackId);
    if (!tr || tr.locked) return false;
    return this._mutate(() => {
      this.state.tracks = this.state.tracks.filter((t) => t.id !== trackId);
      this.state.clips = this.state.clips.filter((c) => c.track_id !== trackId);
      this.state.tracks.sort((a, b) => a.order - b.order).forEach((t, i) => { t.order = i; });
      return true;
    });
  }

  duplicate_track(trackId) {
    const orig = this.state.tracks.find((t) => t.id === trackId);
    if (!orig) return "";
    const before = clone(this.state);
    const num = this.state.nextTrackNum++;
    const newId = `track-${orig.type}-${num}`;
    this.state.tracks.push({ ...clone(orig), id: newId, name: `${orig.name} (bản sao)`, order: orig.order + 1, locked: false, solo: false });
    this.state.tracks.sort((a, b) => a.order - b.order).forEach((t, i) => { t.order = i; });
    for (const c of this.state.clips.filter((x) => x.track_id === trackId)) {
      this.state.clips.push({ ...clone(c), id: this.state.nextId++, track_id: newId });
    }
    if (!this.inTransaction) this._record(before);
    return newId;
  }

  rename_track(trackId, name) {
    const tr = this.state.tracks.find((t) => t.id === trackId);
    if (!tr || tr.locked || !(name || "").trim()) return false;
    return this._mutate(() => { tr.name = name.trim(); return true; });
  }

  reorder_track(trackId, newOrder) {
    const idx = this.state.tracks.findIndex((t) => t.id === trackId);
    if (idx < 0) return false;
    const target = Math.max(0, Math.min(this.state.tracks.length - 1, newOrder));
    if (idx === target) return false;
    return this._mutate(() => {
      const [moved] = this.state.tracks.splice(idx, 1);
      this.state.tracks.splice(target, 0, moved);
      this.state.tracks.forEach((t, i) => { t.order = i; });
      return true;
    });
  }

  set_track_visibility(id, v) {
    const tr = this.state.tracks.find((t) => t.id === id);
    if (!tr) return false;
    return this._mutate(() => { tr.visible = v; tr.hidden = !v; return true; });
  }
  set_track_lock(id, l) {
    const tr = this.state.tracks.find((t) => t.id === id);
    if (!tr) return false;
    return this._mutate(() => { tr.locked = l; return true; });
  }
  set_track_mute(id, m) {
    const tr = this.state.tracks.find((t) => t.id === id);
    if (!tr) return false;
    return this._mutate(() => { tr.muted = m; return true; });
  }
  set_track_solo(id, s) {
    const tr = this.state.tracks.find((t) => t.id === id);
    if (!tr) return false;
    return this._mutate(() => { tr.solo = s; return true; });
  }
  set_track_height(id, h) {
    const tr = this.state.tracks.find((t) => t.id === id);
    if (!tr) return false;
    tr.height = Math.max(44, Math.min(240, h || 76));
    return true;
  }

  add_clip(assetId, name, kind, durationVal, color = "") {
    let track = this.state.tracks.find((t) => t.type === kind);
    if (!track && (kind === "image" || kind === "overlay")) {
      track = this.state.tracks.find((t) => t.type === "video");
    }
    const trackId = track ? track.id : this.add_track(kind, "");
    const start = this.state.clips.filter((c) => c.track_id === trackId).reduce((m, c) => Math.max(m, c.start + c.duration), 0);
    return this.add_clip_to_track(assetId, name, trackId, start, durationVal, color);
  }

  add_clip_to_track(assetId, name, trackId, startVal, durationVal, color = "") {
    const tr = this.state.tracks.find((t) => t.id === trackId);
    if (!tr || tr.locked) return 0;
    const before = clone(this.state);
    const id = this.state.nextId++;
    const dur = safeDuration(durationVal);
    const asset = this.state.assets.find((a) => a.id === assetId);
    const mediaType = asset?.type || tr.type;
    const isText = mediaType === "text" || mediaType === "subtitle";
    this.state.clips.push({
      id,
      asset_id: assetId,
      track_id: trackId,
      name: (name || "").trim() || "Clip",
      kind: tr.type,
      media_type: mediaType,
      start: safeTime(startVal),
      duration: dur,
      source_start: 0,
      source_end: dur,
      source_duration: asset?.metadata?.duration ?? null,
      speed: 1,
      visible: true,
      locked: false,
      volume: 1,
      opacity: 1,
      color: color || tr.type,
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
      text_style: isText ? { content: name || "Văn bản mới", fontFamily: "DM Sans, sans-serif", fontSize: 48, fontWeight: 700, color: "#ffffff", align: "center" } : null,
      color_adjustment: { enabled: true, filterPreset: "original", filterIntensity: 1 },
      effects: [],
      audio_settings: { gain: 1, pan: 0, fadeIn: 0, fadeOut: 0, muted: false },
      keyframes: [],
    });
    if (!this.inTransaction) this._record(before);
    return id;
  }

  remove_clip(id) {
    const c = this.state.clips.find((x) => x.id === id);
    const tr = c ? this.state.tracks.find((t) => t.id === c.track_id) : null;
    if (!c || c.locked || tr?.locked) return false;
    return this._mutate(() => {
      this.state.clips = this.state.clips.filter((x) => x.id !== id);
      this.state.transitions = this.state.transitions.filter((t) => t.fromClipId !== id && t.toClipId !== id);
      return true;
    });
  }

  move_clip(id, start) {
    const c = this.state.clips.find((x) => x.id === id);
    const tr = c ? this.state.tracks.find((t) => t.id === c.track_id) : null;
    if (!c || c.locked || tr?.locked) return false;
    const next = safeTime(start);
    if (Math.abs(c.start - next) < 1e-9) return false;
    return this._mutate(() => { c.start = next; return true; });
  }

  move_clip_to_track(id, trackId, start) {
    const c = this.state.clips.find((x) => x.id === id);
    const tr = this.state.tracks.find((t) => t.id === trackId);
    if (!c || !tr || c.locked || tr.locked) return false;
    return this._mutate(() => { c.track_id = trackId; c.kind = tr.type; c.start = safeTime(start); return true; });
  }

  trim_clip(id, dur) { return this.trim_right(id, dur); }

  trim_right(id, dur) {
    const c = this.state.clips.find((x) => x.id === id);
    const tr = c ? this.state.tracks.find((t) => t.id === c.track_id) : null;
    if (!c || c.locked || tr?.locked) return false;
    let target = safeDuration(dur);
    if (c.source_duration) target = Math.min(target, Math.max(MIN_DURATION, (c.source_duration - c.source_start) / (c.speed || 1)));
    return this._mutate(() => { c.duration = target; c.source_end = c.source_start + target * (c.speed || 1); return true; });
  }

  trim_left(id, newStart) {
    const c = this.state.clips.find((x) => x.id === id);
    const tr = c ? this.state.tracks.find((t) => t.id === c.track_id) : null;
    if (!c || c.locked || tr?.locked) return false;
    const end = c.start + c.duration;
    const clamped = Math.max(Math.max(0, c.start - c.source_start), Math.min(end - MIN_DURATION, safeTime(newStart)));
    const delta = clamped - c.start;
    if (Math.abs(delta) < 1e-9) return false;
    return this._mutate(() => {
      c.start = clamped;
      c.source_start = Math.max(0, c.source_start + delta * (c.speed || 1));
      c.duration = Math.max(MIN_DURATION, end - clamped);
      return true;
    });
  }

  rename_clip(id, name) {
    const c = this.state.clips.find((x) => x.id === id);
    const tr = c ? this.state.tracks.find((t) => t.id === c.track_id) : null;
    if (!c || c.locked || tr?.locked || !(name || "").trim()) return false;
    return this._mutate(() => { c.name = name.trim(); return true; });
  }

  set_clip_visibility(id, v) {
    const c = this.state.clips.find((x) => x.id === id);
    if (!c) return false;
    return this._mutate(() => { c.visible = v; return true; });
  }

  set_clip_lock(id, l) {
    const c = this.state.clips.find((x) => x.id === id);
    if (!c) return false;
    return this._mutate(() => { c.locked = l; return true; });
  }

  split_clip(id, at) {
    const c = this.state.clips.find((x) => x.id === id);
    const tr = c ? this.state.tracks.find((t) => t.id === c.track_id) : null;
    if (!c || c.locked || tr?.locked) return 0;
    const local = at - c.start;
    if (local < MIN_DURATION || local > c.duration - MIN_DURATION) return 0;
    const before = clone(this.state);
    const newId = this.state.nextId++;
    const right = { ...clone(c), id: newId, start: at, duration: c.duration - local, source_start: c.source_start + local * (c.speed || 1), name: `${c.name.replace(/ \(phần \d+\)$/, "")} (phần 2)` };
    c.duration = local;
    this.state.clips.push(right);
    if (!this.inTransaction) this._record(before);
    return newId;
  }

  patch_clip_json(id, patchJson) {
    const c = this.state.clips.find((x) => x.id === id);
    const tr = c ? this.state.tracks.find((t) => t.id === c.track_id) : null;
    if (!c || c.locked || tr?.locked) return false;
    const patch = JSON.parse(patchJson);
    return this._mutate(() => {
      if (patch.speed !== undefined) c.speed = patch.speed;
      if (patch.opacity !== undefined) c.opacity = patch.opacity;
      if (patch.volume !== undefined) c.volume = patch.volume;
      if (patch.transform !== undefined) c.transform = patch.transform;
      if (patch.textStyle !== undefined) c.text_style = patch.textStyle;
      if (patch.colorAdjustment !== undefined) c.colorAdjustment = patch.colorAdjustment;
      if (patch.effects !== undefined) c.effects = patch.effects;
      if (patch.audioSettings !== undefined) c.audioSettings = patch.audioSettings;
      if (patch.keyframes !== undefined) c.keyframes = patch.keyframes;
      return true;
    });
  }

  add_transition_json(trJson) {
    const tr = JSON.parse(trJson);
    const before = clone(this.state);
    if (!tr.id) tr.id = `tr-${this.state.nextId++}`;
    this.state.transitions = this.state.transitions.filter((t) => !(t.fromClipId === tr.fromClipId && t.toClipId === tr.toClipId));
    this.state.transitions.push(tr);
    if (!this.inTransaction) this._record(before);
    return tr.id;
  }

  remove_transition(id) {
    return this._mutate(() => {
      const b = this.state.transitions.length;
      this.state.transitions = this.state.transitions.filter((t) => t.id !== id);
      return this.state.transitions.length !== b;
    });
  }

  ripple_delete(clipId, scope = "track") {
    const target = this.state.clips.find((c) => c.id === clipId);
    if (!target || target.locked) return false;
    return this._mutate(() => {
      const cutEnd = target.start + target.duration;
      this.state.clips = this.state.clips.filter((c) => c.id !== clipId);
      for (const c of this.state.clips) {
        if (!c.locked && (scope === "all" || c.track_id === target.track_id) && c.start >= cutEnd - 1e-6) {
          c.start = Math.max(0, c.start - target.duration);
        }
      }
      return true;
    });
  }

  ripple_trim_right(clipId, newDur) { return this.trim_right(clipId, newDur); }
  ripple_insert_json(reqJson) {
    const r = JSON.parse(reqJson);
    return this.add_clip_to_track(r.assetId, r.name, r.trackId, r.insertAt, r.duration, r.color);
  }

  compute_snap_json(excludeId, targetTime, clipDur, thresholdSec, mode) {
    const points = [{ time: 0 }, { time: this.state.playhead }];
    for (const c of this.state.clips) {
      if (c.id === excludeId) continue;
      points.push({ time: c.start }, { time: c.start + c.duration });
    }
    let bestDist = thresholdSec;
    let snappedTime = Math.max(0, targetTime);
    let guideTime = null;
    for (const pt of points) {
      if (mode !== "trim-right" && Math.abs(targetTime - pt.time) < bestDist) {
        bestDist = Math.abs(targetTime - pt.time);
        snappedTime = pt.time;
        guideTime = pt.time;
      }
      if (mode === "move" && Math.abs(targetTime + clipDur - pt.time) < bestDist) {
        const cand = pt.time - clipDur;
        if (cand >= 0) {
          bestDist = Math.abs(targetTime + clipDur - pt.time);
          snappedTime = cand;
          guideTime = pt.time;
        }
      }
    }
    return { snapped: guideTime !== null, snappedTime, guideTime, edge: guideTime !== null ? "snap" : "none" };
  }

  add_marker(time, label, color) {
    const before = clone(this.state);
    const id = `marker-${this.state.nextId++}`;
    this.state.markers.push({ id, time: safeTime(time), label: label || "Marker", color: color || "#57c8dc" });
    if (!this.inTransaction) this._record(before);
    return id;
  }

  remove_marker(id) {
    return this._mutate(() => {
      const b = this.state.markers.length;
      this.state.markers = this.state.markers.filter((m) => m.id !== id);
      return this.state.markers.length !== b;
    });
  }

  begin_transaction() {
    this.inTransaction = true;
    if (!this.pendingBefore) this.pendingBefore = clone(this.state);
  }

  commit_transaction() {
    this.inTransaction = false;
    if (this.pendingBefore) {
      const b = this.pendingBefore;
      this.pendingBefore = null;
      if (JSON.stringify(b) !== JSON.stringify(this.state)) {
        this._record(b);
        return true;
      }
    }
    return false;
  }

  cancel_transaction() {
    this.inTransaction = false;
    if (this.pendingBefore) {
      this.state = this.pendingBefore;
      this.pendingBefore = null;
      return true;
    }
    return false;
  }

  undo() {
    this.inTransaction = false;
    this.pendingBefore = null;
    if (!this.undoStack.length) return false;
    this.redoStack.push(clone(this.state));
    this.state = this.undoStack.pop();
    return true;
  }

  redo() {
    this.inTransaction = false;
    this.pendingBefore = null;
    if (!this.redoStack.length) return false;
    this.undoStack.push(clone(this.state));
    this.state = this.redoStack.pop();
    return true;
  }

  can_undo() { return this.undoStack.length > 0; }
  can_redo() { return this.redoStack.length > 0; }
  set_playhead(v) { this.state.playhead = Math.min(safeTime(v), this.duration()); }
  playhead() { return this.state.playhead; }
  duration() { return this.state.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0); }
  clips_json() { return clone(this.state.clips); }
  assets_json() { return clone(this.state.assets); }
  tracks_json() { return clone(this.state.tracks).sort((a, b) => a.order - b.order); }
  markers_json() { return clone(this.state.markers); }
  transitions_json() { return clone(this.state.transitions); }
  history_state_json() {
    return { canUndo: this.can_undo(), canRedo: this.can_redo(), undoCount: this.undoStack.length, redoCount: this.redoStack.length, maxEntries: 100 };
  }

  export_project_json() {
    const tracksWithClips = this.tracks_json().map((t) => ({
      ...t,
      clips: this.state.clips.filter((c) => c.track_id === t.id),
    }));
    return JSON.stringify({
      id: this.state.id,
      name: this.state.name,
      schemaVersion: 3,
      createdAt: this.state.createdAt,
      updatedAt: this.state.updatedAt,
      settings: this.state.settings,
      assets: this.state.assets,
      tracks: tracksWithClips,
      markers: this.state.markers,
      transitions: this.state.transitions,
      history: this.history_state_json(),
    }, null, 2);
  }

  load_project_json(jsonStr) {
    const raw = JSON.parse(jsonStr);
    const clips = [];
    const tracks = (raw.tracks || defaultTracks()).map((t, i) => {
      for (const c of t.clips || []) clips.push(c);
      const { clips: _ignored, ...rest } = t;
      return { order: i, ...rest };
    });
    if (raw.formatVersion === 1 && Array.isArray(raw.clips)) {
      for (const c of raw.clips) clips.push({ ...c, track_id: `track-${c.kind || "video"}-1` });
    }
    this.state = {
      id: raw.id || "restored",
      name: raw.name || "Dự án đã mở",
      schemaVersion: 3,
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || new Date().toISOString(),
      settings: raw.settings || { width: 1920, height: 1080, fps: 30, background: "#000000" },
      assets: raw.assets || [],
      tracks,
      clips,
      markers: raw.markers || [],
      transitions: raw.transitions || [],
      nextId: clips.reduce((m, c) => Math.max(m, (c.id || 0) + 1), 1),
      nextTrackNum: tracks.length + 1,
      playhead: 0,
    };
    this.undoStack = [];
    this.redoStack = [];
    return { ok: true, migratedFromV1: raw.formatVersion === 1, missingAssetIds: [], clipCount: clips.length, assetCount: this.state.assets.length };
  }
}
