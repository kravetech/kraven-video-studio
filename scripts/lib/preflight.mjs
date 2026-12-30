import { outputFrameRate } from './frame-rate.mjs';
// Checks an edit job before any rendering: tools present, source readable
// with picture and sound, cut ranges valid, and outputs safe to write.
// Returns { errors, warnings, info }; any error stops the job.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { profileFor } from "../../src/profiles.ts";
import { assertSafeOutput } from "./guard.mjs";
import { displaySize } from "./framing.mjs";
import { loudnessPlan, voicePolicy } from "./voice-policy.mjs";

// Scales a source into the profile's frame without distortion. "fill" covers
// the frame and crops at anchor x/y (0-1, default centered); "fit" shows the
// whole picture with black bars.
export function framingFilter(W, H, framing = {}) {
  if (framing.mode === "fit") return `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`;
  const x = framing.x ?? 0.5;
  const y = framing.y ?? 0.5;
  return `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}:(iw-${W})*${x}:(ih-${H})*${y}`;
}

const WHISPER = {
  'whisper-cli': process.env.WHISPER_CLI ?? '',
  'large-v3 model': process.env.WHISPER_MODEL ?? '',
};

const runs = (cmd) => spawnSync(cmd, ["-version"], { encoding: "utf8" }).status === 0;

export function preflight(edit, { editPath, outPath, force = false } = {}) {
  const errors = [];
  const warnings = [];
  const info = [];
  let fps;

  // Node 24 is the tested runtime for direct TypeScript imports.
  for (const tool of ["ffmpeg", "ffprobe"]) if (!runs(tool)) errors.push(`${tool} not found on PATH`);
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major !== 24 || minor < 20) errors.push(`Node ${process.versions.node} is unsupported; use Node 24.20.0 or newer within Node 24 (the installer pins a reviewed patch)`);
  // Transcription tools are needed for the verify step, not for assembly.
  for (const [name, file] of Object.entries(WHISPER)) if (!existsSync(file)) warnings.push(`${name} missing (${file}); transcription and verify-cut will not run`);

  // Output profile and framing.
  let profile;
  try {
    profile = profileFor(edit.profile);
    info.push(`profile ${profile.id} (${profile.width}x${profile.height})`);
  } catch (e) {
    errors.push(e.message);
    return { errors, warnings, info };
  }
  const framing = edit.framing;
  if (framing && !["fill", "fit"].includes(framing.mode)) errors.push(`framing.mode must be "fill" or "fit", not "${framing.mode}"`);
  for (const k of ["x", "y"]) if (framing?.[k] !== undefined && !(framing[k] >= 0 && framing[k] <= 1)) errors.push(`framing.${k} must be between 0 and 1`);
  // A framing review supplies a reviewed anchor per shot instead of one
  // anchor for the whole source. Both are valid; neither is assumed.
  const framingReviewed = Boolean(edit.framingReview && edit.framingDecisions);
  if (Boolean(edit.framingReview) !== Boolean(edit.framingDecisions)) errors.push("framingReview and framingDecisions must be set together");
  for (const key of ["framingReview", "framingDecisions"]) if (edit[key] && !existsSync(edit[key])) errors.push(`${key} not found: ${edit[key]}`);
  if (!profile.graphicsApproved) warnings.push(`${profile.id} captions, callouts and the ${profile.cover.label} are not designed yet; final renders stay labeled previews`);

  // Source media.
  const src = edit.source;
  if (!src || !existsSync(src)) {
    errors.push(`source not found: ${src}`);
    return { errors, warnings, info };
  }
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,r_frame_rate:stream_side_data=rotation:stream_tags=rotate", "-of", "json", src], { encoding: "utf8" });
  if (probe.status !== 0) {
    errors.push(`source unreadable: ${probe.stderr.trim()}`);
    return { errors, warnings, info };
  }
  const meta = JSON.parse(probe.stdout);
  const video = meta.streams.find((s) => s.codec_type === "video");
  const audio = meta.streams.find((s) => s.codec_type === "audio");
  const duration = parseFloat(meta.format.duration);
  if (!video) errors.push("source has no video stream");
  if (!audio) errors.push("source has no audio stream");
  if (video) {
    // Phone footage is often stored landscape with a rotation flag; ffmpeg
    // applies it on decode, so judge orientation as displayed. Framing review
    // measures the same way, from the same helper.
    const { width: w, height: h, rotated } = displaySize(video);
    info.push(`source ${w}x${h} as displayed${rotated ? ` (stored ${video.width}x${video.height}, rotated)` : ""}, ${video.r_frame_rate} fps, ${duration.toFixed(1)} s`);
    // A source in the other orientation needs an explicit, reviewed framing:
    // fill crops most of the picture away, fit adds bars.
    const orientation = w > h ? "horizontal" : "vertical";
    if (orientation !== profile.orientation) {
      if (framingReviewed) info.push(`framing per shot from ${edit.framingReview}`);
      else if (!framing?.mode) errors.push(`source is ${orientation} (${w}x${h}) but the profile is ${profile.id}; run "pnpm framing:review" for a measured anchor per shot (docs/FRAMING-REVIEW.md), or set "framing": { "mode": "fill", "x": 0.5 } (crop, review the anchor) or { "mode": "fit" } (bars)`);
      else warnings.push(`${orientation} source into ${profile.id} with one "${framing.mode}" framing for the whole source; "pnpm framing:review" measures where the face actually is in each shot. Review the framing on a preview either way`);
    } else if (Math.abs(w / h - profile.width / profile.height) > 0.01) {
      warnings.push(`source aspect ${(w / h).toFixed(3)} differs from ${profile.id} (${(profile.width / profile.height).toFixed(3)}); ${framing?.mode === "fit" ? "bars will be added" : "edges will be cropped"}`);
    }
    try { fps = outputFrameRate(video.r_frame_rate, edit); }
    catch (error) { errors.push(error.message); }
  }

  // Cut ranges.
  const segs = edit.segments ?? [];
  if (!segs.length) errors.push("edit has no segments");
  segs.forEach((s, i) => {
    const name = `segment ${i + 1} (${s.label ?? "unlabeled"})`;
    if (!(s.in >= 0) || !(s.out > s.in)) errors.push(`${name}: in ${s.in} / out ${s.out} is not a valid range`);
    else if (s.out > duration) errors.push(`${name}: out ${s.out} is past the end of the source (${duration.toFixed(2)} s)`);
    else if (s.out - s.in < 0.25) errors.push(`${name}: shorter than 0.25 s`);
    if (!s.words?.trim()) errors.push(`${name}: planned words are empty, so the cut cannot be verified`);
  });
  // The same source range used twice repeats speech; usually a typo.
  segs.forEach((a, i) =>
    segs.slice(i + 1).forEach((b, k) => {
      if (a.in < b.out && b.in < a.out) warnings.push(`segments ${i + 1} and ${i + k + 2} overlap in the source; confirm the repeat is intended`);
    }),
  );

  // The owner's standing voice policy comes first: under "raw" no edit may
  // process or normalize the voice, whatever an assessment proposes.
  let policy = "standard";
  try {
    policy = voicePolicy();
    const plan = loudnessPlan(edit, policy);
    if (policy === "raw") info.push("voice left raw by the owner's setting (studio.local.json audio.voice); no voice chain or normalization, loudness is reported for the owner's own mix");
    else if (!plan.normalize) info.push(`voice normalization skipped by this edit: ${plan.reason}`);
  } catch (e) {
    errors.push(e.message);
  }

  // A voice chain is a measurement result, not a habit. If the edit carries
  // one, the assessment that justified it should be named, should have
  // measured this source, and should have proposed this chain.
  if (edit.noiseAssessment) {
    if (!existsSync(edit.noiseAssessment)) errors.push(`noiseAssessment not found: ${edit.noiseAssessment}`);
    else {
      try {
        const assessment = JSON.parse(readFileSync(edit.noiseAssessment, "utf8"));
        const proposed = assessment.proposal?.chain ?? null;
        if (assessment.source?.path && src && path.resolve(assessment.source.path) !== path.resolve(src)) errors.push(`noiseAssessment measured ${assessment.source.path}, not this edit's source`);
        if (edit.voice && proposed && edit.voice !== proposed) warnings.push(`voice chain "${edit.voice}" is not the chain the assessment verified ("${proposed}"); keep the verified one or re-run "pnpm noise:assess"`);
        if (edit.voice && !proposed) warnings.push(`the noise assessment found no band needing a filter (${assessment.status}) yet this edit sets voice "${edit.voice}"; confirm that is deliberate rather than habit`);
        if (!edit.voice && proposed) info.push(policy === "raw" ? `the assessment proposes "${proposed}"; not applied, because the voice stays raw for the owner's own mix` : `the assessment proposes "${proposed}" and this edit applies no voice chain`);
        if (assessment.status === "needs-review") warnings.push(`the noise assessment is ${assessment.status}; read ${edit.noiseAssessment} before relying on its chain`);
        if (assessment.status === "clean" && !edit.voice) info.push("noise assessment: no band needs a filter");
      } catch (error) {
        errors.push(`noiseAssessment unreadable: ${error.message}`);
      }
    }
  } else if (edit.voice) {
    warnings.push(`voice chain "${edit.voice}" is set with no noiseAssessment naming the measurement behind it; run "pnpm noise:assess <source> --edit <edit.json>" and add "noiseAssessment" (docs/NOISE-ASSESSMENT.md)`);
  }

  // Outputs.
  if (outPath) {
    const base = outPath.replace(/[.]mp4$/i, "");
    for (const out of [outPath, `${base}.edl`, `${base}.cuts.json`]) {
      try {
        assertSafeOutput(out, { sources: [src, editPath].filter(Boolean), force });
      } catch (e) {
        errors.push(e.message);
      }
    }
  }
  return { errors, warnings, info, fps };
}

export function report({ errors, warnings, info }) {
  for (const line of info) console.log(`  ${line}`);
  for (const line of warnings) console.log(`  WARN  ${line}`);
  for (const line of errors) console.log(`  FAIL  ${line}`);
  console.log(errors.length ? `Preflight failed: ${errors.length} error(s).` : "Preflight passed.");
  return errors.length === 0;
}
