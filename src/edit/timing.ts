// Shared frame arithmetic keeps cutaway visibility and caption suppression
// on exactly the same frames, including fractional frame rates.
import { isPremiumSound } from "../audio/premium.ts";
import { type CardContent, cardHoldMs } from "../broll/validation.ts";

type Cutaway = { atMs: number; holdMs?: number } & Partial<CardContent>;
type ZoomCue = { atMs: number; durationMs: number; scale: number; x?: number; y?: number };
type SoundCue = { atMs: number; sound: string };
type CardTiming = { inMs: number; holdMs: number; outMs: number };

export const soundDurationMs = { whoosh: 550, hit: 350, tick: 50 } as const;

export function cutawayFrames(cue: Cutaway, fps: number, timing: CardTiming) {
  const holdMs = cue.variant && cue.primary ? cardHoldMs(cue as CardContent, timing) : cue.holdMs ?? timing.holdMs;
  return {
    from: Math.round((cue.atMs / 1000) * fps),
    duration: Math.ceil(((timing.inMs + holdMs + timing.outMs) / 1000) * fps),
  };
}

export function cutawayActive(frame: number, cues: Cutaway[], fps: number, timing: CardTiming) {
  return cues.some(cue => {
    const { from, duration } = cutawayFrames(cue, fps, timing);
    return frame >= from && frame < from + duration;
  });
}

export function zoomScaleAt(timeMs: number, cues: ZoomCue[], ease: (value: number) => number, exitEase: (value: number) => number) {
  const cue = cues.find(cue => timeMs >= cue.atMs && timeMs < cue.atMs + cue.durationMs);
  if (!cue) return 1;
  const rampMs = Math.min(450, cue.durationMs / 2);
  const enter = ease(Math.min(1, (timeMs - cue.atMs) / rampMs));
  const exit = 1 - exitEase(Math.max(0, (timeMs - (cue.atMs + cue.durationMs - rampMs)) / rampMs));
  return 1 + (cue.scale - 1) * Math.min(enter, exit);
}

// Where an aimed zoom looks. The point (x, y, as fractions of the frame) moves
// toward the target position while the picture scales, and the picture edge is
// never pulled inside the frame, so a word near the border cannot expose black.
// Returns the translation as fractions of the frame for a top-left origin.
export const ZOOM_TARGET = { x: 0.5, y: 0.4 } as const;
export function zoomShift(scale: number, x: number, y: number, target: { x: number; y: number } = ZOOM_TARGET) {
  const axis = (point: number, goal: number) => Math.min(0, Math.max(1 - scale, goal - point * scale));
  return { x: axis(x, target.x), y: axis(y, target.y) };
}

export function assertEnhancementTimeline(
  cues: { broll: Cutaway[]; zooms: ZoomCue[]; sfx: SoundCue[] },
  fps: number,
  durationInFrames: number,
  timing: CardTiming,
) {
  const check = (name: string, ranges: { from: number; duration: number }[], overlaps: boolean) => {
    const sorted = [...ranges].sort((a, b) => a.from - b.from);
    sorted.forEach((range, index) => {
      if (!Number.isFinite(range.from) || !Number.isFinite(range.duration) || range.from < 0 || range.duration < 1 || range.from + range.duration > durationInFrames) {
        throw new Error(`${name} cue ${index + 1} is outside the rendered video. Shorten or move the cue.`);
      }
      if (!overlaps && index > 0 && sorted[index - 1].from + sorted[index - 1].duration > range.from) {
        throw new Error(`${name} cues overlap. Schedule one ${name} at a time.`);
      }
    });
  };
  check("B-roll", cues.broll.map(cue => cutawayFrames(cue, fps, timing)), false);
  check("zoom", cues.zooms.map(cue => ({ from: Math.round(cue.atMs * fps / 1000), duration: Math.ceil(cue.durationMs * fps / 1000) })), false);
  // The original effects must finish inside the video. A premium sound only has to
  // reach its peak there; its soft tail may run past the end.
  check("sound", cues.sfx.map(cue => ({ from: Math.round(cue.atMs * fps / 1000), duration: isPremiumSound(cue.sound) ? 1 : Math.ceil(soundDurationMs[cue.sound as keyof typeof soundDurationMs] * fps / 1000) })), true);
}
