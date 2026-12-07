import { buildSafeProjectContext } from "../ai/ai-context-manager.js";
import { executeApprovedOperations } from "../ai/ai-operation-validator.js";
import { createEffectItem } from "../effects/effects-engine.js";
import {
  mergeSubtitles,
  parseSrt,
  splitSubtitle,
  startBrowserDictation,
  transcribeWithWhisperApi,
} from "../ai/captions/subtitle-editor.js";
import { translateSubtitles } from "../ai/translation/translation-engine.js";
import {
  generateSpeechAudioBlob,
  getAvailableBrowserVoices,
  previewBrowserSpeech,
} from "../ai/voice/text-to-speech.js";
import { detectScenesInVideo } from "../ai/scene/scene-detector.js";
import { removeBackgroundFromCanvasFrame } from "../ai/vision/background-removal.js";
import {
  trackObjectInVideo,
  trackingPointsToKeyframes,
} from "../ai/vision/object-tracking.js";
import { detectSilenceFromWaveform } from "../ai/editing/smart-cut.js";
import { generateAutoEditPlan } from "../ai/editing/auto-edit.js";
import {
  AI_COLOR_STYLES,
  analyzeCanvasColorStats,
  recommendColorAdjustment,
} from "../ai/color/color-assistant.js";
import { AIVideoAssistant } from "../ai/ai-assistant.js";

const AI_TOOLS = [
  { id: "assistant", label: "✦ Trợ lý AI", badge: "Local/API" },
  { id: "captions", label: "CC Phụ đề AI", badge: "Speech/API" },
  { id: "translate", label: "🌐 Dịch phụ đề", badge: "API" },
  { id: "voice", label: "🗣 Giọng đọc", badge: "Local/API" },
  { id: "scene", label: "🎞 Tách cảnh", badge: "Local" },
  { id: "bgRemoval", label: "✂ Tách nền", badge: "Local/API" },
  { id: "tracking", label: "🎯 Theo dõi", badge: "Local" },
  { id: "smartCut", label: "⚡ Smart Cut", badge: "Local" },
  { id: "autoEdit", label: "🪄 Auto Edit", badge: "Local/API" },
  { id: "colorAssistant", label: "🎨 Gợi ý màu", badge: "Local" },
];

export class AIStudioPanel {
  constructor({
    rootEl,
    stateManager,
    assetManager,
    waveformEngine,
    previewCanvasEl,
    jobManager,
    providerManager,
    onOpenSettings = () => {},
    onToast = () => {},
  }) {
    this.root = rootEl;
    this.state = stateManager;
    this.assets = assetManager;
    this.waveforms = waveformEngine;
    this.previewCanvas = previewCanvasEl;
    this.jobs = jobManager;
    this.providers = providerManager;
    this.onOpenSettings = onOpenSettings;
    this.onToast = onToast;

    this.activeTool = "assistant";
    this.assistant = new AIVideoAssistant({ providerManager: this.providers, stateManager: this.state });
    this.subtitles = [];
    this.translatedSubtitles = [];
    this.scenes = [];
    this.silences = [];
    this.trackingPoints = [];
    this.autoEditPlan = null;
    this.bgPreviewUrl = null;
    this.colorRec = null;
    this.stopDictation = null;

    this.jobs.subscribe(() => this.renderJobsBarOnly());
  }

  render() {
    if (!this.root) return;
    const wrap = this.el("div", { className: "ai-studio-panel" });

    const headerRow = this.el("div", { className: "ai-list-row" });
    headerRow.append(
      this.el("strong", { textContent: "AI Studio", style: "flex:1;font-size:12px;" }),
      this.el("button", {
        className: "btn btn-outline btn-small",
        textContent: "⚙ Cấu hình AI",
        onclick: () => this.onOpenSettings(),
      })
    );
    wrap.append(headerRow);

    const nav = this.el("div", { className: "ai-tool-nav" });
    for (const tool of AI_TOOLS) {
      nav.append(
        this.el("button", {
          className: `ai-tool-pill${this.activeTool === tool.id ? " active" : ""}`,
          textContent: tool.label,
          onclick: () => {
            this.activeTool = tool.id;
            this.render();
          },
        })
      );
    }
    wrap.append(nav);

    this.jobsBarContainer = this.el("div");
    wrap.append(this.jobsBarContainer);
    this.renderJobsBarOnly();

    const body = this.el("div");
    if (this.activeTool === "assistant") this.renderAssistant(body);
    else if (this.activeTool === "captions") this.renderCaptions(body);
    else if (this.activeTool === "translate") this.renderTranslate(body);
    else if (this.activeTool === "voice") this.renderVoice(body);
    else if (this.activeTool === "scene") this.renderScene(body);
    else if (this.activeTool === "bgRemoval") this.renderBgRemoval(body);
    else if (this.activeTool === "tracking") this.renderTracking(body);
    else if (this.activeTool === "smartCut") this.renderSmartCut(body);
    else if (this.activeTool === "autoEdit") this.renderAutoEdit(body);
    else if (this.activeTool === "colorAssistant") this.renderColorAssistant(body);

    wrap.append(body);
    this.root.replaceChildren(wrap);
  }

  renderJobsBarOnly() {
    if (!this.jobsBarContainer) return;
    const active = this.jobs.list().find((j) => ["queued", "preparing", "processing"].includes(j.status));
    if (!active) {
      this.jobsBarContainer.replaceChildren();
      return;
    }
    const bar = this.el("div", { className: "ai-job-bar" });
    const row = this.el("div", { className: "ai-list-row" });
    row.append(
      this.el("span", { textContent: active.message || active.label, style: "flex:1;" }),
      this.el("button", {
        className: "btn btn-outline btn-small",
        textContent: "Hủy",
        onclick: () => this.jobs.cancelJob(active.id),
      })
    );
    const track = this.el("div", { className: "ai-progress-track" });
    const fill = this.el("div", {
      className: `ai-progress-fill${active.progress === null ? " indeterminate" : ""}`,
    });
    if (typeof active.progress === "number") {
      fill.style.width = `${Math.round(active.progress * 100)}%`;
    }
    track.append(fill);
    bar.append(row, track);
    this.jobsBarContainer.replaceChildren(bar);
  }

  renderAssistant(body) {
    const card = this.el("div", { className: "ai-card" });
    const modeLabel = this.providers.hasExternalLlm() ? "LLM API" : "Local Rules";
    card.append(this.cardTitle("AI Video Assistant", modeLabel));

    const log = this.el("div", { className: "ai-chat-log" });
    for (const msg of this.assistant.messages) {
      const mEl = this.el("div", { className: `ai-msg ${msg.role}`, textContent: msg.text });
      if (msg.operations?.length) {
        const applyBtn = this.el("button", {
          className: "btn btn-primary btn-small",
          style: "margin-top:6px;",
          textContent: `Áp dụng ${msg.operations.length} thao tác`,
          onclick: () => this.applyOps(msg.operations),
        });
        mEl.append(document.createElement("br"), applyBtn);
      }
      log.append(mEl);
    }

    const input = this.el("textarea", {
      className: "inspector-textarea",
      rows: 2,
      placeholder: "Hỏi AI hoặc yêu cầu (vd: Đổi 9:16 và chỉnh màu cinematic)...",
    });
    const sendBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Gửi yêu cầu",
      onclick: async () => {
        try {
          await this.jobs.runJob({
            type: "assistant",
            label: "AI Assistant",
            executor: async ({ signal, updateProgress }) => {
              updateProgress(null, "AI đang phân tích...");
              await this.assistant.ask(input.value, { signal });
            },
          });
          this.render();
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });
    card.append(log, input, sendBtn);
    body.append(card);
  }

  renderCaptions(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Auto Captions", "Speech/Whisper/SRT"));

    const langSel = this.el("select", { className: "tool-select" });
    for (const [val, lbl] of [["vi", "Tiếng Việt (vi)"], ["en", "English (en)"], ["zh", "中文 (zh)"], ["ja", "日本語 (ja)"], ["ko", "한국어 (ko)"]]) {
      langSel.append(this.el("option", { value: val, textContent: lbl }));
    }

    const whisperBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Nhận dạng Clip (Whisper API)",
      onclick: async () => {
        const clip = this.state.selectedClip;
        const asset = clip ? this.assets.get(clip.asset_id) : null;
        if (!asset?.blob) return this.onToast("Chọn 1 clip video/audio có media gốc.");
        try {
          const subs = await this.jobs.runJob({
            type: "captions",
            label: "Whisper STT",
            executor: ({ signal, updateProgress }) => {
              updateProgress(null, "Đang gửi audio tới Whisper API...");
              return transcribeWithWhisperApi({
                blob: asset.blob,
                filename: asset.name,
                language: langSel.value,
                providerManager: this.providers,
                signal,
              });
            },
          });
          this.subtitles = subs.map((s) => ({ ...s, start: s.start + clip.start, end: s.end + clip.start }));
          this.render();
          this.onToast(`Đã tạo ${this.subtitles.length} câu phụ đề`);
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });

    const dictBtn = this.el("button", {
      className: "btn btn-outline btn-small",
      textContent: this.stopDictation ? "⏹ Dừng đọc mic" : "🎙 Đọc Mic trực tiếp",
      onclick: () => {
        if (this.stopDictation) {
          this.stopDictation();
          this.stopDictation = null;
          this.render();
          return;
        }
        try {
          const langMap = { vi: "vi-VN", en: "en-US", zh: "zh-CN", ja: "ja-JP", ko: "ko-KR" };
          this.stopDictation = startBrowserDictation({
            language: langMap[langSel.value] || "vi-VN",
            startTime: this.state.playhead,
            onSegment: (seg) => {
              this.subtitles.push(seg);
              this.render();
            },
            onError: (e) => this.onToast(e.message),
            onEnd: () => {
              this.stopDictation = null;
              this.render();
            },
          });
          this.render();
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });

    const srtInput = this.el("input", {
      type: "file",
      accept: ".srt,.txt",
      hidden: true,
      onchange: async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        this.subtitles = parseSrt(await f.text());
        this.render();
        this.onToast(`Đã nhập ${this.subtitles.length} phụ đề từ SRT`);
      },
    });

    const rowBtns = this.el("div", { className: "ai-list-row" });
    rowBtns.append(
      dictBtn,
      this.el("button", { className: "btn btn-outline btn-small", textContent: "Nhập .SRT", onclick: () => srtInput.click() })
    );

    card.append(langSel, whisperBtn, rowBtns, srtInput);

    if (this.subtitles.length) {
      const list = this.el("div", { className: "ai-list" });
      this.subtitles.forEach((sub, idx) => {
        const item = this.el("div", { className: "ai-list-item" });
        const top = this.el("div", { className: "ai-list-row" });
        top.append(
          this.el("button", {
            className: "track-btn",
            textContent: `${sub.start.toFixed(1)}s-${sub.end.toFixed(1)}s`,
            onclick: () => this.state.setPlayhead(sub.start),
          }),
          this.el("button", {
            className: "track-btn",
            title: "Tách câu",
            textContent: "✂",
            onclick: () => { this.subtitles = splitSubtitle(this.subtitles, idx); this.render(); },
          }),
          this.el("button", {
            className: "track-btn",
            title: "Gộp với câu sau",
            textContent: "⊕",
            onclick: () => { this.subtitles = mergeSubtitles(this.subtitles, idx); this.render(); },
          }),
          this.el("button", {
            className: "track-btn",
            textContent: "✕",
            onclick: () => { this.subtitles.splice(idx, 1); this.render(); },
          })
        );
        const txt = this.el("input", {
          type: "text",
          className: "search-box",
          value: sub.text,
          onchange: (e) => { sub.text = e.target.value; },
        });
        item.append(top, txt);
        list.append(item);
      });

      const applyBtn = this.el("button", {
        className: "btn btn-primary btn-small",
        textContent: `Áp dụng ${this.subtitles.length} phụ đề vào Timeline`,
        onclick: () => {
          const trackId = this.state.addTrack("subtitle", "AI Phụ đề");
          const ops = this.subtitles.map((s, i) => ({
            id: `sub-op-${i}`,
            type: "addSubtitleClip",
            params: { content: s.text, start: s.start, duration: Math.max(0.2, s.end - s.start), trackId },
          }));
          this.applyOps(ops);
        },
      });
      card.append(list, applyBtn);
    }

    body.append(card);
  }

  renderTranslate(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Translation", "API"));
    const srcSel = this.el("select", { className: "tool-select" });
    const dstSel = this.el("select", { className: "tool-select" });
    for (const [v, l] of [["vi", "Tiếng Việt"], ["en", "English"], ["zh", "中文"], ["ja", "日本語"], ["ko", "한국어"]]) {
      srcSel.append(this.el("option", { value: v, textContent: `Nguồn: ${l}` }));
      dstSel.append(this.el("option", { value: v, textContent: `Đích: ${l}` }));
    }
    dstSel.value = "en";

    const runBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Dịch phụ đề hiện có",
      onclick: async () => {
        const sourceSubs = this.subtitles.length
          ? this.subtitles
          : this.state.clips
              .filter((c) => c.media_type === "subtitle" || c.media_type === "text")
              .map((c) => ({
                id: String(c.id),
                start: c.start,
                end: c.start + c.duration,
                text: c.textStyle?.content || c.text_style?.content || c.name,
              }));
        try {
          this.translatedSubtitles = await this.jobs.runJob({
            type: "translate",
            label: "Dịch phụ đề",
            executor: ({ signal, updateProgress }) =>
              translateSubtitles({
                subtitles: sourceSubs,
                sourceLang: srcSel.value,
                targetLang: dstSel.value,
                providerManager: this.providers,
                signal,
                onProgress: updateProgress,
              }),
          });
          this.render();
          this.onToast(`Đã dịch ${this.translatedSubtitles.length} phụ đề`);
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });
    card.append(srcSel, dstSel, runBtn);

    if (this.translatedSubtitles.length) {
      const list = this.el("div", { className: "ai-list" });
      for (const s of this.translatedSubtitles) {
        list.append(
          this.el("div", {
            className: "ai-list-item",
            textContent: `[${s.start.toFixed(1)}s] ${s.originalText} → ${s.text}`,
          })
        );
      }
      card.append(
        list,
        this.el("button", {
          className: "btn btn-primary btn-small",
          textContent: `Tạo Track Phụ đề (${dstSel.value.toUpperCase()})`,
          onclick: () => {
            const trackId = this.state.addTrack("subtitle", `Phụ đề (${dstSel.value.toUpperCase()})`);
            const ops = this.translatedSubtitles.map((s, i) => ({
              id: `tr-op-${i}`,
              type: "addSubtitleClip",
              params: { content: s.text, start: s.start, duration: Math.max(0.2, s.end - s.start), trackId },
            }));
            this.applyOps(ops);
          },
        })
      );
    }
    body.append(card);
  }

  renderVoice(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Voice & TTS", "Browser/API"));

    const textArea = this.el("textarea", {
      className: "inspector-textarea",
      rows: 3,
      placeholder: "Nhập lời bình cần đọc...",
    });
    const voices = getAvailableBrowserVoices();
    const voiceSel = this.el("select", { className: "tool-select" });
    if (voices.length) {
      for (const v of voices) {
        voiceSel.append(this.el("option", { value: v.voiceURI, textContent: `${v.name} (${v.lang})` }));
      }
    } else {
      voiceSel.append(this.el("option", { value: "", textContent: "Giọng mặc định trình duyệt" }));
    }

    const rateInput = this.el("input", { type: "range", min: "0.6", max: "1.8", step: "0.1", value: "1" });
    const row = this.el("div", { className: "ai-list-row" });
    row.append(
      this.el("button", {
        className: "btn btn-outline btn-small",
        textContent: "🔊 Nghe thử",
        onclick: () => {
          try {
            previewBrowserSpeech({ text: textArea.value, voiceURI: voiceSel.value, rate: Number(rateInput.value) });
          } catch (err) {
            this.onToast(err.message);
          }
        },
      }),
      this.el("button", {
        className: "btn btn-primary btn-small",
        textContent: "Tạo Audio (TTS API)",
        onclick: async () => {
          try {
            const file = await this.jobs.runJob({
              type: "tts",
              label: "AI Voiceover",
              executor: ({ signal, updateProgress }) => {
                updateProgress(null, "Đang tạo giọng đọc từ TTS API...");
                return generateSpeechAudioBlob({
                  text: textArea.value,
                  speed: Number(rateInput.value),
                  providerManager: this.providers,
                  signal,
                });
              },
            });
            const asset = await this.assets.importFile(file);
            this.state.registerAsset(this.assets.toCoreAssetRecord(asset));
            this.state.addClip(asset.id, asset.name, "audio", asset.metadata?.duration || 5, "");
            this.onToast("Đã tạo Voiceover và thêm vào Timeline");
          } catch (err) {
            this.onToast(err.message);
          }
        },
      })
    );
    card.append(textArea, voiceSel, rateInput, row);
    body.append(card);
  }

  renderScene(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Scene Detection", "Local Canvas"));

    const scanBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Phân tích cảnh Video đang chọn",
      onclick: async () => {
        const clip = this.state.selectedClip;
        const asset = clip ? this.assets.get(clip.asset_id) : null;
        if (!clip || !asset?.url || asset.type !== "video") {
          return this.onToast("Hãy chọn 1 clip video trên timeline.");
        }
        try {
          this.scenes = await this.jobs.runJob({
            type: "scene",
            label: "Phân tích cảnh",
            executor: ({ signal, updateProgress }) =>
              detectScenesInVideo({ url: asset.url, duration: clip.duration, signal, onProgress: updateProgress }),
          });
          this.render();
          this.onToast(`Phát hiện ${this.scenes.length} phân cảnh`);
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });
    card.append(scanBtn);

    if (this.scenes.length) {
      const list = this.el("div", { className: "ai-list" });
      for (const sc of this.scenes) {
        const item = this.el("div", { className: "ai-list-item" });
        const row = this.el("div", { className: "ai-list-row" });
        const img = this.el("img", { className: "ai-scene-thumb", src: sc.thumbnail, alt: "" });
        row.append(
          img,
          this.el("div", { style: "flex:1;", textContent: `${sc.start.toFixed(1)}s → ${sc.end.toFixed(1)}s (${sc.kind})` }),
          this.el("button", {
            className: "track-btn",
            textContent: "▶",
            onclick: () => this.state.setPlayhead((this.state.selectedClip?.start || 0) + sc.start),
          })
        );
        item.append(row);
        list.append(item);
      }

      const actRow = this.el("div", { className: "ai-list-row" });
      actRow.append(
        this.el("button", {
          className: "btn btn-outline btn-small",
          textContent: "Đặt Markers",
          onclick: () => {
            const base = this.state.selectedClip?.start || 0;
            this.state.beginTransaction();
            for (const sc of this.scenes.slice(1)) {
              this.state.addMarker(base + sc.start, `Cảnh ${sc.id}`, "#087FCE");
            }
            this.state.commitTransaction();
            this.onToast("Đã tạo markers cho các cảnh");
          },
        }),
        this.el("button", {
          className: "btn btn-primary btn-small",
          textContent: "Split theo cảnh",
          onclick: () => {
            const clip = this.state.selectedClip;
            if (!clip) return;
            const times = this.scenes.slice(1).map((sc) => clip.start + sc.start);
            this.applyOps([{ id: "sc-split", type: "splitClipAtTimes", params: { clipId: clip.id, times } }]);
          },
        })
      );
      card.append(list, actRow);
    }
    body.append(card);
  }

  renderBgRemoval(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Background Removal", "Chroma / API"));
    card.append(
      this.el("div", {
        className: "inspector-hint",
        textContent: "Chế độ Local xử lý tách phông màu (Chroma Key) theo từng khung hình; cấu hình Vision API trong Settings nếu dùng mô hình AI tách nền ngoài.",
      })
    );

    const keyColor = this.el("input", { type: "color", value: "#00b140" });
    const thresh = this.el("input", { type: "range", min: "0.05", max: "0.6", step: "0.02", value: "0.28" });
    const runBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Tách nền khung hình hiện tại",
      onclick: async () => {
        if (!this.previewCanvas) return this.onToast("Chưa có khung hình preview.");
        try {
          const res = await this.jobs.runJob({
            type: "bgRemoval",
            label: "Tách nền",
            executor: ({ signal, updateProgress }) => {
              updateProgress(null, "Đang tách nền khung hình...");
              return removeBackgroundFromCanvasFrame({
                sourceCanvas: this.previewCanvas,
                options: { targetHex: keyColor.value, threshold: Number(thresh.value), transparent: true },
                providerManager: this.providers,
                signal,
              });
            },
          });
          if (this.bgPreviewUrl) URL.revokeObjectURL(this.bgPreviewUrl);
          this.bgPreviewUrl = URL.createObjectURL(res.blob);
          this.lastBgBlob = res.blob;
          this.render();
          this.onToast(`Tách nền hoàn tất (${res.mode})`);
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });
    card.append(
      this.el("div", { className: "property-row" }, this.el("label", { textContent: "Màu nền tách" }), keyColor),
      this.el("div", { className: "property-row" }, this.el("label", { textContent: "Ngưỡng" }), thresh),
      runBtn
    );

    if (this.bgPreviewUrl) {
      card.append(
        this.el("img", { className: "ai-preview-img", src: this.bgPreviewUrl, alt: "Kết quả tách nền" }),
        this.el("button", {
          className: "btn btn-outline btn-small",
          textContent: "Lưu ảnh tách nền vào Thư viện",
          onclick: async () => {
            if (!this.lastBgBlob) return;
            const file = new File([this.lastBgBlob], `cutout-${Date.now()}.png`, { type: "image/png" });
            const asset = await this.assets.importFile(file);
            this.state.registerAsset(this.assets.toCoreAssetRecord(asset));
            this.onToast("Đã lưu ảnh PNG tách nền vào Thư viện");
          },
        })
      );
    }
    body.append(card);
  }

  renderTracking(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Object Tracking", "Local Canvas"));

    const runBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Theo dõi vùng trung tâm Video",
      onclick: async () => {
        const clip = this.state.selectedClip;
        const asset = clip ? this.assets.get(clip.asset_id) : null;
        if (!clip || !asset?.url || asset.type !== "video") {
          return this.onToast("Chọn 1 clip video để theo dõi chuyển động.");
        }
        try {
          this.trackingPoints = await this.jobs.runJob({
            type: "tracking",
            label: "Object Tracking",
            executor: ({ signal, updateProgress }) =>
              trackObjectInVideo({
                url: asset.url,
                startTime: clip.source_start || 0,
                duration: Math.min(8, clip.duration),
                signal,
                onProgress: updateProgress,
              }),
          });
          this.render();
          this.onToast(`Đã theo dõi ${this.trackingPoints.length} điểm`);
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });
    card.append(runBtn);

    if (this.trackingPoints.length) {
      const trackedCount = this.trackingPoints.filter((p) => p.status === "tracked").length;
      card.append(
        this.el("div", {
          className: "inspector-hint",
          textContent: `Trạng thái: ${trackedCount}/${this.trackingPoints.length} điểm khớp.`,
        }),
        this.el("button", {
          className: "btn btn-outline btn-small",
          textContent: "Gắn Keyframe theo dõi vào Text Clip đầu tiên",
          onclick: () => {
            const textClip = this.state.clips.find((c) => c.media_type === "text" || c.media_type === "subtitle");
            if (!textClip) return this.onToast("Hãy tạo 1 Text/Subtitle clip trước.");
            const kfs = trackingPointsToKeyframes(this.trackingPoints, this.state.settings.width, this.state.settings.height);
            this.state.patchClip(textClip.id, { keyframes: kfs });
            this.onToast("Đã gắn chuyển động tracking vào Text clip");
          },
        })
      );
    }
    body.append(card);
  }

  renderSmartCut(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Smart Cut", "Local Audio"));

    const threshInput = this.el("input", { type: "range", min: "0.01", max: "0.2", step: "0.01", value: "0.04" });
    const minDurInput = this.el("input", { type: "range", min: "0.3", max: "2.5", step: "0.1", value: "0.6" });

    const analyzeBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Phân tích khoảng lặng (Suggest)",
      onclick: async () => {
        const clip = this.state.selectedClip;
        const asset = clip ? this.assets.get(clip.asset_id) : null;
        if (!clip || !asset) return this.onToast("Hãy chọn 1 clip audio/video có âm thanh.");
        try {
          this.silences = await this.jobs.runJob({
            type: "smartCut",
            label: "Smart Cut",
            executor: async ({ updateProgress }) => {
              updateProgress(null, "Đang giải mã waveform...");
              const wave = await this.waveforms.getWaveform(asset);
              if (!wave) throw new Error("Không phân tích được âm thanh của clip này.");
              return detectSilenceFromWaveform(wave, {
                clipStart: clip.start,
                sourceStart: clip.source_start || 0,
                clipDuration: clip.duration,
                amplitudeThreshold: Number(threshInput.value),
                minSilenceDuration: Number(minDurInput.value),
              });
            },
          });
          this.render();
          this.onToast(`Đề xuất ${this.silences.length} đoạn khoảng lặng`);
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });

    card.append(
      this.el("div", { className: "property-row" }, this.el("label", { textContent: "Ngưỡng lặng" }), threshInput),
      this.el("div", { className: "property-row" }, this.el("label", { textContent: "Dài tối thiểu" }), minDurInput),
      analyzeBtn
    );

    if (this.silences.length) {
      const list = this.el("div", { className: "ai-list" });
      for (const s of this.silences) {
        const row = this.el("div", { className: "ai-list-item" });
        const top = this.el("div", { className: "ai-list-row" });
        const cb = this.el("input", { type: "checkbox", checked: s.selected, onchange: (e) => { s.selected = e.target.checked; } });
        top.append(
          cb,
          this.el("span", { style: "flex:1;", textContent: `${s.start.toFixed(2)}s → ${s.end.toFixed(2)}s (${s.duration}s)` }),
          this.el("button", { className: "track-btn", textContent: "▶", onclick: () => this.state.setPlayhead(s.start) })
        );
        row.append(top);
        list.append(row);
      }
      card.append(
        list,
        this.el("button", {
          className: "btn btn-primary btn-small",
          textContent: "Áp dụng Smart Cut (Ripple)",
          onclick: () => {
            const clip = this.state.selectedClip;
            const chosen = this.silences.filter((s) => s.selected);
            if (!clip || !chosen.length) return;
            this.applyOps([{ id: "smart-cut", type: "cutSilenceRanges", params: { clipId: clip.id, ranges: chosen } }]);
          },
        })
      );
    }
    body.append(card);
  }

  renderAutoEdit(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Auto Editing", this.providers.hasExternalLlm() ? "LLM API" : "Local"));

    const promptInput = this.el("textarea", {
      className: "inspector-textarea",
      rows: 3,
      placeholder: "Ví dụ: Đổi sang video dọc 9:16, chỉnh màu cinematic và thêm tiêu đề mở đầu...",
    });

    const planBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Tạo kế hoạch chỉnh sửa",
      onclick: async () => {
        try {
          const ctx = buildSafeProjectContext(this.state);
          this.autoEditPlan = await this.jobs.runJob({
            type: "autoEdit",
            label: "Lập kế hoạch Auto Edit",
            executor: ({ signal, updateProgress }) => {
              updateProgress(null, "Đang phân tích yêu cầu...");
              return generateAutoEditPlan({
                prompt: promptInput.value,
                projectContext: ctx,
                providerManager: this.providers,
                signal,
              });
            },
          });
          this.render();
        } catch (err) {
          this.onToast(err.message);
        }
      },
    });
    card.append(promptInput, planBtn);

    if (this.autoEditPlan) {
      card.append(this.el("div", { className: "inspector-hint", textContent: this.autoEditPlan.summary }));
      const list = this.el("div", { className: "ai-list" });
      for (const op of this.autoEditPlan.operations) {
        const item = this.el("div", { className: "ai-list-item" });
        const row = this.el("div", { className: "ai-list-row" });
        row.append(
          this.el("input", { type: "checkbox", checked: op.selected !== false, onchange: (e) => { op.selected = e.target.checked; } }),
          this.el("span", { textContent: op.label || op.type })
        );
        item.append(row);
        list.append(item);
      }
      const btnRow = this.el("div", { className: "ai-list-row" });
      btnRow.append(
        this.el("button", {
          className: "btn btn-primary btn-small",
          textContent: "Áp dụng đã chọn",
          onclick: () => {
            const ops = this.autoEditPlan.operations.filter((o) => o.selected !== false);
            this.applyOps(ops);
          },
        }),
        this.el("button", {
          className: "btn btn-outline btn-small",
          textContent: "Từ chối",
          onclick: () => { this.autoEditPlan = null; this.render(); },
        })
      );
      card.append(list, btnRow);
    }
    body.append(card);
  }

  renderColorAssistant(body) {
    const card = this.el("div", { className: "ai-card" });
    card.append(this.cardTitle("AI Color Assistant", "Local Pixel"));

    const styleSel = this.el("select", { className: "tool-select" });
    for (const [k, def] of Object.entries(AI_COLOR_STYLES)) {
      styleSel.append(this.el("option", { value: k, textContent: def.label }));
    }

    const analyzeBtn = this.el("button", {
      className: "btn btn-primary btn-small",
      textContent: "Phân tích khung hình & Đề xuất",
      onclick: () => {
        const clip = this.state.selectedClip;
        if (!clip || !this.previewCanvas) return this.onToast("Chọn clip video/ảnh đang hiển thị trên Preview.");
        const ctx = this.previewCanvas.getContext("2d", { willReadFrequently: true });
        const data = ctx.getImageData(0, 0, Math.min(320, this.previewCanvas.width), Math.min(180, this.previewCanvas.height));
        const stats = analyzeCanvasColorStats(data);
        const rec = recommendColorAdjustment(stats, styleSel.value);
        this.colorRec = { stats, rec, clipId: clip.id };
        this.render();
      },
    });
    card.append(styleSel, analyzeBtn);

    if (this.colorRec) {
      const { stats, rec, clipId } = this.colorRec;
      card.append(
        this.el("div", {
          className: "inspector-hint",
          textContent: `Độ sáng TB: ${stats.avgLuminance}, Tương phản: ${stats.contrastSpread}, Preset: ${rec.filterPreset}`,
        }),
        this.el("button", {
          className: "btn btn-primary btn-small",
          textContent: "Áp dụng thông số màu vào Clip",
          onclick: () => this.applyOps([{ id: "ai-col", type: "applyColorAdjustment", params: { clipId, adjustment: rec } }]),
        })
      );
    }
    body.append(card);
  }

  applyOps(operations) {
    try {
      const res = executeApprovedOperations(this.state, operations, { createEffectFn: createEffectItem });
      this.onToast(`Đã áp dụng ${res.applied} thao tác (hỗ trợ Ctrl+Z để hoàn tác)`);
    } catch (err) {
      this.onToast(err.message);
    }
  }

  cardTitle(title, badge) {
    const row = this.el("div", { className: "ai-card-title" });
    row.append(
      this.el("span", { textContent: title }),
      this.el("span", { className: `ai-badge${badge.includes("API") ? " net" : ""}`, textContent: badge })
    );
    return row;
  }

  el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "style" && typeof v === "string") node.setAttribute("style", v);
      else node[k] = v;
    }
    for (const c of children) node.append(c);
    return node;
  }
}
