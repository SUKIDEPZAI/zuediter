import { createZip, parseZip } from "../storage/zip.js";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export class ProjectManager {
  constructor({
    stateManager,
    assetManager,
    storage,
    onStatusChange = () => {},
    autoSaveDelayMs = 1200,
    generateId = () => crypto.randomUUID(),
  }) {
    this.state = stateManager;
    this.assets = assetManager;
    this.storage = storage;
    this.onStatusChange = onStatusChange;
    this.autoSaveDelayMs = autoSaveDelayMs;
    this.generateId = generateId;
    this.autoSaveTimer = null;
    this.isSaving = false;
    this.pendingSave = false;
    this.hasUnsavedChanges = false;
  }

  async createNewProject(name = "Dự án chưa đặt tên") {
    await this.flushAutoSave();
    this.assets.revokeAll();
    const now = new Date().toISOString();
    this.state.core.reset_project(this.generateId(), name, now);
    this.state.selectedClipId = null;
    this.state.selectedTransitionId = null;
    this.hasUnsavedChanges = false;
    this.state.emit("project_loaded");
    this.onStatusChange("idle", "Dự án mới");
  }

  scheduleAutoSave() {
    this.clearAutoSaveTimer();
    this.hasUnsavedChanges = true;
    this.onStatusChange("dirty", "Chưa lưu...");
    this.autoSaveTimer = setTimeout(() => {
      this.autoSaveTimer = null;
      this.saveCurrentProject({ silent: true }).catch(() => {});
    }, this.autoSaveDelayMs);
  }

  async flushAutoSave() {
    this.clearAutoSaveTimer();
    if (this.hasUnsavedChanges || this.isSaving) {
      try {
        await this.saveCurrentProject({ silent: true });
      } catch {
        // Error state already surfaced via onStatusChange
      }
    }
  }

  clearAutoSaveTimer() {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }
  }

  async saveCurrentProject({ silent = false } = {}) {
    this.clearAutoSaveTimer();
    if (this.isSaving) {
      this.pendingSave = true;
      return null;
    }
    this.isSaving = true;
    this.onStatusChange("saving", "Đang lưu...");
    try {
      this.state.touch();
      const projectJson = this.state.core.export_project_json();
      const projectDoc = JSON.parse(projectJson);
      const blobMap = this.assets.getBlobMap();
      await this.storage.saveProject(projectDoc, projectJson, blobMap);
      this.hasUnsavedChanges = false;
      this.onStatusChange("saved", "Đã lưu");
      return { ok: true, projectDoc, silent };
    } catch (error) {
      const message = error?.message || "Lỗi lưu dự án";
      this.onStatusChange("error", message);
      throw error;
    } finally {
      this.isSaving = false;
      if (this.pendingSave) {
        this.pendingSave = false;
        this.scheduleAutoSave();
      }
    }
  }

  async openProject(projectId) {
    await this.flushAutoSave();
    const loaded = await this.storage.loadProject(projectId);
    if (!loaded) {
      throw new Error("Không tìm thấy dự án trong bộ nhớ trình duyệt");
    }
    const report = this.state.core.load_project_json(loaded.projectJson);
    const coreAssets = this.state.assets;
    const missingFromBlobs = this.assets.restoreProjectAssets(coreAssets, loaded.mediaBlobs);
    this.state.selectedClipId = null;
    this.state.selectedTransitionId = null;
    this.hasUnsavedChanges = false;
    this.state.emit("project_loaded");
    this.onStatusChange("saved", "Đã mở dự án");
    return {
      report,
      missingAssetIds: [...new Set([...(report.missingAssetIds || []), ...missingFromBlobs])],
    };
  }

  async restoreLastProject() {
    const lastId = await this.storage.getLastActiveProjectId();
    if (!lastId) return null;
    try {
      return await this.openProject(lastId);
    } catch {
      return null;
    }
  }

  async listProjects() {
    return this.storage.listProjects();
  }

  async deleteProject(projectId) {
    await this.storage.deleteProject(projectId);
  }

  async exportBkprojBlob() {
    this.state.touch();
    const projectJson = this.state.core.export_project_json();
    const projectDoc = JSON.parse(projectJson);
    const entries = [
      {
        name: "manifest.json",
        data: textEncoder.encode(projectJson),
      },
    ];

    const blobMap = this.assets.getBlobMap();
    for (const asset of projectDoc.assets || []) {
      const blob = blobMap.get(asset.id);
      if (blob) {
        const buffer = await blob.arrayBuffer();
        const safeName = (asset.name || "media.bin").replace(/[\\/]/g, "_");
        entries.push({
          name: `media/${asset.id}/${safeName}`,
          data: new Uint8Array(buffer),
        });
      }
    }

    const zipBytes = createZip(entries);
    return {
      blob: new Blob([zipBytes], { type: "application/zip" }),
      filename: `${sanitizeFilename(projectDoc.name || "zu-editer-project")}.bkproj`,
      includedMediaCount: entries.length - 1,
      totalAssetsCount: (projectDoc.assets || []).length,
    };
  }

  async importProjectFile(file) {
    if (!file) throw new Error("Chưa chọn tệp dự án");
    await this.flushAutoSave();
    const lowerName = (file.name || "").toLowerCase();

    if (lowerName.endsWith(".bkproj") || lowerName.endsWith(".zip")) {
      const buffer = await file.arrayBuffer();
      const files = parseZip(buffer);
      const manifestBytes = files.get("manifest.json");
      if (!manifestBytes) {
        throw new Error("Tệp .bkproj thiếu manifest.json");
      }
      const projectJson = textDecoder.decode(manifestBytes);
      const report = this.state.core.load_project_json(projectJson);
      const coreAssets = this.state.assets;
      const blobMap = new Map();

      for (const [path, data] of files.entries()) {
        if (!path.startsWith("media/")) continue;
        const parts = path.split("/");
        if (parts.length < 3) continue;
        const assetId = parts[1];
        const assetMeta = coreAssets.find((a) => a.id === assetId);
        blobMap.set(assetId, new Blob([data], { type: assetMeta?.mimeType || "" }));
      }

      const missingFromBundle = this.assets.restoreProjectAssets(coreAssets, blobMap);
      this.state.selectedClipId = null;
      this.state.selectedTransitionId = null;
      this.state.emit("project_loaded");
      await this.saveCurrentProject({ silent: true });

      return {
        format: "bkproj",
        report,
        missingAssetIds: [...new Set([...(report.missingAssetIds || []), ...missingFromBundle])],
      };
    }

    const jsonText = await file.text();
    const report = this.state.core.load_project_json(jsonText);
    const coreAssets = this.state.assets;
    const missingIds = this.assets.restoreProjectAssets(coreAssets, new Map());
    this.state.selectedClipId = null;
    this.state.selectedTransitionId = null;
    this.state.emit("project_loaded");
    this.scheduleAutoSave();

    return {
      format: report.migratedFromV1 ? "json-v1" : "json-v2",
      report,
      missingAssetIds: [...new Set([...(report.missingAssetIds || []), ...missingIds])],
    };
  }
}

function sanitizeFilename(name) {
  return name.replace(/[^a-zA-Z0-9_\-\u00C0-\u024F\u1E00-\u1EFF]+/g, "-").replace(/^-+|-+$/g, "") || "zu-editer-project";
}
