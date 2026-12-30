import { zColor } from "@remotion/zod-types";
import type { CalculateMetadataFunction } from "remotion";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { z } from "zod";
import { broll, font, formats } from "../design-system";
import { GRAIN } from "./grain";
import { type LookName, lookNames, LOOKS } from "./looks";
import { PUSH, smooth } from "./motion";
import { GlassDefs } from "./primitives";
import { SCENES } from "./scenes";
import type { SceneContext } from "./types";
import { assertCardTiming, cardHoldMs, iconNames } from "./validation";

export const brollSchema = z.object({
  variant: z.enum([
    "keyword",
    "phrase",
    "number",
    "beforeAfter",
    "problemSolution",
    "mythReality",
    "steps",
    "stat",
    "quote",
    "warning",
    "aiWorkflow",
    "humanReview",
  ]),
  ratio: z.enum(["9:16", "16:9"]),
  // Wording rule: primary 1-5 words, supporting 0-8 words.
  primary: z.string().min(1),
  secondary: z.string(),
  beforeLabel: z.string(),
  afterLabel: z.string(),
  // The finish of the card: glass in daylight or glass at night.
  look: z.enum(lookNames),
  // Optional overrides: icon ink, and a plain color in place of the soft ground.
  accent: zColor().optional(),
  bg: zColor().optional(),
  // Overrides the design-system hold so a cutaway can match the spoken beat.
  holdMs: z.number().positive().optional(),
  // Steps cards: number of the first step, so a list split over several
  // cards keeps counting (1-3, 4-6, ...). Defaults to 1.
  startAt: z.number().int().min(1).max(99).optional(),
  // One topic icon per part: above a keyword, in place of the step number, or on
  // the workflow tile. A problemSolution card may name the solution icon alone.
  icons: z.array(z.enum(iconNames)).optional(),
  // Match the edited video's frame rate so cutaways move as smoothly as the
  // footage around them. Defaults to the 59.94 fps masters.
  fps: z.number().min(1).max(240).optional(),
  showSafeArea: z.boolean(),
});

export type BrollProps = z.infer<typeof brollSchema>;

export const brollDefaults: BrollProps = {
  variant: "keyword",
  ratio: "9:16",
  primary: "OVERENGINEERING",
  secondary: "",
  beforeLabel: "Before",
  afterLabel: "After",
  look: "light" satisfies LookName,
  showSafeArea: false,
};

const timelineFor = (props: BrollProps) => {
  const holdMs = cardHoldMs(props, broll.timing);
  return { fadeAt: broll.timing.inMs + holdMs, total: broll.timing.inMs + holdMs + broll.timing.outMs };
};

const BROLL_FPS = 60000 / 1001;

// One pass of entrance -> hold -> exit (the design-system preview loops).
export const calculateBrollMetadata: CalculateMetadataFunction<BrollProps> = ({ props }) => {
  assertCardTiming(props, broll.timing);
  const f = props.ratio === "9:16" ? formats.vertical : formats.landscape;
  const fps = props.fps ?? BROLL_FPS;
  return {
    width: f.width,
    height: f.height,
    fps,
    durationInFrames: Math.ceil((timelineFor(props).total / 1000) * fps),
  };
};

export const BrollScene: React.FC<BrollProps> = (props) => {
  assertCardTiming(props, broll.timing);
  const frame = useCurrentFrame();
  const { fps, width: W, height: H } = useVideoConfig();
  const is916 = props.ratio === "9:16";
  const u = (H / 100) * (is916 ? broll.layout.vertical : broll.layout.landscape).scale;
  const safe = is916 ? broll.safe.vertical : broll.safe.landscape;
  const safeX = safe.x * W;
  const safeY = safe.y * H;
  const ms = (frame / fps) * 1000;
  const { fadeAt, total } = timelineFor(props);
  const look = LOOKS[props.look];
  const background = props.bg ?? look.ground;

  const ctx: SceneContext = {
    p: props.primary,
    s: props.secondary,
    beforeLabel: props.beforeLabel,
    afterLabel: props.afterLabel,
    startAt: props.startAt ?? 1,
    icons: props.icons,
    look,
    accent: props.accent,
    is916,
    u,
    ms,
    total,
    availW: W - safeX * 2,
    availH: H - safeY * 2,
    lines: (portrait) => (is916 ? portrait : 1),
  };

  // The ground is painted twice on purpose. Glass blurs only what is inside the
  // layer it fades with, so the fading layer needs its own copy to blur.
  // It is never fully opaque either: crossing from 1 changes how the browser blends
  // the layer, which shows as one step in brightness when the fade begins.
  return (
    <AbsoluteFill style={{ background, overflow: "hidden", fontFamily: font.sans }}>
      <AbsoluteFill style={{ background, opacity: 0.9999 * (1 - smooth((ms - fadeAt) / broll.timing.outMs)) }}>
        <GlassDefs ctx={ctx} />
        <div
          style={{
            position: "absolute",
            left: safeX,
            top: safeY,
            width: W - safeX * 2,
            height: H - safeY * 2,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            // A slow push-in for as long as the card shows.
            transform: `scale(${1 + PUSH * Math.min(1, ms / total)})`,
          }}
        >
          {SCENES[props.variant](ctx)}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ backgroundImage: `url(${GRAIN})` }} />
      {props.showSafeArea ? (
        <div style={{ position: "absolute", left: safeX, top: safeY, right: safeX, bottom: safeY, border: "2px dashed #7F859588", borderRadius: 8 }} />
      ) : null}
    </AbsoluteFill>
  );
};
