import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { physicalPath } from './lib/guard.mjs';
import { openProject } from './lib/review-studio.mjs';
import { packageFiles, sha256File } from './lib/package.mjs';
import { readPickup, writePickup } from './lib/review-inbox.mjs';

const recordName = 'release-review.json';
export function preparePackage(job, directory, uploadRoot) {
  const project = openProject(path.resolve(job));
  const revision = project.history.length;
  if (!revision) throw Error('Save a revision in Review Studio first.');
  const folder = physicalPath(directory);
  const pkg = packageFiles(folder);
  if (JSON.parse(fs.readFileSync(pkg.validation)).result !== 'pass') throw Error('Validate the final package first.');
  const record = { token:randomUUID(), version:project.version, revision, folder,
    uploadRoot:physicalPath(uploadRoot ?? path.join(folder, '../..', 'For Upload')),
    validationHash:sha256File(pkg.validation) };
  const target = path.join(project.dir, recordName);
  const temp = target + '.' + record.token;
  fs.writeFileSync(temp, JSON.stringify(record), {flag:'wx'});
  try { fs.renameSync(temp, target); } finally { fs.rmSync(temp,{force:true}); }
  // This package was made from the current revision, so review:wait need not report it.
  writePickup(project.dir, { ...readPickup(project.dir), revision });
}
export function readyPackage(project) {
  const file = path.join(project.dir, recordName);
  if (!fs.existsSync(file) || physicalPath(file) !== file) return null;
  const record = JSON.parse(fs.readFileSync(file));
  if (record.version !== project.version || record.revision !== project.history.length) return null;
  if (!fs.existsSync(record.folder)) return null;
  const pkg = packageFiles(record.folder);
  if (!fs.existsSync(pkg.validation) || sha256File(pkg.validation) !== record.validationHash) return null;
  const manifest = fs.existsSync(pkg.manifest) ? JSON.parse(fs.readFileSync(pkg.manifest)) : null;
  const released = manifest?.dashboardReview === record.token;
  return {record,pkg,released};
}
// What one approval covers, shown beside the final video: the caption lines, the
// joins between clips and the post copy, read from the package itself.
export function approvalView(pkg) {
  const read = file => file && fs.existsSync(file) ? fs.readFileSync(file,'utf8') : '';
  const captions = read(pkg.upload.srt).split(/\r?\n\r?\n/).flatMap(block => {
    const match = block.match(/(\d+):(\d\d):(\d\d)[,.](\d{3}) --> [^\n]*\n([\s\S]+)/);
    return match ? [{at:((+match[1]*60 + +match[2])*60 + +match[3])*1000 + +match[4], text:match[5].replace(/\s+/g,' ').trim()}] : [];
  });
  const clips = pkg.records.cuts && fs.existsSync(pkg.records.cuts) ? JSON.parse(read(pkg.records.cuts)).clips : [];
  let at = 0;
  const joins = clips.slice(0,-1).map(clip => Math.round((at += clip.out - clip.in)*1000));
  return {captions, joins, post:read(pkg.upload.post).trim()};
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [job, folder, ...rest] = process.argv.slice(2);
  if (!job || !folder || (rest.length && (rest.length !== 2 || rest[0] !== '--upload-dir'))) {
    throw Error('Usage: pnpm review:package <job directory> <validated package> [--upload-dir <folder>]');
  }
  preparePackage(job, folder, rest[1]);
  console.log('Final package ready. Open this project in Review Studio for owner review and release.');
}
