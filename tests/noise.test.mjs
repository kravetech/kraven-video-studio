import './isolate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BANDS, NOISE_DEFAULTS, NOISE_VERSION, splitRegimes, trimmedDb, assessNoise } from '../scripts/lib/noise.mjs';

const runs = (levels, sec = 1) => levels.map((levelDb, index) => ({ startSec: index * 10, endSec: index * 10 + sec, sec, levelDb, bands: { '20-60': levelDb - 20, '2k-4k': levelDb - 5 } }));

test('bands cover the speech range without gaps and are frozen', () => {
  assert.ok(Object.isFrozen(BANDS) && Object.isFrozen(NOISE_DEFAULTS));
  assert.equal(BANDS[0].low, 20);
  for (let i = 1; i < BANDS.length; i++) assert.equal(BANDS[i].low, BANDS[i - 1].high, `${BANDS[i].id} must start where ${BANDS[i - 1].id} ends`);
  assert.equal(NOISE_VERSION, 'noise-assess-v2');
});

test('the trimmed level ignores a few loud windows but still measures energy', () => {
  const quiet = Array.from({ length: 100 }, () => -60);
  assert.equal(Math.round(trimmedDb(quiet)), -60);
  // One bump 40 dB up would lift a plain RMS by about 10 dB; trimming drops it.
  assert.equal(Math.round(trimmedDb([...quiet.slice(0, 95), -20, -20, -20, -20, -20])), -60);
  // It stays an energy measure: a genuinely louder set reads louder.
  assert.ok(trimmedDb(Array.from({ length: 100 }, () => -50)) > trimmedDb(quiet) + 9);
  assert.equal(trimmedDb([]), null);
  assert.equal(trimmedDb([Number.NaN, Number.POSITIVE_INFINITY]), null);
});

test('a uniform noise floor stays one regime', () => {
  const regimes = splitRegimes(runs([-60, -59.5, -60.4, -61, -59.8, -60.2]), NOISE_DEFAULTS);
  assert.equal(regimes.length, 1);
  assert.equal(regimes[0].id, 'regime-1');
  assert.equal(Math.round(regimes[0].levelDb), -60);
  assert.equal(regimes[0].totalSec, 6);
});

test('two floors far enough apart become two regimes, quietest first', () => {
  const regimes = splitRegimes(runs([-60, -59.6, -60.2, -45, -44.5, -45.3]), NOISE_DEFAULTS);
  assert.equal(regimes.length, 2);
  assert.ok(regimes[0].levelDb < regimes[1].levelDb);
  assert.equal(regimes[0].runs.length, 3);
  assert.equal(regimes[1].runs.length, 3);
});

test('a gap holding almost no room tone is not a regime', () => {
  // One brief outlier is a click or a chair, not a second noise floor.
  const sample = [...runs([-60, -59.7, -60.3, -59.9, -60.1, -60.4]), { startSec: 90, endSec: 90.3, sec: 0.3, levelDb: -40, bands: {} }];
  assert.equal(splitRegimes(sample, NOISE_DEFAULTS).length, 1);
});

test('regimes can be separated by a band when broadband levels are alike', () => {
  // Same broadband level, 15 dB apart at 20-60 Hz: a fan is nearly all rumble.
  const sample = [-60, -59.8, -60.2, -60.1, -59.9, -60.3].map((levelDb, index) => ({ startSec: index * 10, endSec: index * 10 + 1, sec: 1, levelDb, bands: { '20-60': index < 3 ? -85 + index * 0.2 : -70 + index * 0.2 } }));
  assert.equal(splitRegimes(sample, NOISE_DEFAULTS).length, 1, 'broadband alone cannot separate these');
  const byBand = splitRegimes(sample, NOISE_DEFAULTS, (run) => run.bands['20-60']);
  assert.equal(byBand.length, 2);
  assert.ok(byBand[1].keyLevelDb - byBand[0].keyLevelDb > 10);
});

test('an unusable setting is refused before any media is touched', () => {
  for (const settings of [{ windowMs: 0 }, { minMarginDb: Number.NaN }, { regimeGapDb: -1 }]) {
    assert.throws(() => assessNoise('no-such-file.mp4', { settings }), /must be a finite positive number/);
  }
  assert.throws(() => assessNoise('no-such-file.mp4', { startSec: -5 }), /--start/);
  assert.throws(() => assessNoise('no-such-file.mp4', { durationSec: 0 }), /--duration/);
});
