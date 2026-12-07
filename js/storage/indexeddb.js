const DB_NAME = "bk-edit-db";
const DB_VERSION = 2;
const STORE_PROJECTS = "projects";
const STORE_MEDIA = "mediaBlobs";
const STORE_META = "meta";
const STORE_WAVEFORMS = "waveformCache";
const STORE_THUMBNAILS = "thumbnailCache";

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
  });
}

export function formatStorageError(error) {
  if (!error) return "Lỗi lưu trữ không xác định";
  if (error.name === "QuotaExceededError" || /quota/i.test(error.message || "")) {
    return "Dung lượng lưu trữ trình duyệt đã đầy. Hãy xóa bớt dự án cũ hoặc xuất tệp .bkproj.";
  }
  return error.message || "Không thể truy cập IndexedDB";
}

export class ProjectStorage {
  constructor(idbFactory = globalThis.indexedDB) {
    this.idbFactory = idbFactory;
    this.dbPromise = null;
  }

  async open() {
    if (!this.idbFactory) {
      throw new Error("Trình duyệt không hỗ trợ IndexedDB");
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const req = this.idbFactory.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
            db.createObjectStore(STORE_PROJECTS, { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains(STORE_MEDIA)) {
            const mediaStore = db.createObjectStore(STORE_MEDIA, { keyPath: "key" });
            mediaStore.createIndex("byProject", "projectId", { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(STORE_WAVEFORMS)) {
            db.createObjectStore(STORE_WAVEFORMS, { keyPath: "key" });
          }
          if (!db.objectStoreNames.contains(STORE_THUMBNAILS)) {
            db.createObjectStore(STORE_THUMBNAILS, { keyPath: "key" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          this.dbPromise = null;
          reject(req.error || new Error("Không thể mở IndexedDB"));
        };
      });
    }
    return this.dbPromise;
  }

  async saveProject(projectDoc, projectJson, mediaBlobsMap) {
    const db = await this.open();
    const projectId = projectDoc.id;
    const referencedIds = new Set((projectDoc.assets || []).map((a) => a.id));

    try {
      const tx = db.transaction([STORE_PROJECTS, STORE_MEDIA, STORE_META], "readwrite");
      const projectsStore = tx.objectStore(STORE_PROJECTS);
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const metaStore = tx.objectStore(STORE_META);

      const clipCount = (projectDoc.tracks || []).reduce(
        (sum, track) => sum + (track.clips ? track.clips.length : 0),
        0
      );
      const duration = (projectDoc.tracks || []).reduce((max, track) => {
        for (const clip of track.clips || []) {
          max = Math.max(max, (clip.start || 0) + (clip.duration || 0));
        }
        return max;
      }, 0);

      projectsStore.put({
        id: projectId,
        name: projectDoc.name,
        schemaVersion: projectDoc.schemaVersion,
        createdAt: projectDoc.createdAt,
        updatedAt: projectDoc.updatedAt,
        clipCount,
        assetCount: (projectDoc.assets || []).length,
        duration,
        projectJson,
      });

      const existingMedia = await reqToPromise(mediaStore.index("byProject").getAll(projectId));
      for (const item of existingMedia) {
        if (!referencedIds.has(item.assetId)) {
          mediaStore.delete(item.key);
        }
      }

      for (const asset of projectDoc.assets || []) {
        const blob = mediaBlobsMap.get(asset.id);
        if (blob) {
          mediaStore.put({
            key: `${projectId}::${asset.id}`,
            projectId,
            assetId: asset.id,
            name: asset.name,
            mimeType: asset.mimeType || blob.type || "",
            size: asset.size || blob.size || 0,
            blob,
          });
        }
      }

      metaStore.put({ key: "lastActiveProjectId", value: projectId });
      await txDone(tx);
    } catch (error) {
      throw new Error(formatStorageError(error));
    }
  }

  async loadProject(projectId) {
    const db = await this.open();
    const tx = db.transaction([STORE_PROJECTS, STORE_MEDIA, STORE_META], "readwrite");
    const record = await reqToPromise(tx.objectStore(STORE_PROJECTS).get(projectId));
    if (!record) return null;
    const mediaRecords = await reqToPromise(
      tx.objectStore(STORE_MEDIA).index("byProject").getAll(projectId)
    );
    const mediaBlobs = new Map();
    for (const item of mediaRecords) {
      if (item.blob) mediaBlobs.set(item.assetId, item.blob);
    }
    tx.objectStore(STORE_META).put({ key: "lastActiveProjectId", value: projectId });
    await txDone(tx);
    return { record, projectJson: record.projectJson, mediaBlobs };
  }

  async listProjects() {
    const db = await this.open();
    const tx = db.transaction([STORE_PROJECTS], "readonly");
    const items = await reqToPromise(tx.objectStore(STORE_PROJECTS).getAll());
    await txDone(tx);
    return items
      .map(({ id, name, updatedAt, createdAt, clipCount, assetCount, duration, schemaVersion }) => ({
        id,
        name,
        updatedAt,
        createdAt,
        clipCount,
        assetCount,
        duration,
        schemaVersion,
      }))
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  }

  async deleteProject(projectId) {
    const db = await this.open();
    const tx = db.transaction([STORE_PROJECTS, STORE_MEDIA, STORE_META], "readwrite");
    tx.objectStore(STORE_PROJECTS).delete(projectId);
    const mediaStore = tx.objectStore(STORE_MEDIA);
    const mediaRecords = await reqToPromise(mediaStore.index("byProject").getAll(projectId));
    for (const item of mediaRecords) {
      mediaStore.delete(item.key);
    }
    const lastActive = await reqToPromise(tx.objectStore(STORE_META).get("lastActiveProjectId"));
    if (lastActive?.value === projectId) {
      tx.objectStore(STORE_META).delete("lastActiveProjectId");
    }
    await txDone(tx);
  }

  async getLastActiveProjectId() {
    const db = await this.open();
    const tx = db.transaction([STORE_META], "readonly");
    const entry = await reqToPromise(tx.objectStore(STORE_META).get("lastActiveProjectId"));
    await txDone(tx);
    return entry?.value || null;
  }

  async setLastActiveProjectId(projectId) {
    const db = await this.open();
    const tx = db.transaction([STORE_META], "readwrite");
    if (projectId) {
      tx.objectStore(STORE_META).put({ key: "lastActiveProjectId", value: projectId });
    } else {
      tx.objectStore(STORE_META).delete("lastActiveProjectId");
    }
    await txDone(tx);
  }

  async getCachedItem(storeName, key) {
    try {
      const db = await this.open();
      if (!db.objectStoreNames.contains(storeName)) return null;
      const tx = db.transaction([storeName], "readonly");
      const res = await reqToPromise(tx.objectStore(storeName).get(key));
      await txDone(tx);
      return res || null;
    } catch {
      return null;
    }
  }

  async setCachedItem(storeName, value) {
    try {
      const db = await this.open();
      if (!db.objectStoreNames.contains(storeName)) return;
      const tx = db.transaction([storeName], "readwrite");
      tx.objectStore(storeName).put(value);
      await txDone(tx);
    } catch {
      // Cache writes are best-effort; ignore quota errors
    }
  }
}
