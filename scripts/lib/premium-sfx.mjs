// The premium sound set, written as arithmetic: filtered noise, damped sine
// modes and a small synthetic room. Nothing is sampled, downloaded or recorded.
// Output is 48 kHz stereo and repeatable on the pinned Node version.
const SR = 48000, TAU = 2 * Math.PI;

const random = seed => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const noise = (length, seed) => {
  const next = random(seed * 7919 + 13), out = new Float64Array(length);
  for (let i = 0; i < length; i++) out[i] = Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(TAU * next());
  return out;
};
const buffer = (seconds, at) => Float64Array.from({ length: Math.floor(seconds * SR) }, (_, i) => at(i / SR));
const peakOf = x => x.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
const scaled = (x, gain) => x.map(value => value * gain);
const unit = x => scaled(x, 1 / peakOf(x));

// Second-order Butterworth sections.
function biquad(x, hz, high) {
  const w = TAU * hz / SR, c = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2, a0 = 1 + alpha;
  const b1 = (high ? -(1 + c) : 1 - c) / a0, b0 = Math.abs(b1) / 2, a1 = -2 * c / a0, a2 = (1 - alpha) / a0;
  const out = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y; out[i] = y;
  }
  return out;
}
const lowpass = (x, hz) => biquad(x, hz, false), highpass = (x, hz) => biquad(x, hz, true);
const bandpass = (x, low, high) => lowpass(highpass(x, low), high);

// In-place radix-2 FFT; the length must be a power of two.
function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= n; size *= 2) {
    const step = (inverse ? TAU : -TAU) / size;
    for (let k = 0; k < size / 2; k++) {
      const c = Math.cos(step * k), s = Math.sin(step * k);
      for (let i = k; i < n; i += size) {
        const j = i + size / 2, r = re[j] * c - im[j] * s, m = re[j] * s + im[j] * c;
        re[j] = re[i] - r; im[j] = im[i] - m; re[i] += r; im[i] += m;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
// Scales every frequency bin of x by gain(hz).
function shape(x, gain) {
  let n = 1; while (n < x.length) n *= 2;
  const re = new Float64Array(n), im = new Float64Array(n); re.set(x); fft(re, im);
  for (let i = 0; i < n; i++) { const g = gain(Math.min(i, n - i) * SR / n); re[i] *= g; im[i] *= g; }
  fft(re, im, true);
  return re.slice(0, x.length);
}
function convolve(x, h) {
  let n = 1; while (n < x.length + h.length) n *= 2;
  const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
  ar.set(x); br.set(h); fft(ar, ai); fft(br, bi);
  for (let i = 0; i < n; i++) { const r = ar[i] * br[i] - ai[i] * bi[i]; ai[i] = ar[i] * bi[i] + ai[i] * br[i]; ar[i] = r; }
  fft(ar, ai, true);
  return ar.slice(0, x.length);
}

// A small dark room. Two separate tails give width while the direct sound stays centred.
function room([left, right], wet, tail, seed, dark = 4200, delay = 0.009) {
  const length = left.length + Math.floor(tail * 1.2 * SR), gap = Math.floor(delay * SR);
  const middle = new Float64Array(length);
  for (let i = 0; i < left.length; i++) middle[i] = (left[i] + right[i]) / 2;
  return [left, right].map((dry, side) => {
    const response = lowpass(highpass(noise(Math.floor(tail * 1.6 * SR), seed + side), 260), dark)
      .map((value, i) => value * Math.exp(-6.9 * i / SR / tail) * Math.min(1, i / SR / 0.006));
    const energy = Math.sqrt(response.reduce((sum, value) => sum + value * value, 0));
    const echo = convolve(middle, scaled(response, 1 / energy)), out = new Float64Array(length);
    for (let i = 0; i < length; i++) out[i] = (dry[i] ?? 0) + (i >= gap ? wet * echo[i - gap] : 0);
    return out;
  });
}
const faded = (channels, enter, exit) => channels.map(x => x.map((value, i) => {
  const a = Math.min(1, i / SR / enter), b = Math.min(1, (x.length - 1 - i) / SR / exit);
  return value * Math.sin(a * Math.PI / 2) ** 2 * Math.sin(b * Math.PI / 2) ** 2;
}));
// Struck material: a few partials that die away at their own speeds.
const modes = (t, list) => list.reduce((sum, [hz, level, decay]) => sum + level * Math.sin(TAU * hz * t) * Math.exp(-t / decay), 0);
const contact = (seconds, seed, low, high, decay) =>
  unit(bandpass(noise(Math.floor(seconds * SR), seed), low, high).map((value, i) => value * Math.exp(-i / SR / decay)));
const both = x => [x, x];

// Air whose pitch centre rises into the cut and falls after it.
function glide(seed, low, high, seconds, side) {
  const PEAK = 0.3, n = Math.floor(seconds * SR), SIZE = 1024, HOP = 256;
  const centre = t => t < PEAK ? low * (high / low) ** (t / PEAK) : high * (low * 1.5 / high) ** (((t - PEAK) / (seconds - PEAK)) ** 0.7);
  const level = t => t < PEAK ? Math.sin(Math.PI / 2 * t / PEAK) ** 3.2 : Math.exp(-(t - PEAK) / 0.085) * (1 - ((t - PEAK) / (seconds - PEAK)) ** 3);
  const pink = index => unit(shape(noise(n + SIZE, index), hz => hz > 0 ? 1 / Math.sqrt(hz) : 0));
  const shared = pink(seed);
  const channels = [0, 1].map(channel => {
    const own = pink(seed + 10 + channel), sum = new Float64Array(n + SIZE), weight = new Float64Array(n + SIZE);
    for (let start = 0; start < n; start += HOP) {
      const hz = centre(start / SR), re = new Float64Array(SIZE), im = new Float64Array(SIZE);
      const window = i => 0.5 - 0.5 * Math.cos(TAU * i / (SIZE - 1));
      for (let i = 0; i < SIZE; i++) re[i] = (0.8 * shared[start + i] + 0.45 * own[start + i]) * window(i);
      fft(re, im);
      for (let i = 0; i < SIZE; i++) {
        const f = Math.min(i, SIZE - i) * SR / SIZE;
        const g = Math.exp(-0.5 * (Math.log2(Math.max(f, 20) / hz) / 0.62) ** 2) * Math.sqrt(f / 400 + 0.05);
        re[i] *= g; im[i] *= g;
      }
      fft(re, im, true);
      for (let i = 0; i < SIZE; i++) { sum[start + i] += re[i] * window(i); weight[start + i] += window(i) ** 2; }
    }
    return sum.slice(0, n).map((value, i) => value / Math.max(weight[i], 0.1));
  });
  const loudest = Math.max(...channels.map(peakOf)), air = unit(highpass(noise(n, seed + 5), 7500));
  let phase = 0;
  const body = Float64Array.from({ length: n }, (_, i) => { const t = i / SR; phase += TAU * (t < PEAK ? 70 + 70 * t / PEAK : 140 - 60 * (t - PEAK)) / SR; return Math.sin(phase); });
  return faded(room(channels.map((x, channel) => x.map((value, i) => {
    const t = i / SR, e = level(t), pan = 0.5 + 0.22 * side * Math.tanh((t - PEAK) * 7);
    return value / loudest * e * (channel ? Math.sin(pan * Math.PI / 2) : Math.cos(pan * Math.PI / 2)) * 1.41 + 0.035 * air[i] * e * e + 0.2 * body[i] * e;
  })), 0.16, 0.38, seed + 30), 0.004, 0.09);
}
// A fingertip on wood: a very short contact and damped low partials.
function tap(seed, hz) {
  const next = random(seed), drift = () => 1 + 0.012 * (next() - 0.5);
  const partials = [[hz * 0.5 * drift(), 0.55, 0.03], [hz * drift(), 1, 0.022], [hz * 2.31 * drift(), 0.34, 0.01], [hz * 3.9 * drift(), 0.12, 0.005]];
  const touch = contact(0.16, seed, 700, 3800, 0.0028);
  return faded(room(both(buffer(0.16, t => (modes(t, partials) + 0.3 * touch[Math.round(t * SR)]) * Math.min(1, t / 0.0012))), 0.16, 0.22, seed + 40, 3600, 0.005), 0.0006, 0.05);
}
// Weight for one big word, with partials a phone speaker can play.
function land(seed) {
  const touch = contact(0.55, seed, 250, 1800, 0.006);
  let phase = 0;
  return faded(room(both(buffer(0.55, t => {
    phase += TAU * (58 + 70 * Math.exp(-t / 0.035)) / SR;
    const low = Math.sin(phase) * Math.exp(-t / 0.13), warm = Math.tanh(2.2 * low) - 0.9 * low;
    return (0.62 * low + 0.6 * warm + modes(t, [[196, 1.25, 0.085], [293.66, 0.95, 0.065], [440, 0.5, 0.045], [587.33, 0.25, 0.02]]) + 0.5 * touch[Math.round(t * SR)]) * Math.min(1, t / 0.002);
  })), 0.13, 0.42, seed + 50, 2600), 0.001, 0.1);
}
// Two soft notes a fifth apart. For the answer or the approval.
function resolve(seed) {
  const note = (t, hz, level) => t < 0 ? 0 : level * Math.min(1, t / 0.006) *
    (modes(t, [[hz, 1, 0.21], [hz * 2, 0.16, 0.1], [hz * 2.76, 0.1, 0.05], [hz * 4.1, 0.03, 0.02], [hz * 0.5, 0.35, 0.16]]));
  return faded(room(both(buffer(0.95, t => note(t, 587.33, 0.8) + note(t - 0.095, 880, 1))), 0.24, 0.7, seed + 60, 5200), 0.002, 0.2);
}
// A two-part mechanical close, for save and lock.
function latch(seed) {
  const touches = [contact(0.2, seed, 500, 3000, 0.004), contact(0.2, seed + 85, 500, 3000, 0.004)];
  const part = (t, hz, level, touch) => t < 0 || t >= 0.2 ? 0 : level * Math.min(1, t / 0.001) *
    (modes(t, [[hz * 0.5, 0.8, 0.035], [hz, 0.8, 0.022], [hz * 2.4, 0.25, 0.008]]) + 0.4 * (touch[Math.round(t * SR)] ?? 0));
  return faded(room(both(buffer(0.34, t => part(t, 392, 0.55, touches[0]) + part(t - 0.085, 261.63, 1, touches[1]))), 0.14, 0.26, seed + 70, 3400, 0.005), 0.001, 0.06);
}

// Perceived level of a short effect: speech-weighted, loudest 120 ms, in dB.
export function effectLevel(channels) {
  const size = Math.floor(0.12 * SR), length = channels[0].length + SR / 4, power = new Float64Array(length);
  for (const x of channels) {
    const padded = new Float64Array(length); padded.set(x);
    const base = highpass(padded, 110), bright = highpass(base, 1500);
    for (let i = 0; i < length; i++) power[i] += (base[i] + 0.6 * bright[i]) ** 2 / channels.length;
  }
  let sum = 0, most = 0;
  for (let i = 0; i < length; i++) { sum += power[i] - (i >= size ? power[i - size] : 0); most = Math.max(most, sum); }
  return 10 * Math.log10(most / size);
}
// The loudest 5 ms, in milliseconds from the start.
export function peakMs(channels) {
  const size = 240; let sum = 0, most = 0, at = 0;
  for (let i = 0; i < channels[0].length; i++) {
    for (const x of channels) sum += x[i] ** 2 - (i >= size ? x[i - size] ** 2 : 0);
    if (sum > most) { most = sum; at = i - size / 2; }
  }
  return Math.max(0, at / 48);
}

// Silence before every sound. Playback trims a fraction of a frame from it, so a
// peak can sit exactly on its moment at any frame rate.
export const PREROLL_MS = 50;

// Levels are set so that gain 1 sits where the earlier effects sat at their defaults.
const recipes = {
  "glide-1": [() => glide(11, 200, 820, 0.72, 1), -17.5],
  "glide-2": [() => glide(12, 180, 700, 0.72, -1), -17.5],
  "glide-3": [() => glide(13, 230, 980, 0.68, 1), -17.5],
  "tap-1": [() => tap(21, 523.25), -29.3],
  "tap-2": [() => tap(22, 587.33), -29.3],
  "tap-3": [() => tap(23, 493.88), -29.3],
  land: [() => land(71), -16.5],
  latch: [() => latch(91), -26.3],
  resolve: [() => resolve(81), -27.3],
};
export function renderPremium(name) {
  if (!Object.hasOwn(recipes, name)) throw new Error(`Unknown sound effect: ${name}`);
  const [make, level] = recipes[name], raw = make();
  const gain = 10 ** ((level - effectLevel(raw)) / 20), quiet = PREROLL_MS * SR / 1000;
  return raw.map(x => { const out = new Float64Array(quiet + x.length); out.set(scaled(x, gain), quiet); return out; });
}

export function encodeWav(channels) {
  const frames = channels[0].length, bytes = frames * channels.length * 2, out = Buffer.alloc(44 + bytes);
  out.write("RIFF", 0); out.writeUInt32LE(36 + bytes, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); out.writeUInt16LE(channels.length, 22); out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * channels.length * 2, 28); out.writeUInt16LE(channels.length * 2, 32); out.writeUInt16LE(16, 34);
  out.write("data", 36); out.writeUInt32LE(bytes, 40);
  for (let i = 0; i < frames; i++) channels.forEach((x, c) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + (i * channels.length + c) * 2));
  return out;
}
// Reads only the plain files encodeWav writes; anything else is not one of ours.
export function decodeWav(file) {
  if (file.length < 44 || file.toString("latin1", 0, 4) !== "RIFF" || file.toString("latin1", 36, 40) !== "data" || file.readUInt32LE(24) !== SR || file.readUInt16LE(34) !== 16) throw new Error("Unrecognized sound file.");
  const count = file.readUInt16LE(22), frames = Math.floor((file.length - 44) / 2 / count);
  return Array.from({ length: count }, (_, c) => Float64Array.from({ length: frames }, (_, i) => file.readInt16LE(44 + (i * count + c) * 2) / 32767));
}
