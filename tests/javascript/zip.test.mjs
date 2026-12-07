import test from "node:test";
import assert from "node:assert/strict";
import { createZip, parseZip, crc32 } from "../../js/storage/zip.js";

test("zip roundtrip preserves UTF-8 filenames and binary payloads", () => {
  const enc = new TextEncoder();
  const payloadA = enc.encode('{"name":"Dự án Tiếng Việt"}');
  const payloadB = new Uint8Array([0, 1, 2, 255, 128, 64, 32]);

  const archive = createZip([
    { name: "manifest.json", data: payloadA },
    { name: "media/a1/video-mẫu.mp4", data: payloadB },
  ]);

  const parsed = parseZip(archive);
  assert.equal(parsed.size, 2);
  assert.deepEqual(parsed.get("manifest.json"), payloadA);
  assert.deepEqual(parsed.get("media/a1/video-mẫu.mp4"), payloadB);
});

test("parseZip rejects corrupted CRC32 data", () => {
  const archive = createZip([
    { name: "manifest.json", data: new Uint8Array([10, 20, 30, 40]) },
  ]);
  // Corrupt one byte in the file data area
  const headerLen = 30 + "manifest.json".length;
  archive[headerLen] ^= 0xff;
  assert.throws(() => parseZip(archive), /CRC32/);
});

test("crc32 computes standard IEEE CRC32", () => {
  const bytes = new TextEncoder().encode("123456789");
  assert.equal(crc32(bytes), 0xcbf43926);
});
