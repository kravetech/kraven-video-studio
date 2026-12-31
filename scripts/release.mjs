// Promotes a validated, human-approved package to For Upload without
// re-rendering: the exact files that passed validation are copied and their
// hashes verified. Refuses when validation failed or any file changed since,
// and never replaces a different upload silently: --replace moves the old
// files aside (never deletes them). Writes manifest.json to both folders.
//
// Run only after the owner has reviewed the package and approved it. A package
// rendered with --for-approval is released only by Review Studio.
//
// Usage: pnpm release "<Edited/Video name>" --approved-by "<reviewer>" [--replace] [--upload-dir <For Upload folder>]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from 'node:crypto';
import path from "node:path";
import {fileURLToPath} from "node:url";
import { promoteRelease } from './lib/promote.mjs';
import { fingerprint, packageFiles, sha256File } from "./lib/package.mjs";
import { assertInputsCurrent } from './lib/render-record.mjs';
import { CUT_QC_VERSION } from './lib/cut-qc.mjs';
import { EDITORIAL_VERSION } from './lib/editorial-review.mjs';

export function releasePackage(args, review) {
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const dir = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  const approvedBy = opt("--approved-by");
  const fail = (msg) => {
    throw Error('Release refused: ' + msg);
  };
  if (!dir) fail('usage: pnpm release "<Edited/Video name>" --approved-by "<reviewer>" [--replace] [--upload-dir <folder>]');
  if (!approvedBy) fail("--approved-by is required, and only after the owner has approved the package.");

  const pkg = packageFiles(dir);
  // Upload folder: For Upload/<Video name>, beside the Edited folder.
  const uploadRoot = opt("--upload-dir") ?? path.join(path.dirname(path.dirname(path.resolve(dir))), "For Upload");
  const dest = path.join(uploadRoot, pkg.name);

  // 1. Validation passed, and nothing changed since.
  if (!existsSync(pkg.validation)) fail(`no validation.json; run pnpm validate first.`);
  const validationBytes = readFileSync(pkg.validation);
  const reviewedHash = review?.validationHash;
  if (reviewedHash && createHash('sha256').update(validationBytes).digest('hex') !== reviewedHash) fail('Validation changed since dashboard review.');
  const validation = JSON.parse(validationBytes);
  if (validation.result !== "pass") fail(`validation failed (${validation.checks.filter((c) => !c.ok).map((c) => c.name).join("; ")}).`);
  // Rendered for one final approval: only the owner's Approve and release in
  // Review Studio, bound to this exact validation, may deliver it.
  const awaiting=validation.awaitingApproval;
  const dashboardReview=review?.token;
  if(awaiting&&(!reviewedHash||!dashboardReview))fail('this package awaits the owner\'s final approval. Open it in Review Studio and use Approve and release.');
  const cutsCovered=validation.cutQc?.status==='pass'||(awaiting&&JSON.stringify(awaiting.cutEdges)===JSON.stringify(validation.cutQc?.unresolved));
  if(pkg.records.cuts&&(validation.cutQc?.algorithmVersion!==CUT_QC_VERSION||!cutsCovered||!validation.inputs?.cutList||!validation.inputs?.cutSource))fail('Current cut QC is required. Validate this cut package again.');
  if(pkg.records.cuts&&(validation.takeReview?.algorithmVersion!==EDITORIAL_VERSION||validation.takeReview?.status!=='pass'||!validation.inputs?.['take:review']||!validation.inputs?.['take:decisions']))fail('Current take review is required. Validate this cut package again.');
  if((validation.pacingReview||validation.inputs?.['pacing:review'])&&(validation.pacingReview?.algorithmVersion!==EDITORIAL_VERSION||validation.pacingReview?.status!=='pass'||!validation.inputs?.['pacing:review']||!validation.inputs?.['pacing:decisions']))fail('Current final pacing review is required. Validate this package again.');
  try { assertInputsCurrent(validation.inputs); }
  catch (error) { fail(error.message); }
  const now = fingerprint({ ...pkg.upload, ...pkg.records });
  const changed = Object.keys({ ...now, ...validation.files }).filter((f) => now[f]?.sha256 !== validation.files[f]?.sha256);
  if (changed.length) fail(`changed since validation: ${changed.join(", ")}. Validate again.`);

  // 2. The release manifest.
  const uploadNames = Object.values(pkg.upload).map((f) => path.basename(f));
  const manifest = {
    video: pkg.name,
    releasedAt: new Date().toISOString(),
    approvedBy,
    ...(reviewedHash ? {dashboardReview} : {}),
    // One playback and one click cover these; flagged edges were not signed off one by one.
    ...(awaiting ? { approval: { method: 'review-studio-final', covers: ['captions', 'cuts', 'cover', ...(pkg.upload.post ? ['post'] : []), 'package'], transcript: awaiting.transcript, flaggedCutEdges: awaiting.cutEdges.length } } : {}),
    validatedAt: validation.checkedAt,
    inputHashes: Object.fromEntries(Object.entries(validation.inputs).map(([role, value]) => [role, { sha256: value.sha256, bytes: value.bytes }])),
    upload: Object.fromEntries(uploadNames.map((n) => [n, now[n]])),
    records: Object.fromEntries(Object.keys(now).filter((n) => !uploadNames.includes(n)).map((n) => [n, now[n]])),
  };

  // 3. Stage and verify a complete package before promoting the directory.
  try {
    const result = promoteRelease({
      dest, files: Object.values(pkg.upload), manifest,
      replace: args.includes('--replace'),
      sources: Object.values(validation.inputs).map(input => input.path),
      verify: () => {
        assertInputsCurrent(validation.inputs);
        const current = fingerprint({ ...pkg.upload, ...pkg.records });
        if (JSON.stringify(current) !== JSON.stringify(now)) throw new Error('Package changed during release. Validate again.');
      },
    });
    writeFileSync(pkg.manifest, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`Released ${pkg.name}: ${uploadNames.length} files -> ${result.dest}, hashes verified.`);
    if (result.previous) console.log(`Previous package preserved: ${result.previous}`);
  } catch (error) { fail(error.message); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { releasePackage(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
