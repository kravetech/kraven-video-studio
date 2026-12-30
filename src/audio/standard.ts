// House delivery profile for speech-led videos. Values apply equally to both
// orientations; effect gains are calibrated to the included sound assets.
export const AUDIO_STANDARD = Object.freeze({
  id: "speech-soft-v3",
  targetLufs: -16,
  toleranceLu: 1,
  masteringTruePeakDb: -1.5,
  maximumTruePeakDb: -1,
  loudnessRangeLu: 11,
  sampleRate: 48000,
  // Reviewed asset-specific amplitude defaults; final mix validation remains mandatory.
  sfx: Object.freeze({ whoosh: 3, hit: 1, tick: 1, glide: 1, tap: 1, land: 1, latch: 1, resolve: 1 }),
  // Per-cue amplitude ceiling; it is not a universal sound loudness target.
  maxCueGain: 4,
});

type Sound = keyof typeof AUDIO_STANDARD.sfx;
// scale applies only to the default gain: the defaults are calibrated against a
// voice at the delivery target, so a voice left at its recorded level needs
// them moved by the same gap (rawVoiceSfxScale). An explicit cue volume is a
// reviewed decision and is never rescaled.
export function sfxGain(sound: Sound, override?: number, scale = 1): number {
  if (!Object.hasOwn(AUDIO_STANDARD.sfx, sound)) throw new Error(`Unknown sound: ${sound}`);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("Sound scale must be a finite positive number.");
  const value = override ?? Math.min(AUDIO_STANDARD.sfx[sound] * scale, AUDIO_STANDARD.maxCueGain);
  if (!Number.isFinite(value) || value < 0 || value > AUDIO_STANDARD.maxCueGain) throw new Error(`Sound gain must be a finite value from 0 to ${AUDIO_STANDARD.maxCueGain}.`);
  return value;
}

// The factor that keeps default effects at their reviewed balance under a voice
// measured at voiceLufs instead of the target: the same dB gap, as amplitude.
export function rawVoiceSfxScale(voiceLufs: number): number {
  if (!Number.isFinite(voiceLufs)) throw new Error("Raw voice loudness must be a measured, finite LUFS value.");
  return 10 ** ((voiceLufs - AUDIO_STANDARD.targetLufs) / 20);
}

type Measurement = { input_i: string; input_tp: string; input_lra: string; input_thresh: string; target_offset: string };
export function loudnormFilter(measured?: Measurement): string {
  const standard = AUDIO_STANDARD;
  const base = `loudnorm=I=${standard.targetLufs}:TP=${standard.masteringTruePeakDb}:LRA=${standard.loudnessRangeLu}`;
  if (!measured) return `${base}:print_format=json`;
  for (const key of ["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"] as const) {
    if (!Number.isFinite(Number(measured[key]))) throw new Error(`Invalid loudness measurement: ${key}. Check the source audio.`);
  }
  return `${base}:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`;
}

export function audioChecks(integratedLufs: number, truePeakDb: number) {
  const standard = AUDIO_STANDARD;
  return {
    loudness: Number.isFinite(integratedLufs) && Math.abs(integratedLufs - standard.targetLufs) <= standard.toleranceLu,
    peak: Number.isFinite(truePeakDb) && truePeakDb <= standard.maximumTruePeakDb,
  };
}

// A master measured after normalization. headTruePeakDb and restTruePeakDb are
// the true peak of the first second and of everything after it, measured
// separately so an overshoot can be attributed rather than just reported. They
// are optional: a master shorter than that, or one whose peak is already within
// the ceiling, does not need them.
export type MasterAudioMeasurement = {
  integratedLufs: number;
  truePeakDb: number;
  // The voice was deliberately left at its recorded level for the owner's own
  // mix. Loudness is then reported, not enforced; the peak ceiling still is,
  // because clipping is damage whoever mixes afterwards.
  ownerMixed?: boolean;
  headTruePeakDb?: number;
  restTruePeakDb?: number;
};

const db = (value: number) => (Number.isFinite(value) ? value.toFixed(1) : String(value));

// Whether an assembled master may be delivered, and if not, why. Loudness and
// peak use the same contract as package validation; the extra work here is
// naming the cause when the only part over the ceiling is the opening second.
// Two-pass loudnorm runs in linear mode and its limiter has not primed at the
// start of the stream, so a loud transient there passes through ungoverned
// while the rest of the file is clamped exactly to the mastering ceiling. That
// is a real failure mode, not a rounding artefact, and the fix is head silence
// rather than a different target.
export function masterAudioVerdict(measurement: MasterAudioMeasurement) {
  const standard = AUDIO_STANDARD;
  const { integratedLufs, truePeakDb, headTruePeakDb, restTruePeakDb, ownerMixed = false } = measurement;
  const checks = audioChecks(integratedLufs, truePeakDb);
  const problems: string[] = [];
  // An unmeasurable number is a failure too, but saying it is "above the
  // ceiling" would misdescribe it and send someone hunting for a level.
  // Owner-mixed audio still has to be measurable: a report needs a number.
  if (ownerMixed && !Number.isFinite(integratedLufs)) problems.push("integrated loudness could not be measured from the written master");
  else if (!ownerMixed && !checks.loudness) {
    problems.push(Number.isFinite(integratedLufs)
      ? `integrated loudness ${db(integratedLufs)} LUFS is outside the delivery window of ${standard.targetLufs} ${String.fromCharCode(177)}${standard.toleranceLu} LU`
      : "integrated loudness could not be measured from the written master");
  }
  if (!checks.peak) {
    problems.push(Number.isFinite(truePeakDb)
      ? `true peak ${db(truePeakDb)} dBTP is above the ${standard.maximumTruePeakDb} dBTP delivery ceiling`
      : "true peak could not be measured from the written master");
  }
  const startOnly =
    !checks.peak &&
    Number.isFinite(headTruePeakDb as number) &&
    Number.isFinite(restTruePeakDb as number) &&
    (headTruePeakDb as number) > standard.maximumTruePeakDb &&
    (restTruePeakDb as number) <= standard.maximumTruePeakDb;
  const hint = startOnly
    ? `The overshoot is confined to the opening second: it measures ${db(headTruePeakDb as number)} dBTP there against ${db(restTruePeakDb as number)} dBTP across the rest of the master, which is within the ceiling. Two-pass loudnorm normalizes in linear mode and its limiter has not primed at the start of the stream, so a loud transient in the first second passes through ungoverned. The usual fix is more head silence before the first word: begin the first segment earlier inside the pause it already starts in, then assemble again.`
    : undefined;
  return { ok: problems.length === 0, loudness: checks.loudness, peak: checks.peak, ownerMixed, startOnly, problems, hint };
}
