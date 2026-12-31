import './isolate.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startReview } from '../scripts/review.mjs';
import { openProject, saveRevision } from '../scripts/lib/review-studio.mjs';
import { nextEvent } from '../scripts/review-wait.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'sample');
  fs.mkdirSync(dir);
  const spec = {
    title: 'Motion study',
    video: 'proxy.mp4',
    transcript: 'words.json',
    hooks: [
      { id: 'H1', in: 0, out: 2, words: 'First' },
      { id: 'H2', in: 3, out: 6, words: 'Second' },
    ],
    covers: [
      { id: 'C1', file: 'a.jpg', at: 1, title: 'One' },
      { id: 'C2', file: 'b.jpg', at: 3, title: 'Two' },
    ],
    edit: {
      source: 'private-recording.mp4',
      profile: 'vertical-1080',
      segments: [{ in: 7, out: 18, words: 'Body' }],
      zooms: [{ atMs: 0, scale: 1.1, durationMs: 900 }],
      callouts: [{ atMs: 400, itemsAtMs: [700] }],
      sfx: [{ atMs: 500, sound: 'tap' }],
      broll: [{ variant: 'keyword', primary: 'Body', atMs: 2000, look: 'light' }],
    },
  };
  const captions = ['First', 'Second', 'Body'].map((text, i) => ({
    text,
    startMs: [0, 3300, 8000][i],
    endMs: [500, 3900, 8750][i],
  }));
  for (const [file, data] of Object.entries({ 'review.json': spec, 'words.json': { captions } })) {
    fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
  }
  for (const name of ['proxy.mp4', 'a.jpg', 'b.jpg']) fs.writeFileSync(path.join(dir, name), name);
  return { root, dir, spec };
}

test('choices regenerate retimed drafts atomically and retain previous revisions', (t) => {
  const { dir } = fixture(t);
  const original = openProject(dir);
  const first = { version: original.version, base: 0, ...original.initial };
  saveRevision(original, first);
  const next = openProject(dir);
  const update = { ...first, base: 1, hook: 'H2', cover: 'C2', look: 'dark', corrections: { 2: 'Edited' } };
  saveRevision(next, update);
  const read = (name) => fs.readFileSync(path.join(dir, 'revisions', 'r000002', name), 'utf8');
  const edit = JSON.parse(read('edit.json'));
  const transcript = JSON.parse(read('captions.json'));
  assert.equal(edit.segments[0].in, 3);
  assert.equal(edit.segments[1].words, 'Edited');
  assert.equal(edit.zooms[0].atMs, 3000);
  assert.equal(edit.sfx[0].atMs, 3500);
  assert.equal(edit.callouts[0].itemsAtMs[0], 3700);
  assert.equal(edit.broll[0].atMs, 5000);
  assert.equal(edit.broll[0].look, 'dark');
  assert.equal(read('cover.jpg'), 'b.jpg');
  assert.equal(transcript.review.status, 'needs-review');
  assert.deepEqual(
    transcript.captions.map((w) => w.startMs),
    [300, 4000],
  );
  const saved = openProject(dir);
  assert.deepEqual(saved.history[0].selection, original.initial);
  assert.equal(saveRevision(saved, update).revision, 2);
  assert.throws(() => saveRevision(saved, { ...update, look: 'light' }), /conflict/);
  assert.throws(() => saveRevision(saved, { ...update, base: 2, corrections: { 999: 'invalid' } }));
  // Unchanged choices keep the revision, whatever order the fields arrive in.
  const { hook, cover, look, corrections } = update;
  assert.equal(saveRevision(saved, { base: 2, corrections, look, cover, hook, version: saved.version }).revision, 2);
  assert.throws(() => saveRevision(saved, { ...update, base: 0 }), /conflict/);
  assert.equal(openProject(dir).history.length, 2);
});

test('only local job assets and valid session writes are available', async (t) => {
  const { root, dir, spec } = fixture(t);
  const { server, url } = await startReview(root);
  t.after(() => server.close());
  const api = url + 'projects/sample/';
  const response = await fetch(api);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(JSON.stringify(data).includes(spec.edit.source), false);
  assert.equal((await fetch(new URL('/projects', url))).status, 403);
  assert.equal((await fetch(api + 'media/review.json')).status, 404);
  const range = await fetch(api + 'media/source', { headers: { Range: 'bytes=0-4' } });
  assert.equal(range.status, 206);
  assert.equal(await range.text(), 'proxy');
  assert.equal((await fetch(api + 'media/source', { headers: { Range: 'bytes=90-' } })).status, 416);
  const save = (origin, hook) =>
    fetch(api + 'save', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ ...data.selection, hook, base: 0, version: data.version }),
    });
  assert.equal((await save('https://example.org', 'H1')).status, 403);
  const origin = new URL(url).origin;
  assert.equal((await save(origin, 'unknown')).status, 400);
  const results = await Promise.all([save(origin, 'H2'), save(origin, 'H1')]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(openProject(dir).history.length, 1);
  fs.writeFileSync(path.join(dir, 'review.json'), JSON.stringify({ ...spec, video: '../outside.mp4' }));
  assert.throws(() => openProject(dir));
});

test('the project list says who acts next and archiving is reversible', async (t) => {
  const { root, dir } = fixture(t);
  const brief = 'edit-' + 'a'.repeat(24);
  fs.mkdirSync(path.join(root, brief));
  fs.writeFileSync(path.join(root, brief, 'intake.json'), JSON.stringify({ rawFolder: 'raw', createdAt: new Date().toISOString() }));
  const { server, url } = await startReview(root);
  t.after(() => server.close());
  const origin = new URL(url).origin;
  const post = (route, body) => fetch(url + 'projects/' + route, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const row = async id => (await (await fetch(url + 'projects')).json()).find(item => item.id === id);
  assert.equal((await row('sample')).stage, 'choose');
  assert.equal((await row(brief)).stage, 'brief');
  const project = openProject(dir);
  saveRevision(project, { version: project.version, base: 0, ...project.initial });
  assert.equal((await row('sample')).stage, 'making');
  for (const id of ['sample', brief]) {
    assert.equal((await post(id + '/archive', { archived: true })).status, 200);
    assert.equal((await row(id)).archived, true);
    assert.equal((await post(id + '/archive', { archived: false })).status, 200);
    assert.equal((await row(id)).archived, false);
  }
  assert.equal((await post('sample/archive', { archived: 'yes' })).status, 400);
  assert.equal((await post(brief + '/save', {})).status, 404);
  // Nothing to change until a finished package is waiting.
  assert.equal((await post('sample/changes', { token: 'x', note: 'Fix' })).status, 409);
  assert.equal(fs.existsSync(path.join(dir, 'changes')), false);
});

test('the assistant hears about each saved revision once', (t) => {
  const { dir } = fixture(t);
  assert.equal(nextEvent(dir), null);
  const first = openProject(dir);
  saveRevision(first, { version: first.version, base: 0, ...first.initial });
  const event = nextEvent(dir);
  assert.equal(event.event, 'revision');
  assert.equal(event.revision, 1);
  assert.ok(fs.existsSync(path.join(event.folder, 'edit.json')));
  assert.equal(nextEvent(dir), null);
  const second = openProject(dir);
  saveRevision(second, { version: second.version, base: 1, ...second.initial, hook: 'H2' });
  assert.equal(nextEvent(dir).revision, 2);
  // The original wording stays in the dashboard and out of the caption file.
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'revisions/r000002/captions.json'), 'utf8'));
  assert.equal(Object.hasOwn(saved.captions[0], 'original'), false);
});

test('a single recording can be picked, and other files cannot', async (t) => {
  const { root } = fixture(t);
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'raw-'));
  t.after(() => fs.rmSync(raw, { recursive: true, force: true }));
  for (const name of ['take.mp4', 'notes.txt']) fs.writeFileSync(path.join(raw, name), name);
  const { server, url } = await startReview(root);
  t.after(() => server.close());
  const intake = folder => fetch(url + 'intake', { method: 'POST', headers: { origin: new URL(url).origin, 'content-type': 'application/json' }, body: JSON.stringify({ skill: 'video-studio', folder, instructions: '' }) });
  const picked = await intake(path.join(raw, 'take.mp4'));
  assert.equal(picked.status, 201);
  const { id, title } = await picked.json();
  const brief = JSON.parse(fs.readFileSync(path.join(root, id, 'intake.json'), 'utf8'));
  assert.equal(title, 'take.mp4');
  assert.equal(path.basename(brief.rawFile), 'take.mp4');
  assert.equal(brief.rawFolder, path.dirname(brief.rawFile));
  assert.equal((await intake(path.join(raw, 'notes.txt'))).status, 400);
  assert.equal((await intake('relative')).status, 400);
  assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(path.join(root, (await (await intake(raw)).json()).id, 'intake.json'), 'utf8')), 'rawFile'), false);
});
