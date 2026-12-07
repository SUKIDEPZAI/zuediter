export const DEFAULT_TEXT_STYLE = {
  content: "Văn bản mới",
  fontFamily: "DM Sans, sans-serif",
  fontSize: 48,
  fontWeight: 700,
  italic: false,
  color: "#ffffff",
  align: "center",
  lineHeight: 1.25,
  letterSpacing: 0,
  textTransform: "none",
  strokeColor: "#000000",
  strokeWidth: 0,
  shadowColor: "#000000",
  shadowBlur: 0,
  bgColor: "#000000",
  bgOpacity: 0,
  padding: 12,
  borderRadius: 8,
  glowBlur: 0,
};

export const FONT_FAMILIES = [
  "DM Sans, sans-serif",
  "Manrope, sans-serif",
  "Arial, sans-serif",
  "Georgia, serif",
  "Courier New, monospace",
  "Tahoma, sans-serif",
];

export function applyTextTransform(text, mode = "none") {
  const str = String(text || "");
  if (mode === "uppercase") return str.toUpperCase();
  if (mode === "lowercase") return str.toLowerCase();
  if (mode === "capitalize") {
    return str.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  }
  return str;
}

export function wrapTextLines(ctx, text, maxWidth) {
  const paragraphs = String(text || "").split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push("");
      continue;
    }
    const words = para.split(/\s+/);
    let current = "";
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [""];
}

export function renderTextClipToCanvas(ctx, canvasWidth, canvasHeight, styleInput = {}, anim = {}) {
  const s = { ...DEFAULT_TEXT_STYLE, ...styleInput };
  const fontSize = Math.max(10, Number(s.fontSize) || 48);
  const lineH = fontSize * (Number(s.lineHeight) || 1.25);
  const fontStyle = s.italic ? "italic " : "";
  const fontWeight = s.fontWeight || 700;
  const fontStr = `${fontStyle}${fontWeight} ${fontSize}px ${s.fontFamily || "DM Sans, sans-serif"}`;

  ctx.save();
  ctx.font = fontStr;
  ctx.textBaseline = "middle";
  ctx.textAlign = s.align || "center";

  const transformedText = applyTextTransform(s.content, s.textTransform);
  const maxBoxWidth = Math.max(120, canvasWidth * 0.85);
  const lines = wrapTextLines(ctx, transformedText, maxBoxWidth);

  let maxLineW = 0;
  for (const line of lines) {
    maxLineW = Math.max(maxLineW, ctx.measureText(line).width);
  }

  const pad = Math.max(0, Number(s.padding) || 0);
  const boxW = maxLineW + pad * 2;
  const boxH = lines.length * lineH + pad * 2;

  const cx = canvasWidth / 2 + (anim.positionX ?? 0);
  const cy = canvasHeight / 2 + (anim.positionY ?? 0);
  const sx = anim.scaleX ?? 1;
  const sy = anim.scaleY ?? 1;
  const rotRad = ((anim.rotation ?? 0) * Math.PI) / 180;

  ctx.globalAlpha = Math.max(0, Math.min(1, anim.opacity ?? 1));
  ctx.translate(cx, cy);
  ctx.rotate(rotRad);
  ctx.scale(sx, sy);

  // Background box
  if ((s.bgOpacity || 0) > 0.01) {
    ctx.save();
    ctx.globalAlpha *= Math.max(0, Math.min(1, s.bgOpacity));
    ctx.fillStyle = s.bgColor || "#000000";
    const r = Math.min(Number(s.borderRadius) || 0, boxW / 2, boxH / 2);
    roundRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, r);
    ctx.fill();
    ctx.restore();
  }

  // Shadow or glow
  if ((s.glowBlur || 0) > 0) {
    ctx.shadowColor = s.color || "#ffffff";
    ctx.shadowBlur = Number(s.glowBlur);
  } else if ((s.shadowBlur || 0) > 0) {
    ctx.shadowColor = s.shadowColor || "rgba(0,0,0,0.8)";
    ctx.shadowBlur = Number(s.shadowBlur);
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
  }

  const alignX = s.align === "left" ? -boxW / 2 + pad : s.align === "right" ? boxW / 2 - pad : 0;
  const startY = -((lines.length - 1) * lineH) / 2;

  for (let i = 0; i < lines.length; i++) {
    const y = startY + i * lineH;
    if ((s.strokeWidth || 0) > 0) {
      ctx.lineWidth = Number(s.strokeWidth) * 2;
      ctx.strokeStyle = s.strokeColor || "#000000";
      ctx.lineJoin = "round";
      ctx.strokeText(lines[i], alignX, y);
    }
    ctx.fillStyle = s.color || "#ffffff";
    ctx.fillText(lines[i], alignX, y);
  }

  ctx.restore();
  return { cx, cy, width: boxW * Math.abs(sx), height: boxH * Math.abs(sy), rotation: anim.rotation ?? 0 };
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
