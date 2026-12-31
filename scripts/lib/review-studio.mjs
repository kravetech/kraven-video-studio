import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { assertSafeOutput, physicalPath } from './guard.mjs';
import { cardTiming } from './broll-plan.mjs';
import { assertCardTiming } from '../../src/broll/validation.ts';
import { assertEnhancementTimeline, cutawayFrames } from '../../src/edit/timing.ts';
import { frameRate } from './frame-rate.mjs';

const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const ms = (seconds) => Math.round(seconds * 1000);
const revisionName = (number) => 'r' + String(number).padStart(6, '0');

function requireInput(condition, message = 'Invalid review input') {
  if (!condition) throw new Error(message);
}

function localFile(directory, name, pattern) {
  requireInput(typeof name === 'string' && /^[\w][\w .-]*$/.test(name) && pattern.test(name));
  const file = path.join(directory, name);
  const stat = fs.lstatSync(file);
  requireInput(stat.isFile() && !stat.isSymbolicLink() && physicalPath(file) === file);
  return file;
}

function checkSegment(segment) {
  requireInput(
    Number.isFinite(segment.in) &&
      segment.in >= 0 &&
      Number.isFinite(segment.out) &&
      ms(segment.out) > ms(segment.in) &&
      typeof segment.words === 'string' &&
      segment.words.trim(),
  );
}

function checkOptions(items) {
  requireInput(Array.isArray(items) && items.length > 0 && items.length <= 12);
  requireInput(new Set(items.map((item) => item.id)).size === items.length);
  for (const item of items)
    requireInput(typeof item.id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(item.id));
}

export function openProject(directory) {
  const dir = physicalPath(directory);
  requireInput(!path.relative(dir, directory) && fs.lstatSync(directory).isDirectory());
  const config = localFile(dir, 'review.json', /\.json$/);
  const spec = json(config);
  const { title, hooks, covers, edit } = spec;
  requireInput(
    typeof title === 'string' && title.trim() && typeof edit.source === 'string' && edit.source.trim(),
  );
  checkOptions(hooks);
  checkOptions(covers);
  hooks.forEach(checkSegment);
  requireInput(Array.isArray(edit.segments));
  edit.segments.forEach(checkSegment);
  const transcript = localFile(dir, spec.transcript, /\.json$/i);
  const { captions } = json(transcript);
  requireInput(Array.isArray(captions) && captions.length > 0);
  for (const word of captions) {
    requireInput(
      typeof word.text === 'string' &&
        Number.isFinite(word.startMs) &&
        word.startMs >= 0 &&
        Number.isFinite(word.endMs) &&
        word.startMs < word.endMs,
    );
  }
  const media = new Map([['source', localFile(dir, spec.video, /\.mp4$/i)]]);
  for (const cover of covers) {
    requireInput(
      typeof cover.title === 'string' && cover.title.trim() && Number.isFinite(cover.at) && cover.at >= 0,
    );
    media.set('cover-' + cover.id, localFile(dir, cover.file, /\.jpe?g$/i));
  }
  for (const [index, card] of (spec.cards ?? []).entries()) {
    for (const look of ['light', 'dark']) {
      if (card[look]) media.set(look + index, localFile(dir, card[look], /\.mp4$/i));
    }
  }
  const fingerprint = createHash('sha256')
    .update(fs.readFileSync(config))
    .update(fs.readFileSync(transcript));
  for (const file of media.values()) {
    const stat = fs.statSync(file);
    fingerprint.update(JSON.stringify([path.basename(file), stat.size, stat.mtimeMs]));
  }
  const version = fingerprint.digest('hex');
  // Optional review encodes contain the selected hook and body in edit order.
  // Bind them to the input fingerprint without changing saved revision identity.
  for (const hook of hooks) {
    const name = 'cut-' + version + '-' + hook.id + '.mp4';
    if (fs.existsSync(path.join(dir,name))) media.set('cut-' + hook.id, localFile(dir,name,/\.mp4$/i));
  }
  // A lighter card proxy is a playback derivative of the fingerprinted card.
  for (const [index, card] of (spec.cards ?? []).entries()) {
    for (const look of ['light','dark']) {
      const name = 'card-' + version + '-' + look + index + '-720p24.mp4';
      if (card[look] && fs.existsSync(path.join(dir,name))) media.set(look + index,localFile(dir,name,/\.mp4$/i));
    }
  }
  const historyRoot = path.join(dir, 'revisions');
  requireInput(physicalPath(historyRoot) === historyRoot);
  const history = [];
  if (fs.existsSync(historyRoot)) {
    const names = fs
      .readdirSync(historyRoot)
      .filter((n) => /^r\d{6}$/.test(n))
      .sort();
    for (const name of names) {
      const folder = path.join(historyRoot, name);
      requireInput(name === revisionName(history.length + 1) && physicalPath(folder) === folder);
      const record = json(localFile(folder, 'selection.json', /\.json$/));
      requireInput(
        record.revision === history.length + 1 && record.version === version,
        'Review inputs changed. Start a new job to preserve existing revisions.',
      );
      history.push(record);
    }
  }
  const initial = {
    hook: spec.defaultHook ?? hooks[0].id,
    cover: spec.defaultCover ?? covers[0].id,
    look: edit.brollLook ?? 'light',
    corrections: {},
  };
  const project = { dir, spec, captions, media, version, historyRoot, history, initial };
  regenerate(project, initial);
  return project;
}

export function regenerate(project, selection) {
  const { spec, captions } = project;
  const { hook, cover, look, corrections } = selection;
  const opening = spec.hooks.find((item) => item.id === hook);
  requireInput(opening && spec.covers.some((item) => item.id === cover) && ['dark', 'light'].includes(look));
  requireInput(corrections && typeof corrections === 'object' && !Array.isArray(corrections));
  for (const [index, text] of Object.entries(corrections)) {
    requireInput(
      /^(0|[1-9]\d*)$/.test(index) &&
        Number(index) < captions.length &&
        typeof text === 'string' &&
        text.trim() &&
        text.length <= 160 &&
        !/[\r\n]/.test(text),
    );
  }

  // Body timestamps are relative to the first shot after the selected opening.
  const edit = structuredClone(spec.edit);
  for (const key of ['review', 'cutReview', 'pacingReview', 'pacingDecisions', 'approval', 'approved'])
    delete edit[key];
  const offset = ms(opening.out) - ms(opening.in);
  edit.brollLook = look;
  const events = [];
  const fps = frameRate(edit.fps ?? spec.sourceFps ?? 30);
  for (const key of ['broll', 'zooms', 'sfx', 'callouts']) {
    edit[key] = (edit[key] ?? []).map((cue, index) => {
      requireInput(Number.isFinite(cue.atMs) && cue.atMs >= 0);
      const shifted = { ...cue, atMs: cue.atMs + offset };
      if (cue.itemsAtMs) shifted.itemsAtMs = cue.itemsAtMs.map((t) => t + offset);
      if (key === 'broll') {
        shifted.look = look;
        assertCardTiming(shifted, cardTiming);
        const frames = cutawayFrames(shifted, fps, cardTiming);
        events.push({
          kind: 'Card',
          at: shifted.atMs,
          label: cue.primary,
          index,
          duration: ms(frames.duration / fps),
        });
      }
      if (key === 'zooms') {
        requireInput(Number.isFinite(cue.scale) && cue.scale >= 1 && cue.scale <= 2);
        events.push({
          kind: 'Zoom',
          at: shifted.atMs,
          label: cue.scale + '×',
          duration: cue.durationMs,
          x: cue.x ?? 0.5,
          y: cue.y ?? 0.4,
          scale: cue.scale,
        });
      }
      return shifted;
    });
  }
  let elapsed = 0;
  const words = [];
  const clips = [];
  const first = { in: opening.in, out: opening.out, words: opening.words, label: hook };
  edit.segments = [first, ...edit.segments].map((part, index) => {
    const begin = ms(part.in);
    const end = ms(part.out);
    const label = part.label || 'Shot ' + (index + 1);
    events.push({ kind: 'Cut', at: elapsed, label });
    clips.push({ at: elapsed, begin, end, label });
    const lines = [];
    for (const [id, word] of captions.entries()) {
      const center = (word.startMs + word.endMs) / 2;
      if (center < begin || center >= end) continue;
      const startMs = elapsed + Math.max(0, word.startMs - begin);
      const endMs = elapsed + Math.min(end, word.endMs) - begin;
      const text = (corrections[id] ?? word.text).trim();
      words.push({
        id,
        original: word.text.trim(),
        text: ' ' + text,
        startMs,
        endMs,
        timestampMs: Math.round((startMs + endMs) / 2),
        confidence: null,
      });
      lines.push({ id, text });
    }
    elapsed += end - begin;
    const changed = lines.some((line) => Object.hasOwn(corrections, line.id));
    return {
      ...part,
      label,
      words: changed ? lines.map((line) => line.text).join(' ') : part.words,
      tighten: false,
      snapIn: [0, 0],
      snapOut: [0, 0],
    };
  });
  requireInput(
    words.length &&
      clips.every((clip, i) =>
        words.some((word) => word.startMs >= clip.at && word.startMs < (clips[i + 1]?.at ?? elapsed)),
      ),
    'Missing timed speech for a shot.',
  );
  assertEnhancementTimeline(edit, fps, Math.ceil((elapsed * fps) / 1000), cardTiming);
  return { edit, clips, words, duration: elapsed, events: events.sort((a, b) => a.at - b.at) };
}

export function saveRevision(project, request) {
  const { history, historyRoot, version, media } = project;
  const { hook, cover, look, corrections } = request;
  const selection = { hook, cover, look, corrections };
  const latest = history.at(-1);
  // Saving unchanged choices (or retrying a save) keeps the current revision, so
  // a prepared final package stays valid.
  if (
    latest &&
    request.version === version &&
    [history.length, history.length - 1].includes(request.base) &&
    isDeepStrictEqual(selection, latest.selection)
  )
    return latest;
  if (request.version !== version || request.base !== history.length) throw new Error('Revision conflict');
  const { edit, words, duration } = regenerate(project, selection);
  const revision = history.length + 1;
  const record = { revision, version, selection, savedAt: new Date().toISOString() };
  const target = path.join(historyRoot, revisionName(revision));
  requireInput(revision <= 999999 && physicalPath(historyRoot) === historyRoot);
  assertSafeOutput(target);
  fs.mkdirSync(historyRoot, { recursive: true });
  const temp = fs.mkdtempSync(path.join(historyRoot, '.draft-'));
  const write = (file, data) =>
    fs.writeFileSync(path.join(temp, file), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  try {
    write('edit.json', edit);
    write('captions.json', {
      review: { status: 'needs-review', reviewedBy: null, reviewedAt: null },
      timingBounds: { durationMs: duration, source: 'review-draft' },
      captions: words.map(({ id, original, ...word }) => word),
    });
    fs.copyFileSync(media.get('cover-' + cover), path.join(temp, 'cover.jpg'));
    write('selection.json', record);
    fs.renameSync(temp, target);
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true });
    if (fs.existsSync(target)) throw new Error('Revision conflict');
    throw error;
  }
  return record;
}
