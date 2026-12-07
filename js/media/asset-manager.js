import { probeMediaMetadata, validateMediaFile } from "./media-loader.js";

export class AssetManager {
  constructor({
    createObjectURL = (blob) => URL.createObjectURL(blob),
    revokeObjectURL = (url) => URL.revokeObjectURL(url),
    generateId = () => crypto.randomUUID(),
    probeFn = probeMediaMetadata,
  } = {}) {
    this.createObjectURL = createObjectURL;
    this.revokeObjectURL = revokeObjectURL;
    this.generateId = generateId;
    this.probeFn = probeFn;
    this.assets = new Map();
    // Session blob vault keeps binary references across in-session Undo/Redo
    this.sessionBlobs = new Map();
  }

  list() {
    return [...this.assets.values()];
  }

  get(assetId) {
    return this.assets.get(assetId) || null;
  }

  getUrl(assetId) {
    const asset = this.assets.get(assetId);
    return asset && !asset.missing ? asset.url : null;
  }

  getBlobMap() {
    const map = new Map();
    for (const [id, asset] of this.assets.entries()) {
      if (asset.blob && !asset.missing) {
        map.set(id, asset.blob);
      }
    }
    return map;
  }

  getMissingAssets() {
    return this.list().filter((a) => a.missing);
  }

  async importFile(file) {
    const check = validateMediaFile(file);
    if (!check.valid) {
      throw new Error(check.error);
    }

    const id = this.generateId();
    const url = this.createObjectURL(file);
    this.sessionBlobs.set(id, file);

    const record = {
      id,
      name: file.name,
      type: check.kind,
      mimeType: check.mimeType,
      size: check.size,
      metadata: {
        duration: null,
        defaultClipDuration: check.kind === "image" ? 5 : null,
        width: null,
        height: null,
        hasAudio: check.kind === "audio" ? true : null,
        status: "loading",
        error: null,
      },
      blob: file,
      url,
      missing: false,
      createdAt: Date.now(),
    };

    this.assets.set(id, record);
    try {
      const probed = await this.probeFn(url, check.kind);
      record.metadata = { ...record.metadata, ...probed };
    } catch (err) {
      record.metadata.status = "error";
      record.metadata.error = err?.message || "Lỗi đọc metadata";
    }
    return record;
  }

  async retryProbe(assetId) {
    const record = this.assets.get(assetId);
    if (!record || record.missing || !record.url) return null;
    record.metadata.status = "loading";
    record.metadata.error = null;
    const probed = await this.probeFn(record.url, record.type);
    record.metadata = { ...record.metadata, ...probed };
    return record;
  }

  restoreProjectAssets(assetRecords = [], blobMap = new Map()) {
    this.revokeAll();
    const missingIds = [];

    for (const rec of assetRecords) {
      const blob = blobMap.get(rec.id) || null;
      if (blob) {
        this.sessionBlobs.set(rec.id, blob);
        const url = this.createObjectURL(blob);
        this.assets.set(rec.id, {
          id: rec.id,
          name: rec.name,
          type: rec.type || "video",
          mimeType: rec.mimeType || blob.type || "",
          size: rec.size || blob.size || 0,
          metadata: rec.metadata || { duration: null, status: "ready" },
          blob,
          url,
          missing: false,
          createdAt: Date.now(),
        });
      } else {
        missingIds.push(rec.id);
        this.assets.set(rec.id, {
          id: rec.id,
          name: rec.name,
          type: rec.type || "video",
          mimeType: rec.mimeType || "",
          size: rec.size || 0,
          metadata: rec.metadata || { duration: null, status: "missing" },
          blob: null,
          url: null,
          missing: true,
          createdAt: Date.now(),
        });
      }
    }
    return missingIds;
  }

  // Synchronize AssetManager with Rust Core's asset list after Undo/Redo
  syncWithCoreAssets(coreAssets = []) {
    const coreIds = new Set(coreAssets.map((a) => a.id));

    // Revoke URLs for assets no longer in Core (e.g. Undo import)
    for (const [id, asset] of this.assets.entries()) {
      if (!coreIds.has(id)) {
        if (asset.url) this.revokeObjectURL(asset.url);
        this.assets.delete(id);
      }
    }

    // Restore assets present in Core (e.g. Undo delete or Redo import)
    for (const rec of coreAssets) {
      const existing = this.assets.get(rec.id);
      if (existing) {
        existing.name = rec.name;
        existing.metadata = { ...existing.metadata, ...(rec.metadata || {}) };
        continue;
      }
      const blob = this.sessionBlobs.get(rec.id) || null;
      if (blob) {
        const url = this.createObjectURL(blob);
        this.assets.set(rec.id, {
          id: rec.id,
          name: rec.name,
          type: rec.type || "video",
          mimeType: rec.mimeType || blob.type || "",
          size: rec.size || blob.size || 0,
          metadata: rec.metadata || { duration: null, status: "ready" },
          blob,
          url,
          missing: false,
          createdAt: Date.now(),
        });
      } else {
        this.assets.set(rec.id, {
          id: rec.id,
          name: rec.name,
          type: rec.type || "video",
          mimeType: rec.mimeType || "",
          size: rec.size || 0,
          metadata: rec.metadata || { duration: null, status: "missing" },
          blob: null,
          url: null,
          missing: true,
          createdAt: Date.now(),
        });
      }
    }
  }

  async relinkAsset(assetId, file) {
    const existing = this.assets.get(assetId);
    if (!existing) {
      throw new Error("Không tìm thấy tài nguyên cần liên kết lại");
    }
    const check = validateMediaFile(file);
    if (!check.valid) {
      throw new Error(check.error);
    }
    if (existing.type && check.kind !== existing.type) {
      throw new Error(`Tệp "${file.name}" (${check.kind}) không khớp loại media gốc (${existing.type})`);
    }
    if (existing.url) {
      this.revokeObjectURL(existing.url);
    }
    const url = this.createObjectURL(file);
    this.sessionBlobs.set(assetId, file);
    existing.blob = file;
    existing.url = url;
    existing.mimeType = check.mimeType;
    existing.size = check.size;
    existing.name = file.name;
    existing.missing = false;
    existing.metadata = {
      duration: null,
      defaultClipDuration: check.kind === "image" ? 5 : null,
      width: null,
      height: null,
      hasAudio: check.kind === "audio" ? true : null,
      status: "loading",
      error: null,
    };
    try {
      const probed = await this.probeFn(url, check.kind);
      existing.metadata = { ...existing.metadata, ...probed };
    } catch (err) {
      existing.metadata.status = "error";
      existing.metadata.error = err?.message || "Lỗi đọc metadata";
    }
    return existing;
  }

  removeAsset(assetId, timelineClips = [], { force = false } = {}) {
    const existing = this.assets.get(assetId);
    if (!existing) return { removed: false, reason: "not_found", inUseCount: 0 };

    const inUseCount = timelineClips.filter((clip) => clip.asset_id === assetId).length;
    if (inUseCount > 0 && !force) {
      return { removed: false, reason: "in_use", inUseCount };
    }

    if (existing.url) {
      this.revokeObjectURL(existing.url);
    }
    this.assets.delete(assetId);
    return { removed: true, inUseCount };
  }

  toCoreAssetRecord(asset) {
    return {
      id: asset.id,
      name: asset.name,
      type: asset.type,
      mimeType: asset.mimeType,
      size: asset.size,
      metadata: {
        duration: asset.metadata?.duration ?? null,
        width: asset.metadata?.width ?? null,
        height: asset.metadata?.height ?? null,
        hasAudio: asset.metadata?.hasAudio ?? null,
        status: asset.metadata?.status ?? null,
      },
    };
  }

  revokeAll({ clearSessionVault = true } = {}) {
    for (const asset of this.assets.values()) {
      if (asset.url) {
        this.revokeObjectURL(asset.url);
      }
    }
    this.assets.clear();
    if (clearSessionVault) {
      this.sessionBlobs.clear();
    }
  }
}
