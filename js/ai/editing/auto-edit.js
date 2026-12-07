import { validateEditingOperation } from "../ai-operation-validator.js";

export function parseLocalAutoEditIntent(prompt, projectContext) {
  const text = String(prompt || "").toLowerCase();
  const operations = [];
  const notes = [];
  const firstVideoClip = (projectContext?.clips || []).find((c) => c.mediaType === "video");
  const targetClipId = projectContext?.selectedClip?.id ?? firstVideoClip?.id ?? null;

  if (/9:16|dọc|shorts|tiktok|reels/.test(text)) {
    operations.push({
      id: `op-${operations.length + 1}`,
      type: "setAspectRatio",
      label: "Đổi tỷ lệ khung hình dọc 9:16 (Shorts)",
      selected: true,
      params: { ratio: "9/16" },
    });
  } else if (/16:9|ngang|youtube/.test(text)) {
    operations.push({
      id: `op-${operations.length + 1}`,
      type: "setAspectRatio",
      label: "Đổi tỷ lệ khung hình ngang 16:9",
      selected: true,
      params: { ratio: "16/9" },
    });
  } else if (/1:1|vuông/.test(text)) {
    operations.push({
      id: `op-${operations.length + 1}`,
      type: "setAspectRatio",
      label: "Đổi tỷ lệ khung hình vuông 1:1",
      selected: true,
      params: { ratio: "1:1" },
    });
  }

  if (/cinematic|điện ảnh/.test(text) && targetClipId) {
    operations.push({
      id: `op-${operations.length + 1}`,
      type: "applyColorAdjustment",
      label: "Áp dụng màu Cinematic cho clip",
      selected: true,
      params: { clipId: targetClipId, adjustment: { enabled: true, filterPreset: "cinematic", filterIntensity: 1, contrast: 0.15 } },
    });
  } else if (/sáng|bright|tương phản|contrast/.test(text) && targetClipId) {
    operations.push({
      id: `op-${operations.length + 1}`,
      type: "applyColorAdjustment",
      label: "Tăng độ sáng & tương phản cho clip",
      selected: true,
      params: { clipId: targetClipId, adjustment: { enabled: true, brightness: 0.12, contrast: 0.18 } },
    });
  } else if (/ấm|warm/.test(text) && targetClipId) {
    operations.push({
      id: `op-${operations.length + 1}`,
      type: "applyColorAdjustment",
      label: "Áp dụng tông màu ấm (Warm)",
      selected: true,
      params: { clipId: targetClipId, adjustment: { enabled: true, filterPreset: "warm", filterIntensity: 0.9 } },
    });
  }

  if (/tiêu đề|title|text|chữ/.test(text)) {
    operations.push({
      id: `op-${operations.length + 1}`,
      type: "addTextClip",
      label: "Thêm tiêu đề mở đầu ở 00:00",
      selected: true,
      params: { content: projectContext?.projectName || "Tiêu đề Video", start: 0, duration: 3.5 },
    });
  }

  if (/vignette|tối viền/.test(text) && targetClipId) {
    operations.push({
      id: `op-${operations.length + 1}`,
      type: "addEffect",
      label: "Thêm hiệu ứng tối viền (Vignette)",
      selected: true,
      params: { clipId: targetClipId, effectType: "vignette", intensity: 0.5 },
    });
  }

  if (/khoảng lặng|smart cut|cắt im lặng/.test(text)) {
    notes.push("Để cắt khoảng lặng chính xác theo âm thanh thực tế, hãy chạy công cụ Smart Cut ở thanh AI Studio.");
  }
  if (/phụ đề|caption|subtitle/.test(text)) {
    notes.push("Để tạo phụ đề khớp lời thoại, hãy dùng công cụ Auto Captions.");
  }

  return {
    source: "local-rules",
    summary: operations.length
      ? `Đã lập kế hoạch ${operations.length} thao tác chỉnh sửa.`
      : "Chưa nhận diện được thao tác cụ thể; hãy nêu rõ hơn (vd: 'Đổi sang 9:16, chỉnh màu cinematic và thêm tiêu đề').",
    notes,
    operations: operations.filter((op) => validateEditingOperation(op).valid),
  };
}

export async function generateAutoEditPlan({ prompt, projectContext, providerManager, signal = null }) {
  if (!providerManager?.hasExternalLlm()) {
    return parseLocalAutoEditIntent(prompt, projectContext);
  }

  const sys = `You are Zú Editer AI Auto-Edit Planner. Given projectContext JSON and user request, return ONLY valid JSON:
{
  "summary": "short Vietnamese summary",
  "notes": ["optional string"],
  "operations": [
    { "id": "op-1", "type": "setAspectRatio" | "addTextClip" | "applyColorAdjustment" | "addEffect", "label": "Vietnamese label", "params": {...} }
  ]
}
Allowed operations:
- setAspectRatio: { ratio: "16/9"|"9/16"|"1/1"|"4/5" }
- addTextClip: { content: string, start: number, duration: number }
- applyColorAdjustment: { clipId: number, adjustment: { enabled: true, brightness?: number, contrast?: number, saturation?: number, filterPreset?: "cinematic"|"warm"|"cool"|"vivid"|"film"|"bw" } }
- addEffect: { clipId: number, effectType: "vignette"|"gaussianBlur"|"glow"|"zoomIn", intensity: number }`;

  const raw = await providerManager.callChatCompletion(
    [
      { role: "system", content: sys },
      { role: "user", content: JSON.stringify({ request: prompt, projectContext }) },
    ],
    { signal, maxTokens: 1000 }
  );

  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return parseLocalAutoEditIntent(prompt, projectContext);
  const parsed = JSON.parse(match[0]);
  const validOps = (parsed.operations || [])
    .map((op, i) => ({ id: op.id || `op-${i + 1}`, selected: true, ...op }))
    .filter((op) => validateEditingOperation(op).valid);

  return {
    source: "llm-api",
    summary: parsed.summary || `Đã tạo kế hoạch ${validOps.length} thao tác.`,
    notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    operations: validOps,
  };
}
