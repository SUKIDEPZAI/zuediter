export const TRANSITION_PRESETS = {
  fadeIn: {
    duration: 240,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [{ opacity: 0 }, { opacity: 1 }],
  },
  fadeOut: {
    duration: 180,
    easing: "ease-out",
    keyframes: () => [{ opacity: 1 }, { opacity: 0 }],
  },
  slideLeft: {
    duration: 240,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `translate3d(${Math.round(24 * k)}px, 0, 0)` },
      { opacity: 1, transform: "translate3d(0, 0, 0)" },
    ],
  },
  slideRight: {
    duration: 240,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `translate3d(${Math.round(-24 * k)}px, 0, 0)` },
      { opacity: 1, transform: "translate3d(0, 0, 0)" },
    ],
  },
  slideUp: {
    duration: 240,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `translate3d(0, ${Math.round(18 * k)}px, 0)` },
      { opacity: 1, transform: "translate3d(0, 0, 0)" },
    ],
  },
  slideDown: {
    duration: 240,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `translate3d(0, ${Math.round(-18 * k)}px, 0)` },
      { opacity: 1, transform: "translate3d(0, 0, 0)" },
    ],
  },
  scaleIn: {
    duration: 240,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `scale(${(1 - 0.06 * k).toFixed(3)})` },
      { opacity: 1, transform: "scale(1)" },
    ],
  },
  scaleOut: {
    duration: 180,
    easing: "ease-in",
    keyframes: (k = 1) => [
      { opacity: 1, transform: "scale(1)" },
      { opacity: 0, transform: `scale(${(1 - 0.05 * k).toFixed(3)})` },
    ],
  },
  zoomIn: {
    duration: 260,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `scale(${(1 - 0.12 * k).toFixed(3)})` },
      { opacity: 1, transform: "scale(1)" },
    ],
  },
  zoomOut: {
    duration: 180,
    easing: "ease-out",
    keyframes: (k = 1) => [
      { opacity: 1, transform: "scale(1)" },
      { opacity: 0, transform: `scale(${(1 + 0.06 * k).toFixed(3)})` },
    ],
  },
  blurIn: {
    duration: 280,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1, mobile = false) =>
      mobile
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, filter: `blur(${(6 * k).toFixed(1)}px)`, transform: "scale(0.985)" },
            { opacity: 1, filter: "blur(0px)", transform: "scale(1)" },
          ],
  },
  blurOut: {
    duration: 180,
    easing: "ease-out",
    keyframes: (k = 1, mobile = false) =>
      mobile
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 1, filter: "blur(0px)" },
            { opacity: 0, filter: `blur(${(4 * k).toFixed(1)}px)` },
          ],
  },
  flip: {
    duration: 320,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `perspective(600px) rotateX(${Math.round(14 * k)}deg)` },
      { opacity: 1, transform: "perspective(600px) rotateX(0deg)" },
    ],
  },
  rotateIn: {
    duration: 280,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `rotate(${(-4 * k).toFixed(1)}deg) scale(0.96)` },
      { opacity: 1, transform: "rotate(0deg) scale(1)" },
    ],
  },
  elasticIn: {
    duration: 380,
    easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `translate3d(0, ${Math.round(14 * k)}px, 0) scale(0.95)` },
      { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
    ],
  },
  smoothReveal: {
    duration: 280,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `translate3d(0, ${Math.round(10 * k)}px, 0)` },
      { opacity: 1, transform: "translate3d(0, 0, 0)" },
    ],
  },
  staggerReveal: {
    duration: 280,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `translate3d(0, ${Math.round(14 * k)}px, 0) scale(0.97)` },
      { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
    ],
  },
  morphTransition: {
    duration: 280,
    easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    keyframes: (k = 1) => [
      { opacity: 0, transform: `scale(${(1 - 0.04 * k).toFixed(3)})`, borderRadius: "16px" },
      { opacity: 1, transform: "scale(1)", borderRadius: "8px" },
    ],
  },
  crossfade: {
    duration: 220,
    easing: "ease-in-out",
    keyframes: () => [{ opacity: 0.15 }, { opacity: 1 }],
  },
};

export const CONTENT_TRANSITION_MAP = {
  "media->text": { enter: "slideLeft", cardPreset: "staggerReveal" },
  "media->subtitle": { enter: "slideLeft", cardPreset: "staggerReveal" },
  "text->audio": { enter: "blurIn", cardPreset: "fadeIn" },
  "subtitle->audio": { enter: "blurIn", cardPreset: "fadeIn" },
  "audio->effect": { enter: "scaleIn", cardPreset: "staggerReveal" },
  "audio->ai": { enter: "scaleIn", cardPreset: "staggerReveal" },
  "effect->overlay": { enter: "crossfade", cardPreset: "smoothReveal" },
  "overlay->media": { enter: "smoothReveal", cardPreset: "staggerReveal" },
  "ai->media": { enter: "slideRight", cardPreset: "staggerReveal" },
};

export function resolveContentTransition(fromPanel, toPanel) {
  const key = `${fromPanel}->${toPanel}`;
  if (CONTENT_TRANSITION_MAP[key]) {
    return CONTENT_TRANSITION_MAP[key];
  }
  return { enter: "smoothReveal", cardPreset: "staggerReveal" };
}
