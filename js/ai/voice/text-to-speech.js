export function getAvailableBrowserVoices() {
  if (typeof globalThis.speechSynthesis?.getVoices !== "function") return [];
  return globalThis.speechSynthesis.getVoices().map((v) => ({
    voiceURI: v.voiceURI,
    name: v.name,
    lang: v.lang,
    localService: v.localService,
  }));
}

export function previewBrowserSpeech({ text, voiceURI = "", rate = 1, volume = 1 }) {
  if (typeof globalThis.speechSynthesis?.speak !== "function") {
    throw new Error("Trình duyệt không hỗ trợ SpeechSynthesis.");
  }
  const clean = String(text || "").trim();
  if (!clean) throw new Error("Hãy nhập nội dung văn bản.");

  globalThis.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(clean);
  const voices = globalThis.speechSynthesis.getVoices();
  const matched = voices.find((v) => v.voiceURI === voiceURI);
  if (matched) {
    utter.voice = matched;
    utter.lang = matched.lang;
  }
  utter.rate = Math.max(0.5, Math.min(2.0, Number(rate) || 1));
  utter.volume = Math.max(0, Math.min(1, Number(volume) || 1));
  globalThis.speechSynthesis.speak(utter);
  return utter;
}

export async function generateSpeechAudioBlob({ text, voice = "alloy", speed = 1, providerManager, signal }) {
  const cfg = providerManager?.config?.tts;
  if (!cfg || cfg.mode !== "openai-tts" || !cfg.endpoint || !cfg.apiKey) {
    throw new Error(
      "Tạo tệp audio từ TTS cần cấu hình External TTS API (Endpoint & Key). Ở chế độ trình duyệt, bạn có thể nghe thử trực tiếp."
    );
  }
  const resp = await providerManager.fetchWithTimeout(
    cfg.endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || "tts-1",
        input: String(text || "").trim(),
        voice,
        speed: Math.max(0.25, Math.min(4.0, Number(speed) || 1)),
        response_format: "mp3",
      }),
    },
    { timeoutMs: 60000, signal }
  );
  const blob = await resp.blob();
  if (!blob.size) throw new Error("TTS API trả về tệp âm thanh rỗng.");
  return new File([blob], `voiceover-${Date.now()}.mp3`, { type: blob.type || "audio/mpeg" });
}
