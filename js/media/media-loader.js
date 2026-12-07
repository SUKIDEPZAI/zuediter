const EXT_MAP = {
  mp4: { kind: "video", mime: "video/mp4" },
  m4v: { kind: "video", mime: "video/mp4" },
  webm: { kind: "video", mime: "video/webm" },
  mov: { kind: "video", mime: "video/quicktime" },
  mkv: { kind: "video", mime: "video/x-matroska" },
  mp3: { kind: "audio", mime: "audio/mpeg" },
  wav: { kind: "audio", mime: "audio/wav" },
  ogg: { kind: "audio", mime: "audio/ogg" },
  aac: { kind: "audio", mime: "audio/aac" },
  m4a: { kind: "audio", mime: "audio/mp4" },
  flac: { kind: "audio", mime: "audio/flac" },
  png: { kind: "image", mime: "image/png" },
  jpg: { kind: "image", mime: "image/jpeg" },
  jpeg: { kind: "image", mime: "image/jpeg" },
  webp: { kind: "image", mime: "image/webp" },
  gif: { kind: "image", mime: "image/gif" },
};

export function validateMediaFile(file) {
  if (!file || typeof file.name !== "string") {
    return { valid: false, error: "Tệp không hợp lệ" };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, error: `Tệp "${file.name}" rỗng (0 byte)` };
  }

  const rawType = (file.type || "").toLowerCase();
  let kind = null;
  let mimeType = rawType;

  if (rawType.startsWith("video/")) kind = "video";
  else if (rawType.startsWith("audio/")) kind = "audio";
  else if (rawType.startsWith("image/")) kind = "image";

  if (!kind) {
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    const mapped = EXT_MAP[ext];
    if (mapped) {
      kind = mapped.kind;
      mimeType = mimeType || mapped.mime;
    }
  }

  if (!kind) {
    return { valid: false, error: `Định dạng tệp "${file.name}" chưa được hỗ trợ` };
  }

  return {
    valid: true,
    kind,
    mimeType: mimeType || `${kind}/*`,
    size: file.size,
  };
}

export function probeMediaMetadata(url, kind, { documentRef = globalThis.document, timeoutMs = 15000 } = {}) {
  if (!url || !documentRef) {
    return Promise.resolve({
      duration: null,
      defaultClipDuration: kind === "image" ? 5 : null,
      width: null,
      height: null,
      hasAudio: kind === "audio" ? true : null,
      status: kind === "image" ? "ready" : "unknown",
      error: null,
    });
  }

  if (kind === "image") {
    return new Promise((resolve) => {
      const img = documentRef.createElement("img");
      let settled = false;
      const timer = setTimeout(
        () => finish({ duration: null, defaultClipDuration: 5, width: null, height: null, hasAudio: false, status: "timeout", error: "Hết thời gian đọc ảnh" }),
        timeoutMs
      );
      const finish = (meta) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        img.removeAttribute("src");
        resolve(meta);
      };
      img.onload = () =>
        finish({
          duration: null,
          defaultClipDuration: 5,
          width: img.naturalWidth || null,
          height: img.naturalHeight || null,
          hasAudio: false,
          status: "ready",
          error: null,
        });
      img.onerror = () =>
        finish({
          duration: null,
          defaultClipDuration: 5,
          width: null,
          height: null,
          hasAudio: false,
          status: "error",
          error: "Không đọc được tệp hình ảnh",
        });
      img.src = url;
    });
  }

  return new Promise((resolve) => {
    const el = documentRef.createElement(kind === "audio" ? "audio" : "video");
    el.preload = "metadata";
    let settled = false;
    const timer = setTimeout(
      () =>
        finish({
          duration: null,
          width: null,
          height: null,
          hasAudio: kind === "audio",
          status: "timeout",
          error: "Hết thời gian đọc metadata (có thể thử lại)",
        }),
      timeoutMs
    );
    const finish = (meta) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.onloadedmetadata = null;
      el.onerror = null;
      el.removeAttribute("src");
      if (typeof el.load === "function") el.load();
      resolve(meta);
    };
    el.onloadedmetadata = () => {
      const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
      const width = kind === "video" && el.videoWidth > 0 ? el.videoWidth : null;
      const height = kind === "video" && el.videoHeight > 0 ? el.videoHeight : null;
      finish({
        duration,
        width,
        height,
        hasAudio: kind === "audio" ? true : null,
        status: duration !== null ? "ready" : "error",
        error: duration !== null ? null : "Không xác định được thời lượng media",
      });
    };
    el.onerror = () =>
      finish({
        duration: null,
        width: null,
        height: null,
        hasAudio: kind === "audio",
        status: "error",
        error: "Không giải mã được metadata của tệp media",
      });
    el.src = url;
  });
}
