import './isolate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const run = (...args) => spawnSync(process.execPath, ['scripts/render-preview.mjs', ...args], { encoding: 'utf8' });
// Both files explain the two renderers in their header comments, so the
// invariants below are read from the code alone.
const code = (file) => readFileSync(file, 'utf8').split('\n').filter((line) => !/^\s*\/\//.test(line)).join('\n');
const preview = code('scripts/render-preview.mjs');
const final = code('scripts/render-final.mjs');

test('a mistyped preview command fails before any render workspace is created', () => {
  for (const args of [[], ['master.mp4'], ['master.mp4', 'captions.json'], ['master.mp4', 'captions.json', '--edit', 'edit.json']]) {
    const r = run(...args);
    assert.equal(r.status, 2, `expected usage refusal for ${JSON.stringify(args)}`);
    assert.match(r.stderr, /Usage: pnpm render:preview/);
    // launchRenderJob announces the directory it creates. Nothing should be
    // created for a command that cannot run.
    assert.doesNotMatch(r.stdout, /Render workspace:/);
  }
});

test('an impossible frame range is refused instead of rendering the whole clip', () => {
  for (const range of ['59-0', '0', '-1-5', 'a-b', '0-1-2', '1.5-3']) {
    const r = run('master.mp4', 'captions.json', '--out', 'out.mp4', '--frames', range);
    assert.equal(r.status, 2, `expected refusal for --frames ${range}`);
    assert.match(r.stderr, /ascending whole-number range/);
    assert.doesNotMatch(r.stdout, /Render workspace:/);
  }
  assert.doesNotMatch(run('master.mp4', 'captions.json', '--out', 'out.mp4', '--frames', '0-59').stderr, /ascending whole-number range/);
});

// The whole point of two renderers: the final one may never carry a transcript
// nobody approved, and the preview one may never produce something releasable.
test('the final renderer stays bound to approved transcripts and the preview renderer does not', () => {
  assert.match(final, /previewUnreviewed:\s*false/);
  assert.doesNotMatch(final, /previewUnreviewed:\s*true/);
  // The one exception is explicit and leaves a pending approval behind.
  assert.match(final, /forApproval \? \{ approval: 'pending' \}/);
  assert.doesNotMatch(preview, /forApproval/);
  assert.match(preview, /previewUnreviewed:\s*true/);
  assert.doesNotMatch(preview, /previewUnreviewed:\s*false/);
});

test('a preview cannot be validated or released, because it writes no render record', () => {
  // render-final writes one through these; the preview script must not import
  // them at all, so no amount of later editing can quietly start recording one.
  for (const symbol of ['renderRecordPath', 'assertInputsCurrent', 'renderInputs']) {
    assert.match(final, new RegExp(symbol), `render-final.mjs should still use ${symbol}`);
    assert.doesNotMatch(preview, new RegExp(symbol), `render-preview.mjs must not use ${symbol}`);
  }
  assert.doesNotMatch(preview, /render-record\.mjs/);
});

test('the preview renderer guards its output and uses the master frame rate', () => {
  assert.match(preview, /ensureSafeOutput\(out,/);
  assert.match(preview, /frameRate\(src\.r_frame_rate\)/);
  // Its own render-cache label, so a preview is distinguishable from a final
  // render in the job directory and the diagnostics.
  assert.match(preview, /launchRenderJob\(import\.meta\.url,\s*'preview'\)/);
});
