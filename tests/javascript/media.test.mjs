import test from "node:test";
import assert from "node:assert/strict";
import { validateMediaFile } from "../../js/media/media-loader.js";
import { AssetManager } from "../../js/media/asset-manager.js";

test("validateMediaFile accepts valid media and rejects empty or unsupported files", () => {
  assert.equal(validateMediaFile({ name: "clip.mp4", type: "video/mp4", size: 1024 }).kind, "video");
  assert.equal(validateMediaFile({ name: "song.mp3", type: "", size: 512 }).kind, "audio");
  assert.equal(validateMediaFile({ name: "photo.png", type: "image/png", size: 256 }).kind, "image");

  const emptyRes = validateMediaFile({ name: "empty.mp4", type: "video/mp4", size: 0 });
  assert.equal(emptyRes.valid, false);

  const badRes = validateMediaFile({ name: "doc.pdf", type: "application/pdf", size: 100 });
  assert.equal(badRes.valid, false);
});

test("AssetManager manages Object URLs, prevents accidental removal while in use, and supports relink", async () => {
  let urlCounter = 0;
  const revoked = [];
  const manager = new AssetManager({
    createObjectURL: () => `blob:mock-${++urlCounter}`,
    revokeObjectURL: (url) => revoked.push(url),
    generateId: () => `asset-${urlCounter + 1}`,
    probeFn: async (_url, kind) => ({ duration: kind === "video" ? 12.5 : 5, width: 1920, height: 1080 }),
  });

  const file = { name: "intro.mp4", type: "video/mp4", size: 4096 };
  const asset = await manager.importFile(file);
  assert.equal(asset.url, "blob:mock-1");
  assert.equal(asset.metadata.duration, 12.5);
  assert.equal(manager.getUrl(asset.id), "blob:mock-1");

  // In-use protection
  const clips = [{ id: 1, asset_id: asset.id }];
  const blocked = manager.removeAsset(asset.id, clips, { force: false });
  assert.equal(blocked.removed, false);
  assert.equal(blocked.reason, "in_use");
  assert.equal(blocked.inUseCount, 1);
  assert.equal(revoked.length, 0);

  // Relink revokes old URL and assigns new URL
  const relinked = await manager.relinkAsset(asset.id, { name: "intro-v2.mp4", type: "video/mp4", size: 5000 });
  assert.deepEqual(revoked, ["blob:mock-1"]);
  assert.equal(relinked.url, "blob:mock-2");
  assert.equal(relinked.missing, false);

  // Force remove revokes current URL
  const forced = manager.removeAsset(asset.id, clips, { force: true });
  assert.equal(forced.removed, true);
  assert.deepEqual(revoked, ["blob:mock-1", "blob:mock-2"]);
  assert.equal(manager.get(asset.id), null);
});

test("AssetManager restoreProjectAssets flags missing blobs", () => {
  const manager = new AssetManager({
    createObjectURL: (b) => `blob:${b.name || "restored"}`,
    revokeObjectURL: () => {},
  });
  const missing = manager.restoreProjectAssets(
    [
      { id: "a1", name: "ok.mp4", type: "video", mimeType: "video/mp4", size: 100 },
      { id: "a2", name: "lost.mp4", type: "video", mimeType: "video/mp4", size: 200 },
    ],
    new Map([["a1", { name: "ok.mp4", size: 100, type: "video/mp4" }]])
  );
  assert.deepEqual(missing, ["a2"]);
  assert.equal(manager.get("a1").missing, false);
  assert.equal(manager.get("a2").missing, true);
  assert.equal(manager.getUrl("a2"), null);
});
