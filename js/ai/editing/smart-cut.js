export function detectSilenceFromWaveform(waveformData, {
  clipStart = 0,
  sourceStart = 0,
  clipDuration = 5,
  amplitudeThreshold = 0.04,
  minSilenceDuration = 0.6,
} = {}) {
  if (!waveformData?.channels?.length) return [];
  const { peaksPerSecond, channels } = waveformData;
  const mins = channels[0].mins;
  const maxs = channels[0].maxs;

  const startBucket = Math.max(0, Math.floor(sourceStart * peaksPerSecond));
  const endBucket = Math.min(mins.length, Math.ceil((sourceStart + clipDuration) * peaksPerSecond));

  const silences = [];
  let silentStart = null;

  for (let b = startBucket; b < endBucket; b++) {
    const peak = Math.max(Math.abs(mins[b]), Math.abs(maxs[b]));
    const localTime = (b - startBucket) / peaksPerSecond;

    if (peak <= amplitudeThreshold) {
      if (silentStart === null) silentStart = localTime;
    } else if (silentStart !== null) {
      const dur = localTime - silentStart;
      if (dur >= minSilenceDuration) {
        silences.push({
          id: `sil-${silences.length + 1}`,
          start: Number((clipStart + silentStart).toFixed(2)),
          end: Number((clipStart + localTime).toFixed(2)),
          duration: Number(dur.toFixed(2)),
          selected: true,
        });
      }
      silentStart = null;
    }
  }

  if (silentStart !== null) {
    const dur = clipDuration - silentStart;
    if (dur >= minSilenceDuration) {
      silences.push({
        id: `sil-${silences.length + 1}`,
        start: Number((clipStart + silentStart).toFixed(2)),
        end: Number((clipStart + clipDuration).toFixed(2)),
        duration: Number(dur.toFixed(2)),
        selected: true,
      });
    }
  }

  return silences;
}
