// Turns the sound cues of an edit into files with exact start times.
//
// whoosh, hit and tick start at their atMs, as they always have. The premium
// sounds work the other way round: atMs, or the moment on a card, is when the
// sound should be at its loudest, and playback starts early by the measured peak
// time of the file. Changing a card's words or length therefore keeps its sound
// in place. No Remotion import: render scripts and tests use this file too.
import { isPremiumSound, PREMIUM_FILES, PREMIUM_TAKES, type PremiumFile, type PremiumSound } from "../audio/premium.ts";
import { type CardContent, cardMoments } from "../broll/validation.ts";

export type SoundCue = { atMs: number; sound: string; volume?: number };
export type SoundingCard = CardContent & { atMs: number };
export type ResolvedSound = {
  sound: string;
  // File name in public/sfx, without the extension.
  file: string;
  // When the file starts, and how much of its beginning is skipped because the
  // video had not begun yet.
  startMs: number;
  skipMs: number;
  // The moment the sound is aimed at; for the original effects, their start.
  targetMs: number;
  volume?: number;
};

// The house pairing for each moment. Resolve is kept for one place: the last
// workflow card in the video. Earlier workflow cards end on a tap.
function automatic(card: SoundingCard, lastWorkflow: boolean): string[] {
  return cardMoments(card).map((moment, i, all) => {
    if (moment.name === "cut") return "glide";
    if (moment.name === "solution" || moment.name === "result") return card.variant === "phrase" ? "tap" : "land";
    if (moment.name === "latch") return "latch";
    if (moment.name === "text") return "none";
    return card.variant === "aiWorkflow" && lastWorkflow && i === all.length - 1 ? "resolve" : "tap";
  });
}

export function resolveSounds({ broll = [], sfx = [] }: { broll?: SoundingCard[]; sfx?: SoundCue[] }, fps: number): ResolvedSound[] {
  const cards = broll.filter(card => card.sound !== undefined);
  const lastWorkflow = cards.filter(card => card.sound === "auto" && card.variant === "aiWorkflow").sort((a, b) => a.atMs - b.atMs).at(-1);
  const cues: SoundCue[] = [...sfx];
  for (const card of cards) {
    const names = card.sound === "auto" ? automatic(card, card === lastWorkflow) : (card.sound as readonly string[]);
    // The card appears on a whole frame, so its sounds count from that frame.
    const cut = Math.round((card.atMs / 1000) * fps) * 1000 / fps;
    cardMoments(card).forEach((moment, i) => { if (names[i] !== "none") cues.push({ atMs: cut + moment.ms, sound: names[i] }); });
  }
  const used: Partial<Record<PremiumSound, number>> = {};
  return cues.sort((a, b) => a.atMs - b.atMs).map(cue => {
    const base = { sound: cue.sound, targetMs: cue.atMs, ...(cue.volume === undefined ? {} : { volume: cue.volume }) };
    if (!isPremiumSound(cue.sound)) return { ...base, file: cue.sound, startMs: cue.atMs, skipMs: 0 };
    const takes: readonly PremiumFile[] = PREMIUM_TAKES[cue.sound], turn = used[cue.sound] ?? 0;
    used[cue.sound] = turn + 1;
    const file = takes[turn % takes.length], start = cue.atMs - PREMIUM_FILES[file].peakMs;
    return { ...base, file, startMs: Math.max(0, start), skipMs: Math.max(0, -start) };
  });
}

// Every file an edit plays, for staging and fingerprints.
export const soundFiles = (edit: { broll?: SoundingCard[]; sfx?: SoundCue[] }) =>
  [...new Set(resolveSounds(edit, 60).map(sound => sound.file))];

// Frame placement. Premium files open with a short silence, so the part of a
// frame between the exact start and the frame grid is trimmed from that silence
// and the peak stays exact at any frame rate.
export function soundPlacement(sound: ResolvedSound, fps: number) {
  const start = (sound.startMs / 1000) * fps;
  if (!isPremiumSound(sound.sound)) return { from: Math.round(start), trimBefore: 0 };
  const from = Math.max(0, Math.ceil(start - 1e-6));
  return { from, trimBefore: Math.max(0, from - start) + (sound.skipMs / 1000) * fps };
}
