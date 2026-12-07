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
    const record = {
      id,
      name: file.name,
      type: check.kind,
      mimeType: check.mimeType,
      size: check.size,
      metadata: {
        duration: check.kind === "image" ? 5 : null,
        width: null,
        height: null,
        hasAudio: check.kind === "audio" ? true : null,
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
    } catch {
      record.metadata.duration = record.metadata.duration || 5;
    }
    return record;
  }

  restoreProjectAssets(assetRecords = [], blobMap = new Map()) {
    this.revokeAll();
    const missingIds = [];

    for (const rec of assetRecords) {
      const blob = blobMap.get(rec.id) || null;
      if (blob) {
        const url = this.createObjectURL(blob);
        this.assets.set(rec.id, {
          id: rec.id,
          name: rec.name,
          type: rec.type || "video",
          mimeType: rec.mimeType || blob.type || "",
          size: rec.size || blob.size || 0,
          metadata: rec.metadata || { duration: 5 },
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
          metadata: rec.metadata || { duration: 5 },
          blob: null,
          url: null,
          missing: true,
          createdAt: Date.now(),
        });
      }
    }
    return missingIds;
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
    existing.blob = file;
    existing.url = url;
    existing.mimeType = check.mimeType;
    existing.size = check.size;
    existing.name = file.name;
    existing.missing = false;
    try {
      const probed = await this.probeFn(url, check.kind);
      existing.metadata = { ...existing.metadata, ...probed };
    } catch {
      existing.metadata.duration = existing.metadata.duration || 5;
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
      },
    };
  }

  revokeAll() {
    for (const asset of this.assets.values()) {
      if (asset.url) {
        this.revokeObjectURL(asset.url);
      }
    }
    this.assets.clear();
  }
}
