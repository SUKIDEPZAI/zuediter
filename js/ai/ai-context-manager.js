export function buildSafeProjectContext(stateManager) {
  if (!stateManager) return null;
  const settings = stateManager.settings || { width: 1920, height: 1080, fps: 30, background: "#000000" };
  const tracks = stateManager.tracks || [];
  const clips = stateManager.clips || [];
  const selected = stateManager.selectedClip;

  return {
    projectName: stateManager.projectName,
    resolution: `${settings.width}x${settings.height}`,
    width: settings.width,
    height: settings.height,
    fps: settings.fps,
    duration: Number((stateManager.duration || 0).toFixed(2)),
    playhead: Number((stateManager.playhead || 0).toFixed(2)),
    trackCount: tracks.length,
    tracks: tracks.map((t) => ({
      id: t.id,
      name: t.name,
      type: t.track_type,
      locked: Boolean(t.locked),
      muted: Boolean(t.muted),
    })),
    clipCount: clips.length,
    clips: clips.slice(0, 60).map((c) => ({
      id: c.id,
      name: c.name,
      mediaType: c.media_type,
      trackId: c.track_id,
      start: Number(c.start.toFixed(2)),
      duration: Number(c.duration.toFixed(2)),
    })),
    selectedClip: selected
      ? {
          id: selected.id,
          name: selected.name,
          mediaType: selected.media_type,
          start: Number(selected.start.toFixed(2)),
          duration: Number(selected.duration.toFixed(2)),
        }
      : null,
  };
}
