const PROVIDER_STORAGE_KEY = "zu-editer-ai-providers";

export const DEFAULT_PROVIDER_CONFIG = {
  llm: {
    mode: "local", // "local" | "openai-compatible"
    endpoint: "https://api.openai.com/v1/chat/completions",
    model: "gpt-4o-mini",
    apiKey: "",
  },
  stt: {
    mode: "browser-speech", // "browser-speech" | "whisper-api"
    endpoint: "https://api.openai.com/v1/audio/transcriptions",
    model: "whisper-1",
    apiKey: "",
  },
  translation: {
    mode: "llm", // "llm" | "libretranslate"
    endpoint: "https://libretranslate.com/translate",
    apiKey: "",
  },
  tts: {
    mode: "browser-tts", // "browser-tts" | "openai-tts"
    endpoint: "https://api.openai.com/v1/audio/speech",
    model: "tts-1",
    apiKey: "",
  },
  vision: {
    mode: "local-canvas", // "local-canvas" | "custom-http"
    endpoint: "",
    apiKey: "",
  },
};

export class AIProviderManager {
  constructor({ storage = globalThis.localStorage, fetchFn = globalThis.fetch?.bind(globalThis) } = {}) {
    this.storage = storage;
    this.fetchFn = fetchFn;
    this.config = this.loadConfig();
    this.usage = { requests: 0, errors: 0 };
  }

  loadConfig() {
    try {
      const raw = this.storage?.getItem(PROVIDER_STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_PROVIDER_CONFIG);
      const parsed = JSON.parse(raw);
      return {
        llm: { ...DEFAULT_PROVIDER_CONFIG.llm, ...(parsed.llm || {}) },
        stt: { ...DEFAULT_PROVIDER_CONFIG.stt, ...(parsed.stt || {}) },
        translation: { ...DEFAULT_PROVIDER_CONFIG.translation, ...(parsed.translation || {}) },
        tts: { ...DEFAULT_PROVIDER_CONFIG.tts, ...(parsed.tts || {}) },
        vision: { ...DEFAULT_PROVIDER_CONFIG.vision, ...(parsed.vision || {}) },
      };
    } catch {
      return structuredClone(DEFAULT_PROVIDER_CONFIG);
    }
  }

  saveConfig(nextConfig) {
    this.config = {
      llm: { ...this.config.llm, ...(nextConfig.llm || {}) },
      stt: { ...this.config.stt, ...(nextConfig.stt || {}) },
      translation: { ...this.config.translation, ...(nextConfig.translation || {}) },
      tts: { ...this.config.tts, ...(nextConfig.tts || {}) },
      vision: { ...this.config.vision, ...(nextConfig.vision || {}) },
    };
    try {
      this.storage?.setItem(PROVIDER_STORAGE_KEY, JSON.stringify(this.config));
    } catch {}
    return this.config;
  }

  clearApiKeys() {
    for (const key of Object.keys(this.config)) {
      this.config[key].apiKey = "";
    }
    this.saveConfig(this.config);
  }

  hasExternalLlm() {
    return this.config.llm.mode === "openai-compatible" && Boolean(this.config.llm.endpoint && this.config.llm.apiKey);
  }

  async fetchWithTimeout(url, options = {}, { timeoutMs = 30000, retries = 1, signal = null } = {}) {
    if (!this.fetchFn) throw new Error("Fetch API không khả dụng");
    let lastError = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(new Error("API request timeout")), timeoutMs);
      const onOuterAbort = () => ac.abort(signal.reason || new DOMException("Aborted", "AbortError"));
      signal?.addEventListener("abort", onOuterAbort, { once: true });

      try {
        this.usage.requests++;
        const resp = await this.fetchFn(url, { ...options, signal: ac.signal });
        if (!resp.ok) {
          const text = await resp.text().catch(() => "");
          throw new Error(`HTTP ${resp.status}: ${text.slice(0, 180) || resp.statusText}`);
        }
        return resp;
      } catch (err) {
        lastError = err;
        this.usage.errors++;
        if (signal?.aborted || attempt === retries) throw err;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onOuterAbort);
      }
    }
    throw lastError;
  }

  async testConnection(category) {
    const cfg = this.config[category];
    if (!cfg) throw new Error("Provider không tồn tại");
    if (cfg.mode.startsWith("local") || cfg.mode.startsWith("browser")) {
      return { ok: true, mode: cfg.mode, message: "Chế độ Local/Trình duyệt sẵn sàng (không cần Internet)." };
    }
    if (!cfg.endpoint) throw new Error("Thiếu Endpoint URL");
    if (category !== "translation" && !cfg.apiKey) throw new Error("Thiếu API Key");

    if (category === "llm") {
      await this.callChatCompletion([{ role: "user", content: "Ping" }], { maxTokens: 8, timeoutMs: 12000 });
      return { ok: true, mode: cfg.mode, message: "Kết nối LLM thành công." };
    }
    return { ok: true, mode: cfg.mode, message: "Cấu hình endpoint hợp lệ." };
  }

  async callChatCompletion(messages, { maxTokens = 800, temperature = 0.3, timeoutMs = 30000, signal = null } = {}) {
    const cfg = this.config.llm;
    if (!cfg.endpoint || !cfg.apiKey) {
      throw new Error("Chưa cấu hình LLM Endpoint hoặc API Key.");
    }
    const resp = await this.fetchWithTimeout(
      cfg.endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model || "gpt-4o-mini",
          messages,
          max_tokens: maxTokens,
          temperature,
        }),
      },
      { timeoutMs, signal }
    );
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error("Phản hồi LLM không hợp lệ");
    return content;
  }
}
