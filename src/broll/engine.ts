// Text helpers for the cards. Times and easing live in motion.ts.
import { parseCardNumber, splitCardParts } from "./validation";

export type { ParsedNumber } from "./validation";
export const parseNum = parseCardNumber;

export const fmtNum = (n: number, d: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

// Multi-part scenes split on " → ", "->", "/", "|" (and "vs" for before/after).
export const splitParts = splitCardParts;
