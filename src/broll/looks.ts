// The two finishes of a B-roll card: glass in daylight and glass at night. Both
// are neutral, use the same shapes and motion, and differ only in these values.
export const lookNames = ["light", "dark"] as const;
export type LookName = (typeof lookNames)[number];

export type Look = {
  ground: string;
  // The polished plate that shows through the glass.
  plate: string;
  plateEdge: string;
  // Behind words the plate is quieter, so small labels stay readable.
  platePresence: number;
  // The pane: its body, its lit edge, the light that passes over it once, its shadow.
  glass: string;
  edge: string;
  sheen: string;
  glassShadow: (unit: number) => string;
  // Icons: solid parts, frosted parts, and how strongly each is lit and casts.
  ink: readonly [string, string];
  frost: readonly [string, string];
  glint: number;
  cast: number;
  // Words: shading from top to bottom, and the shadow they cast.
  words: string;
  wordShadow: (size: number) => string;
  note: string;
};

const px = (value: number) => `${Math.round(value * 100) / 100}px`;

export const LOOKS: Record<LookName, Look> = {
  light: {
    ground: "radial-gradient(120% 70% at 50% 8%, #FFFFFF 0%, #F4F5F8 48%, #E2E4EA 100%)",
    plate: "linear-gradient(155deg, #C6CAD5 0%, #8D94A5 50%, #565C6B 100%)",
    plateEdge: "inset 0 2px 0 rgba(255,255,255,.7)",
    platePresence: 0.8,
    glass: "linear-gradient(180deg, rgba(255,255,255,.55) 0%, rgba(255,255,255,0) 16%), linear-gradient(0deg, rgba(255,255,255,.26) 0%, rgba(255,255,255,0) 14%), linear-gradient(150deg, rgba(255,255,255,.80) 0%, rgba(255,255,255,.36) 46%, rgba(255,255,255,.44) 100%)",
    edge: "linear-gradient(145deg, #FFFFFF 0%, rgba(255,255,255,.35) 34%, rgba(255,255,255,.15) 62%, rgba(255,255,255,.95) 100%)",
    sheen: "rgba(255,255,255,.75)",
    glassShadow: (u) => `0 ${px(0.26 * u)} ${px(0.52 * u)} rgba(20,24,34,.10), 0 ${px(2.1 * u)} ${px(3.6 * u)} rgba(20,24,34,.14), 0 ${px(6 * u)} ${px(9.4 * u)} rgba(20,24,34,.24)`,
    ink: ["#4A4F5B", "#0B0C10"],
    frost: ["rgba(58,64,80,.50)", "rgba(58,64,80,.24)"],
    glint: 0.55,
    cast: 0.34,
    words: "linear-gradient(180deg, #3A3E48 8%, #0C0D11 82%)",
    wordShadow: (s) => `drop-shadow(0 ${px(0.014 * s)} 0 rgba(255,255,255,.8)) drop-shadow(0 ${px(0.043 * s)} ${px(0.043 * s)} rgba(20,24,34,.16)) drop-shadow(0 ${px(0.21 * s)} ${px(0.24 * s)} rgba(20,24,34,.18))`,
    note: "#565B67",
  },
  dark: {
    ground: "radial-gradient(120% 70% at 50% 8%, #3A3E48 0%, #1B1D23 46%, #0A0B0E 100%)",
    plate: "linear-gradient(155deg, #BCC2CF 0%, #6F7586 44%, #3B3F4B 100%)",
    plateEdge: "inset 0 2px 0 rgba(255,255,255,.45)",
    platePresence: 0.55,
    glass: "linear-gradient(180deg, rgba(255,255,255,.08) 0%, rgba(255,255,255,0) 16%), linear-gradient(0deg, rgba(255,255,255,.05) 0%, rgba(255,255,255,0) 14%), linear-gradient(150deg, rgba(255,255,255,.24) 0%, rgba(255,255,255,.05) 46%, rgba(18,20,26,.22) 100%)",
    edge: "linear-gradient(145deg, rgba(255,255,255,.85) 0%, rgba(255,255,255,.18) 34%, rgba(255,255,255,.06) 62%, rgba(255,255,255,.55) 100%)",
    sheen: "rgba(255,255,255,.30)",
    glassShadow: (u) => `0 ${px(0.26 * u)} ${px(0.52 * u)} rgba(0,0,0,.30), 0 ${px(2.3 * u)} ${px(3.9 * u)} rgba(0,0,0,.34), 0 ${px(6.4 * u)} ${px(10.4 * u)} rgba(0,0,0,.55)`,
    ink: ["#FFFFFF", "#C9CDD8"],
    frost: ["rgba(255,255,255,.50)", "rgba(255,255,255,.24)"],
    glint: 0.9,
    cast: 0.5,
    words: "linear-gradient(180deg, #FFFFFF 20%, #C4C8D3 92%)",
    wordShadow: (s) => `drop-shadow(0 ${px(0.043 * s)} ${px(0.043 * s)} rgba(0,0,0,.40)) drop-shadow(0 ${px(0.23 * s)} ${px(0.28 * s)} rgba(0,0,0,.50))`,
    note: "#C8CCD6",
  },
};
