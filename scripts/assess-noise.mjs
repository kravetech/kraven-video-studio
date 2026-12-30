// Raw-footage noise assessment, before anything is cut.
//
// Measures this recording's room tone against its own speech per octave band,
// groups the room tone into level regimes, proposes the narrowest chain that
// fixes only the broken bands, and measures that chain to show what it does to
// speech. Writes an assessment record and prints the comparison. Nothing is
// applied to any edit: the chain is a measured starting point for listening.
//
// Usage: pnpm noise:assess <video> [--out report.json] [--edit edit.json]
//        [--start 0] [--duration 0] [--min-margin 8] [--regime-gap 4]
//        [--tolerance 0.5] [--force]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { assessNoise } from "./lib/noise.mjs";
import { ensureSafeOutput } from "./lib/guard.mjs";

const VALUE_OPTIONS = ["--out", "--edit", "--start", "--duration", "--min-margin", "--regime-gap", "--tolerance"];
const USAGE = "Usage: pnpm noise:assess <video> [--out report.json] [--edit edit.json] [--start 0] [--duration 0] [--min-margin 8] [--regime-gap 4] [--tolerance 0.5] [--force]";

try {
  const argv = process.argv.slice(2);
  const positional = [];
  const options = {};
  let force = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force") {
      if (force) throw new Error("Duplicate --force.");
      force = true;
      continue;
    }
    if (VALUE_OPTIONS.includes(arg)) {
      if (Object.hasOwn(options, arg) || !argv[i + 1] || argv[i + 1].startsWith("--")) throw new Error(`Missing or duplicate value for ${arg}.`);
      options[arg] = argv[++i];
      continue;
    }
    if (arg.startsWith("--")) throw new Error(`Unknown noise option: ${arg}`);
    positional.push(arg);
  }
  const [video] = positional;
  if (!video || positional.length > 1) throw new Error(USAGE);

  const number = (flag) => {
    if (options[flag] === undefined) return undefined;
    const value = Number(options[flag]);
    if (!Number.isFinite(value)) throw new Error(`${flag} needs a finite number.`);
    return value;
  };
  const settings = {};
  if (number("--min-margin") !== undefined) settings.minMarginDb = number("--min-margin");
  if (number("--regime-gap") !== undefined) settings.regimeGapDb = number("--regime-gap");
  if (number("--tolerance") !== undefined) settings.speechToleranceDb = number("--tolerance");

  // Never beside the raw file: that folder is read-only footage.
  const out = options["--out"] ?? path.join("out", "assessments", `${path.basename(video).replace(/\.[^.]+$/, "")}.noise.json`);
  ensureSafeOutput(out, { sources: [video, options["--edit"]].filter(Boolean), force });
  mkdirSync(path.dirname(path.resolve(out)), { recursive: true });

  // An edit adds the room tone inside each planned shot, and where it steps
  // between them: that is where a noise difference becomes audible.
  const edit = options["--edit"] ? JSON.parse(readFileSync(options["--edit"], "utf8")) : null;

  console.log(`Noise assessment: ${video}`);
  const result = assessNoise(video, {
    settings,
    segments: edit?.segments ?? [],
    startSec: number("--start"),
    durationSec: number("--duration"),
    onProgress: (what) => process.stdout.write(`\r  ${what}${" ".repeat(Math.max(0, 40 - what.length))}`),
  });
  process.stdout.write(`\r${" ".repeat(50)}\r`);

  if (edit) {
    result.edit = { path: path.resolve(options["--edit"]), source: edit.source ?? null, voice: edit.voice ?? null };
    if (edit.source && path.resolve(edit.source) !== result.source.path) console.log(`  WARN  the edit names a different source (${edit.source}); this assessment measured ${result.source.path}`);
  }

  writeFileSync(out, JSON.stringify(result, null, 2) + "\n");

  const dB = (value) => (typeof value === "number" && Number.isFinite(value) ? value.toFixed(1).padStart(8) : "       -");
  const { audio, classification } = result;
  console.log(`  ${audio.codec} ${audio.sampleRate} Hz ${audio.channels === 1 ? "mono" : `${audio.channels} ch`}, ${audio.durationSec.toFixed(1)}s; analysed at ${audio.analysisRate} Hz in ${classification.windowMs} ms windows`);
  console.log(`  speech: ${classification.speech.runs} runs, ${classification.speech.sec.toFixed(1)}s; wordless: ${classification.quiet.runs} runs, ${classification.quiet.sec.toFixed(1)}s; speech sits ${classification.separationDb} dB above the floor`);

  if (result.speech) {
    console.log("");
    console.log("  band            speech     room   margin   (room = the loudest regime in that band)");
    for (const band of result.comparison) {
      const note = {
        "room-louder": "ROOM AT OR ABOVE THE VOICE",
        narrow: "narrow margin",
        clear: "clear",
        negligible: `negligible (${band.shareDb} dB of the room's own level)`,
        unmeasured: "above this source's range",
      }[band.status];
      console.log(`  ${band.label.padEnd(14)}${dB(band.speechDb)} ${dB(band.roomDb)} ${dB(band.marginDb)}   ${note}${band.regime && result.regimes.length > 1 ? ` (${band.regime})` : ""}`);
    }
    console.log("");
    console.log(`  room-tone regimes, separated by ${result.separatedBy.measurement}${result.separatedBy.gapDb ? ` with a ${result.separatedBy.gapDb} dB gap` : ""}`);
    for (const regime of result.regimes) {
      const ranges = regime.runs.slice(0, 4).map((run) => `${run.startSec.toFixed(1)}-${run.endSec.toFixed(1)}s`).join(", ");
      console.log(`  ${regime.id}  ${regime.levelDb.toFixed(1)} dB broadband over ${regime.totalSec.toFixed(1)}s in ${regime.runs.length} runs: ${ranges}${regime.runs.length > 4 ? ", ..." : ""}`);
      if (result.regimes.length > 1) console.log(`            per band: ${result.comparison.filter((b) => b.status !== "unmeasured").map((b) => `${b.id} ${regime.bands[b.id]}`).join("  ")}`);
    }
  }

  if (result.shots?.length) {
    const key = result.separatedBy.id;
    const band = (profile) => (key === "broadband" ? "" : `, ${dB(profile.bands[key]).trim()} dB at ${key}`);
    console.log("");
    console.log("  each planned shot between words");
    for (const shot of result.shots) {
      const measured = shot.roomTone
        ? `room tone ${dB(shot.roomTone.levelDb).trim()} dB${band(shot.roomTone)} over ${shot.roomTone.sec.toFixed(2)}s  ${shot.regime ?? ""}`
        : shot.quietest
          ? `no wordless run; quietest 300 ms ${dB(shot.quietest.levelDb).trim()} dB${band(shot.quietest)} at ${shot.quietest.atSec.toFixed(2)}s (still speech)`
          : "too short to measure";
      console.log(`  shot ${String(shot.shot).padEnd(3)} ${shot.in.toFixed(2)}-${shot.out.toFixed(2)}s  ${measured}  ${shot.label ?? ""}`);
    }
  }

  console.log("");
  for (const finding of result.findings) console.log(`  - ${finding}`);

  if (result.proposal) {
    const { verification } = result;
    console.log("");
    console.log(`  proposed "voice" chain for the edit file:`);
    console.log(`    ${result.proposal.chain}`);
    for (const room of verification.roomLevelDb) console.log(`  ${room.id}: ${room.before} -> ${room.after} dB (${room.improvementDb} dB quieter)`);
    console.log(`  speech level: ${verification.speechLevelDb.before} -> ${verification.speechLevelDb.after} dB`);
    console.log(`  every band from ${verification.strictFromHz} Hz up within ${verification.toleranceDb} dB: ${verification.speechPreserved ? "yes" : `NO (${verification.offenders.join(", ")})`}`);
    for (const cost of verification.costDb ?? []) console.log(`  price of the corner: ${cost.deltaDb} dB at ${cost.band}`);
    for (const declined of result.proposal.declined) console.log(`  ${declined}`);
  }

  console.log("");
  for (const note of result.notes) console.log(`  ${note}`);
  console.log(`Assessment record: ${out}`);
  console.log(`${{ clean: "CLEAN", proposed: "PROPOSED", "needs-review": "NEEDS REVIEW", inconclusive: "INCONCLUSIVE" }[result.status]}: nothing has been applied. Copy the chain into the edit file's "voice" field only after listening to this recording.`);
  process.exitCode = ["clean", "proposed"].includes(result.status) ? 0 : 1;
} catch (error) {
  console.error(`Noise assessment failed: ${error.message}`);
  process.exitCode = 2;
}
