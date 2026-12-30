// YouTube thumbnail (covers.css, 16:9, chosen by Kraven 2026-10-26): a
// near-black panel on the left with the title, a clean frame from the video
// on the right. Same glass title as the cover (GlassTitle.tsx); black and white.
import type { CalculateMetadataFunction } from "remotion";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { z } from "zod";
import { color, thumbnail as th } from "../design-system";
import { GlassTitle } from "./GlassTitle";

export const youTubeThumbnailSchema = z.object({
  // 1-4 words that truthfully name the topic. "|" forces a line break. The last
  // line goes on glass, so end on the word that matters.
  title: z.string().min(1),
  // Clean frame from the video, relative to public/ (scripts/make-cover.mjs extracts it).
  frameSrc: z.string(),
  // Vertical focus of the photo crop: 0 shows the top of the frame, 1 the bottom.
  focusY: z.number().min(0).max(1),
});

export type YouTubeThumbnailProps = z.infer<typeof youTubeThumbnailSchema>;

export const youTubeThumbnailDefaults: YouTubeThumbnailProps = {
  title: "VIDEO STUDIO",
  frameSrc: "samples/thumb-frame.png",
  focusY: 0.4,
};

export const calculateYouTubeThumbnailMetadata: CalculateMetadataFunction<YouTubeThumbnailProps> = () => ({
  width: th.width,
  height: th.height,
  durationInFrames: 1,
  fps: 30,
});

export const YouTubeThumbnail: React.FC<YouTubeThumbnailProps> = ({ title, frameSrc, focusY }) => {
  const W = th.width;
  const H = th.height;
  const panel = W * th.panel;
  const marginX = W * th.marginX;
  return (
    <AbsoluteFill style={{ background: color.bgInverse }}>
      <Img src={staticFile(frameSrc)} style={{ position: "absolute", left: panel, width: W - panel, height: H, objectFit: "cover", objectPosition: `50% ${focusY * 100}%` }} />
      <GlassTitle
        title={title}
        what="thumbnail"
        over="panel"
        withinWidth={panel - marginX * 1.6}
        sizeMax={H * th.sizeMax}
        style={{ top: "50%", transform: "translateY(-50%)", left: marginX }}
      />
    </AbsoluteFill>
  );
};
