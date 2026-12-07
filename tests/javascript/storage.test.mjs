import test from "node:test";
import assert from "node:assert/strict";
import { ProjectStorage, formatStorageError } from "../../js/storage/indexeddb.js";

function createMockIndexedDB({ failQuotaOnPut = false } = {}) {
  const stores = new Map();

  function makeStore(name, keyPath) {
    const data = new Map();
    const indexes = new Map();
    return {
      name,
      keyPath,
      data,
      indexes,
      createIndex(idxName, idxKeyPath) {
        indexes.set(idxName, idxKeyPath);
        return { name: idxName, keyPath: idxKeyPath };
      },
    };
  }

  return {
    open() {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        const db = {
          objectStoreNames: {
            contains: (n) => stores.has(n),
          },
          createObjectStore(n, opts) {
            const s = makeStore(n, opts.keyPath);
            stores.set(n, s);
            return s;
          },
          transaction() {
            const tx = { oncomplete: null, onerror: null, onabort: null };
            let failed = false;
            let pending = 0;
            let scheduled = false;

            const checkComplete = () => {
              if (failed || scheduled || pending > 0) return;
              scheduled = true;
              setTimeout(() => {
                scheduled = false;
                if (!failed && pending === 0) tx.oncomplete?.();
              }, 0);
            };

            const makeReq = (executor) => {
              pending++;
              const r = { result: undefined, error: null, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                try {
                  r.result = executor();
                  r.onsuccess?.({ target: r });
                } catch (err) {
                  failed = true;
                  r.error = err;
                  r.onerror?.({ target: r });
                  tx.onerror?.();
                } finally {
                  pending--;
                  checkComplete();
                }
              });
              return r;
            };

            checkComplete();

            tx.objectStore = (n) => {
              const s = stores.get(n);
              return {
                put(val) {
                  if (failQuotaOnPut && n === "mediaBlobs") {
                    failed = true;
                    const err = new Error("Quota exceeded");
                    err.name = "QuotaExceededError";
                    setTimeout(() => tx.onerror?.(), 0);
                    throw err;
                  }
                  return makeReq(() => {
                    s.data.set(val[s.keyPath], val);
                    return val[s.keyPath];
                  });
                },
                get(key) {
                  return makeReq(() => s.data.get(key));
                },
                getAll() {
                  return makeReq(() => [...s.data.values()]);
                },
                delete(key) {
                  return makeReq(() => {
                    s.data.delete(key);
                    return undefined;
                  });
                },
                index(idxName) {
                  const idxField = s.indexes.get(idxName);
                  return {
                    getAll(val) {
                      return makeReq(() => [...s.data.values()].filter((row) => row[idxField] === val));
                    },
                  };
                },
              };
            };
            return tx;
          },
        };
        req.result = db;
        req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

test("ProjectStorage saves, loads, lists, cleans orphaned blobs, and deletes projects", async () => {
  const storage = new ProjectStorage(createMockIndexedDB());
  const doc = {
    id: "p1",
    name: "Demo",
    schemaVersion: 2,
    createdAt: "2026-12-05T00:00:00Z",
    updatedAt: "2026-12-05T00:01:00Z",
    assets: [
      { id: "a1", name: "v1.mp4", mimeType: "video/mp4", size: 4 },
      { id: "a2", name: "v2.mp4", mimeType: "video/mp4", size: 4 },
    ],
    tracks: [{ id: "track-video-1", clips: [{ id: 1, start: 0, duration: 5 }] }],
  };
  const blobs = new Map([
    ["a1", { type: "video/mp4", size: 4, bytes: [1, 2, 3, 4] }],
    ["a2", { type: "video/mp4", size: 4, bytes: [5, 6, 7, 8] }],
  ]);

  await storage.saveProject(doc, JSON.stringify(doc), blobs);
  assert.equal(await storage.getLastActiveProjectId(), "p1");

  const list = await storage.listProjects();
  assert.equal(list.length, 1);
  assert.equal(list[0].clipCount, 1);
  assert.equal(list[0].duration, 5);

  // Remove a2 from project and re-save -> orphan blob a2 should be cleaned up
  doc.assets = [{ id: "a1", name: "v1.mp4", mimeType: "video/mp4", size: 4 }];
  await storage.saveProject(doc, JSON.stringify(doc), blobs);

  const loaded = await storage.loadProject("p1");
  assert.equal(loaded.mediaBlobs.size, 1);
  assert.ok(loaded.mediaBlobs.has("a1"));
  assert.ok(!loaded.mediaBlobs.has("a2"));

  await storage.deleteProject("p1");
  assert.equal(await storage.loadProject("p1"), null);
  assert.equal(await storage.getLastActiveProjectId(), null);
});

test("ProjectStorage translates QuotaExceededError into a clear Vietnamese message", async () => {
  const storage = new ProjectStorage(createMockIndexedDB({ failQuotaOnPut: true }));
  const doc = {
    id: "p2",
    name: "Big",
    schemaVersion: 2,
    assets: [{ id: "a1", name: "big.mp4", mimeType: "video/mp4", size: 999 }],
    tracks: [],
  };
  await assert.rejects(
    () => storage.saveProject(doc, "{}", new Map([["a1", { size: 999 }]])),
    /Dung lượng lưu trữ trình duyệt đã đầy/
  );
  assert.match(formatStorageError({ name: "QuotaExceededError" }), /Dung lượng lưu trữ/);
});
