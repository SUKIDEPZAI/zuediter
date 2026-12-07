import test from "node:test";
import assert from "node:assert/strict";
import { StateManager } from "../../js/core/state-manager.js";
import { ProjectManager } from "../../js/core/project-manager.js";
import { AssetManager } from "../../js/media/asset-manager.js";

// Lightweight test double of EditorCore for testing JS ProjectManager/StateManager integration in Node
function createMockCore() {
  let doc = {
    id: "p1",
    name: "Dự án test",
    schemaVersion: 2,
    createdAt: "2026-12-05T00:00:00Z",
    updatedAt: "2026-12-05T00:00:00Z",
    settings: { width: 1920, height: 1080, fps: 30, background: "#000000" },
    assets: [],
    tracks: [{ id: "track-video-1", type: "video", name: "Video 1", order: 0, clips: [] }],
    history: { canUndo: false, canRedo: false, undoCount: 0, redoCount: 0, maxEntries: 100 },
  };
  let nextId = 1;
  let playhead = 0;

  return {
    reset_project(id, name, ts) {
      doc = { ...doc, id, name, createdAt: ts, updatedAt: ts, assets: [], tracks: [{ id: "track-video-1", type: "video", name: "Video 1", order: 0, clips: [] }] };
      nextId = 1;
      playhead = 0;
    },
    touch_updated_at(ts) { doc.updatedAt = ts; },
    register_asset_json(str) {
      const a = JSON.parse(str);
      doc.assets = [...doc.assets.filter((x) => x.id !== a.id), a];
    },
    add_clip(asset_id, name, kind, duration, color) {
      const id = nextId++;
      doc.tracks[0].clips.push({ id, asset_id, track_id: "track-video-1", name, kind, media_type: kind, start: 0, duration, source_start: 0, visible: true, locked: false, color });
      return id;
    },
    clips_json() { return doc.tracks.flatMap((t) => t.clips); },
    tracks_json() { return doc.tracks; },
    assets_json() { return doc.assets; },
    history_state_json() { return doc.history; },
    playhead() { return playhead; },
    set_playhead(v) { playhead = v; },
    duration() { return doc.tracks[0].clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0); },
    export_project_json() { return JSON.stringify(doc); },
    load_project_json(jsonStr) {
      const parsed = JSON.parse(jsonStr);
      if (parsed.formatVersion === 1) {
        doc = {
          id: "legacy-v1",
          name: "Legacy",
          schemaVersion: 2,
          createdAt: "1970-01-01T00:00:00Z",
          updatedAt: "1970-01-01T00:00:00Z",
          settings: { width: 1920, height: 1080, fps: 30, background: "#000000" },
          assets: parsed.assets || [],
          tracks: [{ id: "track-video-1", type: "video", name: "Video 1", order: 0, clips: parsed.clips || [] }],
          history: doc.history,
        };
        return { ok: true, migratedFromV1: true, missingAssetIds: (parsed.assets || []).map((a) => a.id) };
      }
      doc = parsed;
      return { ok: true, migratedFromV1: false, missingAssetIds: [] };
    },
  };
}

function createMemoryStorage() {
  const projects = new Map();
  let lastId = null;
  return {
    async saveProject(doc, json, blobs) {
      projects.set(doc.id, { record: doc, projectJson: json, mediaBlobs: new Map(blobs) });
      lastId = doc.id;
    },
    async loadProject(id) { return projects.get(id) || null; },
    async listProjects() { return [...projects.values()].map((p) => p.record); },
    async deleteProject(id) { projects.delete(id); },
    async getLastActiveProjectId() { return lastId; },
  };
}

test("ProjectManager exports and imports .bkproj preserving media blobs", async () => {
  const core = createMockCore();
  const state = new StateManager(core);
  const assets = new AssetManager({
    createObjectURL: (b) => `blob:${b.size}`,
    revokeObjectURL: () => {},
    generateId: () => "asset-1",
    probeFn: async () => ({ duration: 4, width: 640, height: 360 }),
  });
  const storage = createMemoryStorage();
  const pm = new ProjectManager({ stateManager: state, assetManager: assets, storage, autoSaveDelayMs: 20 });

  const fakeMediaBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const fakeFile = new Blob([fakeMediaBytes], { type: "video/mp4" });
  fakeFile.name = "clip.mp4";
  const importedAsset = await assets.importFile(fakeFile);
  state.registerAsset(assets.toCoreAssetRecord(importedAsset));
  state.addClip(importedAsset.id, "Clip 1", "video", 4, "video");

  const exported = await pm.exportBkprojBlob();
  assert.equal(exported.includedMediaCount, 1);
  assert.ok(exported.filename.endsWith(".bkproj"));

  // Import into fresh ProjectManager
  const core2 = createMockCore();
  const state2 = new StateManager(core2);
  const assets2 = new AssetManager({
    createObjectURL: (b) => `blob:restored-${b.size}`,
    revokeObjectURL: () => {},
  });
  const pm2 = new ProjectManager({ stateManager: state2, assetManager: assets2, storage: createMemoryStorage() });

  const bundleFile = {
    name: exported.filename,
    arrayBuffer: () => exported.blob.arrayBuffer(),
  };
  const result = await pm2.importProjectFile(bundleFile);
  assert.equal(result.format, "bkproj");
  assert.deepEqual(result.missingAssetIds, []);
  assert.equal(state2.clips.length, 1);
  assert.equal(assets2.get("asset-1").missing, false);
});

test("ProjectManager imports legacy formatVersion 1 JSON and flags missing media", async () => {
  const state = new StateManager(createMockCore());
  const assets = new AssetManager({ createObjectURL: () => "blob:x", revokeObjectURL: () => {} });
  const pm = new ProjectManager({ stateManager: state, assetManager: assets, storage: createMemoryStorage(), autoSaveDelayMs: 5000 });

  const v1Json = JSON.stringify({
    app: "BK edit",
    formatVersion: 1,
    clips: [{ id: 1, asset_id: "a1", name: "Old", kind: "video", start: 0, duration: 5, source_start: 0 }],
    assets: [{ id: "a1", name: "old.mp4", type: "video/mp4", size: 100 }],
  });
  const res = await pm.importProjectFile({
    name: "old-project.json",
    text: async () => v1Json,
  });
  pm.clearAutoSaveTimer();

  assert.equal(res.format, "json-v1");
  assert.equal(res.report.migratedFromV1, true);
  assert.deepEqual(res.missingAssetIds, ["a1"]);
  assert.equal(assets.get("a1").missing, true);
});
