import init, { EditorCore } from "./pkg/bk_edit_core.js";
import { StateManager } from "./js/core/state-manager.js";
import { ProjectManager } from "./js/core/project-manager.js";
import { AssetManager } from "./js/media/asset-manager.js";
import { ProjectStorage } from "./js/storage/indexeddb.js";
import { PreviewEngine } from "./js/preview/preview-engine.js";
import { ExportManager } from "./js/export/export-manager.js";
import { TimelineManager, formatTimecode } from "./js/timeline/timeline-manager.js";

const $ = (id) => document.getElementById(id);

let state = null;
let assetManager = null;
let projectManager = null;
let previewEngine = null;
let exportManager = null;
let timelineManager = null;

let playing = false;
let rafId = 0;
let lastFrame = 0;
let toastTimer = 0;
let newestFirst = true;
let relinkTargetAssetId = null;

function toast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

function updateSaveStatus(status, text) {
  const dot = $("saveDot");
  const label = $("saveStatusText");
  if (dot) {
    dot.className = "save-dot";
    if (status === "dirty" || status === "saving" || status === "error") {
      dot.classList.add(status);
    }
  }
  if (label) label.textContent = text;
}

function updateHistoryButtons() {
  if (!state) return;
  const { canUndo, canRedo } = state.historyState;
  $("undoBtn").disabled = !canUndo;
  $("redoBtn").disabled = !canRedo;
}

function syncProjectNameInput() {
  if (!state?.core) return;
  try {
    const doc = JSON.parse(state.core.export_project_json());
    if ($("projectNameInput") && document.activeElement !== $("projectNameInput")) {
      $("projectNameInput").value = doc.name || "Dự án chưa đặt tên";
    }
  } catch {}
}

function stopPlayback() {
  playing = false;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  lastFrame = 0;
  previewEngine?.pause();
  $("playBtn").textContent = "▶";
}

function tick(now) {
  if (!playing || !state) {
    rafId = 0;
    return;
  }
  if (lastFrame > 0) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    const nextTime = state.playhead + dt;
    if (nextTime >= state.duration) {
      state.setPlayhead(state.duration);
      stopPlayback();
      return;
    }
    state.setPlayhead(nextTime);
  }
  lastFrame = now;
  rafId = requestAnimationFrame(tick);
}

function togglePlay() {
  if (playing) {
    stopPlayback();
    return;
  }
  if (!state.duration) {
    toast("Thêm clip vào timeline trước khi phát.");
    return;
  }
  if (state.playhead >= state.duration) {
    state.setPlayhead(0);
  }
  playing = true;
  lastFrame = 0;
  $("playBtn").textContent = "Ⅱ";
  previewEngine.sync(state.clips, state.tracks, state.playhead, true);
  rafId = requestAnimationFrame(tick);
}

function seek(time) {
  if (!state) return;
  state.setPlayhead(Math.min(Math.max(0, Number(time) || 0), state.duration));
}

async function importMediaFiles(files) {
  if (!files?.length) return;
  let added = 0;
  const errors = [];
  for (const file of files) {
    try {
      const asset = await assetManager.importFile(file);
      state.registerAsset(assetManager.toCoreAssetRecord(asset));
      added++;
    } catch (error) {
      errors.push(error.message || `Lỗi nhập ${file.name}`);
    }
  }
  renderAssets();
  if (added) toast(`Đã nhập ${added} tệp hợp lệ`);
  if (errors.length) toast(errors[0]);
}

function renderAssets() {
  const list = assetManager.list();
  $("assetCount").textContent = String(list.length);
  const grid = $("assetGrid");
  grid.replaceChildren();

  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "empty-assets";
    empty.textContent = "Thư viện của bạn đang trống.";
    grid.append(empty);
    return;
  }

  const ordered = [...list].sort((a, b) =>
    newestFirst ? (b.createdAt || 0) - (a.createdAt || 0) : (a.createdAt || 0) - (b.createdAt || 0)
  );

  for (const asset of ordered) {
    const card = document.createElement("div");
    card.className = `asset-card${asset.missing ? " missing" : ""}`;
    card.draggable = !asset.missing;

    const removeBtn = document.createElement("button");
    removeBtn.className = "asset-remove-btn";
    removeBtn.title = "Xóa khỏi thư viện";
    removeBtn.textContent = "×";
    removeBtn.onclick = (event) => {
      event.stopPropagation();
      const res = assetManager.removeAsset(asset.id, state.clips, { force: false });
      if (!res.removed && res.reason === "in_use") {
        const confirmed = window.confirm(
          `Tệp "${asset.name}" đang được ${res.inUseCount} clip trên timeline sử dụng. Vẫn xóa khỏi thư viện?`
        );
        if (!confirmed) return;
        assetManager.removeAsset(asset.id, state.clips, { force: true });
      }
      state.unregisterAsset(asset.id);
      renderAssets();
      previewEngine.sync(state.clips, state.tracks, state.playhead, playing);
      toast(`Đã xóa "${asset.name}"`);
    };

    const thumb = document.createElement("div");
    thumb.className = "asset-thumb";
    if (!asset.missing && asset.type === "image" && asset.url) {
      const img = document.createElement("img");
      img.src = asset.url;
      img.alt = "";
      thumb.append(img);
    } else {
      thumb.textContent = asset.missing ? "!" : asset.type === "audio" ? "♫" : "▶";
    }

    const meta = document.createElement("div");
    meta.className = "asset-meta";
    const name = document.createElement("strong");
    name.textContent = asset.name;
    const detail = document.createElement("span");
    detail.textContent = asset.missing
      ? `${asset.type.toUpperCase()} · Thiếu tệp`
      : `${asset.type.toUpperCase()} · ${formatTimecode(asset.metadata?.duration || 5)}`;
    meta.append(name, detail);

    if (asset.missing) {
      const relinkBtn = document.createElement("button");
      relinkBtn.className = "asset-relink-btn";
      relinkBtn.textContent = "Liên kết lại";
      relinkBtn.onclick = (event) => {
        event.stopPropagation();
        relinkTargetAssetId = asset.id;
        $("relinkFileInput").click();
      };
      meta.append(relinkBtn);
    }

    card.append(removeBtn, thumb, meta);
    card.ondblclick = () => {
      if (asset.missing) {
        toast("Media đang bị thiếu. Hãy liên kết lại tệp trước khi thêm vào timeline.");
        return;
      }
      addAssetToTimeline(asset);
    };
    card.ondragstart = (event) => event.dataTransfer.setData("asset-id", asset.id);
    grid.append(card);
  }
}

function addAssetToTimeline(asset) {
  const kind = asset.type === "audio" ? "audio" : "video";
  const color = kind === "audio" ? "audio" : "video";
  const dur = asset.metadata?.duration || 5;
  const id = state.addClip(asset.id, asset.name, kind, dur, color);
  if (id) {
    toast("Đã thêm vào timeline");
  }
}

function renderInspector() {
  const clip = state?.selectedClip;
  const root = $("inspectorContent");
  root.replaceChildren();
  if (!clip) {
    const empty = document.createElement("div");
    empty.className = "inspector-empty";
    empty.textContent = "Chọn một clip trên timeline để chỉnh sửa thuộc tính.";
    root.append(empty);
    return;
  }

  const fields = [
    ["Tên clip", "text", clip.name, "name"],
    ["Vị trí (giây)", "number", clip.start.toFixed(2), "start"],
    ["Điểm vào nguồn", "number", clip.source_start.toFixed(2), "source_start"],
    ["Thời lượng (giây)", "number", clip.duration.toFixed(2), "duration"],
  ];

  for (const [labelText, type, value, key] of fields) {
    const row = document.createElement("div");
    row.className = "property-row";
    const label = document.createElement("label");
    label.textContent = labelText;
    const input = document.createElement("input");
    input.type = type;
    input.value = value;
    input.disabled = Boolean(clip.locked && key !== "name");
    if (type === "number") {
      input.min = key === "duration" ? "0.1" : "0";
      input.step = "0.1";
    }
    input.addEventListener("change", () => {
      if (key === "name") state.renameClip(clip.id, input.value);
      if (key === "start") state.moveClip(clip.id, Number(input.value));
      if (key === "source_start") {
        const delta = Number(input.value) - clip.source_start;
        state.trimLeft(clip.id, clip.start + delta);
      }
      if (key === "duration") state.trimRight(clip.id, Number(input.value));
    });
    row.append(label, input);
    root.append(row);
  }

  const togglesRow = document.createElement("div");
  togglesRow.className = "property-row";
  const visBtn = document.createElement("button");
  visBtn.className = "btn btn-outline btn-small";
  visBtn.textContent = clip.visible === false ? "Hiện clip" : "Ẩn clip";
  visBtn.onclick = () => state.setClipVisibility(clip.id, clip.visible === false);

  const lockBtn = document.createElement("button");
  lockBtn.className = "btn btn-outline btn-small";
  lockBtn.textContent = clip.locked ? "Mở khóa clip" : "Khóa clip";
  lockBtn.onclick = () => state.setClipLock(clip.id, !clip.locked);

  togglesRow.append(visBtn, lockBtn);
  root.append(togglesRow);
}

function splitSelected() {
  const clip = state.selectedClip;
  if (!clip) {
    toast("Hãy chọn một clip trước.");
    return;
  }
  if (clip.locked) {
    toast("Clip đang bị khóa.");
    return;
  }
  const newId = state.splitClip(clip.id, state.playhead);
  if (!newId) {
    toast("Đặt đầu phát cách hai mép clip ít nhất 0,1 giây.");
    return;
  }
  toast("Đã tách clip");
}

function deleteSelected() {
  if (state.selectedClipId === null) {
    toast("Chưa chọn clip.");
    return;
  }
  state.removeClip(state.selectedClipId);
  toast("Đã xóa clip");
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function handleExportVideo() {
  if (exportManager.isExporting) {
    exportManager.cancel();
    return;
  }
  const clip = state.selectedClip;
  const asset = clip ? assetManager.get(clip.asset_id) : null;
  const exportBtn = $("exportBtn");
  const badge = $("exportProgressBadge");

  try {
    stopPlayback();
    exportBtn.textContent = "✕ Hủy xuất";
    const result = await exportManager.exportSelectedClip({
      clip,
      asset,
      onProgress: (_pct, text) => {
        if (badge) badge.textContent = text;
      },
    });
    downloadBlob(result.blob, `bk-edit-${clip.id}.webm`);
    toast(`Xuất WebM hoàn tất (${result.width}x${result.height}, không gồm âm thanh).`);
  } catch (error) {
    if (error?.name === "AbortError") {
      toast("Đã hủy xuất video.");
    } else {
      toast(`Không thể xuất video: ${error.message || "lỗi không xác định"}`);
    }
  } finally {
    exportBtn.innerHTML = "<span>↥</span> Xuất video";
    if (badge) badge.textContent = "Tự động";
  }
}

async function openProjectsModal() {
  const modal = $("projectsModal");
  const listEl = $("projectList");
  listEl.replaceChildren();
  modal.hidden = false;

  try {
    const projects = await projectManager.listProjects();
    if (!projects.length) {
      const empty = document.createElement("div");
      empty.className = "inspector-empty";
      empty.textContent = "Chưa có dự án nào được lưu trong trình duyệt.";
      listEl.append(empty);
      return;
    }

    for (const proj of projects) {
      const item = document.createElement("div");
      item.className = "project-item";
      const info = document.createElement("div");
      info.className = "project-item-info";
      const title = document.createElement("strong");
      title.textContent = proj.name || "Dự án chưa đặt tên";
      const sub = document.createElement("span");
      sub.textContent = `${proj.clipCount || 0} clip · ${formatTimecode(proj.duration || 0)} · Cập nhật ${new Date(proj.updatedAt).toLocaleString("vi-VN")}`;
      info.append(title, sub);

      const actions = document.createElement("div");
      actions.className = "project-item-actions";
      const openBtn = document.createElement("button");
      openBtn.className = "btn btn-primary btn-small";
      openBtn.textContent = "Mở";
      openBtn.onclick = async () => {
        try {
          stopPlayback();
          const res = await projectManager.openProject(proj.id);
          modal.hidden = true;
          if (res.missingAssetIds.length) {
            toast(`Đã mở dự án, có ${res.missingAssetIds.length} media bị thiếu cần liên kết lại.`);
          } else {
            toast("Đã mở dự án");
          }
        } catch (err) {
          toast(err.message || "Không thể mở dự án");
        }
      };

      const delBtn = document.createElement("button");
      delBtn.className = "btn btn-outline btn-small";
      delBtn.textContent = "Xóa";
      delBtn.onclick = async () => {
        await projectManager.deleteProject(proj.id);
        openProjectsModal();
      };

      actions.append(openBtn, delBtn);
      item.append(info, actions);
      listEl.append(item);
    }
  } catch (error) {
    toast(error.message || "Không thể đọc danh sách dự án");
  }
}

function switchPanel(button) {
  document.querySelectorAll(".side-tab").forEach((tab) => tab.classList.remove("active"));
  button.classList.add("active");
  const title = {
    media: "Thư viện media",
    audio: "Âm thanh",
    text: "Văn bản",
    effects: "Hiệu ứng",
    filters: "Bộ lọc",
  }[button.dataset.panel];
  $("assetTitle").textContent = title;
  if (button.dataset.panel !== "media") {
    toast(`${title}: sẽ được mở rộng ở giai đoạn tiếp theo.`);
  }
}

async function boot() {
  await init();
  const core = new EditorCore();
  core.reset_project(crypto.randomUUID(), "Dự án chưa đặt tên", new Date().toISOString());

  state = new StateManager(core);
  assetManager = new AssetManager();
  const storage = new ProjectStorage();
  projectManager = new ProjectManager({
    stateManager: state,
    assetManager,
    storage,
    onStatusChange: updateSaveStatus,
  });
  previewEngine = new PreviewEngine({
    videoEl: $("previewVideo"),
    imageEl: $("previewImage"),
    placeholderEl: $("previewPlaceholder"),
    assetManager,
    onAutoplayBlocked: () => {
      stopPlayback();
      toast("Trình duyệt chặn tự động phát. Hãy nhấn phát lại.");
    },
  });
  exportManager = new ExportManager();
  timelineManager = new TimelineManager({
    stateManager: state,
    rulerMarksEl: $("rulerMarks"),
    trackLanesEl: $("trackLanes"),
    playheadLineEl: $("playheadLine"),
    currentTimeEl: $("currentTime"),
    totalTimeEl: $("totalTime"),
    onSeek: seek,
  });

  state.subscribe((reason) => {
    if (reason === "playhead") {
      timelineManager.updatePlayhead(state.playhead, state.duration);
      previewEngine.sync(state.clips, state.tracks, state.playhead, playing);
      return;
    }

    timelineManager.render();
    renderInspector();
    updateHistoryButtons();
    syncProjectNameInput();
    previewEngine.sync(state.clips, state.tracks, state.playhead, playing);

    if (reason === "project_loaded") {
      renderAssets();
    } else if (reason === "edit" || reason === "history") {
      projectManager.scheduleAutoSave();
    }
  });

  $("fileInput").addEventListener("change", (event) => {
    importMediaFiles([...event.target.files]);
    event.target.value = "";
  });
  $("chooseFiles").onclick = () => $("fileInput").click();
  $("importBtn").onclick = () => $("fileInput").click();
  $("dropZone").onclick = () => $("fileInput").click();
  ["dragenter", "dragover"].forEach((name) =>
    $("dropZone").addEventListener(name, (event) => {
      event.preventDefault();
      $("dropZone").classList.add("drag");
    })
  );
  ["dragleave", "drop"].forEach((name) =>
    $("dropZone").addEventListener(name, (event) => {
      event.preventDefault();
      $("dropZone").classList.remove("drag");
    })
  );
  $("dropZone").addEventListener("drop", (event) => importMediaFiles([...event.dataTransfer.files]));

  $("relinkFileInput").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !relinkTargetAssetId) return;
    try {
      const updated = await assetManager.relinkAsset(relinkTargetAssetId, file);
      state.registerAsset(assetManager.toCoreAssetRecord(updated));
      renderAssets();
      toast(`Đã liên kết lại "${updated.name}"`);
    } catch (err) {
      toast(err.message || "Không thể liên kết lại tệp");
    } finally {
      relinkTargetAssetId = null;
    }
  });

  $("projectFileInput").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      stopPlayback();
      const res = await projectManager.importProjectFile(file);
      $("projectsModal").hidden = true;
      if (res.missingAssetIds.length) {
        toast(`Đã nhập dự án (${res.format}). Thiếu ${res.missingAssetIds.length} media gốc — hãy liên kết lại trong thư viện.`);
      } else {
        toast("Đã nhập dự án thành công");
      }
    } catch (err) {
      toast(`Lỗi nhập dự án: ${err.message}`);
    }
  });

  $("projectNameInput").addEventListener("change", (event) => {
    state.setProjectName(event.target.value);
  });

  $("playBtn").onclick = togglePlay;
  $("prevBtn").onclick = () => seek(0);
  $("nextBtn").onclick = () => seek(state.duration);
  $("splitBtn").onclick = splitSelected;
  $("deleteBtn").onclick = deleteSelected;
  $("zoomRange").oninput = (event) => timelineManager.setZoom(Number(event.target.value));
  $("zoomIn").onclick = () => {
    timelineManager.setZoom(timelineManager.zoom + 10);
    $("zoomRange").value = String(timelineManager.zoom);
  };
  $("zoomOut").onclick = () => {
    timelineManager.setZoom(timelineManager.zoom - 10);
    $("zoomRange").value = String(timelineManager.zoom);
  };
  $("fullscreenBtn").onclick = async () => {
    try {
      await $("previewFrame").requestFullscreen?.();
    } catch {
      toast("Trình duyệt không cho phép bật toàn màn hình.");
    }
  };
  $("muteBtn").onclick = () => {
    const v = $("previewVideo");
    v.muted = !v.muted;
    $("muteBtn").style.color = v.muted ? "#f28b9d" : "";
  };
  $("sortBtn").onclick = () => {
    newestFirst = !newestFirst;
    renderAssets();
    $("sortBtn").textContent = newestFirst ? "Mới nhất⌄" : "Cũ nhất⌄";
  };

  $("undoBtn").onclick = () => {
    if (state.undo()) toast("Đã hoàn tác");
  };
  $("redoBtn").onclick = () => {
    if (state.redo()) toast("Đã làm lại");
  };
  $("saveBtn").onclick = async () => {
    try {
      await projectManager.saveCurrentProject();
      toast("Đã lưu dự án vào trình duyệt");
    } catch (err) {
      toast(err.message || "Không thể lưu dự án");
    }
  };
  $("projectsBtn").onclick = openProjectsModal;
  $("closeProjectsModal").onclick = () => ($("projectsModal").hidden = true);
  $("newProjectBtn").onclick = () => {
    stopPlayback();
    projectManager.createNewProject();
    $("projectsModal").hidden = true;
    toast("Đã tạo dự án mới");
  };
  $("importProjectBtn").onclick = () => $("projectFileInput").click();
  $("exportProjBtn").onclick = async () => {
    try {
      const res = await projectManager.exportBkprojBlob();
      downloadBlob(res.blob, res.filename);
      toast(`Đã xuất ${res.filename} (${res.includedMediaCount}/${res.totalAssetsCount} media)`);
    } catch (err) {
      toast(`Không thể xuất .bkproj: ${err.message}`);
    }
  };
  $("exportBtn").onclick = handleExportVideo;

  document.querySelectorAll(".side-tab").forEach((button) => {
    button.onclick = () => switchPanel(button);
  });

  window.addEventListener("keydown", (event) => {
    const isTyping = ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
    if (isTyping) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) state.redo();
      else state.undo();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
      event.preventDefault();
      state.redo();
    } else if (event.code === "Space") {
      event.preventDefault();
      togglePlay();
    }
  });

  // Restore last active project from IndexedDB if available
  const restored = await projectManager.restoreLastProject();
  if (restored?.missingAssetIds?.length) {
    toast(`Đã khôi phục dự án; thiếu ${restored.missingAssetIds.length} media cần liên kết lại.`);
  } else {
    timelineManager.render({ force: true });
    previewEngine.sync(state.clips, state.tracks, state.playhead, false);
    updateHistoryButtons();
  }
}

window.addEventListener("beforeunload", () => {
  stopPlayback();
  projectManager?.clearAutoSaveTimer();
  assetManager?.revokeAll();
});

boot().catch((error) => {
  console.error(error);
  toast("Không khởi tạo được BK edit. Hãy build WebAssembly và chạy qua máy chủ local.");
});
