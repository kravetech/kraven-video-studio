import './isolate.mjs';
// Synthetic fixtures with known ground truth. Each one is built so that the
// correct answer is known before the assessment runs: rumble is placed in a
// band speech cannot reach, so the only honest verdict is the one asserted.
// Synthetic only; nothing here is anyone's recording.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { assessNoise } from '../scripts/lib/noise.mjs';

const ffmpeg = (args) => {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
};

// Speech-like: band-limited noise gated on for 1 s in every 2 s, so every
// other second is a genuine wordless run. Nothing in 300-3000 Hz reaches
// 20-60 Hz through two cascaded 2-pole corners.
const SPEECH = "[0]highpass=f=300:poles=2,highpass=f=300:poles=2,lowpass=f=3000:poles=2,lowpass=f=3000:poles=2,volume='if(lt(mod(t,2),1),1.0,0.0)':eval=frame[sp]";
const inputs = (seconds) => [
  '-f', 'lavfi', '-i', `anoisesrc=d=${seconds}:c=pink:a=0.5:r=48000`,
  '-f', 'lavfi', '-i', `sine=frequency=40:duration=${seconds}:sample_rate=48000`,
  '-f', 'lavfi', '-i', `anoisesrc=d=${seconds}:c=white:a=0.004:r=48000`,
];

export function checkNoiseAssessment(output) {
  const rows = [];

  // Fixture 1: steady 40 Hz rumble under the speech. The rumble sits in a band
  // the speech does not occupy, so the room is at or above the voice there and
  // nowhere else: an 80 Hz high-pass, and no denoiser.
  const rumbling = path.join(output, 'noise-rumble.wav');
  ffmpeg([...inputs(24), '-filter_complex', `${SPEECH};[1]volume=0.02[rb];[sp][rb]amix=inputs=2:duration=first:normalize=0[a]`, '-map', '[a]', '-ar', '48000', '-c:a', 'pcm_s16le', rumbling]);
  const rumble = assessNoise(rumbling);
  const band = (result, id) => result.comparison.find((entry) => entry.id === id);
  assert.equal(rumble.status, 'proposed', JSON.stringify(rumble.findings));
  assert.ok(rumble.classification.quiet.runs >= 8, `expected the gated gaps to be found, got ${rumble.classification.quiet.runs}`);
  assert.ok(['room-louder', 'narrow'].includes(band(rumble, '20-60').status), `20-60 Hz should be broken, got ${band(rumble, '20-60').status}`);
  // Nothing but rumble is in these gaps, so the mid bands are either clear of
  // the voice or hold no energy at all. Either way they are not the problem.
  for (const id of ['250-500', '500-1k', '1k-2k']) assert.ok(['clear', 'negligible'].includes(band(rumble, id).status), `${id} should not be broken, got ${band(rumble, id).status}`);
  assert.equal(rumble.proposal.highpass.corner, 80);
  assert.equal(rumble.proposal.denoise, null, 'a clean rumble needs no denoiser');
  assert.equal(rumble.verification.speechPreserved, true, `speech moved: ${rumble.verification.offenders?.join(', ')}`);
  // The high-pass must actually remove the rumble it was proposed for.
  assert.ok(rumble.verification.roomLevelDb[0].improvementDb > 6, `expected real improvement, got ${rumble.verification.roomLevelDb[0].improvementDb} dB`);
  rows.push({ fixture: 'steady rumble', status: rumble.status, chain: rumble.proposal.chain, improvementDb: rumble.verification.roomLevelDb[0].improvementDb });

  // Fixture 2: the same hiss throughout, but the rumble is 24 dB louder in the
  // second half. Broadband level barely separates the two halves; 20-60 Hz
  // separates them clearly, so the split has to be found per band.
  const stepping = path.join(output, 'noise-two-regimes.wav');
  ffmpeg([...inputs(24), '-filter_complex', `${SPEECH};[1]volume='if(lt(t,12),0.0005,0.008)':eval=frame[rb];[sp][rb][2]amix=inputs=3:duration=first:normalize=0[a]`, '-map', '[a]', '-ar', '48000', '-c:a', 'pcm_s16le', stepping]);
  const stepped = assessNoise(stepping);
  assert.equal(stepped.regimes.length, 2, `expected two room-tone regimes, got ${stepped.regimes.length}: ${JSON.stringify(stepped.findings)}`);
  assert.equal(stepped.separatedBy.id, '20-60', `the regimes should be separated by 20-60 Hz, not ${stepped.separatedBy.id}`);
  assert.ok(stepped.separatedBy.gapDb > 10, `expected a wide band gap, got ${stepped.separatedBy.gapDb}`);
  // Every quiet run of one regime must come from the same half of the file.
  const halves = stepped.regimes.map((regime) => regime.runs.every((run) => run.startSec < 12) || regime.runs.every((run) => run.startSec >= 12));
  assert.deepEqual(halves, [true, true], 'each regime should hold runs from one half only');
  rows.push({ fixture: 'two regimes', regimes: stepped.regimes.length, separatedBy: stepped.separatedBy.id, gapDb: stepped.separatedBy.gapDb });

  // Fixture 3: speech with no rumble at all. The honest answer is to propose
  // nothing; a tool that always finds something to filter is worse than none.
  const clean = path.join(output, 'noise-clean.wav');
  ffmpeg([...inputs(24), '-filter_complex', `${SPEECH};[sp][2]amix=inputs=2:duration=first:normalize=0[a]`, '-map', '[a]', '-ar', '48000', '-c:a', 'pcm_s16le', clean]);
  const quiet = assessNoise(clean);
  assert.equal(quiet.status, 'clean', JSON.stringify(quiet.findings));
  assert.equal(quiet.proposal, null, 'a clean recording must not be given a chain');
  rows.push({ fixture: 'clean', status: quiet.status, proposal: null });

  // A shot of continuous speech has no room tone, and must never be reported
  // as if it had: that is how a camera position gets wrongly blamed.
  const shots = assessNoise(rumbling, { segments: [{ label: 'gap inside', in: 0.9, out: 2.1 }, { label: 'all speech', in: 0.1, out: 0.9 }] });
  assert.ok(shots.shots[0].roomTone, 'a shot containing a gap should report room tone');
  assert.equal(shots.shots[1].roomTone, null, 'a shot of continuous speech must not report room tone');
  assert.ok(shots.shots[1].quietest && shots.shots[1].quietest.isRoomTone === false, 'its quietest window must be marked as not room tone');
  rows.push({ fixture: 'shot mapping', withRoomTone: 1, withoutRoomTone: 1 });

  writeFileSync(path.join(output, 'noise-assessment.json'), JSON.stringify({ scope: 'Synthetic test media only', results: rows }, null, 2));
  console.log('PASS noise assessment: rumble found and filtered at 80 Hz, two regimes separated per band, a clean recording left alone, speech-only shots not mistaken for room tone.');
  return rows;
}
