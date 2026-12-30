// The title shared by the vertical cover and the YouTube thumbnail: large white
// uppercase words, lit from above, with the last line on dark glass. That line is
// the key word, so it stays readable over any photo, even a white one.
import { fitText } from "@remotion/layout-utils";
import { type CSSProperties, useEffect, useState } from "react";
import { continueRender, delayRender } from "remotion";
import { LOOKS } from "../broll/looks";
import { cover, font, fontsReady } from "../design-system";

// Explicit "|" breaks win; otherwise soft-wrap near --cover-line-chars.
export function coverLines(title: string): string[] {
  if (title.includes("|")) return title.split("|").map((l) => l.trim().toUpperCase()).filter(Boolean);
  const lines: string[] = [];
  for (const word of title.trim().toUpperCase().split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last && (last + " " + word).length <= cover.lineChars) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

// Room the pane needs beside its word, in ems: padding, and the plate behind it.
const PAD = { top: 0.1, right: 0.2, bottom: 0.12, left: 0.18 }, PLATE = 0.14;
const RADIUS = 0.26;

const lit: CSSProperties = {
  display: "inline-block",
  color: "transparent",
  backgroundImage: "linear-gradient(180deg, #FFFFFF 42%, #C9CDD8 96%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  // Keeps the last letter whole; the negative margin gives the space back.
  padding: "0 0.06em 0.1em 0",
  marginBottom: "-0.1em",
};
const overPhoto = "drop-shadow(0 0 .012em rgba(9,9,11,.75)) drop-shadow(0 .02em .02em rgba(9,9,11,.45)) drop-shadow(0 .06em .1em rgba(9,9,11,.60)) drop-shadow(0 .02em .26em rgba(9,9,11,.45))";
const onGlass = "drop-shadow(0 .02em .02em rgba(0,0,0,.4)) drop-shadow(0 .06em .1em rgba(0,0,0,.4))";

// Over a photo the glass is tinted, so the word never depends on what is behind it.
// On the thumbnail's near-black panel it is clearer, or it would disappear.
const tint = {
  photo: "linear-gradient(180deg, rgba(255,255,255,.12), rgba(255,255,255,0) 18%), linear-gradient(150deg, rgba(48,53,66,.66), rgba(18,20,28,.60) 50%, rgba(24,27,36,.66))",
  panel: LOOKS.dark.glass,
};

const KeyLine: React.FC<{ text: string; over: keyof typeof tint }> = ({ text, over }) => (
  <div style={{ position: "relative", width: "fit-content", marginTop: "0.1em", marginLeft: "-0.02em" }}>
    <div style={{ position: "absolute", inset: "8% 3% 6%", borderRadius: "0.24em", background: LOOKS.dark.plate, transform: "translate(5.5%, 15%) rotate(3.6deg)", boxShadow: "inset 0 2px 0 rgba(255,255,255,.45), 0 .1em .25em rgba(0,0,0,.35)" }} />
    <div style={{ position: "relative", padding: `${PAD.top}em ${PAD.right}em ${PAD.bottom}em ${PAD.left}em`, borderRadius: `${RADIUS}em`, background: tint[over], backdropFilter: "blur(0.085em) saturate(1.5)", WebkitBackdropFilter: "blur(0.085em) saturate(1.5)", boxShadow: "0 .02em .04em rgba(0,0,0,.35), 0 .1em .22em rgba(0,0,0,.40)" }}>
      <div style={{ position: "absolute", inset: 0, borderRadius: `${RADIUS}em`, padding: "0.011em", background: LOOKS.dark.edge, WebkitMask: "linear-gradient(#000,#000) content-box, linear-gradient(#000,#000)", WebkitMaskComposite: "xor", maskComposite: "exclude" }} />
      <div style={{ filter: onGlass }}><span style={lit}>{text}</span></div>
    </div>
  </div>
);

type GlassTitleProps = { title: string; withinWidth: number; sizeMax: number; over: keyof typeof tint; what: string; style: CSSProperties };
export const GlassTitle: React.FC<GlassTitleProps> = ({ title, withinWidth, sizeMax, over, what, style }) => {
  const lines = coverLines(title);
  const [fontSize, setFontSize] = useState<number | null>(null);
  const [handle] = useState(() => delayRender(`Measuring ${what} title`));

  useEffect(() => {
    fontsReady.then(() => {
      const fits = lines.map((line, i) => {
        const ems = withinWidth / fitText({ text: line, withinWidth, fontFamily: font.family, fontWeight: cover.weight, letterSpacing: cover.tracking }).fontSize;
        return withinWidth / (ems + 0.06 + (i === lines.length - 1 ? PAD.left + PAD.right + PLATE : 0));
      });
      setFontSize(Math.min(sizeMax, ...fits));
      continueRender(handle);
    });
  }, [handle, lines.join("|"), withinWidth, sizeMax]);

  if (lines.length > cover.maxLines) {
    throw new Error(`${what[0].toUpperCase()}${what.slice(1)} title has ${lines.length} lines; the maximum is ${cover.maxLines}: "${title}"`);
  }
  if (!fontSize) return null;
  return (
    <div style={{ position: "absolute", fontFamily: font.sans, fontSize, fontWeight: cover.weight, letterSpacing: cover.tracking, lineHeight: cover.leading, textAlign: "left", whiteSpace: "nowrap", ...style }}>
      {lines.map((line, i) => (i === lines.length - 1 ? <KeyLine key={i} text={line} over={over} /> : <div key={i} style={{ filter: overPhoto }}><span style={lit}>{line}</span></div>))}
    </div>
  );
};
