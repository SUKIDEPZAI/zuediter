export function animateStagger(elements, {
  animationManager,
  preset = "staggerReveal",
  group = "stagger",
  staggerMs = 45,
  maxItems = 18,
  duration = 260,
} = {}) {
  const list = [...(elements || [])].slice(0, maxItems);
  if (!list.length || !animationManager) return 0;

  animationManager.cancelGroup(group);
  list.forEach((el, idx) => {
    animationManager.animate(el, preset, {
      group,
      delay: idx * staggerMs,
      duration,
    });
  });
  return list.length;
}
