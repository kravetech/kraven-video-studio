// Instagram & Facebook video cover (covers.css, revision 1, restored): a clean
// frame from the video with a large white uppercase title, left-aligned and
// stacked, its last line on dark glass (GlassTitle.tsx).
import type { CalculateMetadataFunction } from "remotion";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { z } from "zod";
import { cover, VIDEO_DENSITY as D } from "../design-system";
import { GlassTitle } from "./GlassTitle";

export const videoCoverSchema = z.object({
  // 1-4 words that truthfully name the topic. "|" forces a line break. The last
  // line goes on glass, so end on the word that matters.
  title: z.string().min(1),
  // Frame from the video, relative to public/ (scripts/make-cover.mjs extracts it).
  frameSrc: z.string(),
  // "closeup" when the face fills the frame: the title drops below the chin.
  framing: z.enum(["standard", "closeup"]),
});

export type VideoCoverProps = z.infer<typeof videoCoverSchema>;

export const videoCoverDefaults: VideoCoverProps = {
  title: "VIDEO STUDIO",
  frameSrc: "samples/cover-frame.png",
  framing: "standard",
};

export const calculateVideoCoverMetadata: CalculateMetadataFunction<VideoCoverProps> = () => ({
  width: cover.width,
  height: cover.height,
  durationInFrames: 1,
  fps: 30,
});

export const VideoCover: React.FC<VideoCoverProps> = ({ title, frameSrc, framing }) => {
  const W = cover.width;
  const H = cover.height;
  return (
    <AbsoluteFill>
      <Img src={staticFile(frameSrc)} style={{ width: W, height: H, objectFit: "cover" }} />
      <GlassTitle
        title={title}
        what="cover"
        over="photo"
        withinWidth={W * (1 - 2 * cover.marginX)}
        sizeMax={cover.sizeMax * D}
        style={{ left: W * cover.marginX, bottom: H * (framing === "closeup" ? cover.bottomCloseup : cover.bottom) }}
      />
    </AbsoluteFill>
  );
};
