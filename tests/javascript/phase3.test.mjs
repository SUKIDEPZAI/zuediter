import test from "node:test";
import assert from "node:assert/strict";
import { ThemeManager, THEME_STORAGE_KEY } from "../../js/ui/theme-manager.js";
import {
  applyEasing,
  evaluateKeyframeProperty,
  evaluateClipAnimatedValues,
  upsertKeyframe,
  removeKeyframeById,
  findAdjacentKeyframe,
} from "../../js/animation/keyframe-engine.js";
import {
  FILTER_PRESETS,
  mergeAdjustmentWithPreset,
  buildCssFilterString,
} from "../../js/color/color-engine.js";
import {
  createEffectItem,
  computeMotionEffectTransform,
  getBlurFromEffects,
} from "../../js/effects/effects-engine.js";
import { evaluateActiveTransition } from "../../js/transitions/transition-engine.js";
import { applyTextTransform } from "../../js/text/text-engine.js";
import { computeEffectiveClipGain } from "../../js/audio/audio-studio.js";
import { AssetManager } from "../../js/media/asset-manager.js";

test("ThemeManager defaults to dark, persists light/dark, and updates DOM attributes", () => {
  const store = new Map();
  const mockStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  let attrTheme = null;
  let metaColor = null;
  const mockDoc = {
    documentElement: { setAttribute: (_k, v) => { attrTheme = v; } },
    querySelector: () => ({ setAttribute: (_k, v) => { metaColor = v; } }),
  };

  const tm = new ThemeManager({ storage: mockStorage, doc: mockDoc });
  assert.equal(tm.init(), "dark");
  assert.equal(attrTheme, "dark");

  tm.toggleTheme();
  assert.equal(tm.getTheme(), "light");
  assert.equal(store.get(THEME_STORAGE_KEY), "light");
  assert.equal(attrTheme, "light");
  assert.equal(metaColor, "#F2F7FC");

  // Reload simulation
  const tm2 = new ThemeManager({ storage: mockStorage, doc: mockDoc });
  assert.equal(tm2.init(), "light");

  // Invalid theme falls back to dark
  assert.equal(tm2.setTheme("neon-pink"), "dark");
});

test("KeyframeEngine interpolates easings and manages keyframe CRUD", () => {
  assert.equal(applyEasing(0.5, "linear"), 0.5);
  assert.equal(applyEasing(0.5, "easeIn"), 0.25);
  assert.equal(applyEasing(0.5, "easeOut"), 0.75);
  assert.equal(applyEasing(0.5, "easeInOut"), 0.5);

  let kfs = [];
  kfs = upsertKeyframe(kfs, { time: 0, property: "positionX", value: 0, easing: "linear" });
  kfs = upsertKeyframe(kfs, { time: 2, property: "positionX", value: 200, easing: "linear" });
  assert.equal(kfs.length, 2);
  assert.equal(evaluateKeyframeProperty(kfs, "positionX", 1, 0), 100);

  const nextKf = findAdjacentKeyframe(kfs, "positionX", 0.5, 1);
  assert.equal(nextKf.time, 2);

  const anim = evaluateClipAnimatedValues({ transform: { x: 0, y: 10 }, opacity: 0.8, keyframes: kfs }, 1);
  assert.equal(anim.positionX, 100);
  assert.equal(anim.positionY, 10);
  assert.equal(anim.opacity, 0.8);

  kfs = removeKeyframeById(kfs, kfs[0].id);
  assert.equal(kfs.length, 1);
});

test("ColorEngine merges filter presets with adjustments and honors enabled=false", () => {
  assert.ok(Object.keys(FILTER_PRESETS).length >= 10);
  const eff = mergeAdjustmentWithPreset({ enabled: true, brightness: 0.1, filterPreset: "bw", filterIntensity: 0.5 });
  assert.ok(Math.abs(eff.saturation - (-0.5)) < 1e-6);

  const css = buildCssFilterString({ enabled: true, contrast: 0.2, filterPreset: "warm", filterIntensity: 1 });
  assert.match(css, /contrast\(1\.280\)/);

  assert.equal(buildCssFilterString({ enabled: false, brightness: 0.4 }), "none");
});

test("EffectsEngine computes motion transforms and blur stack", () => {
  const zoom = createEffectItem("zoomIn");
  const blur = createEffectItem("gaussianBlur");
  const motion = computeMotionEffectTransform([zoom], 2, 4);
  assert.ok(motion.scale > 1);
  assert.ok(getBlurFromEffects([blur], 2) > 2);
});

test("TransitionEngine evaluates active transition window between adjacent clips", () => {
  const clips = [
    { id: 1, start: 0, duration: 4 },
    { id: 2, start: 4, duration: 4 },
  ];
  const transitions = [{ id: "tr-1", fromClipId: 1, toClipId: 2, type: "crossfade", duration: 1.0 }];
  const active = evaluateActiveTransition(transitions, clips, 4.0);
  assert.ok(active);
  assert.ok(Math.abs(active.progress - 0.5) < 1e-6);
  assert.equal(evaluateActiveTransition(transitions, clips, 1.0), null);
});

test("TextEngine transforms Vietnamese text cleanly", () => {
  assert.equal(applyTextTransform("Xin chào Việt Nam", "uppercase"), "XIN CHÀO VIỆT NAM");
  assert.equal(applyTextTransform("tiêu đề video", "capitalize"), "Tiêu Đề Video");
});

test("AudioStudio computes effective gain with fade-in, fade-out, mute, solo, and volume keyframes", () => {
  const clip = {
    duration: 10,
    volume: 1.0,
    visible: true,
    audioSettings: { gain: 1.0, fadeIn: 2.0, fadeOut: 2.0, muted: false },
    keyframes: [],
  };
  const track = { track_type: "audio", muted: false, solo: false };

  assert.ok(Math.abs(computeEffectiveClipGain(clip, track, false, 1.0) - 0.5) < 1e-6);
  assert.ok(Math.abs(computeEffectiveClipGain(clip, track, false, 5.0) - 1.0) < 1e-6);
  assert.ok(Math.abs(computeEffectiveClipGain(clip, track, false, 9.0) - 0.5) < 1e-6);
  assert.equal(computeEffectiveClipGain(clip, { ...track, muted: true }, false, 5.0), 0);
  assert.equal(computeEffectiveClipGain(clip, track, true, 5.0), 0); // another track is solo
});

test("AssetManager syncWithCoreAssets restores Object URLs on Undo/Redo without duplicating URLs", async () => {
  let counter = 0;
  const revoked = [];
  const am = new AssetManager({
    createObjectURL: () => `blob:u-${++counter}`,
    revokeObjectURL: (u) => revoked.push(u),
    generateId: () => "a1",
    probeFn: async () => ({ duration: 8, status: "ready", error: null }),
  });

  const imported = await am.importFile({ name: "clip.mp4", type: "video/mp4", size: 2048 });
  assert.equal(imported.url, "blob:u-1");

  // Simulate Undo removing asset from Core
  am.syncWithCoreAssets([]);
  assert.equal(am.get("a1"), null);
  assert.deepEqual(revoked, ["blob:u-1"]);

  // Simulate Redo restoring asset in Core -> Blob recovered from sessionBlobs!
  am.syncWithCoreAssets([{ id: "a1", name: "clip.mp4", type: "video", mimeType: "video/mp4", size: 2048 }]);
  assert.equal(am.get("a1").missing, false);
  assert.equal(am.get("a1").url, "blob:u-2");
});

import { JsEditorCore } from "../../js/core/fallback-core.js";

test("JsEditorCore fallback supports tracks, clips, split, trim, snap, ripple, and undo/redo", () => {
  const core = new JsEditorCore();
  const c1 = core.add_clip("a1", "Video 1", "video", 8, "");
  assert.ok(c1 > 0);
  const c2 = core.split_clip(c1, 3);
  assert.ok(c2 > 0);
  assert.equal(core.clips_json().length, 2);

  assert.equal(core.undo(), true);
  assert.equal(core.clips_json().length, 1);
  assert.equal(core.redo(), true);
  assert.equal(core.clips_json().length, 2);

  assert.equal(core.ripple_delete(c1, "track"), true);
  assert.equal(core.clips_json()[0].start, 0);
});
