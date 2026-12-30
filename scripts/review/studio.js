'use strict';
const byId = (id) => document.getElementById(id);
const video = byId('source');
const card = byId('card');
const glass = byId('glass');
let project, endpoint, selection;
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
  item.onclick = click;
  return item;
}
function time(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
function error(message = '') {
  byId('alert').hidden = !message;
  byId('alert').textContent = message;
}
async function request(route, body) {
  const options = body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : {};
  const response = await fetch(route, options);
  const result = await response.json();
  if (!response.ok) throw Error(result);
  return result;
}
function run(task) {
  if (busy) return;
  busy = true;
  error();
  byId('save').disabled = true;
  document.querySelector('.inspector').inert = true;
  task()
    .catch((e) => error(e.message))
    .finally(() => {
      busy = false;
      byId('save').disabled = false;
      document.querySelector('.inspector').inert = false;
    });
}
function home() {
  if (dirty && !confirm('Discard unsaved changes?')) return;
  run(async () => {
    stop();
    const rows = await request('projects');
    const list = byId('projects');
    list.replaceChildren();
    for (const row of rows) {
      const item = button('', () => open(row.id), 'project');
      const info = element('div', undefined, 'info');
      info.append(element('b', row.title), element('small', row.error || row.profile));
      item.append(
        info,
        element('span', row.error ? 'Unavailable' : row.revision ? 'Revision ' + row.revision : 'New'),
      );
      if (row.updated) item.append(element('small', new Date(row.updated).toLocaleDateString()));
      item.disabled = Boolean(row.error);
      list.append(item);
    }
    if (!rows.length)
      list.append(
        element('p', 'Add review.json to a job under out/ and refresh. See docs/REVIEW-STUDIO.md.'),
      );
    byId('dashboard').hidden = false;
    byId('editor').hidden = true;
    dirty = false;
    project = null;
    video.removeAttribute('src');
    video.load();
  });
}
function open(id) {
  run(async () => {
    endpoint = 'projects/' + encodeURIComponent(id) + '/';
    project = await request(endpoint);
    selection = project.selection;
    byId('dashboard').hidden = true;
    byId('editor').hidden = false;
    byId('title').textContent = project.title;
    video.src = endpoint + 'media/source';
    video.onloadedmetadata = () => {
      if (!project) return;
      if (project.clips.some((c) => c.end > video.duration * 1000 + 100))
        error('Check the proxy duration against the cut times.');
      seek(0);
    };
    render();
    tab('choices');
  });
}
function stop() {
  playing = false;
  video.pause();
  card.pause();
  byId('play').textContent = 'Play';
}
function play() {
  playing = true;
  byId('play').textContent = 'Pause';
  video.play().catch((e) => {
    if (playing && e.name !== 'AbortError') {
      stop();
      error('Cannot play source. Check the local MP4 and browser codec support.');
    }
  });
}
function seek(ms, resume = false) {
  stop();
  position = Math.min(Math.max(0, ms), project.duration - 1);
  shot = project.clips.findLastIndex((c) => c.at <= position);
  const clip = project.clips[shot];
  video.currentTime = (clip.begin + position - clip.at) / 1000;
  paint();
  if (resume) play();
}
function paint() {
  const { events, words, duration, cards } = project;
  byId('seek').value = position;
  byId('clock').textContent = time(position) + ' / ' + time(duration);
  const current = events.findLastIndex((e) => e.at <= position);
  Array.from(byId('events').children).forEach((item, i) => item.classList.toggle('current', i === current));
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
    if (Math.abs(card.currentTime - offset) > 0.12) card.currentTime = offset;
    if (playing && card.paused && !card.ended) card.play().catch(() => {});
  } else {
    card.pause();
    if (overlay) {
      glass.className = selection.look;
      glass.textContent = overlay.label;
    }
  }
  const word = words.find((w) => w.startMs <= position && position < w.endMs);
  byId('word').textContent = word ? (selection.corrections[word.id] ?? word.text) : '';
}
function tick() {
  if (playing && !video.seeking && project) {
    const clip = project.clips[shot];
    if (video.currentTime * 1000 >= clip.end || video.ended) {
      const next = project.clips[shot + 1];
      if (next) seek(next.at, true);
      else seek(0);
    } else {
      position = Math.max(clip.at, clip.at + video.currentTime * 1000 - clip.begin);
      paint();
    }
  }
  requestAnimationFrame(tick);
}
function status() {
  const count = project.history.length;
  const message = count ? 'Revision ' + count : 'Suggested edit';
  byId('status').textContent =
    message +
    ' · ' +
    selection.hook +
    ' + ' +
    selection.cover +
    ' · ' +
    selection.look +
    (dirty ? ' · Unsaved' : count ? ' · Saved' : '');
  byId('status').classList.toggle('saved', !dirty && count > 0);
}
function change(key, value) {
  selection[key] = value;
  dirty = true;
  status();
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
function chooseHook(id, listen) {
  stop();
  run(async () => {
    try {
      const result = await request(endpoint + 'draft', {
        ...selection,
        hook: id,
        version: project.version,
        base: project.history.length,
      });
      project = result;
      if (id !== selection.hook) change('hook', id);
      render();
      seek(0, listen);
    } catch (e) {
      choices();
      throw e;
    }
  });
}
function choices() {
  byId('hooks').replaceChildren();
  for (const hook of project.hooks) {
    const row = element('div', undefined, 'row');
    const label = element('label');
    const copy = element('span');
    copy.append(element('b', hook.id), document.createTextNode(hook.words));
    label.append(
      radio('hook', hook.id, () => chooseHook(hook.id, false)),
      copy,
    );
    const listen = button('▶ ' + time(hook.start * 1000), () => chooseHook(hook.id, true), 'jump');
    listen.title = 'Select and play this opening';
    row.append(label, listen);
    byId('hooks').append(row);
  }
  byId('covers').replaceChildren();
  for (const cover of project.covers) {
    const label = element('label', undefined, 'cover');
    const image = element('img');
    image.src = endpoint + 'media/cover-' + cover.id;
    image.alt = cover.title;
    const caption = element('span');
    caption.append(
      radio('cover', cover.id, () => change('cover', cover.id)),
      cover.id,
      element('small', time(cover.at * 1000)),
    );
    label.append(image, caption);
    byId('covers').append(label);
  }
  byId('looks').replaceChildren();
  for (const look of ['light', 'dark']) {
    const label = element('label');
    label.append(
      radio('look', look, () => {
        change('look', look);
        const cue = project.events.find((event) => event.kind === 'Card');
        if (cue) seek(cue.at + Math.min(1200, cue.duration / 2));
      }),
      look === 'light' ? 'Light' : 'Dark',
    );
    byId('looks').append(label);
  }
  byId('guide').textContent =
    'Save to regenerate the edit, timed captions and cover. Playback uses source cuts and approximate effects. Verify the assembled preview before approval.';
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
      row.append(
        button(time(word.startMs), () => seek(word.startMs, true), 'jump'),
        group,
      );
      root.append(row);
    }
    const input = element('input');
    input.value = selection.corrections[word.id] ?? word.text.trim();
    input.maxLength = 160;
    input.setAttribute('aria-label', 'Word at ' + time(word.startMs) + ' ' + word.text);
    const resize = () => {
      input.style.setProperty('--characters', Math.max(1, input.value.length));
      input.classList.toggle('changed', Object.hasOwn(selection.corrections, word.id));
    };
    input.oninput = () => {
      selection.corrections[word.id] = input.value;
      resize();
      dirty = true;
      status();
      paint();
    };
    resize();
    group.append(input);
  }
}
function compare() {
  const root = byId('compare');
  root.replaceChildren();
  if (!project.history.length) {
    root.append(element('p', 'Save a revision to compare it with your working edit.'));
    return;
  }
  const versions = [...project.history, { selection, revision: 0 }];
  const pair = element('div', undefined, 'pair');
  const changes = element('div');
  const selectors = [];
  const views = [];
  function update() {
    const [left, right] = selectors.map((s, i) => {
      const value = versions[s.selectedIndex].selection;
      const image = element('img');
      image.src = endpoint + 'media/cover-' + value.cover;
      image.alt = value.cover;
      const hook = project.hooks.find((h) => h.id === value.hook);
      views[i].replaceChildren(
        image,
        element('b', value.hook + ' + ' + value.cover + ' · ' + value.look),
        element('p', hook.words),
      );
      return value;
    });
    changes.replaceChildren();
    for (const key of ['hook', 'cover', 'look']) {
      if (left[key] !== right[key])
        changes.append(element('p', key + ' · ' + left[key] + ' → ' + right[key]));
    }
    const ids = new Set([...Object.keys(left.corrections), ...Object.keys(right.corrections)]);
    for (const id of ids) {
      if (left.corrections[id] !== right.corrections[id]) {
        changes.append(
          element(
            'p',
            'Word ' +
              (Number(id) + 1) +
              ' · ' +
              (left.corrections[id] ?? 'original') +
              ' → ' +
              (right.corrections[id] ?? 'original'),
          ),
        );
      }
    }
    if (!changes.childElementCount) changes.append(element('p', 'Identical choices and corrections.'));
  }
  for (const index of [Math.max(0, versions.length - (dirty ? 2 : 3)), versions.length - 1]) {
    const panel = element('div');
    const select = element('select');
    select.setAttribute('aria-label', selectors.length ? 'Compare to' : 'Compare from');
    for (const version of versions)
      select.add(new Option(version.revision ? 'Revision ' + version.revision : 'Working edit'));
    select.selectedIndex = index;
    select.onchange = update;
    const view = element('div');
    selectors.push(select);
    views.push(view);
    panel.append(select, view);
    pair.append(panel);
  }
  root.append(pair, changes);
  update();
}
function tab(name) {
  for (const button of document.querySelectorAll('[data-tab]')) {
    const active = button.dataset.tab === name;
    byId(button.dataset.tab).hidden = !active;
    button.setAttribute('aria-pressed', String(active));
  }
  if (name === 'history') compare();
}
function render() {
  status();
  choices();
  transcript();
  compare();
  byId('seek').max = project.duration;
  byId('events').replaceChildren(
    ...project.events.map((event) => {
      const item = button(event.kind + ' ' + time(event.at), () => seek(event.at, true));
      item.title = event.label;
      return item;
    }),
  );
}
byId('save').onclick = () =>
  run(async () => {
    if (Object.values(selection.corrections).some((s) => !s.trim()))
      throw Error('Enter text for each corrected word.');
    const saved = await request(endpoint + 'save', {
      ...selection,
      version: project.version,
      base: project.history.length,
    });
    project = saved;
    selection = saved.selection;
    dirty = false;
    render();
  });
byId('play').onclick = () => (playing ? stop() : play());
video.onclick = () => byId('play').click();
byId('seek').oninput = (e) => seek(Number(e.target.value));
for (const item of document.querySelectorAll('[data-tab]')) item.onclick = () => tab(item.dataset.tab);
byId('home').onclick = byId('back').onclick = byId('refresh').onclick = home;
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
};
home();
tick();
