import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { physicalPath } from './lib/guard.mjs';
import { openProject, regenerate, saveRevision } from './lib/review-studio.mjs';

const assets = new Map([
  ['', ['index.html', 'text/html']],
  ['studio.css', ['studio.css', 'text/css']],
  ['studio.js', ['studio.js', 'text/javascript']],
]);

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

function listProjects(root) {
  if (!fs.existsSync(root)) return [];
  const projects = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[\w][\w .-]*$/.test(entry.name)) continue;
    const directory = path.join(root, entry.name);
    if (!fs.existsSync(path.join(directory, 'review.json'))) continue;
    try {
      const { spec, history } = openProject(directory);
      projects.push({
        id: entry.name,
        title: spec.title,
        revision: history.length,
        updated: history.at(-1)?.savedAt,
        profile: spec.edit.profile ?? 'vertical-1080',
      });
    } catch {
      projects.push({
        id: entry.name,
        title: entry.name,
        error: 'Check review.json, media and revision inputs.',
      });
    }
  }
  return projects.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
}

function describe(project, draft) {
  const { spec, version, history, initial } = project;
  const { title, hooks, covers } = spec;
  const selection = draft ?? history.at(-1)?.selection ?? initial;
  const { clips, events, duration, words } = regenerate(project, selection);
  const cards = (spec.edit.broll ?? []).map((card, i) => ({
    dark: project.media.has('dark' + i),
    light: project.media.has('light' + i),
    primary: card.primary,
  }));
  return {
    title,
    version,
    history,
    selection,
    clips,
    events,
    duration,
    words,
    cards,
    hooks: hooks.map(({ id, words, in: start, out: end }) => ({ id, words, start, end })),
    covers: covers.map(({ id, title, at }) => ({ id, title, at })),
  };
}

async function streamMedia(req, res, file) {
  if (!file || physicalPath(file) !== file) return send(res, 404, 'Missing media');
  const size = fs.statSync(file).size;
  let start = 0,
    end = size - 1;
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || !(match[1] || match[2])) return send(res, 416, 'Invalid range');
    if (match[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else start = Math.max(0, size - Number(match[2]));
    if (start > end) {
      res.setHeader('Content-Range', 'bytes */' + size);
      return send(res, 416, 'Invalid range');
    }
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  }
  res.writeHead(range ? 206 : 200, {
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    'Content-Type': /\.mp4$/i.test(file) ? 'video/mp4' : 'image/jpeg',
  });
  if (req.method === 'HEAD') return res.end();
  await pipeline(fs.createReadStream(file, { start, end }), res);
}

export async function startReview(root, port = 0) {
  const base = '/' + randomBytes(24).toString('hex') + '/';
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    );
    try {
      const host = '127.0.0.1:' + server.address().port;
      if (
        req.headers.host !== host ||
        !req.url.startsWith(base) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)
      )
        return send(res, 403, 'Private session');
      const route = req.url.slice(base.length);
      const read = req.method === 'GET' || req.method === 'HEAD';
      if (read && assets.has(route)) {
        const [name, type] = assets.get(route);
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
        return res.end(fs.readFileSync(new URL('./review/' + name, import.meta.url)));
      }
      if (path.relative(physicalPath(root), root)) return send(res, 403, 'Invalid review root');
      if (read && route === 'projects') return send(res, 200, listProjects(root));
      const [prefix, encoded, action, key, ...extra] = route.split('/');
      if (prefix !== 'projects' || !encoded || extra.length) return send(res, 404, 'Unknown resource');
      const id = decodeURIComponent(encoded);
      if (!/^[\w][\w .-]*$/.test(id)) return send(res, 404, 'Unknown project');
      const directory = path.join(root, id);
      if (!fs.existsSync(path.join(directory, 'review.json'))) return send(res, 404, 'Unknown project');
      if (read) {
        const project = openProject(directory);
        if (!action) return send(res, 200, describe(project));
        if (action === 'media') return await streamMedia(req, res, project.media.get(key));
        return send(res, 404, 'Unknown resource');
      }
      if (
        req.method !== 'POST' ||
        !['save', 'draft'].includes(action) ||
        key ||
        req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json'
      ) {
        return send(res, 403, 'Invalid request');
      }
      let data = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        data += chunk;
        if (data.length > 512000) return send(res, 413, 'Too many corrections');
      }
      const request = JSON.parse(data);
      if (action === 'draft') {
        const project = openProject(directory);
        if (request.version !== project.version || request.base !== project.history.length)
          throw new Error('Revision conflict');
        return send(res, 200, describe(project, request));
      }
      saveRevision(openProject(directory), request);
      send(res, 200, describe(openProject(directory)));
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error.message === 'Revision conflict')
        return send(res, 409, 'A newer revision exists. Reload before saving.');
      send(res, 400, 'Review unavailable. Check the job inputs and selections.');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return { server, url: 'http://127.0.0.1:' + server.address().port + base };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (
    args.length &&
    (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1]) || Number(args[1]) > 65535)
  ) {
    console.error('Usage: pnpm review [--port 0-65535]');
    process.exitCode = 2;
  } else {
    const root = fileURLToPath(new URL('../out', import.meta.url));
    const { url } = await startReview(root, Number(args[1] ?? 0));
    console.log('Interactive Review Studio · open locally\n' + url + '\nPress Ctrl+C to stop.');
  }
}
