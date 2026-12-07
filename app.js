import { JsEditorCore } from "./js/core/fallback-core.js";
import { StateManager } from "./js/core/state-manager.js";
import { ProjectManager } from "./js/core/project-manager.js";
import { AssetManager } from "./js/media/asset-manager.js";
import { ProjectStorage } from "./js/storage/indexeddb.js";
import { PreviewEngine } from "./js/preview/preview-engine.js";
import { ExportManager } from "./js/export/export-manager.js";
import { WaveformEngine } from "./js/audio/waveform-engine.js";
import { ThumbnailEngine } from "./js/thumbnail/thumbnail-engine.js";
import { AudioStudio } from "./js/audio/audio-studio.js";
import { ZoomController } from "./js/timeline/zoom-controller.js";
import { TimelineEngine } from "./js/timeline/timeline-engine.js";
import { formatTimecode } from "./js/timeline/virtual-renderer.js";
import { ContextMenu } from "./js/ui/context-menu.js";
import { ThemeManager } from "./js/ui/theme-manager.js";
import { InspectorPanel } from "./js/ui/inspector-panel.js";
import { AIJobManager } from "./js/ai/ai-job-manager.js";
import { AIProviderManager } from "./js/ai/ai-provider-manager.js";
import { AIStudioPanel } from "./js/ui/ai-studio.js";
import { UIEffectsConfigStore } from "./js/effects/effects-config.js";
import { AnimationManager } from "./js/effects/animation-manager.js";
import { UITransitionEngine } from "./js/effects/ui-transition-engine.js";
import { VisibilityManager } from "./js/effects/visibility-manager.js";
import { InteractionEffects } from "./js/effects/interaction-effects.js";

const $ = (id) => document.getElementById(id);

let state = null;
let assetManager = null;
let projectManager = null;
let previewEngine = null;
let exportManager = null;
let waveformEngine = null;
let thumbnailEngine = null;
let audioStudio = null;
let zoomController = null;
let timelineEngine = null;
let contextMenu = null;
let themeManager = null;
let inspectorPanel = null;
let aiJobManager = null;
let aiProviderManager = null;
let aiStudioPanel = null;
let uiEffectsConfig = null;
let animationManager = null;
let uiTransitions = null;
let visibilityManager = null;
let interactionEffects = null;

let playing = false;
let rafId = 0;
let lastFrame = 0;
let toastTimer = 0;
let newestFirst = true;
let activePanel = "media";
let searchQuery = "";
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
    if (status === "dirty" || status === "saving" || status === "error") dot.classList.add(status);
  }
  if (label) label.textContent = text;
}

function updateHistoryButtons() {
  if (!state) return;
  const { canUndo, canRedo } = state.historyState;
  $("undoBtn").disabled = !canUndo;
  $("redoBtn").disabled = !canRedo;
}

function syncProjectHeaderUI() {
  if (!state?.core) return;
  if ($("projectNameInput") && document.activeElement !== $("projectNameInput")) {
    $("projectNameInput").value = state.projectName;
  }
  const settings = state.settings;
  if ($("projectBgInput")) {
    $("projectBgInput").value = settings.background || "#000000";
  }
  if ($("aspectSelect") && settings.width && settings.height) {
    const ratio = settings.width / settings.height;
    let val = "16/9";
    if (Math.abs(ratio - 9 / 16) < 0.05) val = "9/16";
    else if (Math.abs(ratio - 1) < 0.05) val = "1/1";
    else if (Math.abs(ratio - 4 / 5) < 0.05) val = "4/5";
    $("aspectSelect").value = val;
    $("previewFrame").style.aspectRatio = val;
  }
}

function updateThemeButtonUI(theme) {
  const btn = $("themeToggleBtn");
  if (!btn) return;
  btn.textContent = theme === "dark" ? "☀" : "🌙";
  btn.title = theme === "dark" ? "Chuyển sang nền Sáng (Light)" : "Chuyển sang nền Tối (Dark)";
}

function stopPlayback() {
  playing = false;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  lastFrame = 0;
  previewEngine?.pause();
  audioStudio?.pauseAll();
  $("playBtn").textContent = "▶";
}

function syncAllPlaybackMedia() {
  previewEngine.sync(state.clips, state.tracks, state.playhead, playing, {
    transitions: state.transitions,
    settings: state.settings,
  });
  audioStudio.sync(state.clips, state.tracks, state.playhead, playing);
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
  audioStudio.ensureContext();
  if (state.playhead >= state.duration) state.setPlayhead(0);
  playing = true;
  lastFrame = 0;
  $("playBtn").textContent = "Ⅱ";
  syncAllPlaybackMedia();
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
  if (added && errors.length) {
    toast(`Đã nhập ${added} tệp; ${errors.length} tệp lỗi (${errors[0]}).`);
  } else if (added) {
    toast(`Đã nhập ${added} tệp hợp lệ`);
  } else if (errors.length) {
    toast(errors[0]);
  }
}

function renderAssets() {
  const list = assetManager.list().filter((asset) => {
    if (activePanel === "audio" && asset.type !== "audio") return false;
    if (searchQuery && !asset.name.toLowerCase().includes(searchQuery)) return false;
    return true;
  });

  $("assetCount").textContent = String(list.length);
  const grid = $("assetGrid");
  grid.replaceChildren();

  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "empty-assets";
    empty.textContent = searchQuery ? "Không tìm thấy tệp phù hợp." : "Thư viện của bạn đang trống.";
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
      let force = false;
      if (!res.removed && res.reason === "in_use") {
        if (!window.confirm(`Tệp "${asset.name}" đang được ${res.inUseCount} clip sử dụng. Xóa luôn cả các clip liên quan?`)) return;
        assetManager.removeAsset(asset.id, state.clips, { force: true });
        force = true;
      }
      state.unregisterAsset(asset.id, force);
      renderAssets();
      syncAllPlaybackMedia();
      toast(`Đã xóa "${asset.name}"`);
    };

    const thumb = document.createElement("div");
    thumb.className = "asset-thumb";
    if (!asset.missing && asset.type === "image" && asset.url) {
      const img = document.createElement("img");
      img.src = asset.url;
      img.alt = "";
      thumb.append(img);
    } else if (!asset.missing && asset.type === "video") {
      const cached = thumbnailEngine.getCachedFrame(asset, 0.5);
      if (cached) {
        const img = document.createElement("img");
        img.src = cached;
        img.alt = "";
        thumb.append(img);
      } else {
        thumb.textContent = "▶";
        thumbnailEngine.requestFrame(asset, 0.5).then((dataUrl) => {
          if (dataUrl && thumb.isConnected) {
            const img = document.createElement("img");
            img.src = dataUrl;
            img.alt = "";
            thumb.replaceChildren(img);
          }
        }).catch(() => {});
      }
    } else {
      thumb.textContent = asset.missing ? "!" : asset.type === "audio" ? "♫" : "▶";
    }

    const meta = document.createElement("div");
    meta.className = "asset-meta";
    const name = document.createElement("strong");
    name.textContent = asset.name;
    const sizeKb = asset.size ? `${(asset.size / 1024).toFixed(0)} KB` : "";
    const metaStatus = asset.metadata?.status;
    const durLabel = asset.metadata?.duration
      ? formatTimecode(asset.metadata.duration)
      : metaStatus === "loading"
        ? "Đang đọc..."
        : metaStatus === "error" || metaStatus === "timeout"
          ? "Lỗi metadata"
          : formatTimecode(asset.metadata?.defaultClipDuration || 5);

    const detail = document.createElement("span");
    detail.textContent = asset.missing
      ? `${asset.type.toUpperCase()} · Thiếu tệp`
      : `${asset.type.toUpperCase()} · ${durLabel}${sizeKb ? ` · ${sizeKb}` : ""}`;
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
    } else if (metaStatus === "error" || metaStatus === "timeout") {
      const retryBtn = document.createElement("button");
      retryBtn.className = "asset-relink-btn";
      retryBtn.textContent = "Thử đọc lại";
      retryBtn.onclick = async (event) => {
        event.stopPropagation();
        const updated = await assetManager.retryProbe(asset.id);
        if (updated) {
          state.registerAsset(assetManager.toCoreAssetRecord(updated));
          renderAssets();
        }
      };
      meta.append(retryBtn);
    }

    card.append(removeBtn, thumb, meta);
    card.ondblclick = () => {
      if (asset.missing) {
        toast("Media đang bị thiếu. Hãy liên kết lại tệp trước khi thêm.");
        return;
      }
      const dur = asset.metadata?.duration || asset.metadata?.defaultClipDuration || 5;
      if (state.addClip(asset.id, asset.name, asset.type, dur, "")) {
        toast("Đã thêm vào timeline");
      }
    };
    card.ondragstart = (event) => event.dataTransfer.setData("asset-id", asset.id);
    grid.append(card);
  }
}

function renderTextInteractionBoxes(boxes) {
  const overlay = $("textInteractionOverlay");
  if (!overlay) return;
  overlay.replaceChildren();
  const frameRect = $("previewFrame")?.getBoundingClientRect();
  const canvasW = state?.settings?.width || 1920;
  const canvasH = state?.settings?.height || 1080;
  if (!frameRect || !frameRect.width) return;

  const scaleX = frameRect.width / canvasW;
  const scaleY = frameRect.height / canvasH;

  for (const box of boxes || []) {
    if (box.clipId !== state.selectedClipId) continue;
    const clip = state.clips.find((c) => c.id === box.clipId);
    if (!clip) continue;

    const div = document.createElement("div");
    div.className = "preview-text-box";
    const w = box.width * scaleX;
    const h = box.height * scaleY;
    div.style.width = `${w}px`;
    div.style.height = `${h}px`;
    div.style.left = `${box.cx * scaleX - w / 2}px`;
    div.style.top = `${box.cy * scaleY - h / 2}px`;
    div.style.transform = `rotate(${box.rotation || 0}deg)`;

    div.ondblclick = (e) => {
      e.stopPropagation();
      const cur = clip.textStyle?.content || clip.text_style?.content || clip.name;
      const next = window.prompt("Chỉnh sửa nội dung văn bản:", cur);
      if (next !== null) {
        const ts = { ...(clip.textStyle || clip.text_style || {}), content: next };
        state.patchClip(clip.id, { textStyle: ts });
      }
    };

    div.onpointerdown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      div.setPointerCapture?.(e.pointerId);
      const startX = e.clientX;
      const startY = e.clientY;
      const tr = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, ...(clip.transform || {}) };
      state.beginTransaction();

      const onMove = (me) => {
        const dx = (me.clientX - startX) / scaleX;
        const dy = (me.clientY - startY) / scaleY;
        state.patchClip(clip.id, { transform: { ...tr, x: Math.round(tr.x + dx), y: Math.round(tr.y + dy) } }, { emitChange: false });
        syncAllPlaybackMedia();
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        state.commitTransaction();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp, { once: true });
    };

    overlay.append(div);
  }
}

function splitSelected() {
  const clip = state.selectedClip;
  if (!clip) return toast("Hãy chọn một clip trước.");
  if (!state.splitClip(clip.id, state.playhead)) {
    return toast("Đặt đầu phát cách hai mép clip ít nhất 0,1 giây (và đảm bảo không bị khóa).");
  }
  toast("Đã tách clip");
}

function deleteSelected({ ripple = false } = {}) {
  if (state.selectedClipId === null) return toast("Chưa chọn clip.");
  const ok = ripple
    ? state.rippleDelete(state.selectedClipId, state.rippleScope)
    : state.removeClip(state.selectedClipId);
  if (!ok) return toast("Không thể xóa clip đang bị khóa.");
  toast(ripple ? "Đã Ripple Delete clip" : "Đã xóa clip");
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
      projectSettings: state.settings,
      onProgress: (_pct, text) => {
        if (badge) badge.textContent = text;
      },
    });
    downloadBlob(result.blob, `zu-editer-${clip.id}.webm`);
    toast(`Xuất WebM hoàn tất (${result.width}x${result.height}, không gồm âm thanh).`);
  } catch (error) {
    if (error?.name === "AbortError") toast("Đã hủy xuất video.");
    else toast(`Không thể xuất video: ${error.message || "lỗi không xác định"}`);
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
      sub.textContent = `${proj.clipCount || 0} clip · ${formatTimecode(proj.duration || 0)} · ${new Date(proj.updatedAt).toLocaleString("vi-VN")}`;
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
          toast(
            res.missingAssetIds.length
              ? `Đã mở dự án, thiếu ${res.missingAssetIds.length} media cần liên kết lại.`
              : "Đã mở dự án"
          );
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
  const prevPanel = activePanel;
  document.querySelectorAll(".side-tab").forEach((tab) => tab.classList.remove("active"));
  button.classList.add("active");
  activePanel = button.dataset.panel;

  const titles = {
    media: ["Thư viện media", "Quản lý video, ảnh, âm thanh"],
    ai: ["AI Studio", "Công cụ AI thông minh của Zú Editer"],
    audio: ["Âm thanh", "Lọc và quản lý audio clips"],
    text: ["Văn bản", "Thêm clip chữ lên Text Track"],
    subtitle: ["Phụ đề", "Thêm clip phụ đề lên Subtitle Track"],
    overlay: ["Lớp phủ", "Thêm clip lớp phủ lên Overlay Track"],
    effect: ["Hiệu ứng", "Thêm clip hiệu ứng lên Effect Track"],
  };
  const [t, sub] = titles[activePanel] || titles.media;
  $("assetTitle").textContent = t;
  $("assetSubtitle").textContent = sub;

  const isAi = activePanel === "ai";
  $("aiStudioContainer").hidden = !isAi;
  $("mediaWorkspaceBody").hidden = isAi;
  if (isAi) {
    aiStudioPanel?.render();
    uiTransitions?.transitionPanel(prevPanel, activePanel, $("aiStudioContainer"), document.querySelectorAll("#aiStudioContainer .ai-card"));
    return;
  }

  const isQuickCreate = ["text", "subtitle", "overlay", "effect"].includes(activePanel);
  $("quickCreatePanel").hidden = !isQuickCreate;
  $("dropZone").hidden = isQuickCreate;
  if (isQuickCreate) {
    $("quickCreateLabel").textContent = `Tạo clip ${t}`;
    $("quickCreateInput").value = "";
  }
  renderAssets();
  uiTransitions?.transitionPanel(prevPanel, activePanel, $("mediaWorkspaceBody"), document.querySelectorAll("#assetGrid .asset-card, #quickCreatePanel:not([hidden])"));
}


function openUiEffectsModal() {
  const modal = $("uiEffectsModal");
  const body = $("uiEffectsBody");
  body.replaceChildren();
  modal.hidden = false;
  uiTransitions?.animateModalOpen(modal.querySelector(".modal-card"));

  const cfg = uiEffectsConfig.get();
  const makeToggle = (label, key) => {
    const row = document.createElement("div");
    row.className = "property-row";
    const lbl = document.createElement("label");
    lbl.style.flex = "1";
    lbl.textContent = label;
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = Boolean(cfg[key]);
    cb.onchange = () => uiEffectsConfig.save({ [key]: cb.checked });
    row.append(lbl, cb);
    return row;
  };

  const speedSel = document.createElement("select");
  speedSel.className = "tool-select";
  for (const [v, l] of [["slow", "Chậm (Slow)"], ["normal", "Bình thường (Normal)"], ["fast", "Nhanh (Fast)"], ["instant", "Tức thì (Instant)"]]) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = l;
    speedSel.append(o);
  }
  speedSel.value = cfg.speed;
  speedSel.onchange = () => uiEffectsConfig.save({ speed: speedSel.value });
  const speedRow = document.createElement("div");
  speedRow.className = "property-row";
  const speedLbl = document.createElement("label");
  speedLbl.textContent = "Tốc độ chuyển cảnh";
  speedLbl.style.flex = "1";
  speedRow.append(speedLbl, speedSel);

  const intRange = document.createElement("input");
  intRange.type = "range";
  intRange.min = "0.2";
  intRange.max = "1.4";
  intRange.step = "0.1";
  intRange.value = String(cfg.intensity);
  intRange.onchange = () => uiEffectsConfig.save({ intensity: Number(intRange.value) });
  const intRow = document.createElement("div");
  intRow.className = "property-row";
  const intLbl = document.createElement("label");
  intLbl.textContent = "Cường độ hiệu ứng";
  intLbl.style.flex = "1";
  intRow.append(intLbl, intRange);

  const rmSel = document.createElement("select");
  rmSel.className = "tool-select";
  for (const [v, l] of [["auto", "Tự động theo hệ điều hành"], ["on", "Luôn giảm chuyển động"], ["off", "Luôn bật đầy đủ"]]) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = l;
    rmSel.append(o);
  }
  rmSel.value = cfg.reducedMotion;
  rmSel.onchange = () => uiEffectsConfig.save({ reducedMotion: rmSel.value });
  const rmRow = document.createElement("div");
  rmRow.className = "property-row";
  const rmLbl = document.createElement("label");
  rmLbl.textContent = "Reduced Motion";
  rmLbl.style.flex = "1";
  rmRow.append(rmLbl, rmSel);

  const curSel = document.createElement("select");
  curSel.className = "tool-select";
  for (const [v, l] of [["subtle", "Nhẹ (Subtle)"], ["off", "Tắt"]]) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = l;
    curSel.append(o);
  }
  curSel.value = cfg.cursorEffects;
  curSel.onchange = () => uiEffectsConfig.save({ cursorEffects: curSel.value });
  const curRow = document.createElement("div");
  curRow.className = "property-row";
  const curLbl = document.createElement("label");
  curLbl.textContent = "Hiệu ứng tương tác con trỏ";
  curLbl.style.flex = "1";
  curRow.append(curLbl, curSel);

  body.append(
    makeToggle("Bật toàn bộ hiệu ứng giao diện", "enabled"),
    speedRow,
    intRow,
    makeToggle("Hiệu ứng chuyển Tab", "tabTransition"),
    makeToggle("Hiệu ứng Card (Stagger & FLIP)", "cardAnimation"),
    makeToggle("Hiệu ứng khi quay lại Tab trình duyệt", "visibilityReturnAnimation"),
    curRow,
    rmRow
  );
}

function openAiSettingsModal() {
  const modal = $("aiSettingsModal");
  const body = $("aiSettingsBody");
  body.replaceChildren();
  modal.hidden = false;

  const warn = document.createElement("div");
  warn.className = "ai-security-note";
  warn.textContent = "Lưu ý bảo mật: API Key được lưu cục bộ trong localStorage của trình duyệt (không lưu vào tệp dự án hay GitHub). Không dùng chung máy tính khi nhập key trả phí.";
  body.append(warn);

  const cfg = aiProviderManager.config;
  const sections = [
    ["llm", "LLM (Trợ lý & Auto Edit)", [["local", "Local Rules (Offline)"], ["openai-compatible", "OpenAI-compatible API"]]],
    ["stt", "Speech-to-Text (Auto Captions)", [["browser-speech", "Web Speech API (Trình duyệt)"], ["whisper-api", "Whisper API"]]],
    ["translation", "Dịch phụ đề (Translation)", [["llm", "Dùng LLM ở trên"], ["libretranslate", "LibreTranslate API"]]],
    ["tts", "Text-to-Speech (Giọng đọc)", [["browser-tts", "Browser SpeechSynthesis"], ["openai-tts", "OpenAI TTS API"]]],
    ["vision", "Tách nền (Background Removal)", [["local-canvas", "Local Chroma Key"], ["custom-http", "External Vision API"]]],
  ];

  const inputs = {};
  for (const [key, title, modes] of sections) {
    const box = document.createElement("div");
    box.className = "ai-card";
    const h = document.createElement("strong");
    h.textContent = title;
    const modeSel = document.createElement("select");
    modeSel.className = "tool-select";
    for (const [mVal, mLbl] of modes) {
      const o = document.createElement("option");
      o.value = mVal;
      o.textContent = mLbl;
      modeSel.append(o);
    }
    modeSel.value = cfg[key].mode;

    const epIn = document.createElement("input");
    epIn.className = "search-box";
    epIn.placeholder = "Endpoint URL";
    epIn.value = cfg[key].endpoint || "";

    const modIn = document.createElement("input");
    modIn.className = "search-box";
    modIn.placeholder = "Model (nếu có)";
    modIn.value = cfg[key].model || "";

    const keyIn = document.createElement("input");
    keyIn.className = "search-box";
    keyIn.type = "password";
    keyIn.placeholder = "API Key (tùy chọn)";
    keyIn.value = cfg[key].apiKey || "";

    const testBtn = document.createElement("button");
    testBtn.className = "btn btn-outline btn-small";
    testBtn.textContent = "Kiểm tra kết nối";
    testBtn.onclick = async () => {
      saveAll();
      try {
        const res = await aiProviderManager.testConnection(key);
        toast(res.message);
      } catch (e) {
        toast(`Lỗi kết nối: ${e.message}`);
      }
    };

    inputs[key] = { modeSel, epIn, modIn, keyIn };
    box.append(h, modeSel, epIn, modIn, keyIn, testBtn);
    body.append(box);
  }

  const saveAll = () => {
    const next = {};
    for (const [key, refs] of Object.entries(inputs)) {
      next[key] = {
        mode: refs.modeSel.value,
        endpoint: refs.epIn.value.trim(),
        model: refs.modIn.value.trim(),
        apiKey: refs.keyIn.value.trim(),
      };
    }
    aiProviderManager.saveConfig(next);
  };

  const footer = document.createElement("div");
  footer.className = "ai-list-row";
  const saveBtn = document.createElement("button");
  saveBtn.className = "btn btn-primary btn-small";
  saveBtn.textContent = "Lưu cấu hình AI";
  saveBtn.onclick = () => {
    saveAll();
    modal.hidden = true;
    aiStudioPanel?.render();
    toast("Đã lưu cấu hình AI Providers");
  };
  const clearBtn = document.createElement("button");
  clearBtn.className = "btn btn-outline btn-small";
  clearBtn.textContent = "Xóa toàn bộ API Key";
  clearBtn.onclick = () => {
    aiProviderManager.clearApiKeys();
    openAiSettingsModal();
    toast("Đã xóa toàn bộ API Key");
  };
  footer.append(saveBtn, clearBtn);
  body.append(footer);
}

async function loadCoreEngine() {
  try {
    const wasmMod = await import("./pkg/bk_edit_core.js");
    await wasmMod.default();
    return { core: new wasmMod.EditorCore(), mode: "wasm" };
  } catch (err) {
    console.warn("WASM pkg/bk_edit_core.js unavailable, using JsEditorCore fallback:", err);
    return { core: new JsEditorCore(), mode: "js-fallback" };
  }
}

async function boot() {
  uiEffectsConfig = new UIEffectsConfigStore();
  animationManager = new AnimationManager({ configStore: uiEffectsConfig });
  uiTransitions = new UITransitionEngine({ configStore: uiEffectsConfig, animationManager });
  interactionEffects = new InteractionEffects({ configStore: uiEffectsConfig });
  interactionEffects.init();

  themeManager = new ThemeManager({
    onChange: (theme) => {
      updateThemeButtonUI(theme);
      timelineEngine?.render();
    },
  });
  updateThemeButtonUI(themeManager.init());

  // Bind theme and panel navigation immediately so UI is interactive even during/after core load
  $("themeToggleBtn").onclick = () => {
    const next = themeManager.toggleTheme();
    toast(next === "dark" ? "Đã chuyển sang nền Tối (Dark)" : "Đã chuyển sang nền Sáng (Light)");
  };
  $("mobileSidebarBtn").onclick = () => $("sidebarPane").classList.toggle("mobile-open");
  $("mobileInspectorBtn").onclick = () => $("inspectorPane").classList.toggle("mobile-open");
  $("closeInspectorMobile").onclick = () => $("inspectorPane").classList.remove("mobile-open");
  document.querySelectorAll(".side-tab").forEach((button) => {
    button.onclick = () => switchPanel(button);
  });

  const { core, mode } = await loadCoreEngine();
  core.reset_project(crypto.randomUUID(), "Dự án chưa đặt tên", new Date().toISOString());

  const storage = new ProjectStorage();
  state = new StateManager(core);
  assetManager = new AssetManager();
  waveformEngine = new WaveformEngine({ storage });
  thumbnailEngine = new ThumbnailEngine({ storage });
  audioStudio = new AudioStudio({ assetManager });
  contextMenu = new ContextMenu();

  projectManager = new ProjectManager({
    stateManager: state,
    assetManager,
    storage,
    onStatusChange: updateSaveStatus,
  });

  previewEngine = new PreviewEngine({
    videoEl: $("previewVideo"),
    imageEl: $("previewImage"),
    canvasEl: $("previewCanvas"),
    placeholderEl: $("previewPlaceholder"),
    assetManager,
    onAutoplayBlocked: () => {
      stopPlayback();
      toast("Trình duyệt chặn tự động phát. Hãy nhấn phát lại.");
    },
    onTextBoxesUpdated: renderTextInteractionBoxes,
  });

  inspectorPanel = new InspectorPanel({
    rootEl: $("inspectorContent"),
    stateManager: state,
    previewEngine,
    onToast: toast,
  });

  aiJobManager = new AIJobManager();
  aiProviderManager = new AIProviderManager();
  aiStudioPanel = new AIStudioPanel({
    rootEl: $("aiStudioContainer"),
    stateManager: state,
    assetManager,
    waveformEngine,
    previewCanvasEl: $("previewCanvas"),
    jobManager: aiJobManager,
    providerManager: aiProviderManager,
    onOpenSettings: openAiSettingsModal,
    onToast: toast,
  });

  $("uiEffectsBtn").onclick = openUiEffectsModal;
  $("closeUiEffectsModal").onclick = () => ($("uiEffectsModal").hidden = true);
  $("aiSettingsBtn").onclick = openAiSettingsModal;
  $("closeAiSettingsModal").onclick = () => ($("aiSettingsModal").hidden = true);

  visibilityManager = new VisibilityManager({
    configStore: uiEffectsConfig,
    animationManager,
    getUiState: () => ({
      activePanel,
      assetScrollTop: document.querySelector(".asset-panel")?.scrollTop || 0,
      timelineScrollLeft: $("timelineScroll")?.scrollLeft || 0,
    }),
    restoreUiState: (snap) => {
      const ap = document.querySelector(".asset-panel");
      if (ap && typeof snap.assetScrollTop === "number") ap.scrollTop = snap.assetScrollTop;
      if ($("timelineScroll") && typeof snap.timelineScrollLeft === "number") $("timelineScroll").scrollLeft = snap.timelineScrollLeft;
    },
    getCardElements: () => [...document.querySelectorAll("#assetGrid .asset-card, #aiStudioContainer .ai-card, .effect-card")],
    getReturnContainer: () => (activePanel === "ai" ? $("aiStudioContainer") : $("mediaWorkspaceBody")),
    isBusy: () => Boolean(exportManager?.isExporting || timelineEngine?.dragState),
  });
  visibilityManager.init();

  exportManager = new ExportManager();

  zoomController = new ZoomController({
    scrollEl: $("timelineScroll"),
    initialZoom: 70,
    onZoomChange: (nextZoom) => {
      $("zoomRange").value = String(Math.round(nextZoom));
      timelineEngine?.render();
    },
  });

  timelineEngine = new TimelineEngine({
    stateManager: state,
    assetManager,
    waveformEngine,
    thumbnailEngine,
    zoomController,
    contextMenu,
    scrollEl: $("timelineScroll"),
    rulerCanvasEl: $("rulerCanvas"),
    rulerTrackEl: $("rulerTrack"),
    trackLabelsEl: $("trackLabels"),
    trackLanesEl: $("trackLanes"),
    playheadLineEl: $("playheadLine"),
    snapGuideEl: $("snapGuideLine"),
    trimTooltipEl: $("trimTooltip"),
    currentTimeEl: $("currentTime"),
    totalTimeEl: $("totalTime"),
    onSeek: seek,
    onToast: toast,
  });

  state.subscribe((reason) => {
    if (reason === "playhead") {
      timelineEngine.updatePlayhead(state.playhead, state.duration, playing);
      syncAllPlaybackMedia();
      return;
    }

    if (reason === "selection") {
      timelineEngine.updateSelectionOnly();
      inspectorPanel.render();
      syncAllPlaybackMedia();
      if (window.innerWidth <= 820 && (state.selectedClip || state.selectedTransition)) {
        $("inspectorPane").classList.add("mobile-open");
      }
      return;
    }

    if (reason === "history") {
      assetManager.syncWithCoreAssets(state.assets);
      renderAssets();
    }

    $("trackCountBadge").textContent = String(state.tracks.length);
    timelineEngine.render();
    inspectorPanel.render();
    updateHistoryButtons();
    syncProjectHeaderUI();
    syncAllPlaybackMedia();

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
  $("chooseFiles").onclick = (e) => { e.stopPropagation(); $("fileInput").click(); };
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

  $("assetSearch").addEventListener("input", (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderAssets();
  });

  $("quickCreateBtn").onclick = () => {
    const label = $("quickCreateInput").value.trim() || `${activePanel.toUpperCase()} Clip`;
    const id = state.addClip(`virtual-${activePanel}`, label, activePanel, 4, "");
    if (id) {
      $("quickCreateInput").value = "";
      toast(`Đã thêm clip ${activePanel}`);
    }
  };

  $("relinkFileInput").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !relinkTargetAssetId) return;
    try {
      waveformEngine.clearAsset(relinkTargetAssetId);
      thumbnailEngine.clearAsset(relinkTargetAssetId);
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
      toast(
        res.missingAssetIds.length
          ? `Đã nhập dự án (${res.format}). Thiếu ${res.missingAssetIds.length} media gốc.`
          : "Đã nhập dự án thành công"
      );
    } catch (err) {
      toast(`Lỗi nhập dự án: ${err.message}`);
    }
  });

  $("projectNameInput").addEventListener("change", (event) => state.setProjectName(event.target.value));

  // Transport & Preview (preserving FPS & Project Background!)
  $("playBtn").onclick = togglePlay;
  $("prevBtn").onclick = () => seek(0);
  $("nextBtn").onclick = () => seek(state.duration);
  $("prevFrameBtn").onclick = () => seek(Math.max(0, state.playhead - 1 / (state.settings.fps || 30)));
  $("nextFrameBtn").onclick = () => seek(Math.min(state.duration, state.playhead + 1 / (state.settings.fps || 30)));

  $("aspectSelect").onchange = (e) => {
    const cur = state.settings;
    const [w, h] = e.target.value === "9/16" ? [1080, 1920] : e.target.value === "1/1" ? [1080, 1080] : e.target.value === "4/5" ? [1080, 1350] : [1920, 1080];
    $("previewFrame").style.aspectRatio = e.target.value;
    state.setProjectSettings(w, h, cur.fps || 30, cur.background || "#000000");
  };

  $("projectBgInput").onchange = (e) => {
    const cur = state.settings;
    state.setProjectSettings(cur.width || 1920, cur.height || 1080, cur.fps || 30, e.target.value);
  };

  $("fullscreenBtn").onclick = async () => {
    try { await $("previewFrame").requestFullscreen?.(); }
    catch { toast("Trình duyệt không cho phép bật toàn màn hình."); }
  };
  $("muteBtn").onclick = () => {
    const nextMuted = !audioStudio.muted;
    audioStudio.setMasterMuted(nextMuted);
    $("muteBtn").style.color = nextMuted ? "var(--danger)" : "";
  };
  $("sortBtn").onclick = () => {
    newestFirst = !newestFirst;
    renderAssets();
    $("sortBtn").textContent = newestFirst ? "Mới nhất⌄" : "Cũ nhất⌄";
  };

  // Timeline toolbar
  $("addTrackBtn").onclick = () => {
    const type = $("addTrackSelect").value;
    state.addTrack(type, "");
    toast(`Đã thêm ${type} track`);
  };
  $("splitBtn").onclick = splitSelected;
  $("deleteBtn").onclick = () => deleteSelected({ ripple: false });
  $("rippleDeleteBtn").onclick = () => deleteSelected({ ripple: true });
  $("rippleTrimBtn").onclick = () => {
    timelineEngine.rippleTrimMode = !timelineEngine.rippleTrimMode;
    $("rippleTrimBtn").classList.toggle("active", timelineEngine.rippleTrimMode);
  };
  $("rippleScopeSelect").onchange = (e) => {
    state.rippleScope = e.target.value;
  };
  $("snapBtn").onclick = () => {
    state.snapEnabled = !state.snapEnabled;
    $("snapBtn").classList.toggle("active", state.snapEnabled);
  };
  $("autoScrollBtn").onclick = () => {
    state.autoScrollEnabled = !state.autoScrollEnabled;
    $("autoScrollBtn").classList.toggle("active", state.autoScrollEnabled);
  };
  $("markerBtn").onclick = () => {
    state.addMarker(state.playhead, `M ${formatTimecode(state.playhead)}`, "#57c8dc");
    toast("Đã đặt Marker tại đầu phát");
  };
  $("fitZoomBtn").onclick = () => zoomController.fitToTimeline(state.duration);
  $("zoomRange").oninput = (e) => zoomController.zoomToPlayhead(Number(e.target.value), state.playhead);
  $("zoomIn").onclick = () => zoomController.zoomToPlayhead(zoomController.zoom * 1.2, state.playhead);
  $("zoomOut").onclick = () => zoomController.zoomToPlayhead(zoomController.zoom * 0.82, state.playhead);

  // Topbar actions
  $("undoBtn").onclick = () => { if (state.undo()) toast("Đã hoàn tác"); };
  $("redoBtn").onclick = () => { if (state.redo()) toast("Đã làm lại"); };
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
  $("newProjectBtn").onclick = async () => {
    stopPlayback();
    await projectManager.createNewProject();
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

  window.addEventListener("keydown", (event) => {
    const isTyping = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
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
    } else if (event.key.toLowerCase() === "s" && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      splitSelected();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      if (state.selectedClipId !== null) {
        event.preventDefault();
        deleteSelected({ ripple: event.shiftKey });
      }
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      projectManager?.flushAutoSave();
    }
  });
  window.addEventListener("pagehide", () => {
    projectManager?.flushAutoSave();
  });

  let restored = null;
  try {
    restored = await projectManager.restoreLastProject();
  } catch (err) {
    console.warn("Could not restore last project:", err);
  }
  if (restored?.missingAssetIds?.length) {
    toast(`Đã khôi phục dự án; thiếu ${restored.missingAssetIds.length} media cần liên kết lại.`);
  } else {
    $("trackCountBadge").textContent = String(state.tracks.length);
    syncProjectHeaderUI();
    timelineEngine.render();
    inspectorPanel.render();
    syncAllPlaybackMedia();
    updateHistoryButtons();
  }
  if (mode === "js-fallback") {
    toast("Đang chạy chế độ JS dự phòng (chưa có WASM pkg/).");
  }
}

window.addEventListener("beforeunload", (event) => {
  stopPlayback();
  if (projectManager?.hasUnsavedChanges || projectManager?.isSaving) {
    projectManager.flushAutoSave();
    event.preventDefault();
    event.returnValue = "";
  }
  assetManager?.revokeAll();
  audioStudio?.destroy();
  previewEngine?.pipeline?.destroy();
  visibilityManager?.destroy();
  interactionEffects?.destroy();
  animationManager?.cancelAll();
  contextMenu?.destroy();
});

boot().catch((error) => {
  console.error(error);
  toast("Không khởi tạo được Zú Editer. Hãy build WebAssembly và chạy qua máy chủ local.");
});
