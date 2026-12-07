export const ALLOWED_AI_OPERATIONS = new Set([
  "setAspectRatio",
  "addSubtitleClip",
  "addTextClip",
  "applyColorAdjustment",
  "addEffect",
  "splitClipAtTimes",
  "cutSilenceRanges",
  "addTransition",
]);

export function validateEditingOperation(op) {
  if (!op || typeof op !== "object") {
    return { valid: false, error: "Operation phải là object" };
  }
  if (!ALLOWED_AI_OPERATIONS.has(op.type)) {
    return { valid: false, error: `Thao tác "${op.type}" không được hệ thống hỗ trợ` };
  }
  const p = op.params || {};

  if (op.type === "setAspectRatio") {
    if (!["16/9", "9/16", "1/1", "4/5"].includes(p.ratio)) {
      return { valid: false, error: "Tỷ lệ khung hình không hợp lệ" };
    }
  } else if (op.type === "addSubtitleClip" || op.type === "addTextClip") {
    if (!String(p.content || "").trim()) {
      return { valid: false, error: "Nội dung văn bản không được rỗng" };
    }
    if (!Number.isFinite(p.start) || p.start < 0 || !Number.isFinite(p.duration) || p.duration < 0.1) {
      return { valid: false, error: "Thời gian start/duration không hợp lệ" };
    }
  } else if (op.type === "applyColorAdjustment") {
    if (typeof p.clipId !== "number") {
      return { valid: false, error: "Thiếu clipId để chỉnh màu" };
    }
  } else if (op.type === "addEffect") {
    if (typeof p.clipId !== "number" || !p.effectType) {
      return { valid: false, error: "Thiếu clipId hoặc effectType" };
    }
  } else if (op.type === "splitClipAtTimes") {
    if (typeof p.clipId !== "number" || !Array.isArray(p.times) || !p.times.length) {
      return { valid: false, error: "Thiếu clipId hoặc danh sách thời điểm split" };
    }
  } else if (op.type === "cutSilenceRanges") {
    if (typeof p.clipId !== "number" || !Array.isArray(p.ranges)) {
      return { valid: false, error: "Thiếu clipId hoặc danh sách khoảng lặng" };
    }
  }

  return { valid: true };
}

export function executeApprovedOperations(stateManager, operations, { createEffectFn } = {}) {
  const validated = [];
  for (const op of operations || []) {
    const check = validateEditingOperation(op);
    if (!check.valid) {
      throw new Error(`Lệnh AI không hợp lệ (${op?.type}): ${check.error}`);
    }
    validated.push(op);
  }

  if (!validated.length) return { applied: 0 };

  stateManager.beginTransaction();
  try {
    for (const op of validated) {
      const p = op.params || {};
      if (op.type === "setAspectRatio") {
        const cur = stateManager.settings;
        const [w, h] = p.ratio === "9/16" ? [1080, 1920] : p.ratio === "1/1" ? [1080, 1080] : p.ratio === "4/5" ? [1080, 1350] : [1920, 1080];
        stateManager.setProjectSettings(w, h, cur.fps || 30, cur.background || "#000000");
      } else if (op.type === "addSubtitleClip" || op.type === "addTextClip") {
        const trackType = op.type === "addSubtitleClip" ? "subtitle" : "text";
        const targetTrack = p.trackId || stateManager.tracks.find((t) => t.track_type === trackType || t.type === trackType)?.id || stateManager.addTrack(trackType, "");
        const clipId = stateManager.addClipToTrack(`virtual-${trackType}`, p.content.slice(0, 40), targetTrack, p.start, p.duration, "");
        if (clipId) {
          stateManager.patchClip(clipId, { textStyle: { content: p.content, ...(p.textStyle || {}) } }, { emitChange: false });
        }
      } else if (op.type === "applyColorAdjustment") {
        const clip = stateManager.clips.find((c) => c.id === p.clipId);
        if (clip) {
          stateManager.patchClip(clip.id, { colorAdjustment: { ...(clip.colorAdjustment || {}), ...(p.adjustment || {}) } }, { emitChange: false });
        }
      } else if (op.type === "addEffect") {
        const clip = stateManager.clips.find((c) => c.id === p.clipId);
        if (clip && createEffectFn) {
          const item = createEffectFn(p.effectType);
          if (typeof p.intensity === "number") item.intensity = p.intensity;
          stateManager.patchClip(clip.id, { effects: [...(clip.effects || []), item] }, { emitChange: false });
        }
      } else if (op.type === "splitClipAtTimes") {
        // Split from rightmost time to leftmost so clip IDs and starts remain predictable
        const sortedTimes = [...p.times].filter((t) => Number.isFinite(t)).sort((a, b) => b - a);
        for (const t of sortedTimes) {
          stateManager.splitClip(p.clipId, t);
        }
      } else if (op.type === "cutSilenceRanges") {
        // Apply silence cuts from end to start with ripple delete
        const sorted = [...p.ranges].sort((a, b) => b.start - a.start);
        let targetId = p.clipId;
        for (const range of sorted) {
          const clip = stateManager.clips.find((c) => c.id === targetId);
          if (!clip) break;
          const cutStart = Math.max(clip.start + 0.1, range.start);
          const cutEnd = Math.min(clip.start + clip.duration - 0.1, range.end);
          if (cutEnd - cutStart < 0.15) continue;
          const midId = stateManager.splitClip(targetId, cutStart);
          if (midId) {
            stateManager.splitClip(midId, cutEnd);
            stateManager.rippleDelete(midId, "track");
          }
        }
      } else if (op.type === "addTransition") {
        stateManager.addTransition(p);
      }
    }
    stateManager.commitTransaction();
    return { applied: validated.length };
  } catch (err) {
    stateManager.cancelTransaction();
    throw err;
  }
}
