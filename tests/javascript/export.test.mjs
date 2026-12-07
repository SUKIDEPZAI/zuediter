import test from "node:test";
import assert from "node:assert/strict";
import {
  computeExportDimensions,
  waitForMediaEvent,
  pickSupportedWebmMimeType,
} from "../../js/export/export-manager.js";

test("computeExportDimensions preserves vertical and horizontal aspect ratios with even dimensions", () => {
  // Vertical 9:16 (1080x1920) capped at maxHeight 1080 -> 608x1080 (NOT 1080x1080!)
  const vertical = computeExportDimensions(1080, 1920, 1920, 1080);
  assert.equal(vertical.height, 1080);
  assert.equal(vertical.width, 608);
  assert.equal(vertical.width % 2, 0);
  assert.equal(vertical.height % 2, 0);

  // Standard 1080p stays 1920x1080
  assert.deepEqual(computeExportDimensions(1920, 1080), { width: 1920, height: 1080 });

  // 4K 3840x2160 scales down to 1920x1080
  assert.deepEqual(computeExportDimensions(3840, 2160), { width: 1920, height: 1080 });
});

test("waitForMediaEvent registers seeked listener BEFORE triggering seek", async () => {
  const events = [];
  const listeners = new Map();
  const fakeMedia = {
    readyState: 1,
    seeking: false,
    addEventListener(name, fn) {
      events.push(`listen:${name}`);
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
    },
    removeEventListener(name, fn) {
      const arr = listeners.get(name) || [];
      listeners.set(name, arr.filter((f) => f !== fn));
    },
    emit(name) {
      for (const fn of listeners.get(name) || []) fn();
    },
  };

  let seekTriggered = false;
  const promise = waitForMediaEvent(fakeMedia, "seeked", {
    trigger: () => {
      events.push("trigger:seek");
      seekTriggered = true;
      queueMicrotask(() => fakeMedia.emit("seeked"));
    },
  });

  assert.equal(seekTriggered, true);
  assert.deepEqual(events.slice(0, 3), ["listen:seeked", "listen:error", "trigger:seek"]);
  await promise;
});

test("waitForMediaEvent rejects immediately on AbortSignal", async () => {
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => waitForMediaEvent({ readyState: 0, addEventListener() {}, removeEventListener() {} }, "seeked", { signal: ac.signal }),
    (err) => err.name === "AbortError"
  );
});

test("pickSupportedWebmMimeType selects first supported codec", () => {
  assert.equal(pickSupportedWebmMimeType((t) => t === "video/webm;codecs=vp8"), "video/webm;codecs=vp8");
  assert.equal(pickSupportedWebmMimeType(() => false), null);
});
