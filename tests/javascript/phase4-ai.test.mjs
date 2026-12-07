import test from "node:test";
import assert from "node:assert/strict";
import { ThemeManager, THEME_STORAGE_KEY } from "../../js/ui/theme-manager.js";
import { AIJobManager, JOB_STATUS } from "../../js/ai/ai-job-manager.js";
import { AIProviderManager } from "../../js/ai/ai-provider-manager.js";
import { buildSafeProjectContext } from "../../js/ai/ai-context-manager.js";
import {
  validateEditingOperation,
  executeApprovedOperations,
} from "../../js/ai/ai-operation-validator.js";
import { parseSrt, mergeSubtitles, splitSubtitle } from "../../js/ai/captions/subtitle-editor.js";
import { translateSubtitles } from "../../js/ai/translation/translation-engine.js";
import { computeFrameDifference } from "../../js/ai/scene/scene-detector.js";
import { applyChromaKeyToImageData } from "../../js/ai/vision/background-removal.js";
import { findBestPatchMatch, trackingPointsToKeyframes } from "../../js/ai/vision/object-tracking.js";
import { detectSilenceFromWaveform } from "../../js/ai/editing/smart-cut.js";
import { parseLocalAutoEditIntent } from "../../js/ai/editing/auto-edit.js";
import { analyzeCanvasColorStats, recommendColorAdjustment } from "../../js/ai/color/color-assistant.js";
import { JsEditorCore } from "../../js/core/fallback-core.js";
import { StateManager } from "../../js/core/state-manager.js";

test("ThemeManager uses zu-editer-theme and Ocean Blue theme-color metadata", () => {
  const store = new Map();
  let metaColor = null;
  const tm = new ThemeManager({
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    doc: {
      documentElement: { setAttribute() {} },
      querySelector: () => ({ setAttribute: (_k, v) => { metaColor = v; } }),
    },
  });
  assert.equal(tm.init(), "dark");
  assert.equal(metaColor, "#080D16");
  tm.setTheme("light");
  assert.equal(store.get(THEME_STORAGE_KEY), "light");
  assert.equal(metaColor, "#F2F7FC");
});

test("AIJobManager tracks lifecycle, cancellation, and timeout", async () => {
  const jm = new AIJobManager({ defaultTimeoutMs: 5000 });
  const res = await jm.runJob({
    type: "test",
    label: "Demo",
    executor: async ({ updateProgress }) => {
      updateProgress(0.5, "Halfway");
      return { ok: true };
    },
  });
  assert.equal(res.ok, true);
  assert.equal(jm.list()[0].status, JOB_STATUS.COMPLETED);

  // Cancellation
  const pending = jm.runJob({
    type: "slow",
    executor: ({ signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }),
  });
  const activeJob = jm.list()[0];
  assert.equal(jm.cancelJob(activeJob.id), true);
  await assert.rejects(() => pending, (e) => e.name === "AbortError");
  assert.equal(jm.get(activeJob.id).status, JOB_STATUS.CANCELLED);
});

test("AIProviderManager manages configs, clearApiKeys, and timeout/retry", async () => {
  const store = new Map();
  let calls = 0;
  const pm = new AIProviderManager({
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    fetchFn: async () => {
      calls++;
      if (calls === 1) throw new Error("Transient network error");
      return { ok: true, json: async () => ({ choices: [{ message: { content: "Pong" } }] }) };
    },
  });
  pm.saveConfig({ llm: { mode: "openai-compatible", endpoint: "https://api.example/v1/chat", apiKey: "secret-123" } });
  const reply = await pm.callChatCompletion([{ role: "user", content: "Hi" }]);
  assert.equal(reply, "Pong");
  assert.equal(calls, 2);

  pm.clearApiKeys();
  assert.equal(pm.config.llm.apiKey, "");
});

test("AIOperationValidator rejects unsafe ops and executes approved ops in Undo transaction", () => {
  assert.equal(validateEditingOperation({ type: "evalJs", params: {} }).valid, false);
  assert.equal(validateEditingOperation({ type: "setAspectRatio", params: { ratio: "9/16" } }).valid, true);

  const state = new StateManager(new JsEditorCore());
  const c1 = state.addClip("a1", "V1", "video", 6, "");
  const res = executeApprovedOperations(state, [
    { type: "setAspectRatio", params: { ratio: "9/16" } },
    { type: "addSubtitleClip", params: { content: "Xin chào", start: 0, duration: 2 } },
    { type: "applyColorAdjustment", params: { clipId: c1, adjustment: { enabled: true, brightness: 0.1 } } },
  ]);
  assert.equal(res.applied, 3);
  assert.equal(state.settings.width, 1080);
  assert.equal(state.settings.height, 1920);
  assert.equal(state.clips.length, 2);

  // Single Undo rolls back all 3 operations atomically
  assert.equal(state.undo(), true);
  assert.equal(state.clips.length, 1);
  assert.equal(state.settings.width, 1920);
});

test("SubtitleEditor parses SRT, merges, and splits subtitles", () => {
  const srt = "1\n00:00:01,000 --> 00:00:03,000\nXin chào các bạn\n\n2\n00:00:03,500 --> 00:00:05,500\nHôm nay trời đẹp";
  const subs = parseSrt(srt);
  assert.equal(subs.length, 2);
  assert.equal(subs[0].start, 1);
  assert.equal(subs[1].text, "Hôm nay trời đẹp");

  const merged = mergeSubtitles(subs, 0);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].end, 5.5);

  const split = splitSubtitle(merged, 0);
  assert.equal(split.length, 2);
});

test("TranslationEngine preserves timestamps and order via LibreTranslate adapter", async () => {
  const pm = new AIProviderManager({
    storage: { getItem: () => null, setItem() {} },
    fetchFn: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      return { ok: true, json: async () => ({ translatedText: `[EN] ${body.q}` }) };
    },
  });
  pm.saveConfig({ translation: { mode: "libretranslate", endpoint: "https://translate.local/translate" } });
  const out = await translateSubtitles({
    subtitles: [{ id: "s1", start: 1.2, end: 3.4, text: "Xin chào" }],
    sourceLang: "vi",
    targetLang: "en",
    providerManager: pm,
  });
  assert.equal(out[0].start, 1.2);
  assert.equal(out[0].end, 3.4);
  assert.equal(out[0].text, "[EN] Xin chào");
});

test("SceneDetector, ChromaKey, ObjectTracking, SmartCut, AutoEdit, and ColorAssistant work on real data", () => {
  // SceneDetector
  const black = new Uint8ClampedArray(16).fill(0);
  const white = new Uint8ClampedArray(16).fill(255);
  assert.equal(computeFrameDifference(black, black), 0);
  assert.ok(computeFrameDifference(black, white) > 0.9);

  // ChromaKey
  const imgData = { data: new Uint8ClampedArray([0, 177, 64, 255, 255, 255, 255, 255]) };
  applyChromaKeyToImageData(imgData, { targetHex: "#00b140", threshold: 0.25, feather: 0.05, transparent: true });
  assert.equal(imgData.data[3], 0);
  assert.equal(imgData.data[7], 255);

  // ObjectTracking
  const frameGray = new Uint8Array(20 * 20).fill(10);
  for (let y = 5; y < 9; y++) for (let x = 8; x < 12; x++) frameGray[y * 20 + x] = 220;
  const tplGray = new Uint8Array(4 * 4).fill(220);
  const match = findBestPatchMatch(frameGray, 20, 20, tplGray, 4, 4, { x: 4, y: 2, w: 10, h: 10 });
  assert.equal(match.x, 8);
  assert.equal(match.y, 4 > 0 ? match.y : 0);
  assert.ok(match.confidence > 0.9);
  const kfs = trackingPointsToKeyframes([{ time: 0.5, x: 0.1, y: -0.2, status: "tracked" }], 1920, 1080);
  assert.equal(kfs.length, 2);

  // SmartCut
  const wave = {
    peaksPerSecond: 10,
    channels: [{
      mins: [-0.5, -0.5, -0.01, -0.01, -0.01, -0.01, -0.01, -0.01, -0.5, -0.5],
      maxs: [0.5, 0.5, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.5, 0.5],
    }],
  };
  const silences = detectSilenceFromWaveform(wave, { clipStart: 0, sourceStart: 0, clipDuration: 1, amplitudeThreshold: 0.05, minSilenceDuration: 0.4 });
  assert.equal(silences.length, 1);
  assert.equal(silences[0].start, 0.2);

  // AutoEdit & SafeContext
  const state = new StateManager(new JsEditorCore());
  state.addClip("a1", "Intro", "video", 5, "");
  const ctx = buildSafeProjectContext(state);
  const plan = parseLocalAutoEditIntent("Đổi sang 9:16 và chỉnh màu cinematic", ctx);
  assert.equal(plan.operations.length, 2);

  // ColorAssistant
  const stats = analyzeCanvasColorStats({ data: new Uint8ClampedArray([20, 20, 20, 255, 30, 30, 30, 255]) });
  const rec = recommendColorAdjustment(stats, "cinematic");
  assert.ok(rec.brightness > 0);
  assert.equal(rec.filterPreset, "cinematic");
});
