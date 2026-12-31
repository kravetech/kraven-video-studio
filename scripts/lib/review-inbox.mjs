// What passes between the owner's dashboard and the assistant, as small files in
// the job folder: change requests, the assistant's pickup record and archiving.
// None of these is an approval.
import fs from 'node:fs';
import path from 'node:path';
import { physicalPath } from './guard.mjs';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const changeName = number => 'c' + String(number).padStart(6, '0') + '.json';

function jobFile(dir, ...names) {
  const file = path.join(dir, ...names);
  if (physicalPath(file) !== file) throw new Error('Invalid job file');
  return file;
}
function replace(file, value) {
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value) + '\n');
  try { fs.renameSync(temp, file); } finally { fs.rmSync(temp, { force: true }); }
}

export function listChanges(dir) {
  const root = jobFile(dir, 'changes');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter(name => /^c\d{6}\.json$/.test(name)).sort().map(name => read(jobFile(dir, 'changes', name)));
}
export function requestChange(dir, { token, revision, note }) {
  const text = typeof note === 'string' ? note.trim() : '';
  if (!text || text.length > 4000) throw new Error('Write what to change, in at most 4,000 characters.');
  const root = jobFile(dir, 'changes');
  fs.mkdirSync(root, { recursive: true });
  const number = listChanges(dir).length + 1;
  const record = { number, token, revision, note: text, at: new Date().toISOString() };
  fs.writeFileSync(jobFile(dir, 'changes', changeName(number)), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  return record;
}

export const isArchived = dir => fs.existsSync(path.join(dir, 'archived.json'));
export function setArchived(dir, archived) {
  const file = jobFile(dir, 'archived.json');
  if (archived) replace(file, { at: new Date().toISOString() });
  else fs.rmSync(file, { force: true });
}

// The last things the assistant picked up, and when it was last watching.
export function readPickup(dir) {
  const file = path.join(dir, 'assistant.json');
  const none = { revision: 0, change: 0, released: null, watchedAt: 0 };
  try { return { ...none, ...read(file) }; } catch { return none; }
}
export const writePickup = (dir, value) => replace(jobFile(dir, 'assistant.json'), value);
export const isWatching = pickup => Date.now() - pickup.watchedAt < 15000;
