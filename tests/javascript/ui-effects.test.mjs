import test from "node:test";
import assert from "node:assert/strict";
import { UIEffectsConfigStore } from "../../js/effects/effects-config.js";
import { AnimationManager } from "../../js/effects/animation-manager.js";
import { resolveContentTransition, TRANSITION_PRESETS } from "../../js/effects/transition-presets.js";
import { captureFlipSnapshot, computeFlipDelta, playFlipAnimation } from "../../js/effects/flip-animation.js";
import { animateStagger } from "../../js/effects/stagger-animation.js";
import { VisibilityManager } from "../../js/effects/visibility-manager.js";
import { UITransitionEngine } from "../../js/effects/ui-transition-engine.js";
import { InteractionEffects } from "../../js/effects/interaction-effects.js";
import { shouldReduceMotion } from "../../js/utils/reduced-motion.js";

function makeFakeElement(rect = { left: 0, top: 0, width: 100, height: 60 }) {
  const animations = [];
  return {
    _rect: rect,
    _animations: animations,
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    },
    getBoundingClientRect() { return this._rect; },
    animate(keyframes, opts) {
      let cancelled = false;
      const anim = {
        keyframes,
        opts,
        get cancelled() { return cancelled; },
        finished: Promise.resolve(),
        cancel() { cancelled = true; },
      };
      animations.push(anim);
      return anim;
    },
  };
}

test("resolveContentTransition selects distinct transitions for Media->Text and Text->Audio", () => {
  const m2t = resolveContentTransition("media", "text");
  const t2a = resolveContentTransition("text", "audio");
  assert.equal(m2t.enter, "slideLeft");
  assert.equal(m2t.cardPreset, "staggerReveal");
  assert.equal(t2a.enter, "blurIn");
  assert.notEqual(m2t.enter, t2a.enter);
  assert.ok(Object.keys(TRANSITION_PRESETS).length >= 13);
});

test("UITransitionEngine cancels previous animations on rapid tab switches and honors Reduced Motion", () => {
  const store = new UIEffectsConfigStore({ storage: { getItem: () => null, setItem() {} } });
  const am = new AnimationManager({ configStore: store });
  const engine = new UITransitionEngine({ configStore: store, animationManager: am });

  const panel = makeFakeElement();
  const cards = [makeFakeElement(), makeFakeElement(), makeFakeElement()];
  engine.transitionPanel("media", "text", panel, cards);
  assert.equal(panel._animations.length, 1);
  assert.equal(cards[0]._animations.length, 1);
  assert.equal(cards[1]._animations[0].opts.delay, 38);

  // Rapid switch cancels in-flight animations before starting next
  engine.transitionPanel("text", "audio", panel, cards);
  assert.equal(panel._animations[0].cancelled, true);

  // Reduced motion disables animations cleanly
  store.save({ reducedMotion: "on" });
  assert.equal(shouldReduceMotion(store.get()), true);
  engine.transitionPanel("audio", "effect", panel, cards);
  assert.equal(panel._animations.length, 2);
});

test("FLIP animation computes exact deltas and animates cards without altering order", () => {
  const store = new UIEffectsConfigStore({ storage: { getItem: () => null, setItem() {} } });
  const am = new AnimationManager({ configStore: store });
  const c1 = makeFakeElement({ left: 10, top: 20, width: 120, height: 80 });
  const c2 = makeFakeElement({ left: 140, top: 20, width: 120, height: 80 });

  const first = captureFlipSnapshot([c1, c2]);
  c1._rect = { left: 140, top: 20, width: 120, height: 80 };
  c2._rect = { left: 10, top: 20, width: 120, height: 80 };

  const delta1 = computeFlipDelta(first.get(c1), c1.getBoundingClientRect());
  assert.equal(delta1.dx, -130);

  const movedCount = playFlipAnimation([c1, c2], first, { animationManager: am });
  assert.equal(movedCount, 2);
  assert.equal(c1._animations.length, 1);
  assert.equal(c2._animations.length, 1);
});

test("VisibilityManager saves UI state on hidden, runs FLIP/stagger once on visible, and skips when exporting/dragging", () => {
  const store = new UIEffectsConfigStore({ storage: { getItem: () => null, setItem() {} } });
  const am = new AnimationManager({ configStore: store });
  const listeners = new Map();
  let visState = "visible";
  const mockDoc = {
    get visibilityState() { return visState; },
    addEventListener(n, fn) { listeners.set(n, fn); },
    removeEventListener(n) { listeners.delete(n); },
  };

  const container = makeFakeElement();
  const cards = [makeFakeElement(), makeFakeElement()];
  let restoredState = null;
  let busy = false;

  const vm = new VisibilityManager({
    doc: mockDoc,
    configStore: store,
    animationManager: am,
    getUiState: () => ({ activePanel: "media", scrollTop: 120 }),
    restoreUiState: (s) => { restoredState = s; },
    getCardElements: () => cards,
    getReturnContainer: () => container,
    isBusy: () => busy,
    minAwayMs: 0,
  });
  vm.init();

  // Leave to YouTube (hidden) then return (visible)
  visState = "hidden";
  listeners.get("visibilitychange")();
  visState = "visible";
  listeners.get("visibilitychange")();

  assert.deepEqual(restoredState, { activePanel: "media", scrollTop: 120 });
  assert.equal(container._animations.length, 1);
  assert.equal(cards[0]._animations.length, 1);
  assert.equal(cards[1]._animations.length, 1);

  // Duplicate visible event without hidden should NOT re-trigger
  listeners.get("visibilitychange")();
  assert.equal(container._animations.length, 1);

  // While exporting/dragging (busy = true), return animation is skipped
  busy = true;
  visState = "hidden";
  listeners.get("visibilitychange")();
  visState = "visible";
  listeners.get("visibilitychange")();
  assert.equal(container._animations.length, 1);

  vm.destroy();
  assert.equal(listeners.size, 0);
});

test("animateStagger and InteractionEffects respect disabled config and clean up listeners", () => {
  const store = new UIEffectsConfigStore({ storage: { getItem: () => null, setItem() {} } });
  const am = new AnimationManager({ configStore: store });
  const cards = [makeFakeElement(), makeFakeElement()];
  assert.equal(animateStagger(cards, { animationManager: am }), 2);

  const listeners = new Map();
  let attrVal = null;
  const mockDoc = {
    documentElement: { setAttribute: (_k, v) => { attrVal = v; } },
    addEventListener(n, fn) { listeners.set(n, fn); },
    removeEventListener(n) { listeners.delete(n); },
  };
  const ie = new InteractionEffects({ doc: mockDoc, configStore: store });
  ie.init();
  assert.equal(attrVal, "auto");
  store.save({ enabled: false });
  assert.equal(attrVal, "off");
  ie.destroy();
  assert.equal(listeners.size, 0);
});
