import { evaluateClipAnimatedValues } from "../animation/keyframe-engine.js";
import { buildCssFilterString, WebGLColorRenderer } from "../color/color-engine.js";
import {
  applyPostEffectsToCanvas,
  computeMotionEffectTransform,
  getBlurFromEffects,
} from "../effects/effects-engine.js";
import {
  evaluateActiveTransition,
  renderTransitionComposite,
} from "../transitions/transition-engine.js";
import { renderTextClipToCanvas } from "../text/text-engine.js";

export function computeContainRect(srcW, srcH, dstW, dstH) {
  const sw = srcW > 0 ? srcW : dstW;
  const sh = srcH > 0 ? srcH : dstH;
  const scale = Math.min(dstW / sw, dstH / sh);
  const w = sw * scale;
  const h = sh * scale;
  return { x: (dstW - w) / 2, y: (dstH - h) / 2, width: w, height: h };
}

export class RenderPipeline {
  constructor() {
    this.webglColor = new WebGLColorRenderer();
    this.offscreenA = typeof document !== "undefined" ? document.createElement("canvas") : null;
    this.offscreenB = typeof document !== "undefined" ? document.createElement("canvas") : null;
    this.beforeAfterRaw = false;
  }

  renderVisualClipToContext(ctx, width, height, sourceEl, srcW, srcH, clip, localTime) {
    const anim = evaluateClipAnimatedValues(clip, localTime);
    const motion = computeMotionEffectTransform(clip.effects, localTime, clip.duration);
    const blurPx = getBlurFromEffects(clip.effects, anim.blur);

    let gradedSource = sourceEl;
    let cssFilter = "none";

    if (!this.beforeAfterRaw && clip.colorAdjustment?.enabled !== false) {
      const glOut = this.webglColor.render(sourceEl, srcW || width, srcH || height, clip.colorAdjustment);
      if (glOut) {
        gradedSource = glOut;
      } else {
        cssFilter = buildCssFilterString(clip.colorAdjustment);
      }
    }

    if (blurPx > 0.05) {
      cssFilter = cssFilter === "none" ? `blur(${blurPx.toFixed(1)}px)` : `${cssFilter} blur(${blurPx.toFixed(1)}px)`;
    }

    const rect = computeContainRect(srcW, srcH, width, height);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, anim.opacity));
    if (cssFilter !== "none" && "filter" in ctx) {
      ctx.filter = cssFilter;
    }

    const cx = width / 2 + anim.positionX + motion.dx;
    const cy = height / 2 + anim.positionY + motion.dy;
    const rotRad = ((anim.rotation + motion.angleDeg) * Math.PI) / 180;

    ctx.translate(cx, cy);
    ctx.rotate(rotRad);
    ctx.scale(anim.scaleX * motion.scale, anim.scaleY * motion.scale);
    ctx.drawImage(gradedSource, rect.x - width / 2, rect.y - height / 2, rect.width, rect.height);
    ctx.restore();

    applyPostEffectsToCanvas(ctx, width, height, clip.effects, localTime);
  }

  renderTextOverlays(ctx, width, height, clips, tracks, time) {
    const trackMap = new Map((tracks || []).map((t) => [t.id, t]));
    const activeTexts = (clips || [])
      .filter((c) => {
        if (c.media_type !== "text" && c.media_type !== "subtitle") return false;
        if (c.visible === false) return false;
        const tr = trackMap.get(c.track_id);
        if (tr && tr.visible === false) return false;
        return time >= c.start && time < c.start + c.duration;
      })
      .sort((a, b) => {
        const oa = trackMap.get(a.track_id)?.order ?? 0;
        const ob = trackMap.get(b.track_id)?.order ?? 0;
        return ob - oa;
      });

    const boxes = [];
    for (const clip of activeTexts) {
      const localTime = time - clip.start;
      const anim = evaluateClipAnimatedValues(clip, localTime);
      const style = clip.textStyle || clip.text_style || { content: clip.name };
      const box = renderTextClipToCanvas(ctx, width, height, style, anim);
      boxes.push({ clipId: clip.id, ...box });
    }
    return boxes;
  }

  renderComposite({
    ctx,
    width,
    height,
    background = "#000000",
    clips,
    tracks,
    transitions,
    time,
    resolveSource,
  }) {
    ctx.save();
    ctx.fillStyle = background || "#000000";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    const activeTr = evaluateActiveTransition(transitions, clips, time);
    if (activeTr && this.offscreenA && this.offscreenB) {
      const { transition, fromClip, toClip, progress } = activeTr;
      this.offscreenA.width = width;
      this.offscreenA.height = height;
      this.offscreenB.width = width;
      this.offscreenB.height = height;
      const ctxA = this.offscreenA.getContext("2d");
      const ctxB = this.offscreenB.getContext("2d");
      ctxA.clearRect(0, 0, width, height);
      ctxB.clearRect(0, 0, width, height);

      const srcA = resolveSource(fromClip);
      const srcB = resolveSource(toClip);
      if (srcA?.el) {
        this.renderVisualClipToContext(ctxA, width, height, srcA.el, srcA.w, srcA.h, fromClip, Math.max(0, time - fromClip.start));
      }
      if (srcB?.el) {
        this.renderVisualClipToContext(ctxB, width, height, srcB.el, srcB.w, srcB.h, toClip, Math.max(0, time - toClip.start));
      }
      renderTransitionComposite(ctx, width, height, this.offscreenA, this.offscreenB, transition, progress);
    } else {
      const trackMap = new Map((tracks || []).map((t) => [t.id, t]));
      const activeVisuals = (clips || [])
        .filter((c) => {
          const isVis = c.media_type === "video" || c.media_type === "image" || c.media_type === "overlay";
          if (!isVis || c.visible === false) return false;
          const tr = trackMap.get(c.track_id);
          if (tr && tr.visible === false) return false;
          return time >= c.start && time < c.start + c.duration;
        })
        .sort((a, b) => {
          const oa = trackMap.get(a.track_id)?.order ?? 0;
          const ob = trackMap.get(b.track_id)?.order ?? 0;
          return ob - oa;
        });

      for (const clip of activeVisuals) {
        const src = resolveSource(clip);
        if (src?.el) {
          this.renderVisualClipToContext(ctx, width, height, src.el, src.w, src.h, clip, time - clip.start);
        }
      }
    }

    return this.renderTextOverlays(ctx, width, height, clips, tracks, time);
  }

  destroy() {
    this.webglColor?.destroy();
  }
}
