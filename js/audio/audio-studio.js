import { evaluateKeyframeProperty } from "../animation/keyframe-engine.js";

export function computeEffectiveClipGain(clip, track, anySolo, localTime) {
  if (!clip || clip.visible === false || clip.audioSettings?.muted) return 0;
  if (track?.muted) return 0;
  if (anySolo && !track?.solo) return 0;

  const aud = clip.audioSettings || {};
  const baseVol = evaluateKeyframeProperty(clip.keyframes, "volume", localTime, clip.volume ?? 1);
  const gain = Number.isFinite(aud.gain) ? aud.gain : 1;
  let fadeMult = 1;

  const fadeIn = Math.max(0, Number(aud.fadeIn) || 0);
  const fadeOut = Math.max(0, Number(aud.fadeOut) || 0);
  if (fadeIn > 0 && localTime < fadeIn) {
    fadeMult *= Math.max(0, Math.min(1, localTime / fadeIn));
  }
  const timeRemaining = Math.max(0, clip.duration - localTime);
  if (fadeOut > 0 && timeRemaining < fadeOut) {
    fadeMult *= Math.max(0, Math.min(1, timeRemaining / fadeOut));
  }

  return Math.max(0, Math.min(2, baseVol * gain * fadeMult));
}

export class AudioStudio {
  constructor({ assetManager }) {
    this.assets = assetManager;
    this.ctx = null;
    this.masterGain = null;
    this.nodes = new Map(); // clipId -> { audioEl, source, gain, panner, eqLow, eqMid, eqHigh, comp, url }
    this.muted = false;
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 1;
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  setMasterMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : 1, this.ctx.currentTime);
    }
  }

  getOrCreateChain(clip, url) {
    const existing = this.nodes.get(clip.id);
    if (existing && existing.url === url) return existing;

    if (existing) {
      this.disposeClipNode(clip.id);
    }

    const ctx = this.ensureContext();
    if (!ctx) return null;

    const audioEl = document.createElement("audio");
    audioEl.preload = "auto";
    audioEl.crossOrigin = "anonymous";
    audioEl.src = url;

    const source = ctx.createMediaElementSource(audioEl);
    const eqLow = ctx.createBiquadFilter();
    eqLow.type = "lowshelf";
    eqLow.frequency.value = 180;

    const eqMid = ctx.createBiquadFilter();
    eqMid.type = "peaking";
    eqMid.frequency.value = 1000;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = "highshelf";
    eqHigh.frequency.value = 4500;

    const comp = ctx.createDynamicsCompressor();
    const panner = ctx.createStereoPanner();
    const gain = ctx.createGain();

    source.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(comp);
    comp.connect(panner);
    panner.connect(gain);
    gain.connect(this.masterGain);

    const chain = { audioEl, source, eqLow, eqMid, eqHigh, comp, panner, gain, url };
    this.nodes.set(clip.id, chain);
    return chain;
  }

  sync(clips, tracks, time, playing) {
    const trackMap = new Map((tracks || []).map((t) => [t.id, t]));
    const anySolo = (tracks || []).some((t) => t.track_type === "audio" && t.solo);
    const activeIds = new Set();

    for (const clip of clips || []) {
      if (clip.media_type !== "audio" && clip.kind !== "audio") continue;
      if (time < clip.start || time >= clip.start + clip.duration) continue;

      const asset = this.assets.get(clip.asset_id);
      if (!asset || asset.missing || !asset.url) continue;

      activeIds.add(clip.id);
      const track = trackMap.get(clip.track_id);
      const chain = this.getOrCreateChain(clip, asset.url);
      if (!chain) continue;

      const localTime = time - clip.start;
      const targetSourceTime = Math.max(0, (clip.source_start || 0) + localTime * (clip.speed || 1));
      const effectiveGain = computeEffectiveClipGain(clip, track, anySolo, localTime);
      const aud = clip.audioSettings || {};

      chain.gain.gain.setValueAtTime(effectiveGain, this.ctx.currentTime);
      chain.panner.pan.setValueAtTime(Math.max(-1, Math.min(1, aud.pan || 0)), this.ctx.currentTime);
      chain.eqLow.gain.setValueAtTime(aud.eqLow || 0, this.ctx.currentTime);
      chain.eqMid.gain.setValueAtTime(aud.eqMid || 0, this.ctx.currentTime);
      chain.eqHigh.gain.setValueAtTime(aud.eqHigh || 0, this.ctx.currentTime);
      chain.audioEl.playbackRate = clip.speed || 1;

      if (chain.audioEl.readyState >= 1 && Math.abs(chain.audioEl.currentTime - targetSourceTime) > (playing ? 0.35 : 0.05)) {
        try {
          chain.audioEl.currentTime = targetSourceTime;
        } catch {}
      }

      if (playing) {
        if (chain.audioEl.paused && chain.audioEl.readyState >= 2) {
          chain.audioEl.play().catch(() => {});
        }
      } else if (!chain.audioEl.paused) {
        chain.audioEl.pause();
      }
    }

    // Pause any non-active audio chains
    for (const [id, chain] of this.nodes.entries()) {
      if (!activeIds.has(id) && !chain.audioEl.paused) {
        chain.audioEl.pause();
      }
    }
  }

  pauseAll() {
    for (const chain of this.nodes.values()) {
      if (!chain.audioEl.paused) chain.audioEl.pause();
    }
  }

  disposeClipNode(clipId) {
    const chain = this.nodes.get(clipId);
    if (!chain) return;
    try {
      chain.audioEl.pause();
      chain.audioEl.removeAttribute("src");
      chain.audioEl.load();
      chain.source.disconnect();
      chain.gain.disconnect();
    } catch {}
    this.nodes.delete(clipId);
  }

  destroy() {
    for (const id of [...this.nodes.keys()]) {
      this.disposeClipNode(id);
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
