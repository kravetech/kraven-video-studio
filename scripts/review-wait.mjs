// Waits for the owner's next action in Review Studio, prints it as one JSON line
// and exits, so nobody has to type "saved" or "released" in chat. It only reads
// what the owner did; it never saves, approves or releases.
//
// Usage: pnpm review:wait <job directory> [--timeout-min 480]
//   {"event":"revision", "revision":2, "folder":"..."}   new choices were saved
//   {"event":"changes", "number":1, "note":"..."}         the owner asked for a change
//   {"event":"released", "destination":"..."}             approved and released
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openProject } from './lib/review-studio.mjs';
import { readyPackage } from './review-package.mjs';
import { listChanges, readPickup, writePickup } from './lib/review-inbox.mjs';

// Each action is reported once, including one made before the wait started.
export function nextEvent(directory) {
  const project = openProject(path.resolve(directory));
  const seen = readPickup(project.dir);
  const revision = project.history.length;
  const change = listChanges(project.dir).find(item => item.number > seen.change);
  const ready = readyPackage(project);
  let event = null;
  if (ready?.released && ready.record.token !== seen.released) {
    seen.released = ready.record.token;
    event = { event: 'released', destination: path.join(ready.record.uploadRoot, ready.pkg.name) };
  } else if (revision > seen.revision) {
    seen.revision = revision;
    event = { event: 'revision', revision, folder: path.join(project.historyRoot, 'r' + String(revision).padStart(6, '0')) };
  } else if (change && change.number > seen.change) {
    seen.change = change.number;
    event = { event: 'changes', number: change.number, revision: change.revision, note: change.note };
  }
  writePickup(project.dir, { ...seen, watchedAt: event ? 0 : Date.now() });
  return event;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [job, flag, value, ...rest] = process.argv.slice(2);
  const minutes = flag === undefined ? 480 : Number(value);
  if (!job || rest.length || (flag !== undefined && flag !== '--timeout-min') || !(minutes > 0 && minutes <= 1440)) {
    console.error('Usage: pnpm review:wait <job directory> [--timeout-min 1-1440]');
    process.exit(2);
  }
  const deadline = Date.now() + minutes * 60000;
  let failures = 0, event = nextEvent(job); // A wrong job folder fails at once.
  for (;;) {
    if (event) { console.log(JSON.stringify(event)); break; }
    if (Date.now() > deadline) { console.log(JSON.stringify({ event: 'timeout' })); process.exitCode = 3; break; }
    await new Promise(resolve => setTimeout(resolve, 3000));
    // Files may be mid-write for a moment while a package is being prepared.
    try { event = nextEvent(job); failures = 0; }
    catch (error) { if (++failures >= 10) throw error; }
  }
}
