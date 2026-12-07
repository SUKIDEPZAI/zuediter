import {
  DEFAULT_COLOR_ADJUSTMENT,
  FILTER_PRESETS,
} from "../color/color-engine.js";
import {
  EFFECT_CATALOG,
  createEffectItem,
} from "../effects/effects-engine.js";
import {
  EASING_OPTIONS,
  KEYFRAME_PROPERTIES,
  findAdjacentKeyframe,
  removeKeyframeById,
  upsertKeyframe,
} from "../animation/keyframe-engine.js";
import { DEFAULT_TEXT_STYLE, FONT_FAMILIES } from "../text/text-engine.js";
import { TRANSITION_CATALOG } from "../transitions/transition-engine.js";

export class InspectorPanel {
  constructor({ rootEl, stateManager, previewEngine, onToast = () => {} }) {
    this.root = rootEl;
    this.state = stateManager;
    this.preview = previewEngine;
    this.onToast = onToast;
    this.activeTab = null;
  }

  render() {
    if (!this.root || !this.state) return;
    const transition = this.state.selectedTransition;
    if (transition) {
      this.renderTransitionInspector(transition);
      return;
    }

    const clip = this.state.selectedClip;
    if (!clip) {
      this.root.replaceChildren(
        this.el("div", { className: "inspector-empty", textContent: "Chọn một clip hoặc chuyển cảnh trên timeline để chỉnh sửa thuộc tính." })
      );
      return;
    }

    const tabs = this.getTabsForClip(clip);
    if (!tabs.some((t) => t.id === this.activeTab)) {
      this.activeTab = tabs[0].id;
    }

    const tabBar = this.el("div", { className: "inspector-tabs" });
    for (const t of tabs) {
      const btn = this.el("button", {
        className: `inspector-tab${this.activeTab === t.id ? " active" : ""}`,
        textContent: t.label,
        onclick: () => {
          this.activeTab = t.id;
          this.render();
        },
      });
      tabBar.append(btn);
    }

    const body = this.el("div", { className: "inspector-tab-body" });
    if (this.activeTab === "basic") this.renderBasicTab(body, clip);
    else if (this.activeTab === "transform") this.renderTransformTab(body, clip);
    else if (this.activeTab === "animation") this.renderAnimationTab(body, clip);
    else if (this.activeTab === "color") this.renderColorTab(body, clip);
    else if (this.activeTab === "filters") this.renderFiltersTab(body, clip);
    else if (this.activeTab === "effects") this.renderEffectsTab(body, clip);
    else if (this.activeTab === "audio") this.renderAudioTab(body, clip);
    else if (this.activeTab === "fade") this.renderFadeTab(body, clip);
    else if (this.activeTab === "eq") this.renderEqTab(body, clip);
    else if (this.activeTab === "textContent") this.renderTextContentTab(body, clip);
    else if (this.activeTab === "textTypo") this.renderTextTypoTab(body, clip);
    else if (this.activeTab === "textStyle") this.renderTextStyleTab(body, clip);

    this.root.replaceChildren(tabBar, body);
  }

  getTabsForClip(clip) {
    if (clip.media_type === "audio") {
      return [
        { id: "audio", label: "Âm lượng" },
        { id: "fade", label: "Fade" },
        { id: "eq", label: "Pan & EQ" },
        { id: "animation", label: "Animation" },
        { id: "basic", label: "Cơ bản" },
      ];
    }
    if (clip.media_type === "text" || clip.media_type === "subtitle") {
      return [
        { id: "textContent", label: "Nội dung" },
        { id: "textTypo", label: "Chữ" },
        { id: "textStyle", label: "Kiểu" },
        { id: "transform", label: "Transform" },
        { id: "animation", label: "Animation" },
        { id: "basic", label: "Cơ bản" },
      ];
    }
    return [
      { id: "basic", label: "Cơ bản" },
      { id: "transform", label: "Transform" },
      { id: "animation", label: "Animation" },
      { id: "color", label: "Chỉnh màu" },
      { id: "filters", label: "Bộ lọc" },
      { id: "effects", label: "Hiệu ứng" },
    ];
  }

  renderBasicTab(body, clip) {
    const locked = Boolean(clip.locked);
    body.append(
      this.rowInput("Tên clip", "text", clip.name, (v) => this.state.renameClip(clip.id, v)),
      this.rowInput("Vị trí (s)", "number", clip.start.toFixed(2), (v) => this.state.moveClip(clip.id, Number(v)), { min: 0, step: 0.1, disabled: locked }),
      this.rowInput("Điểm vào (s)", "number", clip.source_start.toFixed(2), (v) => {
        const delta = Number(v) - clip.source_start;
        this.state.trimLeft(clip.id, clip.start + delta);
      }, { min: 0, step: 0.1, disabled: locked }),
      this.rowInput("Thời lượng (s)", "number", clip.duration.toFixed(2), (v) => this.state.trimRight(clip.id, Number(v)), { min: 0.1, step: 0.1, disabled: locked }),
      this.rowSlider("Tốc độ", clip.speed ?? 1, 0.25, 4, 0.05, (v) => this.state.patchClip(clip.id, { speed: v }))
    );

    const trackSel = this.el("select", {
      onchange: (e) => {
        if (!this.state.moveClipToTrack(clip.id, e.target.value, clip.start)) {
          this.onToast("Track đích không tương thích hoặc đang bị khóa.");
          this.render();
        }
      },
    });
    for (const t of this.state.tracks) {
      const opt = this.el("option", { value: t.id, textContent: t.name });
      opt.selected = t.id === clip.track_id;
      trackSel.append(opt);
    }
    const trackRow = this.el("div", { className: "property-row" });
    trackRow.append(this.el("label", { textContent: "Track" }), trackSel);
    body.append(trackRow);

    const btnRow = this.el("div", { className: "property-row" });
    btnRow.append(
      this.el("button", {
        className: "btn btn-outline btn-small",
        textContent: clip.visible === false ? "Hiện clip" : "Ẩn clip",
        onclick: () => this.state.setClipVisibility(clip.id, clip.visible === false),
      }),
      this.el("button", {
        className: "btn btn-outline btn-small",
        textContent: clip.locked ? "Mở khóa" : "Khóa clip",
        onclick: () => this.state.setClipLock(clip.id, !clip.locked),
      })
    );
    body.append(btnRow);
  }

  renderTransformTab(body, clip) {
    const tr = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, ...(clip.transform || {}) };
    const updateTr = (patch) => this.state.patchClip(clip.id, { transform: { ...tr, ...patch } });

    body.append(
      this.rowSlider("Vị trí X", tr.x, -960, 960, 1, (v) => updateTr({ x: v })),
      this.rowSlider("Vị trí Y", tr.y, -540, 540, 1, (v) => updateTr({ y: v })),
      this.rowSlider("Tỷ lệ X", tr.scaleX, 0.1, 3, 0.05, (v) => updateTr({ scaleX: v })),
      this.rowSlider("Tỷ lệ Y", tr.scaleY, 0.1, 3, 0.05, (v) => updateTr({ scaleY: v })),
      this.rowSlider("Xoay (°)", tr.rotation, -360, 360, 1, (v) => updateTr({ rotation: v })),
      this.rowSlider("Độ mờ", clip.opacity ?? 1, 0, 1, 0.02, (v) => this.state.patchClip(clip.id, { opacity: v }))
    );

    body.append(
      this.el("button", {
        className: "btn btn-outline btn-small",
        textContent: "Đặt lại Transform",
        onclick: () => this.state.patchClip(clip.id, {
          opacity: 1,
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
        }),
      })
    );
  }

  renderAnimationTab(body, clip) {
    const localTime = Math.max(0, Math.min(clip.duration, this.state.playhead - clip.start));
    const kfs = clip.keyframes || [];

    body.append(
      this.el("div", {
        className: "inspector-hint",
        textContent: `Thời điểm trong clip: ${localTime.toFixed(2)}s / ${clip.duration.toFixed(2)}s`,
      })
    );

    const easingSel = this.el("select", { className: "kf-easing-select" });
    for (const opt of EASING_OPTIONS) {
      easingSel.append(this.el("option", { value: opt.value, textContent: opt.label }));
    }
    const easingRow = this.el("div", { className: "property-row" });
    easingRow.append(this.el("label", { textContent: "Easing mới" }), easingSel);
    body.append(easingRow);

    for (const prop of KEYFRAME_PROPERTIES) {
      const hasAtCurrent = kfs.some((k) => k.property === prop.key && Math.abs(k.time - localTime) < 0.03);
      const row = this.el("div", { className: "kf-row" });
      const lbl = this.el("span", { className: "kf-prop-name", textContent: prop.label });

      const prevBtn = this.el("button", {
        className: "track-btn",
        title: "Keyframe trước",
        textContent: "◀",
        onclick: () => {
          const prev = findAdjacentKeyframe(kfs, prop.key, localTime, -1);
          if (prev) this.state.setPlayhead(clip.start + prev.time);
        },
      });
      const addBtn = this.el("button", {
        className: `track-btn${hasAtCurrent ? " active" : ""}`,
        title: "Thêm/cập nhật Keyframe tại vị trí hiện tại",
        textContent: "◆",
        onclick: () => {
          const curVal = this.readCurrentPropValue(clip, prop.key, prop.defaultValue);
          const next = upsertKeyframe(kfs, {
            time: localTime,
            property: prop.key,
            value: curVal,
            easing: easingSel.value,
          });
          this.state.patchClip(clip.id, { keyframes: next });
        },
      });
      const nextBtn = this.el("button", {
        className: "track-btn",
        title: "Keyframe kế tiếp",
        textContent: "▶",
        onclick: () => {
          const nxt = findAdjacentKeyframe(kfs, prop.key, localTime, 1);
          if (nxt) this.state.setPlayhead(clip.start + nxt.time);
        },
      });
      row.append(lbl, prevBtn, addBtn, nextBtn);
      body.append(row);
    }

    if (kfs.length) {
      const list = this.el("div", { className: "kf-list" });
      for (const kf of kfs) {
        const item = this.el("div", { className: "kf-item" });
        item.append(
          this.el("span", { textContent: `${kf.property} @ ${kf.time.toFixed(2)}s = ${kf.value.toFixed(2)} (${kf.easing})` }),
          this.el("button", {
            className: "track-btn",
            textContent: "✕",
            onclick: () => this.state.patchClip(clip.id, { keyframes: removeKeyframeById(kfs, kf.id) }),
          })
        );
        list.append(item);
      }
      body.append(list);
    }
  }

  readCurrentPropValue(clip, key, fallback) {
    const tr = clip.transform || {};
    if (key === "positionX") return tr.x ?? fallback;
    if (key === "positionY") return tr.y ?? fallback;
    if (key === "scaleX") return tr.scaleX ?? fallback;
    if (key === "scaleY") return tr.scaleY ?? fallback;
    if (key === "rotation") return tr.rotation ?? fallback;
    if (key === "opacity") return clip.opacity ?? fallback;
    if (key === "volume") return clip.volume ?? fallback;
    return fallback;
  }

  renderColorTab(body, clip) {
    const adj = { ...DEFAULT_COLOR_ADJUSTMENT, ...(clip.colorAdjustment || {}) };
    const updateAdj = (patch) => this.state.patchClip(clip.id, { colorAdjustment: { ...adj, ...patch } });

    const topRow = this.el("div", { className: "property-row" });
    topRow.append(
      this.el("button", {
        className: `btn btn-small ${adj.enabled ? "btn-primary" : "btn-outline"}`,
        textContent: adj.enabled ? "Đang bật màu" : "Đã tắt màu",
        onclick: () => updateAdj({ enabled: !adj.enabled }),
      }),
      this.el("button", {
        className: `btn btn-small ${this.preview?.pipeline?.beforeAfterRaw ? "btn-primary" : "btn-outline"}`,
        textContent: "So sánh Gốc",
        onclick: () => {
          const next = !this.preview?.pipeline?.beforeAfterRaw;
          this.preview?.setBeforeAfterRaw(next);
          this.state.emit("selection");
          this.render();
        },
      }),
      this.el("button", {
        className: "btn btn-outline btn-small",
        textContent: "Reset",
        onclick: () => updateAdj({ ...DEFAULT_COLOR_ADJUSTMENT }),
      })
    );
    body.append(topRow);

    const sliders = [
      ["Exposure", "exposure", -1, 1, 0.02],
      ["Brightness", "brightness", -0.5, 0.5, 0.02],
      ["Contrast", "contrast", -0.5, 0.8, 0.02],
      ["Saturation", "saturation", -1, 1, 0.02],
      ["Vibrance", "vibrance", -1, 1, 0.02],
      ["Temperature", "temperature", -1, 1, 0.02],
      ["Tint", "tint", -1, 1, 0.02],
      ["Highlights", "highlights", -1, 1, 0.02],
      ["Shadows", "shadows", -1, 1, 0.02],
      ["Whites", "whites", -1, 1, 0.02],
      ["Blacks", "blacks", -1, 1, 0.02],
      ["Hue", "hue", -1, 1, 0.02],
    ];
    for (const [label, key, min, max, step] of sliders) {
      body.append(
        this.rowSlider(label, adj[key] ?? 0, min, max, step, (v) => updateAdj({ [key]: v }), {
          onReset: () => updateAdj({ [key]: 0 }),
        })
      );
    }
  }

  renderFiltersTab(body, clip) {
    const adj = { ...DEFAULT_COLOR_ADJUSTMENT, ...(clip.colorAdjustment || {}) };
    const updateAdj = (patch) => this.state.patchClip(clip.id, { colorAdjustment: { ...adj, ...patch } });

    const grid = this.el("div", { className: "preset-grid" });
    for (const [key, preset] of Object.entries(FILTER_PRESETS)) {
      const btn = this.el("button", {
        className: `preset-chip${adj.filterPreset === key ? " active" : ""}`,
        textContent: preset.label,
        onclick: () => updateAdj({ filterPreset: key }),
      });
      grid.append(btn);
    }
    body.append(grid);
    body.append(
      this.rowSlider("Cường độ lọc", adj.filterIntensity ?? 1, 0, 1, 0.05, (v) => updateAdj({ filterIntensity: v }))
    );
  }

  renderEffectsTab(body, clip) {
    const effects = clip.effects || [];
    const addSel = this.el("select", { className: "tool-select" });
    for (const def of EFFECT_CATALOG) {
      addSel.append(this.el("option", { value: def.type, textContent: `${def.category}: ${def.label}` }));
    }
    const addRow = this.el("div", { className: "property-row" });
    addRow.append(
      addSel,
      this.el("button", {
        className: "btn btn-primary btn-small",
        textContent: "＋ Thêm",
        onclick: () => {
          const item = createEffectItem(addSel.value);
          this.state.patchClip(clip.id, { effects: [...effects, item] });
        },
      })
    );
    body.append(addRow);

    if (!effects.length) {
      body.append(this.el("div", { className: "inspector-hint", textContent: "Chưa có hiệu ứng nào trên clip." }));
      return;
    }

    effects.forEach((eff, idx) => {
      const card = this.el("div", { className: "effect-card" });
      const head = this.el("div", { className: "effect-card-head" });
      head.append(
        this.el("strong", { textContent: eff.name }),
        this.el("button", {
          className: "track-btn",
          textContent: eff.enabled ? "👁" : "🚫",
          onclick: () => {
            const next = effects.map((e, i) => (i === idx ? { ...e, enabled: !e.enabled } : e));
            this.state.patchClip(clip.id, { effects: next });
          },
        }),
        this.el("button", {
          className: "track-btn",
          textContent: "✕",
          onclick: () => this.state.patchClip(clip.id, { effects: effects.filter((_, i) => i !== idx) }),
        })
      );
      card.append(
        head,
        this.rowSlider("Cường độ", eff.intensity ?? 0.5, 0, 1, 0.05, (v) => {
          const next = effects.map((e, i) => (i === idx ? { ...e, intensity: v } : e));
          this.state.patchClip(clip.id, { effects: next });
        })
      );
      body.append(card);
    });
  }

  renderAudioTab(body, clip) {
    const aud = { gain: 1, pan: 0, fadeIn: 0, fadeOut: 0, muted: false, eqLow: 0, eqMid: 0, eqHigh: 0, compressor: false, ...(clip.audioSettings || {}) };
    body.append(
      this.rowSlider("Âm lượng", clip.volume ?? 1, 0, 2, 0.05, (v) => this.state.patchClip(clip.id, { volume: v })),
      this.rowSlider("Gain", aud.gain, 0, 2, 0.05, (v) => this.state.patchClip(clip.id, { audioSettings: { ...aud, gain: v } })),
      this.el("button", {
        className: `btn btn-small ${aud.muted ? "btn-primary" : "btn-outline"}`,
        textContent: aud.muted ? "Đang tắt tiếng Clip" : "Tắt tiếng Clip",
        onclick: () => this.state.patchClip(clip.id, { audioSettings: { ...aud, muted: !aud.muted } }),
      })
    );
  }

  renderFadeTab(body, clip) {
    const aud = { gain: 1, pan: 0, fadeIn: 0, fadeOut: 0, muted: false, eqLow: 0, eqMid: 0, eqHigh: 0, compressor: false, ...(clip.audioSettings || {}) };
    body.append(
      this.rowSlider("Fade In (s)", aud.fadeIn, 0, clip.duration, 0.1, (v) =>
        this.state.patchClip(clip.id, { audioSettings: { ...aud, fadeIn: v } })
      ),
      this.rowSlider("Fade Out (s)", aud.fadeOut, 0, clip.duration, 0.1, (v) =>
        this.state.patchClip(clip.id, { audioSettings: { ...aud, fadeOut: v } })
      )
    );
  }

  renderEqTab(body, clip) {
    const aud = { gain: 1, pan: 0, fadeIn: 0, fadeOut: 0, muted: false, eqLow: 0, eqMid: 0, eqHigh: 0, compressor: false, ...(clip.audioSettings || {}) };
    body.append(
      this.rowSlider("Pan (L/R)", aud.pan, -1, 1, 0.05, (v) => this.state.patchClip(clip.id, { audioSettings: { ...aud, pan: v } })),
      this.rowSlider("EQ Bass (dB)", aud.eqLow, -12, 12, 0.5, (v) => this.state.patchClip(clip.id, { audioSettings: { ...aud, eqLow: v } })),
      this.rowSlider("EQ Mid (dB)", aud.eqMid, -12, 12, 0.5, (v) => this.state.patchClip(clip.id, { audioSettings: { ...aud, eqMid: v } })),
      this.rowSlider("EQ Treble (dB)", aud.eqHigh, -12, 12, 0.5, (v) => this.state.patchClip(clip.id, { audioSettings: { ...aud, eqHigh: v } }))
    );
  }

  renderTextContentTab(body, clip) {
    const ts = { ...DEFAULT_TEXT_STYLE, ...(clip.textStyle || clip.text_style || {}) };
    const area = this.el("textarea", {
      className: "inspector-textarea",
      rows: 4,
      value: ts.content,
      onchange: (e) => this.state.patchClip(clip.id, { textStyle: { ...ts, content: e.target.value } }),
    });
    body.append(this.el("label", { className: "inspector-hint", textContent: "Nội dung văn bản (hỗ trợ nhiều dòng & Tiếng Việt)" }), area);
  }

  renderTextTypoTab(body, clip) {
    const ts = { ...DEFAULT_TEXT_STYLE, ...(clip.textStyle || clip.text_style || {}) };
    const updateTs = (patch) => this.state.patchClip(clip.id, { textStyle: { ...ts, ...patch } });

    const fontSel = this.el("select", { onchange: (e) => updateTs({ fontFamily: e.target.value }) });
    for (const f of FONT_FAMILIES) {
      const opt = this.el("option", { value: f, textContent: f.split(",")[0] });
      opt.selected = ts.fontFamily === f;
      fontSel.append(opt);
    }
    const fontRow = this.el("div", { className: "property-row" });
    fontRow.append(this.el("label", { textContent: "Font" }), fontSel);

    const alignSel = this.el("select", { onchange: (e) => updateTs({ align: e.target.value }) });
    for (const a of ["left", "center", "right"]) {
      const opt = this.el("option", { value: a, textContent: a });
      opt.selected = ts.align === a;
      alignSel.append(opt);
    }
    const alignRow = this.el("div", { className: "property-row" });
    alignRow.append(this.el("label", { textContent: "Căn lề" }), alignSel);

    body.append(
      fontRow,
      this.rowSlider("Cỡ chữ", ts.fontSize, 12, 160, 1, (v) => updateTs({ fontSize: v })),
      this.rowInput("Màu chữ", "color", ts.color, (v) => updateTs({ color: v })),
      alignRow,
      this.rowSlider("Giãn dòng", ts.lineHeight, 0.8, 2.5, 0.05, (v) => updateTs({ lineHeight: v })),
      this.el("button", {
        className: `btn btn-small ${ts.italic ? "btn-primary" : "btn-outline"}`,
        textContent: "In nghiêng (Italic)",
        onclick: () => updateTs({ italic: !ts.italic }),
      })
    );
  }

  renderTextStyleTab(body, clip) {
    const ts = { ...DEFAULT_TEXT_STYLE, ...(clip.textStyle || clip.text_style || {}) };
    const updateTs = (patch) => this.state.patchClip(clip.id, { textStyle: { ...ts, ...patch } });

    body.append(
      this.rowInput("Màu viền", "color", ts.strokeColor, (v) => updateTs({ strokeColor: v })),
      this.rowSlider("Độ dày viền", ts.strokeWidth, 0, 12, 0.5, (v) => updateTs({ strokeWidth: v })),
      this.rowSlider("Đổ bóng", ts.shadowBlur, 0, 24, 1, (v) => updateTs({ shadowBlur: v })),
      this.rowSlider("Phát sáng", ts.glowBlur, 0, 24, 1, (v) => updateTs({ glowBlur: v })),
      this.rowInput("Màu nền hộp", "color", ts.bgColor, (v) => updateTs({ bgColor: v })),
      this.rowSlider("Độ mờ nền", ts.bgOpacity, 0, 1, 0.05, (v) => updateTs({ bgOpacity: v })),
      this.rowSlider("Bo góc nền", ts.borderRadius, 0, 40, 1, (v) => updateTs({ borderRadius: v }))
    );
  }

  renderTransitionInspector(tr) {
    const typeSel = this.el("select", {
      onchange: (e) => this.state.addTransition({ ...tr, type: e.target.value }),
    });
    for (const def of TRANSITION_CATALOG) {
      const opt = this.el("option", { value: def.type, textContent: def.label });
      opt.selected = tr.type === def.type;
      typeSel.append(opt);
    }
    const typeRow = this.el("div", { className: "property-row" });
    typeRow.append(this.el("label", { textContent: "Loại chuyển cảnh" }), typeSel);

    const body = this.el("div", { className: "inspector-tab-body" });
    body.append(
      typeRow,
      this.rowSlider("Thời lượng (s)", tr.duration, 0.1, 3.0, 0.1, (v) => this.state.addTransition({ ...tr, duration: v })),
      this.rowSlider("Cường độ", tr.intensity ?? 1, 0, 1, 0.05, (v) => this.state.addTransition({ ...tr, intensity: v })),
      this.el("button", {
        className: "btn btn-outline btn-small",
        textContent: "🗑 Xóa chuyển cảnh",
        onclick: () => this.state.removeTransition(tr.id),
      })
    );
    this.root.replaceChildren(body);
  }

  rowInput(labelText, type, value, onChange, extra = {}) {
    const row = this.el("div", { className: "property-row" });
    const input = this.el("input", { type, value });
    if (extra.min !== undefined) input.min = String(extra.min);
    if (extra.step !== undefined) input.step = String(extra.step);
    if (extra.disabled) input.disabled = true;
    input.addEventListener("change", () => onChange(input.value));
    row.append(this.el("label", { textContent: labelText }), input);
    return row;
  }

  rowSlider(labelText, value, min, max, step, onCommit, { onReset = null } = {}) {
    const row = this.el("div", { className: "property-row" });
    const numSpan = this.el("span", { className: "slider-val", textContent: Number(value).toFixed(2) });
    const range = this.el("input", {
      type: "range",
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
    });
    range.addEventListener("input", () => {
      numSpan.textContent = Number(range.value).toFixed(2);
    });
    range.addEventListener("change", () => {
      onCommit(Number(range.value));
    });
    row.append(this.el("label", { textContent: labelText }), range, numSpan);
    if (onReset) {
      row.append(
        this.el("button", {
          className: "track-btn",
          title: "Đặt lại",
          textContent: "↺",
          onclick: onReset,
        })
      );
    }
    return row;
  }

  el(tag, props = {}) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    return node;
  }
}
