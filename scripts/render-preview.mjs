// Renders a labeled preview of a captioned video from a transcript that has
// NOT been approved. pnpm render:final sets previewUnreviewed:false and will
// not render an unapproved transcript at all; this renders the same
// CaptionedClip composition with previewUnreviewed:true so the picture, the
// caption timing and the mix can be judged before the owner corrects and
// approves the text. The composition burns the reason into the frame.
//
// This output is deliberately not releasable: no render record is written, so
// pnpm validate and pnpm release reject it. Approve the transcript and run
// pnpm render:final for anything that ships.
//
// Usage: pnpm render:preview <master.mp4> <captions.json> --out <file.mp4> [--edit <edit.json>] [--frames 0-59] [--force]
import { renderOptions } from './lib/render-options.mjs';
import { launchRenderJob, renderWorkspace } from './lib/render-workspace.mjs';

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [master, captions] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const out = opt('--out');
const edit = opt('--edit');
// Checked before the render job starts, so a mistyped command fails straight
// away instead of after a workspace has been created and torn down.
if (!master || !captions || !out) {
  console.error('Usage: pnpm render:preview <master.mp4> <captions.json> --out <file.mp4> [--edit <edit.json>] [--frames 0-59] [--force]');
  process.exit(2);
}
const range = opt('--frames')?.split('-').map(Number);
if (range && (range.length !== 2 || range.some((n) => !Number.isInteger(n) || n < 0) || range[1] < range[0])) {
  console.error('--frames takes an ascending whole-number range, for example 0-59.');
  process.exit(2);
}

if (await launchRenderJob(import.meta.url, 'preview')) process.exit(process.exitCode ?? 0);
const workspace = renderWorkspace();
workspace.stageShared();

import { renderMedia, selectComposition } from '@remotion/renderer';
import { enableTailwind } from '@remotion/tailwind-v4';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { ensureSafeOutput } from './lib/guard.mjs';
import { frameRate } from './lib/frame-rate.mjs';
import { checkSound, effectScaleFromCuts } from './lib/sfx.mjs';
import { soundFiles } from '../src/edit/sounds.ts';

ensureSafeOutput(out, { sources: [master, captions, edit].filter(Boolean), force: args.includes('--force') });

// Stage every sound the edit's cues use, as render:final does, so the preview
// carries the same mix the owner will be asked to approve.
if (edit) {
  for (const name of soundFiles(JSON.parse(readFileSync(edit, 'utf8')))) workspace.stageFile(checkSound(name), `sfx/${name}.wav`);
}

const probe = (file) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Cannot read ${file}: ${r.stderr?.trim()}`);
  const j = JSON.parse(r.stdout);
  return { ...j.streams[0], duration: parseFloat(j.format.duration) };
};
const src = probe(master);
// The master's own rate, never the composition's 30 fps default.
const fps = frameRate(src.r_frame_rate);

const inputProps = {
  videoSrc: workspace.stageFile(path.resolve(master), 'samples/master.mp4'),
  captionsSrc: workspace.stageFile(path.resolve(captions), 'samples/captions.json'),
  ...(edit ? { calloutsSrc: workspace.stageFile(path.resolve(edit), 'samples/edit.json') } : {}),
  previewUnreviewed: true,
  fps,
};
// The same effect balance render:final will use, so the preview is the mix.
const cutsPath = master.replace(/[.]mp4$/i, '.cuts.json');
const sfxScale = existsSync(cutsPath) ? effectScaleFromCuts(JSON.parse(readFileSync(cutsPath, 'utf8'))) : undefined;
if (sfxScale !== undefined) {
  inputProps.sfxScale = sfxScale;
  console.log(`Default sound effects balanced to the raw voice: x${sfxScale.toFixed(3)} (explicit cue volumes unchanged).`);
}

const rendererOptions = await renderOptions();
const serveUrl = await workspace.bundle({ entryPoint: path.resolve('src/index.ts'), webpackOverride: enableTailwind });
const composition = await selectComposition({ ...rendererOptions, serveUrl, id: 'CaptionedClip', inputProps });
await renderMedia({ ...rendererOptions, serveUrl, composition, inputProps, codec: 'h264', crf: 18, outputLocation: out, ...(range ? { frameRange: range } : {}) });

const got = probe(out);
const problems = [];
if (got.width !== src.width || got.height !== src.height) problems.push(`size ${got.width}x${got.height}, master ${src.width}x${src.height}`);
if (got.r_frame_rate !== src.r_frame_rate) problems.push(`frame rate ${got.r_frame_rate}, master ${src.r_frame_rate}`);
if (!range && Math.abs(got.duration - src.duration) > 1 / fps + 0.005) problems.push(`duration ${got.duration} s, master ${src.duration} s`);
if (problems.length) {
  console.error(`Rendered, but the result does not match the master: ${problems.join('; ')}.`);
  process.exit(1);
}
console.log(`Preview -> ${out} (${got.width}x${got.height}, ${got.r_frame_rate} fps, ${got.duration.toFixed(3)} s). Unapproved transcript, labeled in the picture and not releasable: no render record was written.`);
