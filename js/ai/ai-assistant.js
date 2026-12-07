import { buildSafeProjectContext } from "./ai-context-manager.js";
import { parseLocalAutoEditIntent } from "./editing/auto-edit.js";

export class AIVideoAssistant {
  constructor({ providerManager, stateManager }) {
    this.provider = providerManager;
    this.state = stateManager;
    this.messages = [
      {
        role: "assistant",
        text: "Xin chào! Tôi là trợ lý AI của Zú Editer. Bạn có thể hỏi về quy trình dựng, gợi ý chỉnh màu/chuyển cảnh hoặc yêu cầu lập kế hoạch chỉnh sửa (ví dụ: 'Đổi sang 9:16 và chỉnh màu cinematic').",
      },
    ];
  }

  async ask(userMessage, { signal = null } = {}) {
    const clean = String(userMessage || "").trim();
    if (!clean) throw new Error("Hãy nhập câu hỏi hoặc yêu cầu.");

    this.messages.push({ role: "user", text: clean });
    const ctx = buildSafeProjectContext(this.state);

    if (this.provider?.hasExternalLlm()) {
      const sys = `You are Zú Editer AI Video Assistant. Answer concisely in Vietnamese based on projectContext JSON. Never invent media files.`;
      const reply = await this.provider.callChatCompletion(
        [
          { role: "system", content: sys },
          { role: "user", content: JSON.stringify({ question: clean, projectContext: ctx }) },
        ],
        { signal, maxTokens: 700 }
      );
      const plan = parseLocalAutoEditIntent(clean, ctx);
      const entry = {
        role: "assistant",
        text: reply,
        operations: plan.operations,
      };
      this.messages.push(entry);
      return entry;
    }

    // Local context-aware assistant response
    const plan = parseLocalAutoEditIntent(clean, ctx);
    const tips = [];
    if (!ctx.clipCount) {
      tips.push("Dự án hiện chưa có clip nào. Hãy nhập video/ảnh vào Thư viện rồi nhấp đúp hoặc kéo xuống Timeline.");
    } else {
      tips.push(`Dự án "${ctx.projectName}" đang có ${ctx.clipCount} clip trên ${ctx.trackCount} track (tổng ${ctx.duration}s, ${ctx.resolution} @ ${ctx.fps}fps).`);
    }
    if (plan.operations.length) {
      tips.push(`Tôi đã chuẩn bị ${plan.operations.length} thao tác có thể áp dụng ngay bên dưới.`);
    } else if (plan.notes.length) {
      tips.push(...plan.notes);
    } else {
      tips.push("Mẹo: Dùng Smart Cut để cắt khoảng lặng, Scene Detection để tách cảnh tự động, hoặc cấu hình LLM API Key trong AI Settings để trò chuyện sâu hơn.");
    }

    const entry = {
      role: "assistant",
      text: tips.join(" "),
      operations: plan.operations,
    };
    this.messages.push(entry);
    return entry;
  }
}
