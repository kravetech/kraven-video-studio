// The premium sound set, generated locally by scripts/lib/premium-sfx.mjs.
// peakMs is the loudest moment of each file, measured from its start. Playback
// begins that much early, so the peak meets the picture. checkSound() measures
// every generated file against these numbers.
export const PREMIUM_FILES = {
  "glide-1": { durationMs: 1226, peakMs: 344.6 },
  "glide-2": { durationMs: 1226, peakMs: 317.7 },
  "glide-3": { durationMs: 1186, peakMs: 350.5 },
  "tap-1": { durationMs: 474, peakMs: 55 },
  "tap-2": { durationMs: 474, peakMs: 55.1 },
  "tap-3": { durationMs: 474, peakMs: 55.5 },
  land: { durationMs: 1104, peakMs: 61.2 },
  latch: { durationMs: 702, peakMs: 142.7 },
  resolve: { durationMs: 1840, peakMs: 153.2 },
} as const;
export type PremiumFile = keyof typeof PREMIUM_FILES;

// Several takes of the same sound are used in turn, so repeats never sound identical.
export const PREMIUM_TAKES = {
  glide: ["glide-1", "glide-2", "glide-3"],
  tap: ["tap-1", "tap-2", "tap-3"],
  land: ["land"],
  latch: ["latch"],
  resolve: ["resolve"],
} as const satisfies Record<string, readonly PremiumFile[]>;
export type PremiumSound = keyof typeof PREMIUM_TAKES;
export const isPremiumSound = (sound: string): sound is PremiumSound => Object.hasOwn(PREMIUM_TAKES, sound);
