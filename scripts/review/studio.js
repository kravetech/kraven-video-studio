'use strict';
const preference = matchMedia('(prefers-color-scheme: dark)');
const savedTheme = document.cookie.split('; ').find(item => item.startsWith('kvsDashboardTheme='))?.split('=')[1];
function resolveTheme(value) {
  return ['light', 'dark'].includes(value) ? value : preference.matches ? 'dark' : 'light';
}
document.documentElement.dataset.theme = resolveTheme(savedTheme);
document.addEventListener('DOMContentLoaded', initializeStudio, { once:true });

function initializeStudio() {
const byId = (id) => document.getElementById(id);
const theme = byId('theme');
if (['system', 'light', 'dark'].includes(savedTheme)) theme.value = savedTheme;
function applyTheme() {
  document.documentElement.dataset.theme = resolveTheme(theme.value);
}
preference.addEventListener('change', applyTheme);
theme.onchange = () => {
  // The local server chooses a new port on launch. Store only this visual preference.
  document.cookie = 'kvsDashboardTheme=' + theme.value + '; Max-Age=31536000; Path=/; SameSite=Strict';
  applyTheme();
};
applyTheme();
const video = byId('source');
const card = byId('card');
const glass = byId('glass');
const final = byId('final-preview');
let project, projectId, endpoint, selection;
let shot = 0,
  position = 0,
  playing = false,
  dirty = false,
  busy = false;

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}
function button(text, click, style) {
  const item = element('button', text, style);
  item.type = 'button';
  item.onclick = click;
  return item;
}
function time(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
function when(value) {
  const date = new Date(value), today = new Date();
  return date.toDateString() === today.toDateString()
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { day: 'numeric', month: 'short', ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) });
}
function error(message = '') {
  byId('alert').hidden = !message;
  byId('alert').textContent = message;
  if (message) byId('alert').scrollIntoView({ block: 'nearest' });
}
async function request(route, body) {
  const options = body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : {};
  const response = await fetch(route, options).catch(() => {
    throw Error('Review Studio is not running. Start it again and open the new link.');
  });
  const result = await response.json();
  if (!response.ok) throw Error(result);
  return result;
}
function run(task) {
  if (busy) return;
  busy = true;
  error();
  const focused = document.activeElement;
  document.body.classList.add('busy');
  byId('main').inert = true;
  return task()
    .catch((e) => error(e.message))
    .finally(() => {
      busy = false;
      document.body.classList.remove('busy');
      byId('main').inert = false;
      if (project) status();
      // Blocking the page drops focus; put it back, also on a redrawn choice.
      if (document.activeElement !== document.body) return;
      const target = focused?.isConnected ? focused : focused?.name && document.querySelector('input[name="' + focused.name + '"]:checked');
      target?.focus?.({ preventScroll: true });
    });
}
function copyText(source, control) {
  navigator.clipboard.writeText(source.textContent).then(() => {
    const label = control.textContent;
    control.textContent = 'Copied';
    setTimeout(() => { control.textContent = label; }, 1500);
  }).catch(() => error('Could not copy. Select the text and copy it.'));
}

// Projects, grouped by who acts next.
const STAGES = {
  approve: ['you', 'Watch and approve the final'],
  choose: ['you', 'Choose the hook, cover and wording'],
  changes: ['assistant', 'Making your change'],
  making: ['assistant', 'Making the final video'],
  brief: ['assistant', 'Preparing your choices'],
  released: ['done', 'Released'],
};
let projectRows = [], shownRows = '', shelf = 'active';
const expanded = new Set();
// Long lists show their newest items first and the rest on request.
function limited(key, items, count, redraw) {
  if (items.length <= count || expanded.has(key)) return items;
  return [...items.slice(0, count), button('Show all ' + items.length, () => { expanded.add(key); redraw(); }, 'quiet more')];
}
function projectRow(row) {
  const item = element(row.error ? 'div' : 'a', undefined, 'project');
  if (!row.error) item.href = row.pending ? '#' + row.id : '#job=' + encodeURIComponent(row.id);
  const picture = element('span', undefined, 'thumb');
  if (row.cover) {
    const image = element('img');
    image.alt = '';
    image.src = 'projects/' + encodeURIComponent(row.id) + '/media/cover-' + row.cover;
    picture.append(image);
  }
  const info = element('span', undefined, 'info');
  info.append(element('b', row.title), element('small', row.error || STAGES[row.stage]?.[1] || ''));
  item.append(picture, info);
  if (row.updated) item.append(element('time', when(row.updated)));
  return item;
}
function renderProjects() {
  const query = byId('project-search').value.trim().toLocaleLowerCase();
  byId('search-box').hidden = projectRows.length < 9;
  const rows = projectRows.filter(row => String(row.title + ' ' + row.id).toLocaleLowerCase().includes(query));
  const active = rows.filter(row => !row.archived), archived = rows.filter(row => row.archived);
  if (!projectRows.some(row => row.archived)) shelf = 'active';
  byId('shelf').hidden = !projectRows.some(row => row.archived);
  for (const item of document.querySelectorAll('[data-shelf]')) item.setAttribute('aria-pressed', String(item.dataset.shelf === shelf));
  const inGroup = name => active.filter(row => (row.error ? 'broken' : STAGES[row.stage]?.[0]) === name);
  const sections = [];
  const group = (title, items, style) => {
    if (!items.length) return;
    const section = element('section', undefined, style);
    section.append(element('h2', title), ...limited(query ? 'search' : title, items.map(projectRow), query || style ? Infinity : 5, renderProjects));
    sections.push(section);
  };
  if (!projectRows.length) {
    const empty = element('div', undefined, 'empty');
    const start = element('a', 'Start your first edit', 'primary');
    start.href = '#new';
    empty.append(element('p', 'Pick a recording and your assistant prepares the hooks, covers and cards. You choose, then approve the finished video.'), start);
    sections.push(empty);
  } else if (query && !rows.length) sections.push(element('p', 'No project matches that search.'));
  else if (shelf === 'archived') {
    if (!archived.length) sections.push(element('p', 'No archived project matches that search.'));
    group('Archived', archived);
  } else {
    if (!query && !inGroup('you').length) sections.push(element('p', 'Nothing needs you right now.'));
    group('Needs you', inGroup('you'), 'needs-you');
    group('With your assistant', inGroup('assistant'));
    group('Released', inGroup('done'));
    group('Cannot open', inGroup('broken'));
    if (query && !active.length) sections.push(element('p', 'Only archived projects match that search.'));
  }
  byId('projects').replaceChildren(...sections);
}
async function loadProjects() {
  const rows = await request('projects');
  const text = JSON.stringify(rows);
  if (text === shownRows) return;
  shownRows = text;
  projectRows = rows;
  renderProjects();
}
byId('project-search').oninput = renderProjects;
for (const item of document.querySelectorAll('[data-shelf]')) item.onclick = () => { shelf = item.dataset.shelf; renderProjects(); };

let audioContext;
const soundBuffers = new Map();
const sounding = new Set();
const triggered = new Set();
function primeSounds() {
  if (!project.sounds?.length) return;
  audioContext ??= new AudioContext();
  for (const {file} of project.sounds) {
    if (soundBuffers.has(file)) continue;
    soundBuffers.set(file,null);
    fetch('sfx/' + encodeURIComponent(file)).then(async response => {
      if (!response.ok) throw Error();
      soundBuffers.set(file,await audioContext.decodeAudioData(await response.arrayBuffer()));
    }).catch(() => {
      soundBuffers.delete(file);
      if (project?.sounds?.some(cue => cue.file === file)) error('Preview sound unavailable: ' + file);
    });
  }
}
function silenceEffects() {
  for (const source of sounding) source.stop();
  sounding.clear();
  triggered.clear();
}
function playEffects() {
  if (audioContext?.state !== 'running' || video.readyState < 3 || video.paused) return;
  for (const cue of project.sounds ?? []) {
    const buffer = soundBuffers.get(cue.file);
    if (!buffer || triggered.has(cue) || position + 35 < cue.at) continue;
    triggered.add(cue);
    const elapsed = (Math.max(0,position - cue.at) + cue.skip) / 1000;
    if (elapsed >= buffer.duration) continue;
    const source = audioContext.createBufferSource();
    const gain = audioContext.createGain();
    source.buffer = buffer;
    gain.gain.value = cue.gain;
    source.connect(gain).connect(audioContext.destination);
    sounding.add(source);
    source.onended = () => { sounding.delete(source); source.disconnect(); gain.disconnect(); };
    source.start(audioContext.currentTime + Math.max(0,cue.at-position)/1000,elapsed);
  }
}
video.addEventListener('waiting', () => { silenceEffects(); card.pause(); });
function stop() {
  silenceEffects();
  playing = false;
  video.pause();
  card.pause();
  byId('play').textContent = 'Play';
}
function play() {
  if (audioContext?.state === 'suspended') audioContext.resume().catch(() => error('Enable audio playback for Review Studio.'));
  playing = true;
  byId('play').textContent = 'Pause';
  video.play().catch((e) => {
    if (playing && e.name !== 'AbortError') {
      stop();
      error('Cannot play source. Check the local MP4 and browser codec support.');
    }
  });
}
function loadPreview() {
  const path = endpoint + 'media/' + (project.continuousPreview ? 'cut-' + selection.hook : 'source');
  if (video.getAttribute('src') === path) return;
  video.onloadedmetadata = () => {
    if (!project) return;
    const required = project.continuousPreview ? project.duration : Math.max(...project.clips.map(clip => clip.end));
    if (required > video.duration * 1000 + 100) error('Check the preview duration against the cut times.');
  };
  video.src = path;
}
function seek(ms, resume = false) {
  stop();
  position = Math.min(Math.max(0, ms), project.duration - 1);
  shot = project.clips.findLastIndex((c) => c.at <= position);
  const clip = project.clips[shot];
  video.currentTime = (project.continuousPreview ? position : clip.begin + position - clip.at) / 1000;
  paint();
  if (resume) play();
}
function paint() {
  const { events, words, duration, cards } = project;
  byId('seek').value = position;
  byId('clock').textContent = time(position) + ' / ' + time(duration);
  byId('timeline').style.setProperty('--at', position / duration);
  const active = events.filter((e) => position >= e.at && position < e.at + e.duration);
  const overlay = active.find((e) => e.kind === 'Card');
  const zoom = active.find((e) => e.kind === 'Zoom');
  video.style.transform = zoom ? 'scale(' + zoom.scale + ')' : '';
  if (zoom) video.style.transformOrigin = zoom.x * 100 + '% ' + zoom.y * 100 + '%';
  const hasClip = overlay && cards[overlay.index][selection.look];
  card.hidden = !hasClip;
  glass.hidden = !overlay || hasClip;
  if (hasClip) {
    const path = endpoint + 'media/' + selection.look + overlay.index;
    if (card.getAttribute('src') !== path) card.src = path;
    const offset = (position - overlay.at) / 1000;
    if (!card.seeking && card.readyState >= 1 && Math.abs(card.currentTime - offset) > (playing ? 0.32 : 0.035))
      card.currentTime = offset;
    if (playing && card.paused && !card.ended) card.play().catch(() => {});
  } else {
    card.pause();
    const nextCard = events.find(e => e.kind === 'Card' && e.at >= position && cards[e.index]?.[selection.look]);
    if (nextCard) {
      const src = endpoint + 'media/' + selection.look + nextCard.index;
      if (card.getAttribute('src') !== src) card.src = src;
    }
    if (overlay) {
      glass.className = selection.look;
      glass.textContent = overlay.label;
    }
  }
  const word = words.find((w) => w.startMs <= position && position < w.endMs);
  const caption = word ? (selection.corrections[word.id] ?? word.text) : '';
  if (byId('word').textContent !== caption) byId('word').textContent = caption;
}
function tick() {
  if (playing && !video.seeking && project) {
    const clip = project.clips[shot];
    if (project.continuousPreview) {
      if (video.ended) seek(0);
      else {
        position = Math.min(project.duration, video.currentTime * 1000);
        paint();
        playEffects();
      }
    } else if (video.currentTime * 1000 >= clip.end || video.ended) {
      const next = project.clips[shot + 1];
      if (next) seek(next.at, true);
      else seek(0);
    } else {
      position = Math.max(clip.at, clip.at + video.currentTime * 1000 - clip.begin);
      paint();
      playEffects();
    }
  }
  requestAnimationFrame(tick);
}
function step(direction) {
  const cuts = project.clips.map(clip => clip.at);
  const target = direction > 0 ? cuts.find(at => at > position + 50) : cuts.findLast(at => at < position - 700);
  seek(target ?? (direction > 0 ? cuts.at(-1) : 0), playing);
}

// Choices. "saved" is what the latest version holds; anything else is unsaved
// and survives moving around the dashboard or reloading the page.
const pick = ({ hook, cover, look, corrections }) => ({ hook, cover, look, corrections: { ...corrections } });
const identity = value => JSON.stringify([value.hook, value.cover, value.look, Object.entries(value.corrections).sort()]);
let saved;
const draftKey = () => 'kvs-draft:' + projectId;
function remember() {
  dirty = identity(selection) !== identity(saved);
  if (dirty) sessionStorage.setItem(draftKey(), JSON.stringify({ version: project.version, base: project.history.length, selection }));
  else sessionStorage.removeItem(draftKey());
  status();
}
function recall() {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey()));
    if (draft?.version === project.version && draft.base === project.history.length) return draft.selection;
  } catch { /* A damaged draft is dropped. */ }
  sessionStorage.removeItem(draftKey());
}
async function applySelection(next, listen = false) {
  const { version, history } = project;
  const result = await request(endpoint + 'draft', { ...next, version, base: history.length });
  project = result;
  selection = pick(next);
  loadPreview();
  renderChoose();
  seek(0, listen);
  remember();
}
const choose = (next, listen) => {
  stop();
  run(() => applySelection(next, listen).catch(e => { choices(); throw e; }));
};
function status() {
  const count = project.history.length;
  const ready = project.release;
  byId('status').textContent = !dirty ? (count ? 'Version ' + count + ' saved' : 'Suggested choices')
    : ready?.released ? 'Saving starts a new version. The released video stays.'
    : ready ? 'Saving means the final is made again.' : 'Not saved yet';
  byId('undo').hidden = !dirty;
  byId('save').hidden = !dirty && count > 0;
  byId('next-step').hidden = dirty || !count;
  const fixes = Object.keys(selection.corrections).length;
  byId('fixes').textContent = fixes ? ' (' + fixes + ' fixed)' : '';
  byId('choose-state').textContent = dirty ? 'Not saved' : count ? 'Saved' : 'Needs you';
  byId('approve-state').textContent = { choose: 'After you save', making: 'Being made', changes: 'Being changed', approve: 'Needs you', released: 'Released' }[project.stage];
}
function radio(name, value, action) {
  const input = element('input');
  input.type = 'radio';
  input.name = name;
  input.value = value;
  input.checked = selection[name] === value;
  input.onchange = action;
  return input;
}
function choices() {
  byId('hooks').replaceChildren(...project.hooks.map(hook => {
    const row = element('div', undefined, 'row');
    const label = element('label');
    const copy = element('span');
    copy.append(element('b', hook.id), document.createTextNode(hook.words));
    label.append(radio('hook', hook.id, () => choose({ ...selection, hook: hook.id })), copy);
    const listen = button('Play', () => selection.hook === hook.id ? seek(0, true) : choose({ ...selection, hook: hook.id }, true));
    listen.setAttribute('aria-label', 'Choose and play ' + hook.id);
    row.append(label, listen);
    return row;
  }));
  byId('covers').replaceChildren(...project.covers.map(cover => {
    const label = element('label', undefined, 'cover');
    const image = element('img');
    image.src = endpoint + 'media/cover-' + cover.id;
    image.alt = cover.title;
    const caption = element('span');
    caption.append(radio('cover', cover.id, () => { selection.cover = cover.id; remember(); }), element('b', cover.id));
    label.append(image, caption);
    return label;
  }));
  byId('looks').replaceChildren(...['light', 'dark'].map(look => {
    const label = element('label');
    label.append(radio('look', look, () => {
      selection.look = look;
      remember();
      const cue = project.events.find((event) => event.kind === 'Card');
      if (cue) seek(cue.at + Math.min(1200, cue.duration / 2));
    }), element('span', look === 'light' ? 'Light' : 'Dark'));
    return label;
  }));
  versions();
}
function versions() {
  // Repeated saves of the same choices are one version to the owner.
  const list = project.history.filter((item, i, all) => i === all.length - 1 || identity(item.selection) !== identity(all[i + 1].selection));
  byId('versions').hidden = list.length < 2;
  const rows = list.reverse().map(item => {
    const { hook, cover, look, corrections } = item.selection;
    const row = element('div', undefined, 'row');
    const fixes = Object.keys(corrections).length;
    const info = element('span');
    info.append(element('b', 'Version ' + item.revision), document.createTextNode([hook, cover, look, ...(fixes ? [fixes + ' fixed'] : []), when(item.savedAt)].join(', ')));
    row.append(info);
    if (identity(item.selection) === identity(selection)) row.append(element('small', 'Showing'));
    else row.append(button('Use this', () => choose(pick(item.selection))));
    return row;
  });
  byId('version-list').replaceChildren(...limited('versions:' + projectId, rows, 3, versions));
}
function transcript() {
  const root = byId('transcript');
  root.replaceChildren();
  let group, lineStart;
  for (const word of project.words) {
    if (!group || word.startMs - lineStart >= 4200) {
      lineStart = word.startMs;
      const row = element('div', undefined, 'line');
      group = element('div');
      row.append(button(time(word.startMs), () => seek(word.startMs, true), 'jump'), group);
      root.append(row);
    }
    const original = word.original ?? word.text.trim();
    const input = element('input');
    input.value = selection.corrections[word.id] ?? word.text.trim();
    input.maxLength = 160;
    input.setAttribute('aria-label', 'Word at ' + time(word.startMs) + ', ' + original);
    const resize = () => {
      input.style.setProperty('--characters', Math.max(1, input.value.length));
      const changed = Object.hasOwn(selection.corrections, word.id);
      input.classList.toggle('changed', changed);
      input.title = changed ? 'Was: ' + original : '';
    };
    input.oninput = () => {
      if (input.value.trim() === original) delete selection.corrections[word.id];
      else selection.corrections[word.id] = input.value;
      resize();
      remember();
      paint();
    };
    resize();
    group.append(input);
  }
}
function timeline() {
  const lane = (name, events, draw) => {
    const row = element('div', undefined, 'lane ' + name.toLowerCase());
    const track = element('div', undefined, 'track');
    track.append(...events.map(event => {
      const mark = button('', () => seek(event.at, true));
      const label = draw(event);
      mark.title = label;
      mark.setAttribute('aria-label', label);
      mark.style.left = event.at / project.duration * 100 + '%';
      if (event.duration) mark.style.width = event.duration / project.duration * 100 + '%';
      return mark;
    }));
    row.append(element('span', name), track);
    return row;
  };
  const kind = name => project.events.filter(event => event.kind === name);
  const lanes = [
    ['Cuts', kind('Cut').slice(1), event => 'Cut at ' + time(event.at)],
    ['Cards', kind('Card'), event => 'Card at ' + time(event.at) + ', ' + event.label],
    ['Zooms', kind('Zoom'), event => 'Zoom at ' + time(event.at) + ', ' + event.label],
  ].filter(([, events]) => events.length);
  byId('timeline').replaceChildren(...lanes.map(args => lane(...args)));
}
function renderChoose() {
  primeSounds();
  choices();
  transcript();
  timeline();
  byId('seek').max = project.duration;
}
function group(selector, key, name) {
  for (const item of document.querySelectorAll(selector)) {
    const active = item.dataset[key] === name;
    byId(item.dataset[key]).hidden = !active;
    item.setAttribute('aria-pressed', String(active));
  }
}
const tab = name => group('[data-tab]', 'tab', name);
const detail = name => group('[data-detail]', 'detail', name);

// The finished video.
let finalKey;
function listen(at) {
  final.currentTime = Math.max(0, at / 1000);
  final.play().catch(() => {});
}
function watchedShare() {
  let seconds = 0;
  for (let i = 0; i < final.played.length; i++) seconds += final.played.end(i) - final.played.start(i);
  return final.duration ? Math.min(1, seconds / final.duration) : 0;
}
function renderApprove() {
  const { release: ready, stage, change, assistant } = project;
  byId('waiting').hidden = Boolean(ready);
  byId('release-panel').hidden = !ready;
  if (!ready) {
    final.pause();
    const count = project.history.length;
    byId('waiting-title').textContent = count ? 'Your assistant is making the final video' : 'Choose first';
    byId('waiting-text').textContent = !count ? 'Save your hook, cover and wording in step 1. The finished video appears here afterwards.'
      : assistant?.revision >= count || assistant?.watching ? 'It has your choices. The video appears here by itself.'
      : 'The video appears here by itself. If your assistant is idle, tell it: I saved my choices.';
    return;
  }
  const { joins = [], captions = [], post = '', released, destination, token } = ready;
  byId('release-title').textContent = released ? 'Released' : stage === 'changes' ? 'Your change is with your assistant' : 'Watch it through, then approve';
  byId('release-note').textContent = released ? 'The approved files are in this folder. Nothing was posted.'
    : stage === 'changes' ? (assistant?.change >= change.number || assistant?.watching ? 'The new version replaces this one by itself.' : 'If your assistant is idle, tell it: I asked for a change.')
    : 'Your approval covers the captions, every cut, the cover, the post and this video.';
  byId('change-note').hidden = stage !== 'changes';
  byId('change-note').textContent = change?.note ?? '';
  byId('release-form').hidden = released || !byId('change-form').hidden;
  byId('ask').textContent = stage === 'changes' ? 'Add another change' : 'Ask for a change';
  byId('release').hidden = stage === 'changes';
  byId('delivered').hidden = !released;
  byId('release-target').textContent = destination;
  const key = endpoint + 'final/' + token;
  if (finalKey === key) return;
  finalKey = key;
  confirmed = false;
  byId('release-status').textContent = '';
  byId('change-form').reset();
  byId('change-form').hidden = true;
  byId('release-form').hidden = released;
  byId('release-form').elements.reviewer.value = project.reviewer ?? '';
  final.src = key + '/video';
  byId('final-cover').src = key + '/cover';
  byId('final-post').textContent = post;
  document.querySelector('[data-detail="final-post-box"]').hidden = !post;
  byId('final-captions').replaceChildren(...captions.map((line, i) => {
    const row = element('div', undefined, 'line');
    row.dataset.at = line.at;
    row.append(button(time(line.at), () => listen(line.at), 'jump'), element('span', line.text));
    const end = captions[i + 1]?.at ?? Infinity;
    for (const at of joins.filter(at => at >= (i ? line.at : 0) && at < end)) {
      const cut = button('Cut ' + time(at), () => listen(at - 1500), 'cut');
      cut.title = 'Play from just before this cut';
      row.append(cut);
    }
    return row;
  }));
  detail('final-captions');
}
final.ontimeupdate = () => {
  const lines = [...byId('final-captions').children];
  const now = lines.findLastIndex(line => Number(line.dataset.at) <= final.currentTime * 1000 + 50);
  lines.forEach((line, i) => line.classList.toggle('current', i === now));
  if (now >= 0 && !final.paused) {
    const box = byId('final-captions');
    const { offsetTop, offsetHeight } = lines[now];
    if (offsetTop < box.scrollTop || offsetTop + offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = offsetTop - 40;
  }
};
let confirmed = false;
byId('release-form').onsubmit = event => {
  event.preventDefault();
  if (!project?.release || project.stage === 'changes' || busy) return;
  // Friction only when it protects something: approving what was not watched.
  const share = watchedShare();
  if (share < 0.9 && !confirmed) {
    confirmed = true;
    byId('release-status').textContent = (share < 0.01 ? 'You have not played this video yet.' : 'You have watched ' + Math.floor(share * 100) + '% of this video.') + ' Press Approve and release again to approve it anyway.';
    return;
  }
  const reviewer = event.currentTarget.elements.reviewer.value;
  run(async () => {
    await request(endpoint + 'release', { reviewer, token: project.release.token });
    final.pause();
    byId('release-status').textContent = '';
    project = { ...project, ...await request(endpoint).then(({ release, stage, change }) => ({ release, stage, change })) };
    renderApprove();
  });
};
byId('ask').onclick = () => {
  final.pause();
  byId('release-form').hidden = true;
  byId('release-status').textContent = '';
  byId('change-form').hidden = false;
  byId('change-form').elements.note.focus();
};
byId('cancel-change').onclick = () => {
  byId('change-form').hidden = true;
  byId('release-form').hidden = false;
};
byId('stamp').onclick = () => {
  const { note } = byId('change-form').elements;
  note.value += (note.value && !/\s$/.test(note.value) ? '\n' : '') + time(final.currentTime * 1000) + ' ';
  note.focus();
};
byId('change-form').onsubmit = event => {
  event.preventDefault();
  const note = event.currentTarget.elements.note.value;
  run(async () => {
    const { stage, change, assistant } = await request(endpoint + 'changes', { token: project.release.token, note });
    Object.assign(project, { stage, change, assistant });
    byId('change-form').reset();
    byId('change-form').hidden = true;
    renderApprove();
  });
};
for (const item of document.querySelectorAll('[data-detail]')) item.onclick = () => detail(item.dataset.detail);
byId('copy-post').onclick = event => copyText(byId('final-post'), event.currentTarget);
byId('copy-folder').onclick = event => copyText(byId('release-target'), event.currentTarget);
byId('copy-prompt').onclick = event => copyText(byId('prompt'), event.currentTarget);

// One step on screen at a time.
let current;
function showStep(name) {
  current = name;
  if (name === 'choose') final.pause();
  else stop();
  byId('step-choose').hidden = name !== 'choose';
  byId('step-approve').hidden = name !== 'approve';
  for (const item of document.querySelectorAll('[data-step]')) {
    if (item.dataset.step === name) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  if (name === 'approve') renderApprove();
}
for (const item of document.querySelectorAll('[data-step]')) item.onclick = () => showStep(item.dataset.step);
byId('next-step').onclick = () => { showStep('approve'); byId('title').focus(); };
byId('undo').onclick = () => choose(pick(saved));
byId('save').onclick = () => run(async () => {
  if (Object.values(selection.corrections).some((s) => !s.trim())) {
    tab('text');
    throw Error('Enter text for each corrected word.');
  }
  project = await request(endpoint + 'save', { ...selection, version: project.version, base: project.history.length });
  saved = pick(project.selection);
  selection = pick(project.selection);
  remember();
  renderChoose();
  showStep('approve');
  scrollTo(0, 0);
});
byId('play').onclick = () => (playing ? stop() : play());
byId('previous').onclick = () => step(-1);
byId('following').onclick = () => step(1);
video.onclick = () => byId('play').click();
byId('seek').oninput = (e) => seek(Number(e.target.value));
for (const item of document.querySelectorAll('[data-tab]')) item.onclick = () => tab(item.dataset.tab);
document.addEventListener('keydown', event => {
  if (event.key !== ' ' || current !== 'choose' || byId('editor').hidden || event.target.closest('input,textarea,select,button,a,summary')) return;
  event.preventDefault();
  byId('play').click();
});

async function openProject(id) {
  projectId = id;
  endpoint = 'projects/' + encodeURIComponent(id) + '/';
  project = await request(endpoint);
  saved = selection = pick(project.selection);
  selection = pick(selection);
  finalKey = undefined;
  byId('title').textContent = project.title;
  byId('step-choose').style.setProperty('--ratio', project.profile === 'horizontal-1080' ? '16 / 9' : '9 / 16');
  byId('release-panel').style.setProperty('--ratio', project.profile === 'horizontal-1080' ? '16 / 9' : '9 / 16');
  for (const name of ['step-choose', 'release-panel']) byId(name).classList.toggle('wide', project.profile === 'horizontal-1080');
  document.querySelector('#editor .archive').textContent = project.archived ? 'Move out of archive' : 'Archive project';
  const draft = recall();
  loadPreview();
  renderChoose();
  seek(0);
  tab('choices');
  remember();
  if (draft) await applySelection(draft).catch(() => { sessionStorage.removeItem(draftKey()); });
  showStep(draft || project.stage === 'choose' ? 'choose' : 'approve');
}
function closeProject() {
  if (!project) return;
  stop();
  final.pause();
  final.removeAttribute('src');
  final.load();
  video.removeAttribute('src');
  video.load();
  project = projectId = current = undefined;
  dirty = false;
}
for (const item of document.querySelectorAll('.archive')) item.onclick = () => run(async () => {
  const id = projectId ?? currentBrief;
  await request('projects/' + encodeURIComponent(id) + '/archive', { archived: !(project ? project.archived : briefArchived) });
  location.hash = '';
});

// New edit and its brief.
let currentBrief, briefArchived = false;
function loadRecordings() {
  request('recordings').then(rows => {
    byId('recordings').hidden = !rows.length;
    byId('recording-list').replaceChildren(...rows.map((row, i) => {
      const item = button('', () => {
        byId('intake').elements.folder.value = row.path;
        for (const other of byId('recording-list').children) other.setAttribute('aria-pressed', String(other === item));
      }, 'recording');
      item.setAttribute('aria-pressed', 'false');
      item.hidden = i >= 6;
      item.append(element('span', row.name), element('small', (row.edited ? 'Edited before, ' : '') + new Date(row.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })));
      return item;
    }));
    byId('more-recordings').hidden = rows.length <= 6;
    byId('more-recordings').textContent = 'Show all ' + rows.length;
  }).catch(() => { byId('recordings').hidden = true; });
}
byId('more-recordings').onclick = event => {
  for (const item of byId('recording-list').children) item.hidden = false;
  event.currentTarget.hidden = true;
  byId('recording-list').children[6]?.focus();
};
byId('intake').elements.folder.oninput = () => {
  for (const item of byId('recording-list').children) item.setAttribute('aria-pressed', 'false');
};
async function startAssistant(provider) {
  await request('intake/start', { id: currentBrief, provider });
  byId('brief-status').textContent = (provider === 'claude' ? 'Claude' : 'Codex') + ' is working in the terminal window that opened.';
}
byId('intake').onsubmit = event => {
  event.preventDefault();
  const form = event.currentTarget;
  const provider = event.submitter?.value ?? 'claude';
  run(async () => {
    const result = await request('intake', Object.fromEntries(new FormData(form)));
    form.reset();
    history.replaceState(null, '', '#' + result.id);
    showBrief(result.id, result.title);
    if (provider !== 'chat') await startAssistant(provider);
  });
};
function showBrief(id, title = 'Edit brief') {
  view('brief');
  currentBrief = id;
  briefArchived = false;
  document.querySelector('#brief .archive').textContent = 'Archive';
  byId('brief-title').textContent = title;
  byId('brief-status').textContent = 'Paste this in your chat, or start an assistant.';
  byId('prompt').textContent = 'Run the selected KVS skill using out/' + id + '/intake.json';
}
for (const provider of ['claude', 'codex']) byId(provider).onclick = () => run(() => startAssistant(provider));

// Routes: # is projects, #new, #edit-<id> a brief, #job=<name> a project.
let shown;
function view(name) {
  shown = name;
  for (const id of ['library', 'new', 'brief', 'editor']) byId(id).hidden = id !== name;
  for (const [id, match] of [['nav-projects', 'library'], ['nav-new', 'new']]) {
    if (match === name) byId(id).setAttribute('aria-current', 'page');
    else byId(id).removeAttribute('aria-current');
  }
}
let first = true;
async function route() {
  const hash = location.hash.slice(1);
  error();
  closeProject();
  currentBrief = undefined;
  let heading = 'library-title';
  if (hash.startsWith('job=')) {
    const id = new URLSearchParams(hash).get('job');
    try {
      await openProject(id);
      if (location.hash.slice(1) !== hash) return;
      view('editor');
      heading = 'title';
    } catch (e) {
      closeProject();
      history.replaceState(null, '', location.pathname);
      view('library');
      await loadProjects().catch(() => {});
      return error(e.message === 'Unknown project' ? 'That project is not here. Check the job folder name.' : e.message);
    }
  } else if (/^edit-[a-f0-9]{24}$/.test(hash)) {
    showBrief(hash);
    heading = 'brief-title';
    await follow();
  } else if (hash === 'new') {
    view('new');
    loadRecordings();
    heading = 'new-title';
  } else {
    view('library');
    await loadProjects().catch(e => error(e.message));
  }
  title();
  if (!first) { scrollTo(0, 0); byId(heading).focus({ preventScroll: true }); }
  first = false;
}
function title() {
  const waiting = project && ['approve', 'choose'].includes(project.stage);
  document.title = (waiting ? 'Needs you: ' : '') + (project?.title ?? { new: 'New edit', brief: 'Edit brief' }[shown] ?? 'Projects') + ' · KVS';
}
document.querySelector('.skip').onclick = event => { event.preventDefault(); byId('main').focus(); };
window.addEventListener('hashchange', route);
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
};

// Keep the page current, so nobody has to refresh.
async function follow() {
  if (shown === 'library') return loadProjects();
  if (shown === 'brief') {
    const row = (await request('projects')).find(item => item.id === currentBrief);
    if (!row || row.error) return;
    if (row.pending) {
      byId('brief-title').textContent = row.title;
      briefArchived = row.archived;
      document.querySelector('#brief .archive').textContent = briefArchived ? 'Move out of archive' : 'Archive';
    }
    else location.replace('#job=' + row.id);
    return;
  }
  if (shown !== 'editor' || !project) return;
  const id = projectId;
  const next = await request(endpoint);
  if (id !== projectId || busy) return;
  if (next.version !== project.version || next.history.length !== project.history.length) {
    if (!dirty) { const step = current; await openProject(id); if (step === 'choose') showStep(step); title(); }
    return;
  }
  const mark = value => JSON.stringify([value.stage, value.change, value.assistant, value.release?.token, value.release?.released]);
  if (mark(next) === mark(project)) return;
  const { stage, change, assistant, release } = next;
  Object.assign(project, { stage, change, assistant, release });
  status();
  title();
  if (current === 'approve') renderApprove();
}
setInterval(() => { if (!document.hidden && !busy) follow().catch(() => {}); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy) follow().catch(() => {}); });
route();
tick();
}
