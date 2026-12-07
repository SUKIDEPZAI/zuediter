import test from "node:test";
import assert from "node:assert/strict";
import { computeZoomAtPoint, computeFitZoom } from "../../js/timeline/zoom-controller.js";
import {
  computeVisibleWindow,
  filterVisibleClips,
  computeRulerTicks,
} from "../../js/timeline/virtual-renderer.js";
import { downsampleAudioChannels, WaveformEngine } from "../../js/audio/waveform-engine.js";
import { computeThumbnailTimestamps, ThumbnailEngine } from "../../js/thumbnail/thumbnail-engine.js";

test("computeZoomAtPoint keeps focal time stationary under cursor", () => {
  const { zoom, scrollLeft } = computeZoomAtPoint({
    currentZoom: 50,
    nextZoom: 100,
    anchorOffsetX: 200,
    scrollLeft: 300,
  });
  assert.equal(zoom, 100);
  // Before: (300 + 200) / 50 = 10s. After: 10 * 100 - 200 = 800
  assert.equal(scrollLeft, 800);

  const fit = computeFitZoom(120, 840);
  assert.ok(fit >= 20 && fit <= 220);
});

test("virtual-renderer culls offscreen clips and adapts ruler ticks to zoom", () => {
  const win = computeVisibleWindow({ scrollLeft: 700, viewportWidth: 700, zoom: 70, bufferPx: 140 });
  assert.equal(win.startTime, 8);
  assert.equal(win.endTime, 22);

  const clips = [
    { id: 1, start: 0, duration: 5 },
    { id: 2, start: 10, duration: 4 },
    { id: 3, start: 30, duration: 5 },
  ];
  const visible = filterVisibleClips(clips, win.startTime, win.endTime);
  assert.deepEqual(visible.map((c) => c.id), [2]);

  const zoomedOutTicks = computeRulerTicks(0, 600, 20);
  const zoomedInTicks = computeRulerTicks(0, 20, 200);
  assert.ok(zoomedOutTicks.majorStep > zoomedInTicks.majorStep);
  assert.ok(zoomedOutTicks.majors.length < 200);
});

test("WaveformEngine downsamples stereo channels and enforces LRU memory limit", () => {
  const sampleRate = 1000;
  const chL = new Float32Array(2000).map((_, i) => Math.sin(i * 0.1));
  const chR = new Float32Array(2000).map((_, i) => Math.cos(i * 0.1) * 0.5);
  const res = downsampleAudioChannels([chL, chR], sampleRate, 50);

  assert.equal(res.duration, 2);
  assert.equal(res.channels.length, 2);
  assert.equal(res.channels[0].mins.length, 100);

  const engine = new WaveformEngine({ maxMemoryEntries: 2 });
  engine.setMemoryCache("a1:1:a", res);
  engine.setMemoryCache("a2:1:b", res);
  engine.setMemoryCache("a3:1:c", res);
  assert.equal(engine.memoryCache.size, 2);
  assert.equal(engine.memoryCache.has("a1:1:a"), false);
});

test("ThumbnailEngine computes zoom-adaptive timestamps and enforces LRU frame limit", () => {
  const shortTimes = computeThumbnailTimestamps(2.0, 4.0, 120, 64);
  const longTimes = computeThumbnailTimestamps(2.0, 4.0, 600, 64);
  assert.ok(longTimes.length > shortTimes.length);
  assert.ok(shortTimes[0] >= 2.0);

  const engine = new ThumbnailEngine({ maxMemoryFrames: 2 });
  engine.setMemoryFrame("k1", "data:1");
  engine.setMemoryFrame("k2", "data:2");
  engine.setMemoryFrame("k3", "data:3");
  assert.equal(engine.memoryCache.size, 2);
  assert.equal(engine.memoryCache.has("k1"), false);
});

test("Performance benchmark: virtualizing 500 clips across 20 tracks completes under 10ms", () => {
  const largeClips = [];
  for (let t = 0; t < 20; t++) {
    for (let i = 0; i < 25; i++) {
      largeClips.push({
        id: t * 25 + i + 1,
        track_id: `track-${t}`,
        start: i * 12,
        duration: 10,
      });
    }
  }
  const t0 = performance.now();
  const win = computeVisibleWindow({ scrollLeft: 3500, viewportWidth: 1200, zoom: 70, bufferPx: 260 });
  const visible = filterVisibleClips(largeClips, win.startTime, win.endTime);
  const elapsedMs = performance.now() - t0;

  assert.ok(visible.length > 0 && visible.length < largeClips.length);
  assert.ok(elapsedMs < 10, `Expected < 10ms, got ${elapsedMs.toFixed(2)}ms`);
});
