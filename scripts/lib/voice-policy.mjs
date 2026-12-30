import { readFileSync } from 'node:fs';
// The owner's standing choice for the voice, from studio.local.json:
//   "audio": { "voice": "standard" }  normalize the master to the house target
//   "audio": { "voice": "raw" }       keep the recorded level and sound; the
//                                     owner levels and processes it by hand
// Missing means "standard". Anything else is refused rather than guessed,
// because a typo here would silently decide how someone's voice sounds.
export const VOICE_POLICIES = Object.freeze(['standard', 'raw']);
export const RAW_VOICE_REASON = 'studio.local.json audio.voice is "raw": the owner keeps the recorded voice and levels or processes it by hand';

export function voicePolicy(settings = readSettings()) {
  const value = settings?.audio?.voice;
  if (value === undefined) return 'standard';
  if (!VOICE_POLICIES.includes(value)) throw new Error(`studio.local.json audio.voice must be one of ${VOICE_POLICIES.join(', ')}, not ${JSON.stringify(value)}.`);
  return value;
}

function readSettings() {
  const file = process.env.STUDIO_CONFIG;
  return file ? JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) : {};
}

// The largest plain attenuation an edit may ask for on a voice that is not
// normalized. It exists to bring a raw take under the true-peak ceiling, not
// to level it: a bigger change is a mix decision for the owner's own pass.
export const MAX_TRIM_DB = 6;

// What an edit asks for under a policy: whether the master is normalized, and
// why not. A raw policy refuses an edit that would process the voice anyway,
// instead of letting one file quietly override a standing preference.
// "loudness": { "trimDb": -0.5, "trimReason": "..." } lowers a voice that is
// not normalized by a fixed amount: plain gain, no compression or limiting, so
// the recording keeps its own dynamics and speech-to-room gap. Only
// attenuation is allowed, and the owner's decision must be recorded.
export function loudnessPlan(edit, policy = voicePolicy()) {
  const optOut = edit.loudness?.normalize === false;
  const reason = typeof edit.loudness?.reason === 'string' ? edit.loudness.reason.trim() : '';
  const trim = trimFor(edit);
  if (policy === 'raw') {
    if (edit.voice) throw new Error(`This edit sets a voice chain ("${edit.voice}") but ${RAW_VOICE_REASON}. Remove "voice", or change audio.voice to "standard" if the owner wants this recording processed.`);
    if (edit.loudness?.normalize === true) throw new Error(`This edit asks for loudness normalization but ${RAW_VOICE_REASON}. Remove "loudness", or change audio.voice to "standard" if the owner wants this recording normalized.`);
    return { normalize: false, reason: reason || RAW_VOICE_REASON, policy, ...trim };
  }
  if (optOut && !reason) throw new Error('"loudness": { "normalize": false } needs a "reason" recording who decided to skip voice normalization and why.');
  if (!optOut && trim.trimDb !== undefined) throw new Error('"loudness.trimDb" applies only to a voice that is not normalized; normalization already sets the level and peak.');
  return optOut ? { normalize: false, reason, policy, ...trim } : { normalize: true, reason: null, policy };
}

function trimFor(edit) {
  const value = edit.loudness?.trimDb;
  if (value === undefined) return {};
  if (typeof value !== 'number' || !Number.isFinite(value) || value >= 0 || value < -MAX_TRIM_DB) throw new Error(`"loudness.trimDb" must be a negative number of dB no lower than -${MAX_TRIM_DB} (attenuation only), not ${JSON.stringify(value)}.`);
  const trimReason = typeof edit.loudness?.trimReason === 'string' ? edit.loudness.trimReason.trim() : '';
  if (!trimReason) throw new Error('"loudness.trimDb" needs a "trimReason" recording who decided the trim and why.');
  return { trimDb: value, trimReason };
}
