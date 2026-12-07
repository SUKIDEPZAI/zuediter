export async function translateSubtitles({
  subtitles = [],
  sourceLang = "vi",
  targetLang = "en",
  providerManager,
  signal = null,
  onProgress = () => {},
}) {
  if (!subtitles.length) throw new Error("Chưa có phụ đề nào để dịch.");
  const cfg = providerManager?.config?.translation;
  if (!cfg) throw new Error("Chưa cấu hình Translation provider.");

  if (cfg.mode === "libretranslate") {
    if (!cfg.endpoint) throw new Error("Thiếu Endpoint LibreTranslate.");
    const results = [];
    for (let i = 0; i < subtitles.length; i++) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const sub = subtitles[i];
      onProgress(i / subtitles.length, `Đang dịch câu ${i + 1}/${subtitles.length}...`);
      const resp = await providerManager.fetchWithTimeout(
        cfg.endpoint,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            q: sub.text,
            source: sourceLang,
            target: targetLang,
            format: "text",
            api_key: cfg.apiKey || undefined,
          }),
        },
        { signal }
      );
      const data = await resp.json();
      results.push({
        ...sub,
        originalText: sub.text,
        text: String(data.translatedText || sub.text).trim(),
      });
    }
    return results;
  }

  // LLM-based batch translation preserving indices and timestamps
  if (!providerManager.hasExternalLlm()) {
    throw new Error("Cần cấu hình LLM API Key hoặc LibreTranslate endpoint trong AI Settings để dịch tự động.");
  }

  onProgress(null, "Đang dịch phụ đề qua LLM...");
  const payload = subtitles.map((s, idx) => ({ idx, text: s.text }));
  const content = await providerManager.callChatCompletion(
    [
      {
        role: "system",
        content: `Translate the JSON array of subtitle items from ${sourceLang} to ${targetLang}. Return ONLY valid JSON array with exact same "idx" and translated "text".`,
      },
      { role: "user", content: JSON.stringify(payload) },
    ],
    { signal, maxTokens: 2000 }
  );

  const jsonMatch = content.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error("LLM trả về định dạng dịch không hợp lệ.");
  const translatedArr = JSON.parse(jsonMatch[0]);
  const map = new Map(translatedArr.map((item) => [item.idx, item.text]));

  return subtitles.map((sub, idx) => ({
    ...sub,
    originalText: sub.text,
    text: String(map.get(idx) || sub.text).trim(),
  }));
}
