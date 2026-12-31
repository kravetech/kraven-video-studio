import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { physicalPath, PROTECTED_ROOTS } from './lib/guard.mjs';
import { openProject, regenerate, saveRevision } from './lib/review-studio.mjs';

import { resolveSounds } from '../src/edit/sounds.ts';
import { sfxGain } from '../src/audio/standard.ts';
import { soundNames } from './lib/sfx.mjs';
import { frameRate } from './lib/frame-rate.mjs';
import { approvalView, readyPackage } from './review-package.mjs';
import { isArchived, isWatching, listChanges, readPickup, requestChange, setArchived } from './lib/review-inbox.mjs';
import { releasePackage } from './release.mjs';

const assets = new Map([
  ['', ['index.html', 'text/html']],
  ['projects.html', ['index.html', 'text/html']],
  ['brand.css', ['brand.css', 'text/css']],
  ['studio.css', ['studio.css', 'text/css']],
  ['studio.js', ['studio.js', 'text/javascript']],
]);

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

const VIDEO = /\.(mp4|mov|m4v|mkv|webm|avi)$/i;
function studioConfig() {
  const file = process.env.STUDIO_CONFIG || fileURLToPath(new URL('../studio.local.json', import.meta.url));
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; }
}

// The newest recordings, so an edit can start without pasting a path. A slow or
// disconnected raw folder is skipped.
async function recentRecordings() {
  const { workspace = {} } = studioConfig();
  const roots = [workspace.raw, ...(workspace.rawExtra ?? [])].filter(Boolean);
  const scan = async raw => {
    const found = [];
    for (const entry of await fs.promises.readdir(raw, { withFileTypes: true })) {
      const folder = entry.isDirectory();
      if (/^(\.|uploaded$)/i.test(entry.name) || !(folder || (entry.isFile() && VIDEO.test(entry.name)))) continue;
      const file = path.join(raw, entry.name);
      found.push({ name: entry.name, path: file, folder, at: (await fs.promises.stat(file)).mtimeMs });
    }
    return found;
  };
  const late = () => new Promise(resolve => setTimeout(resolve, 2500, []).unref());
  const found = (await Promise.all(roots.map(raw => Promise.race([scan(raw).catch(() => []), late()])))).flat();
  return found.sort((a, b) => b.at - a.at).slice(0, 30).map(item => ({
    ...item,
    edited: Boolean(workspace.edited) && fs.existsSync(path.join(workspace.edited, item.name.replace(VIDEO, ''))),
  }));
}

// Who acts next. The dashboard is organised around this.
function progress(project) {
  const ready = readyPackage(project);
  const change = ready && !ready.released
    ? listChanges(project.dir).findLast(item => item.token === ready.record.token) ?? null : null;
  const stage = ready ? (ready.released ? 'released' : change ? 'changes' : 'approve')
    : project.history.length ? 'making' : 'choose';
  return { ready, change, stage };
}

function listProjects(root) {
  if (!fs.existsSync(root)) return [];
  const projects = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[\w][\w .-]*$/.test(entry.name)) continue;
    const directory = path.join(root, entry.name);
    if (!fs.existsSync(path.join(directory, 'review.json'))) {
      if (/^edit-[a-f0-9]{24}$/.test(entry.name) && fs.existsSync(path.join(directory,'intake.json'))) {
        try {
          const brief = JSON.parse(fs.readFileSync(path.join(directory,'intake.json'),'utf8'));
          projects.push({id:entry.name, title:path.basename(brief.rawFile ?? brief.rawFolder), pending:true,stage:'brief',archived:isArchived(path.join(root,entry.name)),updated:brief.createdAt});
        } catch { /* Ignore incomplete briefs. */ }
      }
      continue;
    }
    try {
      const project = openProject(directory);
      const { spec, history } = project;
      projects.push({
        id: entry.name,
        title: spec.title,
        cover: history.at(-1)?.selection.cover ?? spec.defaultCover ?? spec.covers[0].id,
        revision: history.length,
        stage: progress(project).stage,
        archived: isArchived(directory),
        updated: history.at(-1)?.savedAt ?? fs.statSync(path.join(directory,'review.json')).mtime.toISOString(),
        profile: spec.edit.profile ?? 'vertical-1080',
      });
    } catch {
      projects.push({
        id: entry.name,
        title: entry.name,
        archived: isArchived(directory),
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
  const { edit, clips, events, duration, words } = regenerate(project, selection);
  const cards = (spec.edit.broll ?? []).map((card, i) => ({
    dark: project.media.has('dark' + i),
    light: project.media.has('light' + i),
    primary: card.primary,
  }));
  const { ready, change, stage } = progress(project);
  const pickup = readPickup(project.dir);
  return {
    stage,
    change: change && { number: change.number, note: change.note, at: change.at },
    assistant: { watching: isWatching(pickup), revision: pickup.revision, change: pickup.change },
    archived: isArchived(project.dir),
    reviewer: studioConfig().reviewer ?? '',
    profile: spec.edit.profile ?? 'vertical-1080',
    release:ready ? {token:ready.record.token, name:ready.pkg.name, released:ready.released,
      destination:path.join(ready.record.uploadRoot,ready.pkg.name), ...approvalView(ready.pkg)} : null,
    title,
    version,
    history,
    selection,
    continuousPreview:project.media.has('cut-' + selection.hook),
    clips,
    sounds:resolveSounds(edit, frameRate(edit.fps ?? spec.sourceFps ?? 30)).map(cue => ({
      file:cue.file, at:cue.startMs, skip:cue.skipMs, gain:sfxGain(cue.sound,cue.volume),
    })),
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
    'Content-Type': /\.mp4$/i.test(file) ? 'video/mp4' : /\.wav$/i.test(file) ? 'audio/wav' : 'image/jpeg',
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
      "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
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
      if (read && route.startsWith('sfx/')) {
        const name = route.slice(4);
        if (!soundNames.includes(name)) return send(res,404,'Unknown effect');
        const file = fileURLToPath(new URL('../public/sfx/' + name + '.wav',import.meta.url));
        if (!fs.existsSync(file)) return send(res,404,'Run pnpm sfx in the studio shell.');
        return await streamMedia(req,res,file);
      }
      if (read && assets.has(route)) {
        const [name, type] = assets.get(route);
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
        return res.end(fs.readFileSync(new URL('./review/' + name, import.meta.url)));
      }
      if (path.relative(physicalPath(root), root)) return send(res, 403, 'Invalid review root');
      if (!read && ['intake','intake/start'].includes(route)) {
        if (req.method !== 'POST' || req.headers.origin !== 'http://'+host || req.headers['content-type'] !== 'application/json') return send(res,403,'Invalid request');
        let body='';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          body+=chunk;
          if(body.length>16384) return send(res,413,'Brief is too long.');
        }
        const input=JSON.parse(body);
        if (route==='intake/start') {
          if (!/^edit-[a-f0-9]{24}$/.test(input.id) || !['claude','codex'].includes(input.provider)) return send(res,400,'Invalid brief or assistant.');
          const brief=path.join(root,input.id,'intake.json');
          if (!fs.existsSync(brief) || physicalPath(brief)!==brief) return send(res,404,'Brief unavailable.');
          const launcher=fileURLToPath(new URL('./review/start-edit.ps1',import.meta.url));
          const command = 'Start-Process powershell.exe -ErrorAction Stop -ArgumentList @("-NoProfile","-ExecutionPolicy","Bypass","-File",([char]34+$env:KVS_EDIT_LAUNCHER+[char]34),$env:KVS_EDIT_PROVIDER,$env:KVS_EDIT_JOB)';
          const child=spawn('powershell.exe',['-NoProfile','-Command',command],{stdio:'ignore',windowsHide:true,
            env:{...process.env,KVS_EDIT_LAUNCHER:launcher,KVS_EDIT_PROVIDER:input.provider,KVS_EDIT_JOB:input.id,KVS_EDIT_BRIEF:brief}});
          await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Cannot open terminal')));});
          return send(res,200,{opened:true});
        }
        if (!['vertical-short-light-broll','vertical-short-black-broll','video-studio'].includes(input.skill) || typeof input.instructions!=='string' || input.instructions.length>8000) return send(res,400,'Choose a skill and use at most 8,000 characters.');
        const picked=String(input.folder ?? '').trim().replace(/^"(.*)"$/,'$1');
        const found=path.isAbsolute(picked) ? fs.statSync(picked,{throwIfNoEntry:false}) : undefined;
        const rawFile=found?.isFile() && VIDEO.test(picked) ? physicalPath(picked) : null;
        if (!found?.isDirectory() && !rawFile) return send(res,400,'Choose a recording, or paste the full path of an existing folder or video.');
        const folder=rawFile ? path.dirname(rawFile) : picked;
        let finalEditedFolder = null;
        if (input.finalEditedFolder !== undefined && typeof input.finalEditedFolder !== 'string')
          return send(res,400,'Paste an absolute final edited folder path.');
        const destination = input.finalEditedFolder?.trim().replace(/^"(.*)"$/, '$1');
        if (destination) {
          try {
            if (!path.isAbsolute(destination)) throw Error();
            finalEditedFolder = physicalPath(destination);
            const existing = fs.statSync(finalEditedFolder, {throwIfNoEntry:false});
            if (existing ? !existing.isDirectory() : !fs.statSync(path.dirname(finalEditedFolder)).isDirectory()) throw Error();
            for (const raw of [folder, ...PROTECTED_ROOTS]) {
              const relative = path.relative(physicalPath(raw), finalEditedFolder);
              if (!relative || !(relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)))
                return send(res,400,'Choose a final edited folder outside the raw footage.');
            }
          } catch {
            return send(res,400,'Paste an absolute final edited folder path with an existing parent folder.');
          }
        }
        const id='edit-'+randomBytes(12).toString('hex');
        const dir=path.join(root,id);
        fs.mkdirSync(root,{recursive:true});
        fs.mkdirSync(dir);
        try {fs.writeFileSync(path.join(dir,'intake.json'),JSON.stringify({skill:input.skill,rawFolder:physicalPath(folder),...(rawFile?{rawFile}:{}),finalEditedFolder,instructions:input.instructions.trim(),createdAt:new Date().toISOString()},null,2),{flag:'wx'});}
        catch(error){fs.rmdirSync(dir);throw error;}
        return send(res,201,{id,title:path.basename(rawFile ?? folder)});
      }
      if (read && route === 'recordings') return send(res, 200, await recentRecordings());
      if (read && route === 'projects') return send(res, 200, listProjects(root));
      const [prefix, encoded, action, key, ...extra] = route.split('/');
      if (prefix !== 'projects' || !encoded || (extra.length && !(read && action === 'final' && extra.length === 1))) return send(res, 404, 'Unknown resource');
      const id = decodeURIComponent(encoded);
      if (!/^[\w][\w .-]*$/.test(id)) return send(res, 404, 'Unknown project');
      const directory = path.join(root, id);
      const prepared = fs.existsSync(path.join(directory, 'review.json'));
      const brief = action === 'archive' && /^edit-[a-f0-9]{24}$/.test(id) && fs.existsSync(path.join(directory, 'intake.json'));
      if (!prepared && !brief) return send(res, 404, 'Unknown project');
      if (read) {
        const project = openProject(directory);
        if (!action) return send(res, 200, describe(project));
        if (action === 'final' && extra.length === 1) {
          const ready = readyPackage(project);
          if (!ready || key !== ready.record.token || !['video','cover'].includes(extra[0])) return send(res,404,'Final package unavailable');
          return await streamMedia(req,res,ready.pkg.upload[extra[0]]);
        }
        if (action === 'media') return await streamMedia(req, res, project.media.get(key));
        return send(res, 404, 'Unknown resource');
      }
      if (
        req.method !== 'POST' ||
        !['save', 'draft', 'release', 'changes', 'archive'].includes(action) ||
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
      if (action === 'release') {
        const ready = readyPackage(openProject(directory));
        if (!ready || request.token !== ready.record.token) return send(res,409,'Package changed. Reopen the project and review the current final.');
        if (ready.released) return send(res,200,{destination:path.join(ready.record.uploadRoot,ready.pkg.name)});
        const reviewer = typeof request.reviewer === 'string' && request.reviewer.trim();
        if (!reviewer || reviewer.length > 100 || reviewer.startsWith('--')) return send(res,400,'Enter the reviewer name.');
        if (listChanges(directory).some(change => change.token === ready.record.token))
          return send(res,409,'Changes requested. Prepare the revised final before releasing.');
        try {
          releasePackage([ready.record.folder,'--approved-by',reviewer,'--upload-dir',ready.record.uploadRoot],ready.record);
        } catch (error) { return send(res,409,error.message); }
        return send(res,200,{destination:path.join(ready.record.uploadRoot,ready.pkg.name)});
      }
      if (action === 'archive') {
        if (typeof request.archived !== 'boolean' || physicalPath(directory) !== directory) return send(res,400,'Invalid request');
        setArchived(directory, request.archived);
        return send(res,200,{archived:request.archived});
      }
      if (action === 'changes') {
        const project = openProject(directory);
        const ready = readyPackage(project);
        if (!ready || ready.released || request.token !== ready.record.token) return send(res,409,'The final video changed. Reopen the project and watch the current one.');
        try { requestChange(project.dir, {token:ready.record.token,revision:project.history.length,note:request.note}); }
        catch (error) { return send(res,400,error.message); }
        return send(res, 200, describe(project));
      }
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
