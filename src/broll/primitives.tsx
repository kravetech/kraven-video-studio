// The parts every B-roll card is built from: glass panes, the plate behind them,
// lit icons and words with depth. Values come from looks.ts, times from motion.ts.
import { type CSSProperties, type ReactNode, useId } from "react";
import { DISC, type GlyphLayer, type GlyphName, GLYPHS } from "./glyphs";
import { emWidth, TRACKING, wrapLines } from "./measure";
import { COUNT, type Move, partMove, progress, whenProgress } from "./motion";
import { fmtNum, type ParsedNumber } from "./engine";
import type { SceneContext } from "./types";

// Enter from below, leave upward. Both are soft at each end.
export const travel = (ms: number, enter: Move, exit: Move | null, distance: number, scale = 1) => {
  const k = progress(ms, enter), gone = exit ? progress(ms, exit) : 0;
  return { opacity: k * (1 - gone), transform: `translateY(${(1 - k) * distance - gone * distance * 0.7}px) scale(${(scale + (1 - scale) * k) * (1 - 0.02 * gone)})` };
};

const region = { filterUnits: "userSpaceOnUse", x: -6, y: -6, width: 36, height: 38, colorInterpolationFilters: "sRGB" } as const;
// Paint shared by every icon on a card. Icon units are 1/24 of the icon size.
export const GlassDefs: React.FC<{ ctx: SceneContext }> = ({ ctx: { look, accent } }) => {
  const ink = accent ? [accent, accent] : look.ink;
  return (
    <svg width={0} height={0} style={{ position: "absolute" }} aria-hidden>
      <defs>
        <linearGradient id="kvs-ink" gradientUnits="userSpaceOnUse" x1={9} y1={2} x2={14} y2={22}><stop offset={0} stopColor={ink[0]} /><stop offset={1} stopColor={ink[1]} /></linearGradient>
        <linearGradient id="kvs-frost" gradientUnits="userSpaceOnUse" x1={8} y1={2} x2={15} y2={22}><stop offset={0} stopColor={look.frost[0]} /><stop offset={1} stopColor={look.frost[1]} /></linearGradient>
        {/* Solid: a thin light on the upper edge, a contact shadow and a soft one. */}
        <filter id="kvs-solid" {...region}>
          <feOffset in="SourceAlpha" dx={0.12} dy={0.34} result="moved" />
          <feComposite in="SourceAlpha" in2="moved" operator="out" />
          <feGaussianBlur stdDeviation={0.09} result="rim" />
          <feFlood floodColor="#fff" floodOpacity={look.glint} />
          <feComposite in2="rim" operator="in" />
          <feComposite in2="SourceAlpha" operator="in" result="glint" />
          <feDropShadow in="SourceGraphic" dx={0} dy={0.28} stdDeviation={0.22} floodColor="#0A0C12" floodOpacity={look.cast} result="near" />
          <feDropShadow in="near" dx={0} dy={1.5} stdDeviation={1.1} floodColor="#0A0C12" floodOpacity={look.cast} result="far" />
          <feMerge><feMergeNode in="far" /><feMergeNode in="glint" /></feMerge>
        </filter>
        {/* Frosted: a brighter edge, and a shadow only outside the shape. */}
        <filter id="kvs-pane" {...region}>
          <feComponentTransfer in="SourceAlpha" result="shape"><feFuncA type="linear" slope={6} /></feComponentTransfer>
          <feOffset in="shape" dx={0.1} dy={0.26} result="moved" />
          <feComposite in="shape" in2="moved" operator="out" result="rim" />
          <feFlood floodColor="#fff" floodOpacity={0.85} />
          <feComposite in2="rim" operator="in" result="glint" />
          <feGaussianBlur in="shape" stdDeviation={0.7} />
          <feOffset dy={0.9} />
          <feComposite in2="shape" operator="out" result="outside" />
          <feFlood floodColor="#0A0C12" floodOpacity={look.cast * 0.55} />
          <feComposite in2="outside" operator="in" result="shadow" />
          <feMerge><feMergeNode in="shadow" /><feMergeNode in="SourceGraphic" /><feMergeNode in="glint" /></feMerge>
        </filter>
      </defs>
    </svg>
  );
};

// Quotation marks for the quote card, on the icon grid.
const QUOTE: readonly GlyphLayer[] = [["M10.6 5.6C6.3 7 3.6 10.3 3.6 14.4a3.7 3.7 0 1 0 4.3-3.6c.4-1.5 1.6-2.7 3.4-3.4zM20.8 5.6c-4.3 1.4-7 4.7-7 8.8a3.7 3.7 0 1 0 4.3-3.6c.4-1.5 1.6-2.7 3.4-3.4z", 1, 0, 0, 0, 0, 0.9]];

type GlyphProps = { name: GlyphName | "quote"; size: number; ms: number; enterAt?: number; keepDisc?: boolean };
// An icon with depth. Solid parts are lit, quiet parts are frosted, and cut-outs
// are real holes, so whatever is behind the icon shows through them.
export const Glyph: React.FC<GlyphProps> = ({ name, size, ms, enterAt = 0, keepDisc = false }) => {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const drawn: readonly GlyphLayer[] = name === "quote" ? QUOTE : GLYPHS[name];
  // On a pane the disc behind a mark is redundant; the mark stands alone, larger.
  const bare = !keepDisc && drawn.length > 1 && drawn[0][0] === DISC;
  const layers = drawn.slice(bare ? 1 : 0);
  const shape = ([path, , line, delay, x, y, from]: GlyphLayer, paint: string, key?: number) => {
    const rest = 1 - progress(ms, partMove(enterAt, delay));
    return (
      <path key={key} d={path} fill={line > 1.2 ? "none" : paint} stroke={line ? paint : "none"} strokeWidth={bare && line > 1.2 ? 1.9 : line}
        transform={`translate(${x * rest} ${y * rest}) translate(12 12) scale(${from + (1 - from) * (1 - rest)}) translate(-12 -12)`} />
    );
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" style={{ display: "block", overflow: "visible" }}>
      <g transform={bare ? "translate(12 12) scale(1.45) translate(-12 -12)" : undefined}>
        {layers.map((layer, i) => {
          const tone = bare ? 1 : layer[1];
          if (tone === 0) return null;
          const holes = bare ? [] : layers.slice(i + 1).filter((other) => other[1] === 0);
          const body = shape(layer, tone === 2 ? "url(#kvs-frost)" : "url(#kvs-ink)");
          return (
            <g key={i} filter={`url(#kvs-${tone === 2 ? "pane" : "solid"})`}>
              {holes.length ? (
                <>
                  <mask id={`${id}-${i}`} maskUnits="userSpaceOnUse" x={-6} y={-6} width={36} height={36}>
                    <rect x={-6} y={-6} width={36} height={36} fill="#fff" />
                    {holes.map((hole, h) => shape(hole, "#000", h))}
                  </mask>
                  <g mask={`url(#${id}-${i})`}>{body}</g>
                </>
              ) : body}
            </g>
          );
        })}
      </g>
    </svg>
  );
};

type PlateProps = { ctx: SceneContext; at?: number; opacity?: number; radius: number | string; wide?: boolean };
// The plate fans out from behind the glass. It sits in the pane's own box, so a
// pane can be any size, and it keeps turning very slightly for as long as it shows.
export const Plate: React.FC<PlateProps> = ({ ctx, at = 0, opacity = 1, radius, wide = false }) => {
  const { ms, look, total } = ctx;
  const out = progress(ms, { at: at + 120, dur: 1140 });
  const drift = progress(ms, { at: at + 900, dur: Math.max(1, total - at - 900) });
  const [x, y, turn, extra] = wide ? [4.5, 15, 3.2, 0.7] : [24.5, 16.5, 14, 3];
  const slide = out * (1 + 0.1 * drift);
  const shown = progress(ms, { at, dur: 420 });
  return (
    <div style={{
      position: "absolute", inset: wide ? "8% 4%" : "10%", borderRadius: radius, background: look.plate, boxShadow: look.plateEdge,
      opacity: opacity * (wide ? look.platePresence : 1) * shown,
      transform: `translate(${x * slide * (wide ? 1.087 : 1.25)}%, ${y * slide * (wide ? 1.19 : 1.25)}%) rotate(${turn * out + extra * drift}deg) scale(${0.94 + 0.06 * out})`,
    }} />
  );
};

type PaneProps = { ctx: SceneContext; radius: number | string; opacity?: number; sheenAt?: number; style?: CSSProperties; children?: ReactNode };
// One sheet of glass. Opacity belongs here and never on a parent: a parent that
// fades hides the scene from the glass, and it would stop blurring what is behind it.
export const Pane: React.FC<PaneProps> = ({ ctx: { look, ms, u }, radius, opacity = 1, sheenAt, style, children }) => {
  const blur = `blur(${1.43 * u}px) saturate(1.3)`;
  const pass = sheenAt === undefined ? 0 : progress(ms, { at: sheenAt, dur: 1300 });
  return (
    <div style={{ position: "relative", borderRadius: radius, display: "grid", placeItems: "center", background: look.glass, backdropFilter: blur, WebkitBackdropFilter: blur, boxShadow: look.glassShadow(u), opacity, ...style }}>
      {pass > 0 && pass < 1 ? (
        <div style={{ position: "absolute", inset: 0, borderRadius: radius, overflow: "hidden" }}>
          <div style={{ position: "absolute", top: "-50%", bottom: "-50%", left: `${-60 + 190 * pass}%`, width: "38%", transform: "rotate(18deg)", background: `linear-gradient(90deg, transparent, ${look.sheen}, transparent)` }} />
        </div>
      ) : null}
      <div style={{ position: "absolute", inset: 0, borderRadius: radius, padding: 0.23 * u, background: look.edge, WebkitMask: "linear-gradient(#000,#000) content-box, linear-gradient(#000,#000)", WebkitMaskComposite: "xor", maskComposite: "exclude" }} />
      {children}
    </div>
  );
};

// The square pane that carries an icon, with its plate.
export const PANE = 26.8, ICON = 17.2, CORNER = 0.27;
export const IconPane: React.FC<{ ctx: SceneContext; at?: number; sheenAt?: number; opacity?: number; children: ReactNode }> = ({ ctx, at = 0, sheenAt = at + 560, opacity = 1, children }) => {
  const size = PANE * ctx.u;
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <Plate ctx={ctx} at={at + 60} opacity={opacity} radius={size * CORNER * 0.8} />
      <Pane ctx={ctx} radius={size * CORNER} opacity={opacity} sheenAt={sheenAt} style={{ width: size, height: size }}>{children}</Pane>
    </div>
  );
};

const shaded = (ctx: SceneContext): CSSProperties => ({ color: "transparent", backgroundImage: ctx.look.words, WebkitBackgroundClip: "text", backgroundClip: "text" });
const headline = (size: number): CSSProperties => ({ fontSize: size, fontWeight: 680, letterSpacing: `${TRACKING}em`, lineHeight: 1, whiteSpace: "nowrap", textAlign: "center" });
// Room for descenders, taken back below so it does not change the layout.
const PAD = 0.16;

// Large words, shaded from top to bottom, each line with its own shadow. `at`
// brings the words in one after another; without it they arrive with their parent.
export const Words: React.FC<{ ctx: SceneContext; text: string; size: number; width: number; at?: (index: number) => Move; strike?: number }> = ({ ctx, text, size, width, at, strike = 0 }) => {
  let index = 0;
  const lines = wrapLines(text, size, width), count = lines.length;
  return (
    <div style={headline(size)}>
      {lines.map((line, i) => (
        <div key={i} style={{ position: "relative", width: "fit-content", margin: "0 auto", filter: ctx.look.wordShadow(size), marginBottom: -PAD * size }}>
          {(at ? line.split(" ") : [line]).map((word, w, words) => {
            const k = at ? progress(ctx.ms, at(index++)) : 1;
            return <span key={w} style={{ ...shaded(ctx), display: "inline-block", padding: `0 0.04em ${PAD}em`, margin: `0 ${w === words.length - 1 ? -0.04 : 0}em 0 ${w ? 0.105 : -0.04}em`, opacity: k, transform: at ? `translateY(${(1 - k) * 0.42 * size}px)` : undefined }}>{word}</span>;
          })}
          {strike > 0 ? <div style={{ position: "absolute", left: "-3%", top: "0.52em", height: "0.075em", width: `${106 * Math.min(1, Math.max(0, strike * count - i))}%`, borderRadius: size, backgroundImage: ctx.look.words }} /> : null}
        </div>
      ))}
    </div>
  );
};

// Advance of a tabular digit at the card weight, in ems, tracking included.
const DIGIT = 0.634 + TRACKING, COMMA = 0.234 + TRACKING;
const finalText = ({ prefix, value, suffix, decimals }: ParsedNumber) => `${prefix}${fmtNum(value, decimals)}${suffix}`;
// Width of a finished figure in ems.
export const figureWidth = (number: ParsedNumber) => [...finalText(number)].reduce((sum, char) => sum + (/\d/.test(char) ? DIGIT : emWidth(char)), 0);

// A figure that counts up, centered. Each new digit opens its own place as the
// count reaches it, so the figure widens smoothly instead of jumping.
export const Figure: React.FC<{ ctx: SceneContext; number: ParsedNumber; size: number }> = ({ ctx, number: { prefix, value, suffix, decimals }, size }) => {
  const total = Math.abs(value), amount = total * progress(ctx.ms, COUNT);
  const places = String(Math.trunc(total)).length, [whole, fraction] = amount.toFixed(decimals).split(".");
  const shown = whole.padStart(places, "0");
  // Time since the rounded count first needed this place, as a share of the opening.
  // The digit shows almost at once, so 12 never reads as 2; its place opens quickly and settles.
  const since = (place: number) => (place === 0 ? 1 : Math.min(1, Math.max(0, (ctx.ms - whenProgress(COUNT, (10 ** place - 0.5 * 10 ** -decimals) / total)) / 200)));
  const ink = (text: string, key: string, style?: CSSProperties) => <span key={key} style={{ ...shaded(ctx), display: "inline-block", whiteSpace: "pre", padding: `0 0 ${PAD}em`, ...style }}>{text}</span>;
  return (
    <div style={{ ...headline(size), fontVariantNumeric: "tabular-nums", filter: ctx.look.wordShadow(size), marginBottom: -PAD * size, marginRight: TRACKING * size }}>
      {value < 0 ? ink("-", "sign") : null}
      {prefix ? ink(prefix, "prefix") : null}
      {[...shown].map((digit, i) => {
        const place = places - 1 - i, x = since(place), k = 1 - (1 - x) ** 4, seen = Math.min(1, x * 5);
        return [
          ink(digit, `d${place}`, { width: `${DIGIT}em`, marginLeft: `${-(1 - k) * DIGIT}em`, opacity: seen }),
          place > 0 && place % 3 === 0 ? ink(",", `c${place}`, { width: `${COMMA}em`, marginLeft: `${-(1 - k) * COMMA}em`, opacity: seen }) : null,
        ];
      })}
      {fraction ? ink(`.${fraction}`, "fraction") : null}
      {suffix ? ink(suffix, "suffix") : null}
    </div>
  );
};

// Supporting words, small and plain.
export const Note: React.FC<{ ctx: SceneContext; text: string; size?: number; style?: CSSProperties }> = ({ ctx, text, size = ctx.is916 ? 3.3 : 3, style }) => (
  <div style={{ fontSize: size * ctx.u, lineHeight: 1.25, fontWeight: 500, letterSpacing: "-0.015em", color: ctx.look.note, textAlign: "center", ...style }}>{text}</div>
);
