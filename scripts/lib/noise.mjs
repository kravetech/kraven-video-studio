// Raw-footage noise assessment, run before any edit is planned.
//
// Measures the room tone in this recording against this recording's own speech,
// per octave band, and reports the margin between them. The useful question is
// never "is there noise" but "in which bands is the room close to or above the
// voice" — that is the only place a filter can help without costing speech.
//
// Room tone is also grouped into level regimes: a talking-head recording with a
// camera on the speaker and a camera on the desk usually has two different
// noise floors, and the hiss then steps at every cut between them. That step is
// invisible in a single whole-file measurement and obvious once the wordless
// runs are grouped by level.
//
// Every band is measured per 20 ms window and summarised by a trimmed energy
// mean, not by one RMS over a concatenation. RMS over a selection is dominated
// by its loudest moments, so a single table bump or plosive sets the answer for
// a whole recording; trimming the extremes first removes that sensitivity
// without giving up an energy measure.
//
// A chain is proposed only for bands that are actually broken, and the proposal
// is then measured: speech must come back unchanged within tolerance or the
// proposal is marked for review instead of handed over. Band energy is not a
// listening test. Whether a denoiser warbles on breaths is the owner's
// judgement, and this assessment never applies anything to an edit.
import { spawnSync } from "node:child_process";
import { snapshotFile } from "./render-record.mjs";

export const NOISE_VERSION = "noise-assess-v2";

// Octave-ish bands. The lowest one is where room rumble lives; 60-120 Hz holds
// a male fundamental, which is why nothing here proposes a corner above 120 Hz.
export const BANDS = Object.freeze([
  { id: "20-60", low: 20, high: 60, label: "20-60 Hz" },
  { id: "60-120", low: 60, high: 120, label: "60-120 Hz" },
  { id: "120-250", low: 120, high: 250, label: "120-250 Hz" },
  { id: "250-500", low: 250, high: 500, label: "250-500 Hz" },
  { id: "500-1k", low: 500, high: 1000, label: "500 Hz-1 kHz" },
  { id: "1k-2k", low: 1000, high: 2000, label: "1-2 kHz" },
  { id: "2k-4k", low: 2000, high: 4000, label: "2-4 kHz" },
  { id: "4k-8k", low: 4000, high: 8000, label: "4-8 kHz" },
]);

// High-pass corners this assessment is willing to propose. 120 Hz already sits
// on the male fundamental; above that a high-pass thins the voice instead of
// fixing the room, so the finding is reported rather than filtered.
const CORNERS = [60, 80, 100, 120];

// Below this, a band carries room and almost no voice. At or above it, a band
// carries the fundamental of a male speaking voice.
const VOICE_FLOOR = 60;

export const NOISE_DEFAULTS = Object.freeze({
  windowMs: 20,
  speechDropDb: 12, // a window this far below the speech reference is not speech
  quietRiseDb: 6, // a window this far above the floor reference is not room tone
  edgeTrimMs: 120, // discard run edges: word tails and breaths bleed in
  minRunMs: 300, // shorter runs are breaths and clicks, not room tone
  separationDb: 6, // speech must stand this far above the floor to be assessable
  minMarginDb: 8, // a band with less speech-to-room margin than this is broken
  // A band this far below the room's own broadband level holds under 1% of the
  // room's energy, so it cannot be what you hear however narrow its margin is.
  // Without this, a recording with nothing at all below 60 Hz gets told to
  // high-pass it, because the margin between two silent bands means nothing.
  irrelevantBelowDb: 20,
  minImprovementDb: 1, // a chain that measures less than this is not worth it
  regimeGapDb: 4, // room-tone levels this far apart are separate regimes
  minRegimeShare: 0.15, // each regime must hold this share of the room tone
  denoiseMarginDb: 14, // broadband margin under this after the high-pass
  denoiseNr: 12, // reviewed starting point; more trades artefacts for fractions
  // Measured on real speech, an 80 Hz 2-pole corner costs 0.3-0.7 dB in the
  // 60-120 Hz band and under 0.5 dB above it. 1 dB therefore accepts a
  // legitimate corner and still catches a chain that eats into the voice.
  speechToleranceDb: 1,
});

const NOT_A_LISTENING_TEST =
  "Band energy is not a listening test. These numbers establish where the room sits against the voice; whether a denoiser warbles on breaths or word tails is a listening judgement and stays with the owner.";

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const median = (values) => {
  const usable = values.filter(finite).sort((a, b) => a - b);
  if (!usable.length) return null;
  const middle = usable.length >> 1;
  return usable.length % 2 ? usable[middle] : (usable[middle - 1] + usable[middle]) / 2;
};
// Energy mean, for showing how far a plain RMS is pulled by loud windows.
const dbMean = (values) => {
  const usable = values.filter(finite);
  if (!usable.length) return null;
  return 10 * Math.log10(usable.reduce((sum, l) => sum + 10 ** (l / 10), 0) / usable.length);
};
// The headline statistic: drop the loudest and quietest tenth of the windows,
// then energy-average the rest. A plain RMS is set by a handful of loud
// windows, so one table bump decides the answer for a whole recording. A plain
// median is not an energy measure and reads low in the bottom bands, where a
// 20 ms window holds less than one cycle and its level swings with phase.
// Trimming first and averaging energy second avoids both.
export const trimmedDb = (values, trim = 0.1) => {
  const usable = values.filter(finite).sort((a, b) => a - b);
  if (!usable.length) return null;
  const drop = Math.floor(usable.length * trim);
  return dbMean(usable.length - 2 * drop >= 1 ? usable.slice(drop, usable.length - drop) : usable);
};
const percentile = (sorted, fraction) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * fraction)))];
const round = (value) => (finite(value) ? +value.toFixed(2) : null);

// Flat-passband band split: a cascaded 2-pole high-pass and low-pass pair.
// A biquad "bandpass" at Q below 1 has band-dependent insertion loss, which
// makes bands incomparable; a high-pass/low-pass pair is flat between the
// corners and rolls off at 24 dB/octave outside them.
const bandFilter = ({ low, high }) => `highpass=f=${low}:poles=2,highpass=f=${low}:poles=2,lowpass=f=${high}:poles=2,lowpass=f=${high}:poles=2`;

function probe(file) {
  const result = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,sample_rate,channels,duration:format=duration", "-of", "json", file], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`Source unreadable: ${result.stderr?.trim()}`);
  const meta = JSON.parse(result.stdout);
  const audio = meta.streams?.find((s) => s.codec_type === "audio");
  if (!audio) throw new Error("This source has no audio stream, so there is no room tone to assess.");
  const durationSec = [audio.duration, meta.format?.duration].map(Number).find((v) => finite(v) && v > 0);
  if (!finite(durationSec)) throw new Error("This source has no readable audio duration.");
  const sampleRate = Number(audio.sample_rate);
  if (!finite(sampleRate) || sampleRate < 8000) throw new Error(`Unusable audio sample rate: ${audio.sample_rate}.`);
  return { codec: audio.codec_name, sampleRate, channels: Number(audio.channels) || 1, durationSec };
}

// One decode: per-window RMS in dBFS, computed by ffmpeg and printed as text,
// so a long recording costs kilobytes instead of hundreds of megabytes.
function windowLevels(source, { rate, windowMs, window, chain, band }) {
  const samples = Math.round((rate * windowMs) / 1000);
  const filters = [
    `aresample=${rate}`,
    "aformat=channel_layouts=mono",
    chain,
    band ? bandFilter(band) : null,
    `asetnsamples=n=${samples}:p=0`,
    "astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=RMS_level",
    "ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-",
  ]
    .filter(Boolean)
    .join(",");
  const args = ["-v", "error", "-nostats", ...(window.startSec ? ["-ss", String(window.startSec)] : []), ...(window.durationSec ? ["-t", String(window.durationSec)] : []), "-i", source, "-map", "0:a", "-af", filters, "-f", "null", "-"];
  const result = spawnSync("ffmpeg", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (result.error) throw new Error(`ffmpeg could not run: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`ffmpeg noise analysis failed: ${result.stderr?.slice(-1200)}`);

  const levels = [];
  let index = null;
  for (const line of result.stdout.split("\n")) {
    const frame = /^frame:(\d+)\s/.exec(line);
    if (frame) {
      index = Number(frame[1]);
      continue;
    }
    const value = /^lavfi\.astats\.Overall\.RMS_level=(-?[\d.]+|-?inf|nan)$/.exec(line.trim());
    if (!value || index === null) continue;
    const raw = value[1].toLowerCase();
    // Digital silence reports -inf; -120 dB is below any real room tone and
    // keeps the window in the series instead of dropping it.
    levels[index] = raw === "-inf" ? -120 : finite(Number(raw)) ? Number(raw) : null;
  }
  if (levels.length < 50) throw new Error("This source has too little readable audio to assess (under one second).");
  return levels;
}

// ---- Where is speech and where is room tone -------------------------------
function classify(levels, settings, startSec) {
  const { windowMs, speechDropDb, quietRiseDb, edgeTrimMs, minRunMs, separationDb } = settings;
  const usable = levels.filter(finite);
  const sorted = [...usable].sort((a, b) => a - b);
  const speechRefDb = percentile(sorted, 0.95);
  const floorRefDb = percentile(sorted, 0.05);

  const at = (index) => startSec + (index * windowMs) / 1000;
  const collect = (predicate, trimMs) => {
    const spans = [];
    let start = null;
    levels.forEach((level, index) => {
      const hit = finite(level) && predicate(level);
      if (hit && start === null) start = index;
      if (!hit && start !== null) {
        spans.push([start, index]);
        start = null;
      }
    });
    if (start !== null) spans.push([start, levels.length]);
    const trim = Math.round(trimMs / windowMs);
    const minimum = Math.round(minRunMs / windowMs);
    return spans
      .map(([from, to]) => [from + trim, to - trim])
      .filter(([from, to]) => to - from >= minimum)
      .map(([from, to]) => ({ from, to, startSec: +at(from).toFixed(3), endSec: +at(to).toFixed(3), sec: +(((to - from) * windowMs) / 1000).toFixed(3), levelDb: round(trimmedDb(levels.slice(from, to))) }));
  };

  return {
    windowMs,
    windows: levels.length,
    speechRefDb: round(speechRefDb),
    floorRefDb: round(floorRefDb),
    separationDb: round(speechRefDb - floorRefDb),
    assessable: speechRefDb - floorRefDb >= separationDb,
    speech: collect((level) => level >= speechRefDb - speechDropDb, 60),
    quiet: collect((level) => level <= floorRefDb + quietRiseDb, edgeTrimMs),
  };
}

// ---- One noise floor, or several? -----------------------------------------
// Grouped on one measurement at a time. Broadband level is the obvious choice
// and often the wrong one: two camera positions can sit 4 dB apart broadband
// while differing 15 dB at 20-60 Hz, because a fan is nearly all rumble. The
// caller tries every band and keeps the split that separates most clearly.
export function splitRegimes(runs, { regimeGapDb, minRegimeShare }, levelOf = (run) => run.levelDb) {
  const total = runs.reduce((sum, r) => sum + r.sec, 0);
  if (!total) return [];
  let groups = [[...runs].filter((run) => finite(levelOf(run))).sort((a, b) => levelOf(a) - levelOf(b))];
  if (!groups[0].length) return [];
  // At most two splits: three regimes is already as much as an editor can act
  // on, and a finer split starts describing individual pauses.
  for (let pass = 0; pass < 2; pass++) {
    let best = null;
    groups.forEach((group, groupIndex) => {
      for (let i = 1; i < group.length; i++) {
        const gap = levelOf(group[i]) - levelOf(group[i - 1]);
        if (gap < regimeGapDb) continue;
        const below = group.slice(0, i).reduce((sum, r) => sum + r.sec, 0);
        const above = group.slice(i).reduce((sum, r) => sum + r.sec, 0);
        if (below / total < minRegimeShare || above / total < minRegimeShare) continue;
        if (!best || gap > best.gap) best = { groupIndex, i, gap };
      }
    });
    if (!best) break;
    const group = groups[best.groupIndex];
    groups.splice(best.groupIndex, 1, group.slice(0, best.i), group.slice(best.i));
  }
  return groups.map((group, index) => ({
    id: `regime-${index + 1}`,
    levelDb: round(median(group.map((r) => r.levelDb))),
    keyLevelDb: round(median(group.map(levelOf))),
    totalSec: +group.reduce((sum, r) => sum + r.sec, 0).toFixed(3),
    runs: [...group].sort((a, b) => a.startSec - b.startSec),
  }));
}

// Try broadband and every band; keep the split that finds the most regimes,
// and among those the one separated by the widest gap. Reporting which
// measurement separated them is part of the finding.
function bestSplit(runs, settings, bands) {
  const keys = [{ id: "broadband", label: "broadband level", levelOf: (run) => run.levelDb }, ...bands.filter((band) => band.measurable).map((band) => ({ id: band.id, label: band.label, levelOf: (run) => run.bands?.[band.id] }))];
  let best = null;
  for (const key of keys) {
    const regimes = splitRegimes(runs, settings, key.levelOf);
    if (regimes.length < 2) continue;
    const levels = regimes.map((regime) => regime.keyLevelDb);
    const gap = Math.min(...levels.slice(1).map((level, index) => level - levels[index]));
    if (!best || regimes.length > best.regimes.length || (regimes.length === best.regimes.length && gap > best.gap)) best = { key, regimes, gap: round(gap) };
  }
  return best ?? { key: { id: "broadband", label: "broadband level" }, regimes: splitRegimes(runs, settings), gap: null };
}

// What one planned shot sounds like between words, from windows already in
// memory. Two different things are reported and never conflated:
//
//   roomTone  - a detected wordless run actually inside this shot. Only this
//               measures the room.
//   quietest  - the quietest 300 ms in the shot whatever it is. In a shot of
//               continuous speech this is a dip between words and still
//               carries voice, so it says nothing about the room. Comparing
//               one shot's pause against another shot's speech dip is how a
//               camera position gets wrongly accused of being noisy.
function shotTone(levels, bandLevels, bands, segment, settings, startSec, quietRuns, floorRefDb) {
  const { windowMs, minRunMs, quietRiseDb } = settings;
  const index = (sec) => Math.round((sec - startSec) / (windowMs / 1000));
  const span = Math.max(1, Math.round(minRunMs / windowMs));
  const from = Math.max(0, index(segment.in));
  const to = Math.min(levels.length, index(segment.out));
  if (to - from < span) return { roomTone: null, quietest: null, note: "shorter than the minimum measurable stretch" };

  const profile = (runs, extra) => {
    const result = { ...extra, levelDb: statsOver(levels, runs).levelDb, bands: {} };
    for (const band of bands) result.bands[band.id] = band.measurable ? statsOver(bandLevels[band.id], runs).levelDb : null;
    return result;
  };

  // Detected wordless runs clipped to this shot.
  const inside = quietRuns
    .map((run) => ({ from: Math.max(run.from, from), to: Math.min(run.to, to) }))
    .filter((run) => run.to - run.from >= span);
  const roomTone = inside.length ? profile(inside, { runs: inside.length, sec: +((inside.reduce((sum, r) => sum + (r.to - r.from), 0) * windowMs) / 1000).toFixed(3) }) : null;

  let best = null;
  for (let at = from; at + span <= to; at++) {
    const level = trimmedDb(levels.slice(at, at + span));
    if (finite(level) && (!best || level < best.level)) best = { level, at };
  }
  const quietest = best ? profile([{ from: best.at, to: best.at + span }], { atSec: +(startSec + (best.at * windowMs) / 1000).toFixed(3), sec: +((span * windowMs) / 1000).toFixed(3) }) : null;
  if (quietest) quietest.isRoomTone = finite(quietest.levelDb) && quietest.levelDb <= floorRefDb + quietRiseDb;

  return { roomTone, quietest, note: roomTone ? null : "no wordless run inside this shot; its quietest 300 ms still carries speech and does not measure the room" };
}

// Median and energy mean of one band over the windows inside a set of runs.
function statsOver(levels, runs) {
  const picked = runs.flatMap((run) => levels.slice(run.from, run.to));
  return { levelDb: round(trimmedDb(picked)), medianDb: round(median(picked)), rmsDb: round(dbMean(picked)), windows: picked.filter(finite).length };
}

export function assessNoise(sourcePath, options = {}) {
  const settings = { ...NOISE_DEFAULTS, ...options.settings };
  for (const [key, value] of Object.entries(settings)) if (!finite(value) || value <= 0) throw new Error(`Noise setting ${key} must be a finite positive number.`);
  const progress = options.onProgress ?? (() => {});
  const window = { startSec: options.startSec ?? 0, durationSec: options.durationSec };
  if (!finite(window.startSec) || window.startSec < 0) throw new Error("--start must be zero or a positive number of seconds.");
  if (window.durationSec !== undefined && (!finite(window.durationSec) || window.durationSec <= 0)) throw new Error("--duration must be a positive number of seconds.");

  const source = snapshotFile(sourcePath);
  const audio = probe(source.path);
  if (window.startSec >= audio.durationSec) throw new Error(`--start ${window.startSec}s is past the end of this source (${audio.durationSec.toFixed(2)}s).`);
  const rate = Math.min(32000, audio.sampleRate);
  // A band above the source's own Nyquist limit would measure resampler
  // output, not the recording, so it is reported as unmeasured instead.
  const bands = BANDS.map((band) => ({ ...band, measurable: band.high <= 0.95 * (Math.min(rate, audio.sampleRate) / 2) }));

  progress("measuring broadband");
  const broadband = windowLevels(source.path, { rate, windowMs: settings.windowMs, window });
  const classification = classify(broadband, settings, window.startSec);

  const base = {
    schemaVersion: 1,
    algorithmVersion: NOISE_VERSION,
    assessedAt: new Date().toISOString(),
    source,
    audio: { ...audio, analysisRate: rate, window: window.durationSec ? window : { startSec: window.startSec } },
    settings,
    statistic: "levelDb is the energy mean of the middle 80% of the 20 ms window levels, in dBFS. medianDb and rmsDb of the same windows are kept beside it: a plain rmsDb is pulled up by a few loud windows, a plain medianDb reads low below 120 Hz where a window holds less than one cycle",
    classification: {
      ...classification,
      speech: { runs: classification.speech.length, sec: +classification.speech.reduce((s, r) => s + r.sec, 0).toFixed(3) },
      quiet: { runs: classification.quiet.length, sec: +classification.quiet.reduce((s, r) => s + r.sec, 0).toFixed(3) },
    },
    bands: bands.map(({ id, low, high, label, measurable }) => ({ id, low, high, label, measurable })),
  };

  if (!classification.assessable || !classification.speech.length || !classification.quiet.length) {
    const reason = !classification.speech.length
      ? "No window of this recording stands out as speech."
      : !classification.quiet.length
        ? `No wordless stretch of at least ${settings.minRunMs} ms was found, so this recording has no room tone to measure against its speech.`
        : `Speech stands only ${classification.separationDb} dB above the floor of this recording (${settings.separationDb} dB is the minimum this assessment works from), so speech and room tone cannot be separated by level.`;
    return { ...base, status: "inconclusive", regimes: [], speech: null, comparison: [], proposal: null, verification: null, findings: [reason], notes: [NOT_A_LISTENING_TEST] };
  }

  const speechRuns = classification.speech;

  // One decode per band, reused for speech, every regime and every shot.
  const before = {};
  for (const band of bands) {
    if (!band.measurable) continue;
    progress(`measuring ${band.label}`);
    before[band.id] = windowLevels(source.path, { rate, windowMs: settings.windowMs, window, band });
  }

  // Per-run band levels first: the regime split needs them to find out which
  // measurement actually separates the recording's noise floors.
  for (const run of classification.quiet) {
    run.bands = {};
    for (const band of bands) run.bands[band.id] = band.measurable ? statsOver(before[band.id], [run]).levelDb : null;
  }
  const split = bestSplit(classification.quiet, settings, bands);
  const regimes = split.regimes;

  const speechStats = statsOver(broadband, speechRuns);
  const speech = { levelDb: speechStats.levelDb, rmsDb: speechStats.rmsDb, sec: base.classification.speech.sec, bands: {} };
  for (const band of bands) speech.bands[band.id] = band.measurable ? statsOver(before[band.id], speechRuns).levelDb : null;
  for (const regime of regimes) {
    // splitRegimes groups on a median across runs, which is the right
    // statistic for grouping and the wrong one to report: everything else
    // here, including the before/after comparison, is a trimmed mean over
    // windows. Comparing the two would show a filter making a room louder.
    const stats = statsOver(broadband, regime.runs);
    regime.levelDb = stats.levelDb;
    regime.medianDb = stats.medianDb;
    regime.rmsDb = stats.rmsDb;
    regime.bands = {};
    for (const band of bands) regime.bands[band.id] = band.measurable ? statsOver(before[band.id], regime.runs).levelDb : null;
  }
  base.separatedBy = { measurement: split.key.label, id: split.key.id, gapDb: split.gap };

  // Optional: what each planned shot sounds like between words, and whether
  // the room tone steps between them.
  const keyOf = (profile) => (split.key.id === "broadband" ? profile.levelDb : profile.bands[split.key.id]);
  const shots = (options.segments ?? []).map((segment, index) => {
    if (!finite(segment?.in) || !finite(segment?.out) || segment.out <= segment.in) throw new Error(`Segment ${index + 1} does not have a valid in/out range.`);
    const tone = shotTone(broadband, before, bands, segment, settings, window.startSec, classification.quiet, classification.floorRefDb);
    const nearest =
      tone.roomTone && regimes.length
        ? regimes.reduce((a, b) => (Math.abs((split.key.id === "broadband" ? b.levelDb : b.keyLevelDb) - keyOf(tone.roomTone)) < Math.abs((split.key.id === "broadband" ? a.levelDb : a.keyLevelDb) - keyOf(tone.roomTone)) ? b : a))
        : null;
    return { shot: index + 1, label: segment.label ?? null, in: segment.in, out: segment.out, ...tone, regime: nearest?.id ?? null };
  });

  // Each band is compared against the loudest regime in that band, not against
  // one regime chosen for the whole recording: a chain has to cope with the
  // worst position, and the worst position differs from band to band.
  const worst = regimes.reduce((a, b) => (b.levelDb > a.levelDb ? b : a));
  const comparison = bands.map((band) => {
    const speechDb = speech.bands[band.id];
    const loudest = regimes.filter((regime) => finite(regime.bands[band.id])).sort((a, b) => b.bands[band.id] - a.bands[band.id])[0];
    const roomDb = loudest?.bands[band.id] ?? null;
    const row = { id: band.id, label: band.label, low: band.low, high: band.high, speechDb, roomDb, regime: loudest?.id ?? null };
    if (!band.measurable || !finite(speechDb) || !finite(roomDb)) return { ...row, marginDb: null, status: "unmeasured" };
    const marginDb = round(speechDb - roomDb);
    const shareDb = round(roomDb - loudest.levelDb);
    if (shareDb < -settings.irrelevantBelowDb) return { ...row, marginDb, shareDb, status: "negligible" };
    return { ...row, marginDb, shareDb, status: marginDb <= 0 ? "room-louder" : marginDb < settings.minMarginDb ? "narrow" : "clear" };
  });

  const result = { ...base, status: "clean", regimes, speech, worstRegime: worst.id, comparison, shots, proposal: null, verification: null, findings: [], notes: [NOT_A_LISTENING_TEST] };
  propose(result, { source, rate, window, bands, speech, speechRuns, regimes, worst, comparison, settings, progress, split });
  return result;
}

// ---- Propose the narrowest chain, then measure it -------------------------
function propose(result, context) {
  const { source, rate, window, bands, speech, speechRuns, regimes, worst, comparison, settings, progress, split } = context;
  const findings = result.findings;
  const measurable = comparison.filter((band) => band.status !== "unmeasured");
  const broken = measurable.filter((band) => ["room-louder", "narrow"].includes(band.status));
  const quietest = regimes.reduce((a, b) => (b.levelDb < a.levelDb ? b : a));
  const spreadDb = round(worst.levelDb - quietest.levelDb);

  if (regimes.length > 1) {
    const worstBand = bands
      .filter((band) => finite(worst.bands[band.id]) && finite(quietest.bands[band.id]))
      .map((band) => ({ label: band.label, delta: worst.bands[band.id] - quietest.bands[band.id] }))
      .sort((a, b) => b.delta - a.delta)[0];
    findings.push(
      `Room tone is not uniform: ${regimes.length} level regimes, separated by ${split.key.label} with a ${split.gap} dB gap (${regimes.map((r) => `${r.id} ${r.levelDb} dB broadband over ${r.totalSec}s`).join(", ")}). The hiss steps at every cut between them, which is usually more audible than the noise itself. They differ most at ${worstBand.label}, by ${round(worstBand.delta)} dB; broadband they are only ${spreadDb} dB apart, which is why this needs looking at per band.`,
    );
  }

  // Where the room tone steps inside a cut that is already planned.
  const shots = result.shots ?? [];
  const measured = shots.filter((shot) => shot.roomTone);
  if (shots.length && measured.length < shots.length) {
    findings.push(
      `${measured.length} of ${shots.length} planned shots contain a wordless run of at least ${settings.minRunMs} ms (${measured.map((shot) => shot.shot).join(", ") || "none"}). The rest are continuous speech: their quietest moment is a dip between words, not the room, so this assessment will not compare them. Those joins need your ears.`,
    );
  }
  if (measured.length > 1) {
    const level = (shot) => (split.key.id === "broadband" ? shot.roomTone.levelDb : shot.roomTone.bands[split.key.id]);
    const steps = measured
      .slice(1)
      .map((shot, index) => ({ from: measured[index], to: shot, delta: round(Math.abs(level(shot) - level(measured[index]))) }))
      .filter((step) => finite(step.delta))
      .sort((a, b) => b.delta - a.delta);
    const biggest = steps[0];
    if (biggest && biggest.delta >= settings.regimeGapDb) {
      findings.push(
        `In the planned cut, the room tone steps most between shot ${biggest.from.shot} and shot ${biggest.to.shot}: ${biggest.delta} dB by ${split.key.label} (${level(biggest.from)} dB against ${level(biggest.to)} dB). ${steps.filter((step) => step.delta >= settings.regimeGapDb).length} of ${steps.length} joins step by at least ${settings.regimeGapDb} dB.`,
      );
    } else if (biggest) {
      findings.push(`In the planned cut, no join steps by more than ${biggest.delta} dB by ${split.key.label}, so the shots are already matched.`);
    }
  }
  for (const band of broken) {
    findings.push(
      band.status === "room-louder"
        ? `${band.label}: the room is at or above the voice in this band (room ${band.roomDb} dB, speech ${band.speechDb} dB). This is where a filter earns its place.`
        : `${band.label}: only ${band.marginDb} dB of margin over the room (room ${band.roomDb} dB, speech ${band.speechDb} dB).`,
    );
  }
  const negligible = measurable.filter((band) => band.status === "negligible");
  if (negligible.length) {
    findings.push(`${negligible.map((band) => band.label).join(", ")} ${negligible.length === 1 ? "holds" : "hold"} almost none of the room's energy (more than ${settings.irrelevantBelowDb} dB below its broadband level), so ${negligible.length === 1 ? "it is" : "they are"} not what you hear, whatever the margin there looks like.`);
  }
  const clear = measurable.filter((band) => band.status === "clear");
  if (clear.length) {
    const margins = clear.map((band) => band.marginDb);
    findings.push(`${clear.length} of ${measurable.length} measured bands are already clear, with ${Math.min(...margins)}-${Math.max(...margins)} dB of headroom. A broadband denoiser would work on those for nothing.`);
  }

  if (!broken.length) {
    findings.push("No band needs a filter. Leave the voice chain out of the edit rather than applying one by habit.");
    return;
  }

  // A high-pass only earns its place below the voice. Broken bands that are
  // contiguous from the bottom and stop under 60 Hz are rumble; a band that
  // starts at 60 Hz carries the fundamental, so a corner high enough to reach
  // it would thin the voice. That trade-off is the owner's to make, never a
  // default, so it is reported instead of filtered.
  const brokenIds = new Set(broken.map((band) => band.id));
  let contiguous = 0;
  while (contiguous < measurable.length && brokenIds.has(measurable[contiguous].id)) contiguous++;
  const fixable = measurable.slice(0, contiguous).filter((band) => band.high <= VOICE_FLOOR);
  const inVoice = broken.filter((band) => band.low >= VOICE_FLOOR);
  // Strictly above the broken band's top edge: a corner sitting on that edge
  // puts its own transition region inside the band above it.
  const corner = fixable.length ? CORNERS.find((value) => value > fixable.at(-1).high) : null;

  if (!corner) {
    result.status = "needs-review";
    findings.push(
      inVoice.length
        ? `The room is close to the voice at ${inVoice.map((band) => band.label).join(", ")} and nowhere below it. Those bands carry speech, so no high-pass removes that noise without thinning the voice: this is evidence for moving the fan or the microphone, not a filter problem.`
        : "The broken bands do not form a low-frequency problem that a high-pass can address.",
    );
    return;
  }

  // Measure the high-pass before deciding whether anything else is warranted.
  const highpass = `highpass=f=${corner}:poles=2`;
  progress(`verifying ${highpass}`);
  const hpBroad = windowLevels(source.path, { rate, windowMs: settings.windowMs, window, chain: highpass });
  const hpSpeech = statsOver(hpBroad, speechRuns).levelDb;
  const hpRegimes = regimes.map((regime) => statsOver(hpBroad, regime.runs).levelDb);
  const worstAfterHp = Math.max(...hpRegimes);
  const spreadAfterHp = round(worstAfterHp - Math.min(...hpRegimes));
  const marginAfterHp = round(hpSpeech - worstAfterHp);

  const denoiseReasons = [];
  if (marginAfterHp < settings.denoiseMarginDb) denoiseReasons.push(`the broadband margin after the high-pass is ${marginAfterHp} dB, under the ${settings.denoiseMarginDb} dB this assessment asks for`);
  if (regimes.length > 1 && spreadAfterHp > settings.regimeGapDb) denoiseReasons.push(`the regimes are still ${spreadAfterHp} dB apart after the high-pass, so cuts between positions would still step`);

  const nf = Math.min(-20, Math.max(-80, Math.round(worstAfterHp)));
  const denoise = denoiseReasons.length ? `afftdn=nr=${settings.denoiseNr}:nf=${nf}:tn=1` : null;
  const chain = [highpass, denoise].filter(Boolean).join(",");

  // Measure the proposal band by band rather than asserting it is safe.
  const afterBands = {};
  for (const band of bands) {
    if (!band.measurable) continue;
    progress(`verifying ${band.label}`);
    afterBands[band.id] = windowLevels(source.path, { rate, windowMs: settings.windowMs, window, chain, band });
  }
  const afterBroad = denoise ? windowLevels(source.path, { rate, windowMs: settings.windowMs, window, chain }) : hpBroad;
  const afterSpeechLevel = statsOver(afterBroad, speechRuns).levelDb;
  const afterRegimes = regimes.map((regime) => statsOver(afterBroad, regime.runs).levelDb);

  // Bands at or above this are clear of the corner's transition region.
  const strictFrom = corner * 1.5;
  const speechDeltaDb = {};
  const marginAfter = {};
  const offenders = [];
  const costs = [];
  for (const band of bands) {
    const was = speech.bands[band.id];
    const now = band.measurable ? statsOver(afterBands[band.id], speechRuns).levelDb : null;
    // What the proposal leaves behind in this band, against the loudest
    // regime in it, so a partially fixed band can be reported truthfully.
    if (band.measurable) {
      const roomNow = Math.max(...regimes.map((regime) => statsOver(afterBands[band.id], regime.runs).levelDb).filter(finite));
      marginAfter[band.id] = finite(now) && finite(roomNow) ? round(now - roomNow) : null;
    } else marginAfter[band.id] = null;
    if (!finite(was) || !finite(now)) {
      speechDeltaDb[band.id] = null;
      continue;
    }
    const delta = round(now - was);
    speechDeltaDb[band.id] = delta;
    // Three kinds of band, and only one of them is a failure:
    //   below 60 Hz        - expected to drop; that is the point of the chain.
    //   straddling the corner - a filter has a transition region, so this band
    //                        pays a measured price. It is reported, not hidden.
    //   clear of the corner - carries voice and nothing else, so it must come
    //                        back unchanged or the chain is eating the voice.
    if (band.low >= strictFrom) {
      if (Math.abs(delta) > settings.speechToleranceDb) offenders.push(`${band.label} ${delta} dB`);
    } else if (band.low >= VOICE_FLOOR) costs.push({ band: band.label, deltaDb: delta });
  }
  const preserved = !offenders.length;

  result.proposal = {
    chain,
    voice: chain, // paste into the edit file's "voice" field
    highpass: { corner, filter: highpass, reason: `the broken bands below the voice stop at ${fixable.at(-1).label}; ${corner} Hz is the first corner above them` },
    denoise: denoise ? { filter: denoise, nr: settings.denoiseNr, nf, reasons: denoiseReasons } : null,
    declined: denoise ? [] : [`no denoiser: the high-pass alone leaves ${marginAfterHp} dB of broadband margin${regimes.length > 1 ? ` and ${spreadAfterHp} dB of regime spread` : ""}`],
  };
  result.verification = {
    toleranceDb: settings.speechToleranceDb,
    speechPreserved: preserved,
    speechRange: `${strictFrom} Hz and above, measured strictly; ${VOICE_FLOOR}-${strictFrom} Hz straddles the corner and is reported as a cost`,
    strictFromHz: strictFrom,
    speechDeltaDb,
    marginAfterDb: marginAfter,
    costDb: costs,
    offenders,
    speechLevelDb: { before: speech.levelDb, afterHighpass: hpSpeech, after: afterSpeechLevel },
    roomLevelDb: regimes.map((regime, index) => ({ id: regime.id, before: regime.levelDb, afterHighpass: hpRegimes[index], after: afterRegimes[index], improvementDb: round(regime.levelDb - afterRegimes[index]) })),
    spreadDb: { before: spreadDb, afterHighpass: spreadAfterHp, after: round(Math.max(...afterRegimes) - Math.min(...afterRegimes)) },
    marginDb: { before: round(speech.levelDb - worst.levelDb), afterHighpass: marginAfterHp, after: round(afterSpeechLevel - Math.max(...afterRegimes)) },
  };
  // Last gate, and the one that cannot be reasoned around: if the chain does
  // not measurably make this recording quieter, it does not go in the edit. A
  // tool that always finds something to filter is worse than no tool.
  const bestImprovement = Math.max(...result.verification.roomLevelDb.map((room) => room.improvementDb).filter(finite));
  if (!finite(bestImprovement) || bestImprovement < settings.minImprovementDb) {
    result.verification.discarded = `the chain measured ${finite(bestImprovement) ? `${bestImprovement} dB` : "no"} of improvement, under the ${settings.minImprovementDb} dB worth applying`;
    result.proposal = null;
    result.status = "clean";
    findings.push(
      bestImprovement < 0
        ? `A ${corner} Hz high-pass was measured on this recording and made the room tone ${Math.abs(bestImprovement)} dB louder instead of quieter, so it is discarded. That happens when the content below the corner is partly cancelling the rest: removing it uncovers energy rather than taking energy away. Leave the voice chain out of the edit.`
        : `A ${corner} Hz high-pass was measured on this recording and removed only ${finite(bestImprovement) ? bestImprovement : 0} dB of room tone, so it is not worth applying. Leave the voice chain out of the edit: the narrow margin is in a band that holds too little energy to hear.`,
    );
    return;
  }

  // A chain that leaves the room at or above the voice somewhere in the speech
  // range has not solved the recording's problem, whatever it did below 60 Hz.
  const unsolved = inVoice.filter((band) => band.status === "room-louder" && band.low >= 120);
  result.status = preserved && !unsolved.length ? "proposed" : "needs-review";

  for (const band of inVoice) {
    findings.push(
      `${band.label} carries both voice and room (margin ${band.marginDb} dB), and is left at ${marginAfter[band.id]} dB by this chain. A corner high enough to reach it would thin the voice, so that is a trade-off for you to make, not a default. Fixing it properly means the room or the microphone.`,
    );
  }
  findings.push(`Proposed chain: ${chain}. On this recording's own room tone it removes ${result.verification.roomLevelDb.map((r) => `${r.id} ${r.improvementDb} dB`).join(", ")}.`);
  if (regimes.length > 1) findings.push(`Regime spread goes from ${spreadDb} dB to ${result.verification.spreadDb.after} dB, so the step in hiss at cuts between positions ${result.verification.spreadDb.after < spreadDb ? "narrows" : "does not improve"}.`);
  const priced = costs.filter((cost) => finite(cost.deltaDb));
  findings.push(
    preserved
      ? `Speech is unchanged within ${settings.speechToleranceDb} dB in every measured band from ${strictFrom} Hz up, so this chain removes room tone rather than voice.${priced.length ? ` The price of the corner is ${priced.map((cost) => `${cost.deltaDb} dB at ${cost.band}`).join(", ")}, measured on this recording's own speech.` : ""} It still needs listening before it goes into an edit.`
      : `Speech moves more than ${settings.speechToleranceDb} dB in bands that are clear of the corner (${offenders.join(", ")}). That is the chain eating the voice, not the room: do not use it as proposed.`,
  );
}
