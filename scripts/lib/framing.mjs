// Face-aware framing evidence for a horizontal source going to a vertical
// profile (or any cross-aspect conversion).
//
// This module measures: where a face is, how much of the shot it was found in,
// how far it moves, and what a crop anchored on it would keep. It proposes an
// anchor per shot. It never decides the framing, never edits an edit file and
// never records an approval. A proposal that is wrong for the content - a
// screen recording with a small inset face-cam is the common case - is
// reported as such so a person decides instead.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { loadCascade, detectFaces } from "./face-detect.mjs";

export const FRAMING_VERSION = "framing-v1";
export const FRAMING_ACTIONS = ["accept", "adjust", "fit", "review"];

export const FRAMING_DEFAULTS = {
  // Faces move slowly; two samples a second is plenty to characterise a shot.
  sampleFps: 2,
  // Detection width. Small faces need the full picture, so coverage below
  // escalateBelow re-runs the shot at the source width once.
  detectWidth: 960,
  escalateBelow: 0.5,
  minNeighbors: 3,
  // Below this share of samples the shot has no usable face evidence.
  minCoverage: 0.4,
  // A face narrower than this share of the source frame is not the subject of
  // the frame; it is usually a picture-in-picture camera over a screen
  // recording, where a face-centred crop would discard the actual content.
  subjectWidthFraction: 0.12,
  // Horizontal movement, as a share of the kept width, that a single static
  // anchor can absorb before the shot needs its own decision.
  maxDriftFraction: 0.25,
  // Where the face centre should sit vertically in the output, when the
  // conversion leaves any vertical freedom at all.
  verticalTarget: 0.42,
};

// Where the pinned cascade lives. The installer writes it into the studio
// config next to the other private tools.
export function faceCascadePath() {
  const fromEnv = process.env.KVS_FACE_CASCADE;
  if (fromEnv) return fromEnv;
  const configPath = process.env.STUDIO_CONFIG;
  if (!configPath || !fs.existsSync(configPath)) {
    throw new Error("STUDIO_CONFIG is not set; start the studio through Start-Video-Studio.cmd so the pinned tools are passed through.");
  }
  const config = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^﻿/, ""));
  const file = config.tools?.faceCascade;
  if (!file) throw new Error("No face cascade in the studio config. Re-run Install.ps1 without -SkipExtras to provision the pinned model.");
  if (!fs.existsSync(file)) throw new Error(`Face cascade missing at ${file}. Re-run Install.ps1 to restore the pinned model.`);
  return file;
}

export function loadFaceCascade(file = faceCascadePath()) {
  return loadCascade(fs.readFileSync(file, "utf8"));
}

// Phone and camera footage is often stored rotated with a flag ffmpeg applies
// on decode, so every measurement here works in displayed coordinates.
export function displaySize(stream) {
  const rotation = Math.abs(Number(stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? stream.tags?.rotate ?? 0)) % 180;
  return rotation === 90 ? { width: stream.height, height: stream.width, rotated: true } : { width: stream.width, height: stream.height, rotated: false };
}

// Matches a segment to the candidate measured for it. Candidates are keyed by
// the exact source range, so a moved, inserted or reordered segment fails
// loudly instead of silently inheriting another shot's framing.
export function candidateForSegment(candidates, segment) {
  const near = (a, b) => Math.abs(a - b) <= 0.0015;
  const matches = candidates.filter((c) => near(c.start, segment.in) && near(c.end, segment.out));
  if (matches.length !== 1) {
    throw new Error(`No single framing candidate covers segment ${segment.label ?? ""} ${segment.in}-${segment.out}. Segments changed since the framing review; regenerate it with pnpm framing:review.`);
  }
  return matches[0];
}

// How a profile-sized frame is taken out of this source: the scale that covers
// the frame, how far the crop can slide, and how much source each axis keeps.
export function cropGeometry(sourceWidth, sourceHeight, profile) {
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) throw new Error("Source dimensions are required.");
  const scale = Math.max(profile.width / sourceWidth, profile.height / sourceHeight);
  const scaledWidth = sourceWidth * scale, scaledHeight = sourceHeight * scale;
  return {
    scale,
    scaledWidth, scaledHeight,
    rangeX: scaledWidth - profile.width,
    rangeY: scaledHeight - profile.height,
    keepWidth: profile.width / scale,
    keepHeight: profile.height / scale,
  };
}

// The framing anchor (0-1 per axis) that puts a face centre where it should
// sit in the output. An axis with no slack returns null: nothing to choose.
export function anchorForFace({ centreX, centreY, sourceWidth, sourceHeight, profile, verticalTarget = FRAMING_DEFAULTS.verticalTarget }) {
  const geometry = cropGeometry(sourceWidth, sourceHeight, profile);
  const place = (centre, range, outputSize, target) => {
    if (!(range > 0.5)) return null;
    return Math.min(1, Math.max(0, (centre * geometry.scale - outputSize * target) / range));
  };
  return {
    x: place(centreX, geometry.rangeX, profile.width, 0.5),
    y: place(centreY, geometry.rangeY, profile.height, verticalTarget),
    geometry,
  };
}

// The source rectangle a framing anchor keeps, in source pixels. Used for the
// proof frames a person actually looks at.
export function keptRect(framing, sourceWidth, sourceHeight, profile) {
  const g = cropGeometry(sourceWidth, sourceHeight, profile);
  const x = framing.x ?? 0.5, y = framing.y ?? 0.5;
  return {
    x: Math.round((x * g.rangeX) / g.scale),
    y: Math.round((y * g.rangeY) / g.scale),
    width: Math.round(g.keepWidth),
    height: Math.round(g.keepHeight),
  };
}

// Reads raw grayscale frames out of one ffmpeg run without holding the whole
// stream in memory.
function streamGray(ffmpeg, args, frameBytes, onFrame) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] });
    let chunks = [], size = 0, index = 0, failed = false, stderr = "";
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.stdout.on("data", (chunk) => {
      if (failed) return;
      chunks.push(chunk); size += chunk.length;
      if (size < frameBytes) return;
      const buffer = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, size);
      chunks = []; size = 0;
      let at = 0;
      try {
        while (buffer.length - at >= frameBytes) {
          onFrame(new Uint8Array(buffer.buffer, buffer.byteOffset + at, frameBytes), index++);
          at += frameBytes;
        }
      } catch (error) {
        failed = true; child.kill(); reject(error); return;
      }
      if (at < buffer.length) { const rest = buffer.subarray(at); chunks = [rest]; size = rest.length; }
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (failed) return;
      if (code !== 0) reject(new Error(`ffmpeg frame sampling failed: ${stderr.slice(-1200)}`));
      else resolve(index);
    });
  });
}

// Samples one source range and reports the faces found in each sampled frame,
// in source pixel coordinates.
export async function sampleRange({ ffmpeg = "ffmpeg", source, from, to, cascade, sourceWidth, sourceHeight, settings }) {
  const { sampleFps, detectWidth, minNeighbors } = { ...FRAMING_DEFAULTS, ...settings };
  const width = Math.min(detectWidth, sourceWidth);
  // Even dimensions keep the scaler exact for the usual chroma layouts.
  const height = Math.max(2, Math.round((sourceHeight * width) / sourceWidth / 2) * 2);
  const ratio = sourceWidth / width;
  const samples = [];
  await streamGray(
    ffmpeg,
    ["-v", "error", "-ss", String(from), "-t", String(+(to - from).toFixed(3)), "-i", source,
      "-vf", `fps=${sampleFps},scale=${width}:${height},format=gray`, "-f", "rawvideo", "-"],
    width * height,
    (gray, index) => {
      // The cascade window is 24 px, so anything that could be a face at the
      // source scale is searchable here; 24 is the floor either way.
      const faces = detectFaces(gray, width, height, cascade, { minSize: 24, minNeighbors });
      samples.push({
        time: +(from + index / sampleFps).toFixed(3),
        faces: faces.map((f) => ({
          x: Math.round(f.x * ratio), y: Math.round(f.y * ratio),
          width: Math.round(f.w * ratio), height: Math.round(f.h * ratio),
          neighbors: f.neighbors,
        })),
      });
    },
  );
  return { samples, detectWidth: width, detectHeight: height };
}

const quantile = (values, q) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
};

// Turns one shot's samples into a measured, reviewable proposal.
export function shotSignals({ samples, sourceWidth, sourceHeight, profile }) {
  const withFace = samples.filter((sample) => sample.faces.length);
  const coverage = samples.length ? withFace.length / samples.length : 0;
  // The largest face in a frame is the one a viewer reads as the subject.
  const primary = withFace.map((sample) => sample.faces[0]);
  const centresX = primary.map((f) => f.x + f.width / 2);
  const centresY = primary.map((f) => f.y + f.height / 2);
  const widths = primary.map((f) => f.width);
  const geometry = cropGeometry(sourceWidth, sourceHeight, profile);
  const medianX = quantile(centresX, 0.5), medianY = quantile(centresY, 0.5);
  const lowX = quantile(centresX, 0.1), highX = quantile(centresX, 0.9);
  const faceWidth = quantile(widths, 0.5);
  const driftPx = centresX.length ? highX - lowX : null;
  return {
    samples: samples.length,
    detected: withFace.length,
    coverage: +coverage.toFixed(3),
    multiFaceSamples: withFace.filter((sample) => sample.faces.length > 1).length,
    faceWidthPx: faceWidth,
    faceWidthFraction: faceWidth === null ? null : +(faceWidth / sourceWidth).toFixed(4),
    centreX: medianX === null ? null : Math.round(medianX),
    centreY: medianY === null ? null : Math.round(medianY),
    driftPx: driftPx === null ? null : Math.round(driftPx),
    driftFraction: driftPx === null ? null : +(driftPx / geometry.keepWidth).toFixed(3),
    keptWidthPx: Math.round(geometry.keepWidth),
    keptHeightPx: Math.round(geometry.keepHeight),
    medianNeighbors: quantile(primary.map((f) => f.neighbors), 0.5),
  };
}

// One candidate per shot: the unit a person actually decides. The kind names
// the strongest reason the proposal needs judgment; every measurement stays
// on the candidate so the reason can be checked rather than trusted.
export function framingCandidates({ segments, perSegmentSamples, sourceWidth, sourceHeight, profile, settings }) {
  const s = { ...FRAMING_DEFAULTS, ...settings };
  return segments.map((segment, index) => {
    const samples = perSegmentSamples[index] ?? [];
    const signals = shotSignals({ samples, sourceWidth, sourceHeight, profile });
    const centred = signals.centreX === null
      ? { x: null, y: null }
      : anchorForFace({
        centreX: signals.centreX, centreY: signals.centreY,
        sourceWidth, sourceHeight, profile, verticalTarget: s.verticalTarget,
      });

    let kind = "anchor";
    let note = "A static anchor on the detected face. Confirm on the proof frame that it keeps what the shot is about.";
    if (signals.coverage < s.minCoverage) {
      kind = "low-coverage";
      note = `A face was found in ${(signals.coverage * 100).toFixed(0)}% of samples, below the ${(s.minCoverage * 100).toFixed(0)}% needed to propose an anchor. A turned head, a dark frame or no person on camera all look like this. Set the framing yourself or choose bars.`;
    } else if (signals.multiFaceSamples > signals.detected * 0.25) {
      kind = "multi-face";
      note = `More than one face in ${signals.multiFaceSamples} of ${signals.detected} detected samples. The detector cannot tell which one the shot is about.`;
    } else if (signals.faceWidthFraction !== null && signals.faceWidthFraction < s.subjectWidthFraction) {
      kind = "face-inset";
      note = `The face is ${(signals.faceWidthFraction * 100).toFixed(1)}% of the source width, too small to be what the frame is about - typically a picture-in-picture camera over a screen recording. Anchoring on it would keep ${signals.keptWidthPx} px around the face and drop the rest of the picture, including whatever is being demonstrated. Decide what the vertical frame should show.`;
    } else if (signals.driftFraction !== null && signals.driftFraction > s.maxDriftFraction) {
      kind = "drift";
      note = `The face moves ${signals.driftPx} px across the shot, ${(signals.driftFraction * 100).toFixed(0)}% of the ${signals.keptWidthPx} px kept width. One static anchor will not hold it; consider splitting the segment or accepting a looser frame.`;
    }

    return {
      id: `f-${String(index + 1).padStart(3, "0")}`,
      kind,
      segment: index + 1,
      label: segment.label ?? null,
      start: segment.in,
      end: segment.out,
      proposed: centred.x === null ? null : {
        mode: "fill",
        x: +centred.x.toFixed(4),
        ...(centred.y === null ? {} : { y: +centred.y.toFixed(4) }),
      },
      signals,
      note,
    };
  });
}

// The framing a shot renders with, from the review and the recorded decisions.
// An accepted proposal uses the measured anchor; an adjusted one uses the
// reviewer's own numbers; "fit" letterboxes the shot instead of cropping it.
export function resolveSegmentFraming(candidate, decision) {
  if (!decision) throw new Error(`No framing decision for ${candidate.id}.`);
  if (decision.decision === "fit") return { mode: "fit" };
  if (decision.decision === "adjust") {
    const x = decision.x, y = decision.y;
    if (!(x >= 0 && x <= 1)) throw new Error(`Framing decision ${candidate.id} is "adjust" but has no x between 0 and 1.`);
    return { mode: "fill", x, ...(y === undefined ? {} : { y }) };
  }
  if (decision.decision === "accept") {
    if (!candidate.proposed) throw new Error(`Framing decision ${candidate.id} accepts a proposal, but no anchor could be measured for that shot. Use "adjust" with your own x, or "fit".`);
    return { ...candidate.proposed };
  }
  throw new Error(`Framing decision ${candidate.id} is unresolved ("${decision.decision}").`);
}
