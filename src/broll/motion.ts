// Shared motion for the B-roll cards. The picture and the sound both read the
// times below, so a sound can meet the moment something lands on screen. Plain
// arithmetic with no Remotion import: scripts and tests load this file too.
// Every time is in real milliseconds after the cut to the card.

// cubic-bezier(.4, 0, .1, 1): eases in and out, with no overshoot.
const X1 = 0.4, X2 = 0.1;
export function smooth(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let low = 0, high = 1, s = x;
  for (let i = 0; i < 32; i++) {
    s = (low + high) / 2;
    if (3 * (1 - s) * (1 - s) * s * X1 + 3 * (1 - s) * s * s * X2 + s * s * s < x) low = s; else high = s;
  }
  return 3 * (1 - s) * s * s + s * s * s;
}

export type Move = { at: number; dur: number };
export const progress = (ms: number, move: Move) => smooth((ms - move.at) / move.dur);

// A move lands when it has covered 90% of its distance; the rest is a soft settle.
export const LANDED = 0.9;
const inverse = (value: number) => {
  let low = 0, high = 1;
  for (let i = 0; i < 40; i++) { const mid = (low + high) / 2; if (smooth(mid) < value) low = mid; else high = mid; }
  return high;
};
// When a move has covered this share of its distance.
export const whenProgress = (move: Move, value: number) => move.at + inverse(value) * move.dur;
const landedAt = inverse(LANDED);
export const landing = (move: Move) => move.at + landedAt * move.dur;

// Slow push-in across the whole card.
export const PUSH = 0.025;

// steps and aiWorkflow: one idea on screen at a time.
export const BEAT_MS = 1100;
export const beatIn = (index: number): Move => ({ at: index * BEAT_MS + 192, dur: 768 });
export const beatOut = (index: number): Move => ({ at: index * BEAT_MS + 1008, dur: 384 });

// problemSolution: the problem steps back to make room for the solution.
export const PROBLEM = {
  enter: { at: 0, dur: 798 },
  yield: { at: 1092, dur: 1092 },
  solution: { at: 1218, dur: 1092 },
} as const;

// keyword: the icon lands alone, then lifts to let the words in.
export const KEYWORD = {
  icon: { at: 0, dur: 800 },
  lift: { at: 720, dur: 1040 },
  text: { at: 960, dur: 1040 },
  textAlone: { at: 80, dur: 900 },
} as const;

// Moving parts inside an icon start with the icon and settle just after it.
export const partMove = (enterAt: number, delay: number): Move => ({ at: enterAt + 144 + delay * 0.4, dur: 864 });

// The other cards. Each one finishes no later than its earlier design did, so a
// hold written for that design is still long enough.
export const SUPPORT: Move = { at: 560, dur: 700 };
export const COUNT: Move = { at: 60, dur: 1360 };
export const phraseWord = (index: number): Move => ({ at: index * 99, dur: 760 });
export const phraseKey = (words: number): Move => ({ at: (words - 1) * 99 + 160, dur: 880 });
export const quoteWord = (index: number): Move => ({ at: 60 + index * 75, dur: 760 });
export const ANNOUNCE = {
  icon: { at: 0, dur: 800 },
  text: { at: 216, dur: 820 },
  badge: { at: 320, dur: 860 },
} as const;
export const COMPARE = {
  before: { at: 0, dur: 760 },
  yield: { at: 700, dur: 1000 },
  after: { at: 780, dur: 960 },
} as const;
export const MYTH = {
  enter: { at: 0, dur: 760 },
  strike: { at: 700, dur: 480 },
  yield: { at: 1000, dur: 960 },
  reality: { at: 1080, dur: 912 },
} as const;
