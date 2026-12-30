// Edit-file cues layered onto the captioned video, each timed to a spoken word:
// - broll: keynote cutaways placed over the picture (the voice keeps playing)
// - zooms: a slow push-in on the speaker for an emphasized phrase
// - sfx:   restrained sound effects under the voice (public/sfx/, pnpm sfx);
//          a card can also carry its own, timed to what lands on it
import { AbsoluteFill, Audio, Easing, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { z } from "zod";
import { brollDefaults, BrollScene, brollSchema } from "../broll/BrollScene";
import { broll } from "../design-system";
import { cutawayActive, cutawayFrames, zoomScaleAt, zoomShift } from "./timing";
import { resolveSounds, soundPlacement } from "./sounds";
import { lookNames } from "../broll/looks";
import { cardSoundNames } from "../broll/validation";
import { AUDIO_STANDARD, sfxGain } from "../audio/standard";

export const brollCueSchema = brollSchema
  .pick({ variant: true, primary: true, icons: true })
  .extend({
    atMs: z.number().nonnegative(),
    secondary: z.string().optional(),
    beforeLabel: z.string().optional(),
    afterLabel: z.string().optional(),
    holdMs: z.number().positive().optional(),
    startAt: z.number().int().min(1).max(99).optional(),
    // Light or dark glass. Left out, the card follows the edit's brollLook, or light.
    look: z.enum(lookNames).optional(),
    // Sounds that meet the card's own moments: "auto" for the house pairing, or
    // one name per moment. Leave out for a silent card.
    sound: z.union([z.literal("auto"), z.array(z.enum(cardSoundNames))]).optional(),
    // Why this cutaway exists: the words spoken while it shows.
    spoken: z.string().optional(),
  });

export const zoomSchema = z.object({
  atMs: z.number().nonnegative(),
  durationMs: z.number().positive(),
  // Up to 1.25 toward the face; an aimed zoom (x and y) may go to 2.
  scale: z.number().min(1).max(2),
  // Point to look at, as fractions of the frame (0-1): a word on a board or
  // screen the speaker points at. Leave both out for the face-biased push.
  x: z.number().min(0).max(1).optional(),
  y: z.number().min(0).max(1).optional(),
  spoken: z.string().optional(),
}).superRefine((cue, ctx) => {
  if ((cue.x === undefined) !== (cue.y === undefined)) ctx.addIssue({ code: "custom", message: "An aimed zoom needs both x and y." });
  if (cue.x === undefined && cue.scale > 1.25) ctx.addIssue({ code: "custom", message: "A zoom without x and y goes to at most 1.25." });
});

export const sfxSchema = z.object({
  atMs: z.number().nonnegative(),
  // whoosh, hit and tick start at atMs. The premium sounds peak at atMs.
  sound: z.enum(["whoosh", "hit", "tick", "glide", "tap", "land", "latch", "resolve"]),
  volume: z.number().min(0).max(AUDIO_STANDARD.maxCueGain).optional(),
  spoken: z.string().optional(),
});

export type BrollCue = z.infer<typeof brollCueSchema>;
export type Zoom = z.infer<typeof zoomSchema>;
export type Sfx = z.infer<typeof sfxSchema>;

const ease = Easing.bezier(...broll.motion.ease);
const exitEase = Easing.bezier(...broll.motion.exitEase);

// The speaker's video, pushed in slowly during each zoom cue and eased back out.
export const ZoomedVideo: React.FC<{ src: string; zooms: Zoom[] }> = ({ src, zooms }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = (frame / fps) * 1000;
  const scale = zoomScaleAt(t, zooms, ease, exitEase);
  const cue = zooms.find((z) => t >= z.atMs && t < z.atMs + z.durationMs);
  if (cue?.x !== undefined && cue.y !== undefined) {
    const shift = zoomShift(scale, cue.x, cue.y);
    return (
      <AbsoluteFill style={{ transform: `translate(${shift.x * width}px, ${shift.y * height}px) scale(${scale})`, transformOrigin: "0 0" }}>
        <OffthreadVideo src={staticFile(src)} />
      </AbsoluteFill>
    );
  }
  // Push toward the face: centered, a little above the middle.
  return (
    <AbsoluteFill style={{ transform: `scale(${scale})`, transformOrigin: "50% 40%" }}>
      <OffthreadVideo src={staticFile(src)} />
    </AbsoluteFill>
  );
};

// True while a cutaway covers the picture. Captions step aside then: the card
// already carries the spoken idea, and captions over it would collide. The SRT keeps every word.
export const useCutawayActive = (cues: BrollCue[]) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return cutawayActive(frame, cues, fps, broll.timing);
};

export const BrollCutaways: React.FC<{ cues: BrollCue[] }> = ({ cues }) => {
  const { fps, width, height } = useVideoConfig();
  const ratio = width > height ? "16:9" : "9:16";
  return (
    <>
      {cues.map((c, i) => (
        <Sequence key={i} from={cutawayFrames(c, fps, broll.timing).from} durationInFrames={cutawayFrames(c, fps, broll.timing).duration} layout="none">
          <BrollScene {...brollDefaults} {...c} look={c.look ?? brollDefaults.look} ratio={ratio} secondary={c.secondary ?? ""} beforeLabel={c.beforeLabel ?? brollDefaults.beforeLabel} afterLabel={c.afterLabel ?? brollDefaults.afterLabel} />
        </Sequence>
      ))}
    </>
  );
};

export const SoundEffects: React.FC<{ cues: Sfx[]; cards?: BrollCue[]; scale?: number }> = ({ cues, cards = [], scale = 1 }) => {
  const { fps } = useVideoConfig();
  return (
    <>
      {resolveSounds({ broll: cards, sfx: cues }, fps).map((sound, i) => {
        const { from, trimBefore } = soundPlacement(sound, fps);
        const gain = sfxGain(sound.sound as Sfx["sound"], sound.volume, scale);
        return (
          <Sequence key={i} from={from} layout="none">
            {/* A sound cut short by the start of the video fades in, so it cannot click. */}
            <Audio src={staticFile(`sfx/${sound.file}.wav`)} trimBefore={trimBefore || undefined} volume={sound.skipMs > 0 ? (frame) => gain * Math.min(1, (frame + 1) / 3) : gain} />
          </Sequence>
        );
      })}
    </>
  );
};
