import './isolate.mjs';
// Renders premium cards with their own sounds through the real preview pipeline
// and measures the encoded file: the loudest moment of every sound against the
// frame where the picture lands. Synthetic media only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cardMoments } from '../src/broll/validation.ts';
import { LANDED } from '../src/broll/motion.ts';
import { resolveSounds } from '../src/edit/sounds.ts';

const work = path.join(process.env.KVS_TEST_RUN_DIR, 'card-sync'); mkdirSync(work, { recursive: true });
const run = (command, args) => {
  const result = spawnSync(command, args, { maxBuffer: 1024 ** 3 });
  if (result.status !== 0) throw new Error(`${command}: ${result.stderr?.toString().slice(-3000) || result.error?.message}`);
  return result.stdout;
};
run(process.execPath, ['scripts/make-sfx.mjs']);

const broll = [
  { atMs: 100, variant: 'keyword', primary: 'Intentional save', icons: ['save'], sound: 'auto' },
  { atMs: 4007, variant: 'steps', primary: 'Iniwan → 2 weeks → Balikan', icons: ['folder', 'calendar', 'search'], sound: 'auto' },
  { atMs: 9013, variant: 'problemSolution', primary: 'AI model → Booster', icons: ['bolt'], sound: 'auto' },
  { atMs: 13021, variant: 'aiWorkflow', primary: 'Shoot → Edit → Approve', icons: ['camera', 'spark', 'check'], sound: 'auto' },
];
const seconds = 18.5, results = [];
for (const rate of ['60000/1001', '30']) {
  const [top, bottom = 1] = rate.split('/').map(Number), fps = top / bottom, tag = String(Math.round(fps));
  const master = path.join(work, `master-${tag}.mp4`), captions = path.join(work, `captions-${tag}.json`), edit = path.join(work, `edit-${tag}.json`), video = path.join(work, `video-${tag}.mp4`);
  run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x303030:size=1080x1920:rate=${rate}:duration=${seconds}`, '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${seconds}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', master]);
  writeFileSync(captions, JSON.stringify({ captions: [], review: { status: 'needs-review', reviewedBy: null, reviewedAt: null } }));
  writeFileSync(edit, JSON.stringify({ callouts: [], broll, zooms: [], sfx: [] }));
  run(process.execPath, ['scripts/render-preview.mjs', master, captions, '--edit', edit, '--out', video]);

  const raw = run('ffmpeg', ['-v', 'error', '-i', video, '-vn', '-ac', '2', '-ar', '48000', '-f', 'f32le', '-']);
  const sound = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const loudest = (from, to) => {
    const first = Math.max(0, Math.round(from * 48));
    let sum = 0, most = 0, at = 0;
    for (let i = first; i < to * 48; i++) {
      sum += sound[2 * i] ** 2 + sound[2 * i + 1] ** 2;
      if (i - 240 >= first) sum -= sound[2 * (i - 240)] ** 2 + sound[2 * (i - 240) + 1] ** 2;
      if (sum > most) { most = sum; at = i - 120; }
    }
    assert.ok(most / 240 > 1e-6, `no sound near ${from} ms`);
    return at / 48;
  };
  const W = 270, H = 480, picture = run('ffmpeg', ['-v', 'error', '-i', video, '-vf', `scale=${W}:${H}:flags=area,format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']);
  // Ink in the rows holding the words. Above it, the preview label never reaches these rows.
  const ink = (frame, top, bottom) => { let sum = 0; for (let i = (frame * H + Math.round(top * H)) * W; i < (frame * H + Math.round(bottom * H)) * W; i++) sum += 255 - picture[i]; return sum; };
  // How dark the arriving word is: its opacity, whatever its size or position.
  const depth = frame => { const rows = Uint8Array.from(picture.subarray((frame * H + H * 0.55) * W, (frame * H + H * 0.72) * W)).sort(); return 255 - rows.subarray(0, 600).reduce((sum, value) => sum + value, 0) / 600; };
  const frames = picture.length / W / H;

  const targets = resolveSounds({ broll }, fps);
  for (const card of broll) {
    const cut = Math.round(card.atMs * fps / 1000);
    assert.ok(ink(cut, 0.2, 0.9) < ink(cut - 1, 0.2, 0.9) * 0.5, `the card at ${card.atMs} ms does not start on frame ${cut}`);
    for (const moment of cardMoments(card)) {
      const cue = targets.find(target => Math.abs(target.targetMs - (cut * 1000 / fps + moment.ms)) < 0.5);
      if (!cue) { assert.equal(moment.name, 'text'); continue; }
      const heard = loudest(cue.targetMs - 150, cue.targetMs + 150);
      let seen = cut * 1000 / fps;
      if (moment.name === 'part' || moment.name === 'solution') {
        // When the arriving word reaches 90% of its settled darkness.
        const from = Math.round((cue.targetMs - 340) * fps / 1000), to = Math.min(frames - 1, Math.round((cue.targetMs + 330) * fps / 1000));
        const landed = depth(to) * LANDED; let frame = from; while (depth(frame) < landed) frame++;
        seen = (frame - 1 + (landed - depth(frame - 1)) / (depth(frame) - depth(frame - 1))) * 1000 / fps;
      } else if (moment.name === 'latch') seen = cue.targetMs;
      results.push({ fps: tag, card: card.variant, moment: moment.name, sound: cue.file, seenMs: +seen.toFixed(1), heardMs: +heard.toFixed(1), gapMs: +(heard - seen).toFixed(1) });
    }
  }
}
console.table(results);
// The first card starts at 100 ms, before a glide can build, so that glide is cut short.
for (const row of results) assert.ok(Math.abs(row.gapMs) <= 1000 / 59.94 + (row.fps === '30' ? 6 : 0), `${row.sound} is ${row.gapMs} ms from its moment on the ${row.card} card`);
console.log(`PASS card sound: ${results.length} sounds meet the picture within a frame.`);
