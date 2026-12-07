export function parseSrt(srtText) {
  const blocks = String(srtText || "").trim().split(/\r?\n\r?\n+/);
  const items = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    if (lines.length < 2) continue;
    const timeLine = lines.find((l) => l.includes("-->"));
    if (!timeLine) continue;
    const [rawStart, rawEnd] = timeLine.split("-->").map((s) => s.trim());
    const start = parseSrtTime(rawStart);
    const end = parseSrtTime(rawEnd);
    const textStartIdx = lines.indexOf(timeLine) + 1;
    const text = lines.slice(textStartIdx).join(" ").trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && text) {
      items.push({
        id: `sub-${items.length + 1}`,
        start,
        end,
        text,
        speaker: "",
        confidence: null,
      });
    }
  }
  return items;
}

function parseSrtTime(str) {
  const m = String(str || "").match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

export function mergeSubtitles(subtitles, index) {
  if (index < 0 || index >= subtitles.length - 1) return subtitles;
  const a = subtitles[index];
  const b = subtitles[index + 1];
  const merged = {
    ...a,
    end: Math.max(a.end, b.end),
    text: `${a.text} ${b.text}`.trim(),
  };
  return [...subtitles.slice(0, index), merged, ...subtitles.slice(index + 2)];
}

export function splitSubtitle(subtitles, index) {
  const item = subtitles[index];
  if (!item || item.end - item.start < 0.4) return subtitles;
  const mid = Number(((item.start + item.end) / 2).toFixed(2));
  const words = item.text.split(/\s+/);
  const half = Math.max(1, Math.ceil(words.length / 2));
  const first = { ...item, end: mid, text: words.slice(0, half).join(" ") };
  const second = {
    id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    start: mid,
    end: item.end,
    text: words.slice(half).join(" ") || item.text,
    speaker: item.speaker,
    confidence: item.confidence,
  };
  return [...subtitles.slice(0, index), first, second, ...subtitles.slice(index + 1)];
}

export async function transcribeWithWhisperApi({ blob, filename = "audio.mp4", language = "vi", providerManager, signal }) {
  const cfg = providerManager?.config?.stt;
  if (!cfg || cfg.mode !== "whisper-api" || !cfg.endpoint || !cfg.apiKey) {
    throw new Error("Chưa cấu hình Whisper STT API (Endpoint & API Key).");
  }
  const form = new FormData();
  form.append("file", blob, filename);
  form.append("model", cfg.model || "whisper-1");
  if (language && language !== "auto") form.append("language", language);
  form.append("response_format", "verbose_json");

  const resp = await providerManager.fetchWithTimeout(
    cfg.endpoint,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      body: form,
    },
    { timeoutMs: 120000, signal }
  );
  const data = await resp.json();
  if (Array.isArray(data.segments) && data.segments.length) {
    return data.segments.map((seg, i) => ({
      id: `sub-${i + 1}`,
      start: Number(seg.start) || 0,
      end: Math.max((Number(seg.start) || 0) + 0.2, Number(seg.end) || 1),
      text: String(seg.text || "").trim(),
      speaker: "",
      confidence: typeof seg.avg_logprob === "number" ? Number(Math.exp(seg.avg_logprob).toFixed(2)) : null,
    }));
  }
  if (data.text) {
    return [{ id: "sub-1", start: 0, end: 5, text: String(data.text).trim(), speaker: "", confidence: null }];
  }
  throw new Error("Phản hồi STT không chứa đoạn phụ đề nào.");
}

export function startBrowserDictation({ language = "vi-VN", startTime = 0, onSegment, onError, onEnd }) {
  const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!SR) {
    throw new Error("Trình duyệt hiện tại không hỗ trợ Web Speech API (hãy dùng Chrome hoặc cấu hình Whisper API).");
  }
  const rec = new SR();
  rec.lang = language;
  rec.continuous = true;
  rec.interimResults = false;
  const startedAt = performance.now();

  rec.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (!event.results[i].isFinal) continue;
      const alt = event.results[i][0];
      const elapsed = (performance.now() - startedAt) / 1000;
      const end = Number((startTime + elapsed).toFixed(2));
      const start = Math.max(startTime, Number((end - 2.5).toFixed(2)));
      onSegment?.({
        id: `sub-${Date.now()}-${i}`,
        start,
        end: Math.max(start + 0.5, end),
        text: String(alt.transcript || "").trim(),
        speaker: "",
        confidence: typeof alt.confidence === "number" ? Number(alt.confidence.toFixed(2)) : null,
      });
    }
  };
  rec.onerror = (e) => onError?.(new Error(e.error || "Lỗi nhận dạng giọng nói"));
  rec.onend = () => onEnd?.();
  rec.start();
  return () => {
    try { rec.stop(); } catch {}
  };
}
