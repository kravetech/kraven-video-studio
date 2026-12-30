import './isolate.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {AUDIO_STANDARD,loudnormFilter,audioChecks,masterAudioVerdict} from '../src/audio/standard.ts';

const ffmpeg=args=>{
  const r=spawnSync('ffmpeg',['-hide_banner',...args],{encoding:'utf8',maxBuffer:8*1024*1024});
  assert.equal(r.status,0,r.stderr);return r.stderr;
};
const measure=file=>{
  const log=ffmpeg(['-i',file,'-af',loudnormFilter(),'-f','null','-']);
  return JSON.parse(log.slice(log.lastIndexOf('{'),log.lastIndexOf('}')+1));
};
export function checkAudioNormalization(output) {
  const rows=[];
  for(const [name,gain] of [['quiet',0.1],['loud',2]]) {
    const source=path.join(output,`audio-${name}-source.wav`),dest=path.join(output,`audio-${name}-normalized.wav`);
    ffmpeg(['-v','error','-n','-f','lavfi','-i','sine=frequency=440:duration=3','-af',`volume=${gain}`,'-ar','48000',source]);
    const analysis=measure(source);
    ffmpeg(['-v','error','-n','-i',source,'-af',loudnormFilter(analysis),'-ar',String(AUDIO_STANDARD.sampleRate),'-c:a','pcm_f32le',dest]);
    const after=measure(dest),lufs=Number(after.input_i),peak=Number(after.input_tp);
    assert.ok(Math.abs(lufs-AUDIO_STANDARD.targetLufs)<0.2,`${name} normalization produced ${lufs}`);
    assert.deepEqual(audioChecks(lufs,peak),{loudness:true,peak:true});
    rows.push({name,inputLufs:Number(analysis.input_i),normalizedLufs:lufs,truePeakDb:peak});
  }
  writeFileSync(path.join(output,'audio-normalization.json'),JSON.stringify({standard:AUDIO_STANDARD,results:rows},null,2));
  console.log('PASS audio standard: quiet and loud sources normalize to the same -16 LUFS delivery target.');
  return rows;
}

// The guard assemble-cut.mjs runs on the master it just wrote. A real job
// reached +0.3 dBTP while assembly reported success, because nothing between
// assembly and package validation measured true peak; the cost of finding out
// at that gate is a full final render. These fixtures drive the same
// measurement path through ffmpeg: whole file, first second and remainder,
// measured with atrim because seeking misreports the opening frames.
//
// The fixtures are built to have the levels under test rather than relying on
// loudnorm's unprimed limiter to reproduce, which would make the suite depend
// on one ffmpeg build's internals. The attribution logic is what matters here
// and it is exercised directly.
export function checkMasterPeakGuard(output) {
  const ebu=(file,filter)=>{
    const log=ffmpeg(['-nostats','-i',file,'-af',filter?`${filter},ebur128=peak=true`:'ebur128=peak=true','-f','null','-']);
    const summary=log.slice(log.lastIndexOf('Summary:'));
    return {lufs:parseFloat(summary.match(/I:\s+(-?[\d.]+) LUFS/)?.[1]),peak:parseFloat(summary.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1])};
  };
  const assess=file=>{
    const whole=ebu(file),head=ebu(file,'atrim=0:1,asetpts=PTS-STARTPTS'),rest=ebu(file,'atrim=1,asetpts=PTS-STARTPTS');
    assert.ok(Number.isFinite(whole.peak),`no true peak parsed from ${path.basename(file)}`);
    return {whole,head,rest,verdict:masterAudioVerdict({integratedLufs:whole.lufs,truePeakDb:whole.peak,headTruePeakDb:head.peak,restTruePeakDb:rest.peak})};
  };
  const file=name=>path.join(output,`master-peak-${name}.wav`);

  // Amplitudes are written into the expression rather than applied with volume
  // on top of a generator: the sine source is not full scale on every ffmpeg
  // build (it measures about -18 dBFS here), so a relative gain would make
  // these absolute thresholds depend on the build.
  const tone=(amplitude,seconds)=>`aevalsrc=exprs=${amplitude}*sin(2*PI*440*t):duration=${seconds}:sample_rate=48000`;

  // 1. A compliant master: normalized to the house target, peak under the ceiling.
  const raw=file('compliant-source');
  ffmpeg(['-v','error','-n','-f','lavfi','-i',tone(0.02,6),'-ar','48000',raw]);
  ffmpeg(['-v','error','-n','-i',raw,'-af',loudnormFilter(measure(raw)),'-ar',String(AUDIO_STANDARD.sampleRate),'-c:a','pcm_s16le',file('compliant')]);
  const compliant=assess(file('compliant'));
  assert.equal(compliant.verdict.ok,true,`compliant master refused: ${compliant.verdict.problems.join('; ')}`);
  assert.equal(compliant.verdict.startOnly,false);
  assert.equal(compliant.verdict.hint,undefined);

  // 2. Over the ceiling only in the opening second: the shape of the real failure.
  ffmpeg(['-v','error','-n','-f','lavfi','-i',tone(0.95,1),'-f','lavfi','-i',tone(0.03,5),
    '-filter_complex','[0:a][1:a]concat=n=2:v=0:a=1[out]','-map','[out]','-ar','48000','-c:a','pcm_s16le',file('hot-start')]);
  const hotStart=assess(file('hot-start'));
  assert.ok(hotStart.head.peak>AUDIO_STANDARD.maximumTruePeakDb,`fixture head is not over the ceiling: ${hotStart.head.peak}`);
  assert.ok(hotStart.rest.peak<=AUDIO_STANDARD.maximumTruePeakDb,`fixture body is not under the ceiling: ${hotStart.rest.peak}`);
  assert.equal(hotStart.verdict.ok,false,'a master over the delivery ceiling must be refused');
  assert.equal(hotStart.verdict.peak,false);
  assert.equal(hotStart.verdict.startOnly,true,'an overshoot only in the opening second must be attributed');
  assert.match(hotStart.verdict.hint,/opening second/);
  assert.ok(hotStart.verdict.problems.some(p=>p.includes('dBTP')),'the failure must name the measurement');

  // 3. Over the ceiling throughout: refused, but never blamed on the start.
  // A sine normalized to -16 LUFS peaks near -12 dBFS, so the gain here has to
  // be large enough to carry both windows past the ceiling, not just nudge it.
  ffmpeg(['-v','error','-n','-i',file('compliant'),'-af','volume=14dB','-ar','48000','-c:a','pcm_s16le',file('hot-throughout')]);
  const hotAll=assess(file('hot-throughout'));
  assert.ok(hotAll.head.peak>AUDIO_STANDARD.maximumTruePeakDb&&hotAll.rest.peak>AUDIO_STANDARD.maximumTruePeakDb,
    `fixture is not over the ceiling throughout: head ${hotAll.head.peak}, rest ${hotAll.rest.peak}`);
  assert.equal(hotAll.verdict.ok,false);
  assert.equal(hotAll.verdict.peak,false,'a peak over the ceiling anywhere must fail');
  assert.equal(hotAll.verdict.startOnly,false,'a body over the ceiling is not a priming problem');
  assert.equal(hotAll.verdict.hint,undefined);

  const rows=[{name:'compliant',...compliant.verdict,peakDb:compliant.whole.peak},
    {name:'hot-start',...hotStart.verdict,peakDb:hotStart.whole.peak,headDb:hotStart.head.peak,restDb:hotStart.rest.peak},
    {name:'hot-throughout',...hotAll.verdict,peakDb:hotAll.whole.peak}];
  writeFileSync(path.join(output,'master-peak-guard.json'),JSON.stringify({standard:AUDIO_STANDARD,results:rows},null,2));
  console.log('PASS master peak guard: a compliant master passes, an over-ceiling master is refused, and a start-of-stream overshoot is attributed.');
  return rows;
}
