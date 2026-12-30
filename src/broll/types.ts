import type { Look } from "./looks";
import type { iconNames } from "./validation";

export type SceneContext = {
  p: string;
  s: string;
  beforeLabel: string;
  afterLabel: string;
  // Number of the first step on a steps card (1 unless a list continues).
  startAt: number;
  // Optional topic icon per part.
  icons?: (typeof iconNames)[number][];
  look: Look;
  // Replaces the ink of icons and the stat ring.
  accent?: string;
  is916: boolean;
  // One percent of the canvas height, times the layout scale.
  u: number;
  // Real time since the cut, and how long the card shows, in milliseconds.
  ms: number;
  total: number;
  availW: number;
  availH: number;
  // Most lines a part may take: a wide canvas keeps every part on one line.
  lines: (portrait: number) => number;
};
