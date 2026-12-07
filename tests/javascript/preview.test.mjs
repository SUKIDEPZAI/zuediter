import test from "node:test";
import assert from "node:assert/strict";
import { PreviewEngine, selectActiveVisualClip } from "../../js/preview/preview-engine.js";

function makeFakeElement() {
  const listeners = new Map();
  const attrs = new Map();
  return {
    style: { display: "none" },
    readyState: 4,
    duration: 20,
    currentTime: 0,
    paused: true,
    seeking: false,
    _src: "",
    get src() { return this._src; },
    set src(v) { this._src = v; attrs.set("src", v); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) { attrs.delete(k); if (k === "src") this._src = ""; },
    load() {},
    pause() { this.paused = true; },
    play() { this.paused = false; return Promise.resolve(); },
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    emit(name) {
      for (const fn of listeners.get(name) || []) fn();
    },
    querySelector() { return { textContent: "" }; },
  };
}

test("selectActiveVisualClip resolves track order, gaps, and hidden clips deterministically", () => {
  const tracks = [
    { id: "t-top", order: 0, hidden: false },
    { id: "t-low", order: 1, hidden: false },
    { id: "t-hidden", order: 0, hidden: true },
  ];
  const clips = [
    { id: 1, track_id: "t-low", kind: "video", media_type: "video", start: 0, duration: 5, visible: true },
    { id: 2, track_id: "t-top", kind: "video", media_type: "image", start: 2, duration: 3, visible: true },
    { id: 3, track_id: "t-hidden", kind: "video", media_type: "video", start: 0, duration: 5, visible: true },
  ];

  assert.equal(selectActiveVisualClip(clips, tracks, 1)?.id, 1);
  assert.equal(selectActiveVisualClip(clips, tracks, 2.5)?.id, 2);
  assert.equal(selectActiveVisualClip(clips, tracks, 6), null);
});

test("PreviewEngine clears stale frames in gaps, handles missing assets, and queues overlapping seeks", () => {
  const videoEl = makeFakeElement();
  const imageEl = makeFakeElement();
  const placeholderEl = makeFakeElement();
  const assetsMap = new Map([
    ["a1", { id: "a1", name: "v1.mp4", type: "video", url: "blob:v1", missing: false }],
    ["a2", { id: "a2", name: "img.png", type: "image", url: "blob:img", missing: false }],
    ["a3", { id: "a3", name: "lost.mp4", type: "video", url: null, missing: true }],
  ]);
  const engine = new PreviewEngine({
    videoEl,
    imageEl,
    placeholderEl,
    assetManager: { get: (id) => assetsMap.get(id) || null },
  });

  const tracks = [{ id: "track-video-1", order: 0, hidden: false }];
  const clips = [
    { id: 1, asset_id: "a1", track_id: "track-video-1", name: "V1", kind: "video", media_type: "video", start: 0, duration: 4, source_start: 1, visible: true },
    { id: 2, asset_id: "a2", track_id: "track-video-1", name: "Img", kind: "video", media_type: "image", start: 6, duration: 3, source_start: 0, visible: true },
    { id: 3, asset_id: "a3", track_id: "track-video-1", name: "Lost", kind: "video", media_type: "video", start: 10, duration: 2, source_start: 0, visible: true },
  ];

  // Active video at t=1 -> loads video
  assert.equal(engine.sync(clips, tracks, 1, false).status, "loading");
  videoEl.emit("loadedmetadata");
  assert.equal(videoEl.currentTime, 2); // source_start(1) + (1 - 0)

  // Overlapping seek guard while video.seeking === true
  videoEl.seeking = true;
  engine.sync(clips, tracks, 3, false);
  assert.equal(engine.pendingSeekTime, 4);
  videoEl.seeking = false;
  videoEl.emit("seeked");
  assert.equal(videoEl.currentTime, 4);

  // Gap at t=5 -> hides video & clears src so no stale frame remains
  assert.equal(engine.sync(clips, tracks, 5, false).status, "empty");
  assert.equal(videoEl.style.display, "none");
  assert.equal(videoEl.getAttribute("src"), null);
  assert.equal(placeholderEl.style.display, "flex");

  // Image at t=7 -> shows image
  assert.equal(engine.sync(clips, tracks, 7, false).status, "image");
  assert.equal(imageEl.style.display, "block");
  assert.equal(imageEl.src, "blob:img");

  // Missing asset at t=11 -> shows missing_asset placeholder, hides image
  assert.equal(engine.sync(clips, tracks, 11, false).status, "missing_asset");
  assert.equal(imageEl.style.display, "none");
  assert.equal(placeholderEl.style.display, "flex");
});
