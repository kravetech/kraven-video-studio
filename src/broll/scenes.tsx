// The 12 B-roll cards. Each shows one idea at a time in large words, with depth
// from glass, light and shadow (primitives.tsx, looks.ts). All motion runs on the
// shared times in motion.ts, which the sounds read too.
import { parseNum, splitParts } from "./engine";
import type { GlyphName } from "./glyphs";
import { emWidth, fitParts, wrapLines } from "./measure";
import { ANNOUNCE, beatIn, beatOut, COMPARE, COUNT, KEYWORD, type Move, MYTH, phraseKey, phraseWord, PROBLEM, progress, quoteWord, SUPPORT } from "./motion";
import { CORNER, Figure, figureWidth, Glyph, ICON, IconPane, Note, Pane, PANE, Plate, travel, Words } from "./primitives";
import type { SceneContext } from "./types";

const column = (gap: number): React.CSSProperties => ({ display: "flex", flexDirection: "column", alignItems: "center", gap });
const layer: React.CSSProperties = { gridArea: "1 / 1" };
const layers: React.CSSProperties = { display: "grid", placeItems: "center" };
// Space between a pane and the words under it: room for the plate's lower corner.
const GAP = 6.6;
const support = (ctx: SceneContext, move: Move = SUPPORT) => (ctx.s ? <Note ctx={ctx} text={ctx.s} style={{ marginTop: 2.6 * ctx.u, maxWidth: ctx.availW, ...travel(ctx.ms, move, null, 1.6 * ctx.u) }} /> : null);

const keyword = (ctx: SceneContext) => {
  const icon = ctx.icons?.[0], { u, ms } = ctx;
  const size = fitParts([ctx.p], (icon ? 9.4 : 12) * u, ctx.availW, ctx.lines(3)), lines = wrapLines(ctx.p, size, ctx.availW).length;
  // The icon waits in the middle, then lifts by half the height the words need.
  const lift = (1 - progress(ms, KEYWORD.lift)) * (GAP * u + lines * size + (ctx.s ? 6.8 * u : 0)) / 2;
  const enter = travel(ms, KEYWORD.icon, null, 0, 0.86), words = travel(ms, icon ? KEYWORD.text : KEYWORD.textAlone, null, 5.7 * u);
  return (
    <div style={column(GAP * u)}>
      {icon ? (
        <div style={{ transform: `translateY(${lift}px) ${enter.transform}` }}>
          <IconPane ctx={ctx} opacity={progress(ms, { at: 0, dur: 500 })}><Glyph name={icon} size={ICON * u} ms={ms} /></IconPane>
        </div>
      ) : null}
      <div style={words}>
        <Words ctx={ctx} text={ctx.p} size={size} width={ctx.availW} />
        {ctx.s ? <Note ctx={ctx} text={ctx.s} style={{ marginTop: 2.6 * u }} /> : null}
      </div>
    </div>
  );
};

// The last word is the point, so it lands on glass.
const phrase = (ctx: SceneContext) => {
  const { u, ms } = ctx, words = ctx.p.split(/\s+/).filter(Boolean), lead = words.slice(0, -1).join(" "), key = words[words.length - 1];
  const inner = ctx.availW - 9 * u, size = fitParts([lead || key, key], 10 * u, inner, 2), move = phraseKey(words.length);
  const arrive = travel(ms, move, null, 5 * u, 0.94), height = size * 1.72;
  return (
    <div style={column(3.4 * u)}>
      {ctx.s ? <Note ctx={ctx} text={ctx.s} style={travel(ms, { at: 0, dur: 760 }, null, 1.6 * u)} /> : null}
      {lead ? <Words ctx={ctx} text={lead} size={size} width={ctx.availW} at={phraseWord} /> : null}
      <div style={{ position: "relative", transform: arrive.transform }}>
        <Plate ctx={ctx} at={move.at + 80} radius={height * 0.34} wide />
        <Pane ctx={ctx} radius={height * 0.36} opacity={arrive.opacity} sheenAt={move.at + 420} style={{ height, padding: `0 ${4.5 * u}px` }}><Words ctx={ctx} text={key} size={size} width={inner} /></Pane>
      </div>
    </div>
  );
};

const number = (ctx: SceneContext) => {
  const { u, ms } = ctx, parsed = parseNum(ctx.p)!, wide = figureWidth(parsed); // Content is validated before a scene renders.
  const size = Math.min(17 * u, (ctx.availW - 13 * u) / wide);
  const enter = travel(ms, { at: 0, dur: 800 }, null, 3 * u, 0.9), height = Math.max(size * 1.55, 17 * u);
  return (
    <div style={column(ctx.s ? 3.4 * u : 0)}>
      <div style={{ position: "relative", transform: enter.transform }}>
        <Plate ctx={ctx} at={60} radius={height * 0.25} wide />
        <Pane ctx={ctx} radius={height * CORNER} opacity={progress(ms, { at: 0, dur: 500 })} sheenAt={760} style={{ height, width: Math.max(30 * u, wide * size + 11 * u) }}><Figure ctx={ctx} number={parsed} size={size} /></Pane>
      </div>
      {support(ctx)}
    </div>
  );
};

// A percentage fills a ring on a round pane.
const stat = (ctx: SceneContext) => {
  const { u, ms, look } = ctx, parsed = parseNum(ctx.p)!, { value } = parsed, side = 38 * u, size = Math.min(12 * u, 24.5 * u / figureWidth(parsed));
  const enter = travel(ms, { at: 0, dur: 800 }, null, 3 * u, 0.88), round = 2 * Math.PI * 42, k = progress(ms, COUNT), filled = round * value / 100 * k;
  return (
    <div style={column(ctx.s ? 3 * u : 0)}>
      <div style={{ position: "relative", width: side, height: side, transform: enter.transform }}>
        <Plate ctx={ctx} at={60} radius="50%" />
        <Pane ctx={ctx} radius="50%" opacity={progress(ms, { at: 0, dur: 500 })} sheenAt={760} style={{ width: side, height: side }}>
          <svg width={side} height={side} viewBox="0 0 100 100" style={{ ...layer, position: "absolute", inset: 0, overflow: "visible" }}>
            <defs><linearGradient id="kvs-ring" gradientUnits="userSpaceOnUse" x1={92} y1={50} x2={8} y2={50}><stop offset={0} stopColor={ctx.accent ?? look.ink[0]} /><stop offset={1} stopColor={ctx.accent ?? look.ink[1]} /></linearGradient></defs>
            <g fill="none" strokeWidth={5.4} transform="rotate(-90 50 50)">
              <circle cx={50} cy={50} r={42} stroke={look.frost[1]} />
              {filled > 0.05 ? <circle cx={50} cy={50} r={42} stroke="url(#kvs-ring)" strokeLinecap="round" strokeDasharray={value >= 100 && k >= 1 ? undefined : `${filled} ${round}`} style={{ filter: `drop-shadow(0 ${0.3 * u}px ${0.5 * u}px rgba(10,12,18,${look.cast}))` }} /> : null}
            </g>
          </svg>
          <Figure ctx={ctx} number={parsed} size={size} />
        </Pane>
      </div>
      {support(ctx)}
    </div>
  );
};

// The old way steps back and dims; the new one arrives in front of it.
const beforeAfter = (ctx: SceneContext) => {
  const [before = "", after = ""] = splitParts(ctx.p, true), { u, ms } = ctx, padX = 5 * u, padY = 4 * u, tag = 3;
  const inner = ctx.availW - 2 * padX, size = fitParts([before, after], 8.8 * u, inner, ctx.lines(3)), small = 0.74;
  const rows = [before, after].map(text => wrapLines(text, size, inner)), width = Math.max(28 * u, ...rows.flat().map(line => emWidth(line) * size + 2 * padX));
  const [hb, ha] = rows.map(lines => 2 * padY + tag * u * 1.25 + 1.4 * u + lines.length * size);
  const total = hb * small + ha - 2.2 * u, k = progress(ms, COMPARE.before), back = progress(ms, COMPARE.yield), arrive = travel(ms, COMPARE.after, null, 13 * u, 0.94);
  const panel = (label: string, text: string, height: number, opacity: number, dim: number, sheenAt: number) => (
    <Pane ctx={ctx} radius={5 * u} opacity={opacity} sheenAt={sheenAt} style={{ width, height }}>
      <div style={{ ...column(1.4 * u), opacity: dim }}><Note ctx={ctx} text={label} size={tag} /><Words ctx={ctx} text={text} size={size} width={inner} /></div>
    </Pane>
  );
  return (
    <div style={layers}>
      <div style={{ ...layer, transform: `translateY(${(1 - k) * 4 * u - back * (total - hb * small) / 2}px) scale(${(0.92 + 0.08 * k) * (1 - (1 - small) * back)})` }}>{panel(ctx.beforeLabel, before, hb, k * (1 - 0.15 * back), 1 - 0.3 * back, 480)}</div>
      <div style={{ ...layer, position: "relative", transform: `translateY(${(total - ha) / 2}px) ${arrive.transform}` }}>
        <Plate ctx={ctx} at={COMPARE.after.at + 160} radius={4.6 * u} wide />
        {panel(ctx.afterLabel, after, ha, arrive.opacity, 1, COMPARE.after.at + 560)}
      </div>
    </div>
  );
};

type Turn = { first: string; second: string; icon: GlyphName; firstIcon?: GlyphName; firstLabel?: string; enter: Move; yield: Move; arrive: Move; strike?: number };
// One statement makes room for the next: it shrinks, dims and passes behind the glass.
const turn = (ctx: SceneContext, { first, second, icon, firstIcon, firstLabel, enter, yield: leave, arrive, strike }: Turn) => {
  const { u, ms } = ctx, size = fitParts([first, second], 10.6 * u, ctx.availW, ctx.lines(2));
  // Long statements start smaller, so they shrink less on the way back.
  const small = Math.min(0.75, Math.max(0.45, 4.4 * u / size));
  const above = wrapLines(first, size, ctx.availW).length, below = wrapLines(second, size, ctx.availW).length;
  const height = (PANE + GAP) * u + below * size, rest = height / 2 + 3.6 * u + above * size * small / 2;
  // Both statements together sit in the middle, and shrink as one if they are too tall.
  const tall = 3.6 * u + above * size * small, shift = tall / 2, fit = Math.min(1, ctx.availH / (height + tall));
  const k = progress(ms, enter), back = progress(ms, leave), come = travel(ms, arrive, null, 12.5 * u, 0.92), extra = firstIcon ? 9 * u : firstLabel ? 2 * u : 0;
  return (
    <div style={{ ...layers, transform: `scale(${fit})` }}>
      <div style={{ ...layer, position: "relative", opacity: k * (1 - 0.38 * back), transform: `translateY(${(1 - k) * 4.7 * u + (1 - back) * extra - back * (rest - shift)}px) scale(${1 - (1 - small) * back})` }}>
        {firstIcon || firstLabel ? (
          <div style={{ position: "absolute", left: "50%", bottom: "100%", marginBottom: (firstIcon ? 4 : 2) * u, transform: "translateX(-50%)", opacity: 1 - Math.min(1, back * 2.4), whiteSpace: "nowrap" }}>
            {firstIcon ? <Glyph name={firstIcon} size={15 * u} ms={ms} keepDisc /> : <Note ctx={ctx} text={firstLabel!} />}
          </div>
        ) : null}
        <Words ctx={ctx} text={first} size={size} width={ctx.availW} strike={strike} />
      </div>
      <div style={{ ...layer, ...column(GAP * u), transform: `translateY(${shift}px)` }}>
        <div style={{ transform: come.transform }}><IconPane ctx={ctx} at={arrive.at + 120} sheenAt={arrive.at + 720} opacity={progress(ms, { at: arrive.at, dur: 520 })}><Glyph name={icon} size={ICON * u} ms={ms} enterAt={arrive.at} /></IconPane></div>
        <div style={come}><Words ctx={ctx} text={second} size={size} width={ctx.availW} /></div>
      </div>
    </div>
  );
};

const problemSolution = (ctx: SceneContext) => {
  const [first = "", second = ""] = splitParts(ctx.p), icons = ctx.icons ?? ["check"];
  // Two icons name both sides; one icon belongs to the solution.
  return turn(ctx, { first, second, icon: icons[icons.length - 1], firstIcon: icons.length > 1 ? icons[0] : undefined, enter: PROBLEM.enter, yield: PROBLEM.yield, arrive: PROBLEM.solution });
};

const mythReality = (ctx: SceneContext) => {
  const [first = "", second = ""] = splitParts(ctx.p);
  return turn(ctx, { first, second, icon: "check", firstLabel: "Myth", enter: MYTH.enter, yield: MYTH.yield, arrive: MYTH.reality, strike: progress(ctx.ms, MYTH.strike) });
};

const beatWords = (ctx: SceneContext, items: string[], size: number) => (
  <div style={{ display: "grid", justifyItems: "center" }}>
    {items.map((text, i) => <div key={i} style={{ ...layer, ...travel(ctx.ms, beatIn(i), i < items.length - 1 ? beatOut(i) : null, 4.4 * ctx.u) }}><Words ctx={ctx} text={text} size={size} width={ctx.availW} /></div>)}
  </div>
);

// The steps wait behind each other in depth. Each beat, the front pane leaves
// toward the viewer and the next one comes forward.
const steps = (ctx: SceneContext) => {
  const items = splitParts(ctx.p), { u, ms } = ctx, size = fitParts(items, 10.4 * u, ctx.availW, ctx.lines(3)), side = PANE * u, open = progress(ms, { at: 0, dur: 768 });
  const pose = (place: number) => (place < 0 ? [4.4 * u, 1.14, 0] : place === 0 ? [0, 1, 1] : place === 1 ? [-6.8 * u, 0.84, 1] : [-12 * u, 0.7, 0.75]);
  const moves = items.slice(1).map((_, i) => progress(ms, { at: beatOut(i).at - 60, dur: beatIn(i + 1).at + beatIn(i + 1).dur - beatOut(i).at }));
  return (
    <div style={column(GAP * u)}>
      <div style={{ position: "relative", width: side, height: side }}>
        <Plate ctx={ctx} at={60} radius={side * CORNER * 0.8} />
        {items.map((_, i) => i).reverse().map(i => {
          const at = pose(i).map((value, j) => moves.reduce((sum, k, s) => sum + (pose(i - s - 1)[j] - pose(i - s)[j]) * k, value));
          const front = i === 0 ? 1 : moves[i - 1], fading = i < moves.length ? 1 - progress(ms, { at: beatOut(i).at - 60, dur: 460 }) : 1;
          const opacity = Math.max(0, i < moves.length && moves[i] > 0 ? fading : at[2]) * progress(ms, { at: 0, dur: 560 });
          if (opacity <= 0.001) return null;
          const last = i === items.length - 1;
          return (
            <div key={i} style={{ position: "absolute", inset: 0, transform: `translateY(${at[0] + (1 - open) * 3.6 * u}px) scale(${at[1] * (0.92 + 0.08 * open)})` }}>
              <Pane ctx={ctx} radius={side * CORNER} opacity={opacity} sheenAt={last ? (i ? beatIn(i).at + 460 : 560) : undefined} style={{ width: side, height: side }}>
                <div style={{ opacity: front }}>
                  {ctx.icons ? <Glyph name={ctx.icons[i]} size={ICON * u} ms={ms} enterAt={i ? beatIn(i).at : 0} /> : <Words ctx={ctx} text={String(ctx.startAt + i)} size={15 * u} width={side} />}
                </div>
              </Pane>
            </div>
          );
        })}
      </div>
      {beatWords(ctx, items, size)}
    </div>
  );
};

// One pane stays put; the icon on it changes with the word below.
const aiWorkflow = (ctx: SceneContext) => {
  const items = splitParts(ctx.p), { u, ms } = ctx, size = fitParts(items, 10.4 * u, ctx.availW, ctx.lines(3));
  const icons = ctx.icons ?? items.map((_, i): GlyphName => (i === items.length - 1 ? "check" : i ? "spark" : "bolt"));
  return (
    <div style={column(GAP * u)}>
      <div style={{ transform: `scale(${0.86 + 0.14 * progress(ms, { at: 0, dur: 800 })})` }}>
        <IconPane ctx={ctx} sheenAt={beatIn(items.length - 1).at + 520} opacity={progress(ms, { at: 0, dur: 500 })}>
          {items.map((_, i) => {
            const enter = i ? beatIn(i) : { at: 0, dur: 768 }, k = progress(ms, enter), gone = i < items.length - 1 ? progress(ms, beatOut(i)) : 0;
            return <div key={i} style={{ ...layer, opacity: (i ? k : 1) * (1 - gone), transform: `translateY(${(i ? (1 - k) * 2 * u : 0) - gone * 1.3 * u}px) scale(${(i ? 0.8 + 0.2 * k : 1) * (1 - 0.14 * gone)})` }}><Glyph name={icons[i]} size={ICON * u} ms={ms} enterAt={enter.at} /></div>;
          })}
        </IconPane>
      </div>
      {beatWords(ctx, items, size)}
    </div>
  );
};

const quote = (ctx: SceneContext) => {
  const { u, ms } = ctx, inner = Math.min(ctx.availW, 64 * u) - 11 * u, size = fitParts([ctx.p], 7.6 * u, inner, 4), mark = 12 * u;
  const enter = travel(ms, { at: 0, dur: 760 }, null, 3 * u, 0.94), tab = travel(ms, { at: 60, dur: 700 }, null, 2.4 * u, 0.8);
  return (
    <div style={column(3 * u)}>
      <div style={{ position: "relative", marginTop: mark / 2, transform: enter.transform }}>
        <Plate ctx={ctx} at={60} radius={5.4 * u} wide />
        <Pane ctx={ctx} radius={6 * u} opacity={enter.opacity} sheenAt={520} style={{ padding: `${9.6 * u}px ${5.5 * u}px ${6 * u}px`, minWidth: 34 * u }}><Words ctx={ctx} text={ctx.p} size={size} width={inner} at={quoteWord} /></Pane>
        <div style={{ position: "absolute", left: `calc(50% - ${mark / 2}px)`, top: -mark / 2, transform: tab.transform }}>
          <Pane ctx={ctx} radius={mark * CORNER} opacity={tab.opacity} style={{ width: mark, height: mark, boxShadow: ctx.look.glassShadow(0.35 * u) }}><Glyph name="quote" size={mark * 0.62} ms={ms} /></Pane>
        </div>
      </div>
      {support(ctx)}
    </div>
  );
};

// One icon and one line, arriving almost together.
const announce = (ctx: SceneContext, icon: GlyphName, badge?: GlyphName) => {
  const { u, ms } = ctx, size = fitParts([ctx.p], 9.4 * u, ctx.availW, ctx.lines(3)), enter = travel(ms, ANNOUNCE.icon, null, 2 * u, 0.86), side = 10.4 * u;
  const pin = travel(ms, ANNOUNCE.badge, null, 0, 0.6);
  return (
    <div style={column(GAP * u)}>
      <div style={{ position: "relative", transform: enter.transform }}>
        <IconPane ctx={ctx} opacity={progress(ms, { at: 0, dur: 500 })}><Glyph name={icon} size={ICON * u} ms={ms} /></IconPane>
        {badge ? <div style={{ position: "absolute", right: -2.6 * u, bottom: -2 * u, ...pin }}><Glyph name={badge} size={side} ms={ms} enterAt={ANNOUNCE.badge.at} keepDisc /></div> : null}
      </div>
      <div style={column(0)}>
        <div style={travel(ms, ANNOUNCE.text, null, 5 * u)}><Words ctx={ctx} text={ctx.p} size={size} width={ctx.availW} /></div>
        {support(ctx)}
      </div>
    </div>
  );
};
const warning = (ctx: SceneContext) => announce(ctx, "warn");
const humanReview = (ctx: SceneContext) => announce(ctx, "user", "check");

export const SCENES = {
  keyword,
  phrase,
  number,
  beforeAfter,
  problemSolution,
  mythReality,
  steps,
  stat,
  quote,
  warning,
  aiWorkflow,
  humanReview,
} satisfies Record<string, (ctx: SceneContext) => React.ReactNode>;

export type BrollVariant = keyof typeof SCENES;
