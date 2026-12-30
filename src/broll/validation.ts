// Pure rules shared by preflight, standalone cards and timed cutaways.
import { glyphNames, LATCH_LAYER, GLYPHS, type GlyphName } from "./glyphs.ts";
import { type LookName, lookNames } from "./looks.ts";
import { ANNOUNCE, beatIn, COMPARE, COUNT, KEYWORD, landing, type Move, MYTH, partMove, phraseKey, PROBLEM, quoteWord, SUPPORT } from "./motion.ts";

export const MIN_READING_MS = 900;
export const variants = ["keyword", "phrase", "number", "beforeAfter", "problemSolution", "mythReality", "steps", "stat", "quote", "warning", "aiWorkflow", "humanReview"] as const;
type Variant = typeof variants[number];
export const iconNames = glyphNames;
export const cardSoundNames = ["glide", "tap", "land", "latch", "resolve", "none"] as const;
export type CardContent = { variant: string; primary: string; secondary?: string; holdMs?: number; startAt?: number; icons?: readonly string[]; look?: LookName; sound?: CardSound };
// Sounds for a card: "auto", or one name per moment (see cardMoments) with "none" to skip one.
export type CardSound = "auto" | readonly string[];
export type CardTiming = { inMs: number; holdMs: number; outMs: number };
export const splitCardParts = (text: string, allowVs = false) =>
  text.split(allowVs ? /\s*(?:→|->|\/|\bvs\b|\|)\s*/i : /\s*(?:→|->|\/|\|)\s*/).map(part => part.trim());
export type ParsedNumber = { prefix: string; value: number; suffix: string; decimals: number };
export function parseCardNumber(text: string): ParsedNumber | null {
  const match = text.trim().match(/^([₱$€£¥]?)([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)([^\d]*)$/u);
  if (!match) return null;
  const value = Number(match[2].replaceAll(",", ""));
  if (!Number.isFinite(value)) return null;
  return { prefix: match[1], value, suffix: match[3], decimals: (match[2].split(".")[1] ?? "").length };
}
const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
export function assertCardContent(cue: CardContent) {
  if (!variants.includes(cue.variant as Variant)) throw new Error(`Unknown B-roll variant: ${cue.variant}`);
  if (typeof cue.primary !== "string" || !cue.primary.trim()) throw new Error("B-roll primary text is required.");
  if (cue.secondary !== undefined && (typeof cue.secondary !== "string" || words(cue.secondary) > 8)) throw new Error("B-roll secondary text must contain at most 8 words.");
  if (cue.look !== undefined && !lookNames.includes(cue.look)) throw new Error(`look: use ${lookNames.join(" or ")}.`);
  const paired = ["beforeAfter", "problemSolution", "mythReality"].includes(cue.variant);
  const structured = paired || cue.variant === "steps" || cue.variant === "aiWorkflow";
  const parts = structured ? splitCardParts(cue.primary, cue.variant === "beforeAfter") : [cue.primary];
  if (parts.some(part => !part.trim())) throw new Error(`${cue.variant}: every part needs text.`);
  if (paired && parts.length !== 2) throw new Error(`${cue.variant}: provide exactly two parts; no text is discarded.`);
  if (cue.variant === "steps" && parts.length > 3) throw new Error("steps: provide 1–3 steps; split longer sequences into reviewed cards.");
  if (cue.startAt !== undefined && (cue.variant !== "steps" || !Number.isInteger(cue.startAt) || cue.startAt < 1 || cue.startAt + parts.length - 1 > 99)) throw new Error("startAt: a whole number from 1, on steps cards only, with the last step at most 99.");
  if (cue.variant === "aiWorkflow" && (parts.length < 2 || parts.length > 3)) throw new Error("aiWorkflow: provide 2–3 explicit nodes; fallback labels are not permitted.");
  if (parts.some(part => words(part) > 5)) throw new Error("B-roll primary text must contain at most 5 words per part.");
  if (cue.icons !== undefined) {
    if (!["keyword", "problemSolution", "steps", "aiWorkflow"].includes(cue.variant)) throw new Error("icons: supported on keyword, problemSolution, steps and aiWorkflow cards.");
    if (!Array.isArray(cue.icons) || cue.icons.some(name => !(iconNames as readonly string[]).includes(name))) throw new Error(`icons: use names from ${iconNames.join(", ")}.`);
    // The problem side may stay a plain word, so one icon there means the solution.
    const solutionOnly = cue.variant === "problemSolution" && cue.icons.length === 1;
    if (cue.icons.length !== parts.length && !solutionOnly) throw new Error(`icons: provide one per part (${parts.length}).`);
  }
  if (cue.sound !== undefined && cue.sound !== "auto") {
    const moments = cardMoments(cue);
    if (!Array.isArray(cue.sound) || cue.sound.some(name => !(cardSoundNames as readonly string[]).includes(name))) throw new Error(`sound: use "auto" or a list of ${cardSoundNames.join(", ")}.`);
    if (cue.sound.length !== moments.length) throw new Error(`sound: provide one per moment (${moments.map(moment => moment.name).join(", ")}); use "none" to skip one.`);
  }
  if (cue.variant === "number" || cue.variant === "stat") {
    const number = parseCardNumber(cue.primary);
    if (!number) throw new Error(`${cue.variant}: provide an explicit finite number; no numeric fallback is permitted.`);
    if (cue.variant === "stat" && (number.prefix || number.suffix.trim() !== "%" || number.value < 0 || number.value > 100)) throw new Error("stat: provide a percentage from 0% to 100%; use number for other amounts.");
  }
}
const ends = (move: Move) => move.at + move.dur;
// When the last part of a card has settled, in milliseconds after the cut.
export function revealEndMs(cue: CardContent): number {
  assertCardContent(cue);
  const count = words(cue.primary), note = cue.secondary?.trim() ? ends(SUPPORT) : 0;
  switch (cue.variant) {
    case "keyword": return ends(cue.icons?.length ? KEYWORD.text : KEYWORD.textAlone);
    case "phrase": return ends(phraseKey(count));
    case "number":
    case "stat": return Math.max(ends(COUNT), note);
    case "beforeAfter": return ends(COMPARE.after);
    case "problemSolution": return ends(PROBLEM.solution);
    case "mythReality": return ends(MYTH.reality);
    case "steps":
    case "aiWorkflow": return ends(beatIn(splitCardParts(cue.primary).length - 1));
    case "quote": return Math.max(ends(quoteWord(count - 1)), note);
    case "warning": return Math.max(ends(ANNOUNCE.text), note);
    case "humanReview": return Math.max(ends(ANNOUNCE.text), ends(ANNOUNCE.badge), note);
    default: throw new Error(`Unknown B-roll variant: ${cue.variant}`);
  }
}
// Hold used when a cue names none: the preset, or the reading-time minimum when a
// card with several beats needs longer. An explicit holdMs is never changed: a
// short one still fails with the value it needs.
export function cardHoldMs(cue: CardContent, timing: CardTiming): number {
  return cue.holdMs ?? Math.max(timing.holdMs, Math.ceil(revealEndMs(cue) + MIN_READING_MS - timing.inMs));
}

// The moments on a card a sound can meet, in milliseconds after the cut.
export type CardMoment = { name: "cut" | "part" | "solution" | "latch" | "text" | "result"; ms: number };
export function cardMoments(cue: CardContent): CardMoment[] {
  const moments: CardMoment[] = [{ name: "cut", ms: 0 }];
  if (cue.variant === "steps" || cue.variant === "aiWorkflow") {
    splitCardParts(cue.primary).slice(1).forEach((_, i) => moments.push({ name: "part", ms: landing(beatIn(i + 1)) }));
  } else if (cue.variant === "problemSolution") moments.push({ name: "solution", ms: landing(PROBLEM.solution) });
  else if (cue.variant === "keyword" && cue.icons?.length) {
    const icon = cue.icons[0] as GlyphName, layer = LATCH_LAYER[icon];
    if (layer !== undefined) moments.push({ name: "latch", ms: landing(partMove(KEYWORD.icon.at, GLYPHS[icon][layer][3])) });
    moments.push({ name: "text", ms: landing(KEYWORD.text) });
  } else if (cue.variant === "phrase") moments.push({ name: "result", ms: landing(phraseKey(words(cue.primary))) });
  else if (cue.variant === "number" || cue.variant === "stat") moments.push({ name: "result", ms: landing(COUNT) });
  else if (cue.variant === "beforeAfter") moments.push({ name: "result", ms: landing(COMPARE.after) });
  else if (cue.variant === "mythReality") moments.push({ name: "result", ms: landing(MYTH.reality) });
  return moments;
}

export function assertCardTiming(cue: CardContent, timing: CardTiming) {
  if (![timing.inMs, timing.holdMs, timing.outMs].every(value => Number.isFinite(value) && value > 0)) throw new Error("Invalid B-roll motion configuration.");
  const hold = cardHoldMs(cue, timing);
  if (!Number.isFinite(hold) || hold <= 0) throw new Error("B-roll holdMs must be a positive finite number.");
  const end = revealEndMs(cue);
  const minimumHoldMs = Math.ceil(Math.max(timing.inMs, end) + MIN_READING_MS - timing.inMs);
  if (hold < minimumHoldMs) throw new Error(`${cue.variant}: holdMs ${hold} is too short. Use at least ${minimumHoldMs} ms so the last reveal has ${MIN_READING_MS} ms of reading time. Review placement; timing was not extended automatically.`);
  return { revealEndMs: end, minimumHoldMs };
}
