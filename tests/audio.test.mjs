import './isolate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {AUDIO_STANDARD,sfxGain,loudnormFilter,audioChecks,masterAudioVerdict} from '../src/audio/standard.ts';

test('speech house profile keeps finished loudness, codec headroom and effects in one contract',()=>{
  assert.equal(AUDIO_STANDARD.targetLufs,-16);
  assert.equal(AUDIO_STANDARD.toleranceLu,1);
  assert.equal(AUDIO_STANDARD.masteringTruePeakDb,-1.5);
  assert.equal(AUDIO_STANDARD.maximumTruePeakDb,-1);
  assert.deepEqual(AUDIO_STANDARD.sfx,{whoosh:3,hit:1,tick:1,glide:1,tap:1,land:1,latch:1,resolve:1});
  assert.ok(Object.isFrozen(AUDIO_STANDARD)&&Object.isFrozen(AUDIO_STANDARD.sfx));
});

test('effect defaults are quiet while zero and explicit reviewed gains remain intentional',()=>{
  for(const [sound,gain] of Object.entries(AUDIO_STANDARD.sfx))assert.equal(sfxGain(sound),gain);
  assert.equal(sfxGain('whoosh',0),0);
  assert.equal(sfxGain('hit',0.1),0.1);
  assert.equal(sfxGain('whoosh',3),3);
  assert.equal(AUDIO_STANDARD.maxCueGain,4);
  for(const gain of [NaN,Infinity,-0.01,4.01])assert.throws(()=>sfxGain('tick',gain));
  assert.throws(()=>sfxGain('unknown'));
});

test('finished mix accepts the delivery window and refuses hot, quiet, clipped and invalid audio',()=>{
  for(const lufs of [-17,-16,-15])assert.deepEqual(audioChecks(lufs,-1),{loudness:true,peak:true});
  for(const lufs of [-18,-14,NaN,Infinity])assert.equal(audioChecks(lufs,-2).loudness,false);
  for(const peak of [-0.9,0,NaN,Infinity,-Infinity])assert.equal(audioChecks(-16,peak).peak,false);
});

test('an assembled master is accepted only when both delivery numbers hold',()=>{
  const ok=masterAudioVerdict({integratedLufs:-16,truePeakDb:-1.5});
  assert.deepEqual([ok.ok,ok.loudness,ok.peak,ok.startOnly],[true,true,true,false]);
  assert.deepEqual(ok.problems,[]);
  assert.equal(ok.hint,undefined);
  assert.equal(masterAudioVerdict({integratedLufs:-16,truePeakDb:-1}).ok,true,'the ceiling itself is deliverable');
});

test('a master over the true-peak ceiling fails and names the measurement and the ceiling',()=>{
  const v=masterAudioVerdict({integratedLufs:-16,truePeakDb:0.3});
  assert.equal(v.ok,false);assert.equal(v.peak,false);assert.equal(v.loudness,true);
  assert.equal(v.problems.length,1);
  assert.match(v.problems[0],/true peak 0\.3 dBTP/);
  assert.match(v.problems[0],new RegExp(`${AUDIO_STANDARD.maximumTruePeakDb} dBTP`));
});

test('an overshoot confined to the opening second is attributed to the unprimed limiter',()=>{
  const v=masterAudioVerdict({integratedLufs:-16,truePeakDb:0.3,headTruePeakDb:0.3,restTruePeakDb:-1.5});
  assert.equal(v.startOnly,true);
  assert.match(v.hint,/opening second/);
  assert.match(v.hint,/0\.3 dBTP there against -1\.5 dBTP/);
  assert.match(v.hint,/head silence/);
});

test('an overshoot spread through the master is not blamed on the start of the stream',()=>{
  // The rest of the file is over the ceiling too, so head silence would not fix it.
  const spread=masterAudioVerdict({integratedLufs:-16,truePeakDb:0.3,headTruePeakDb:0.3,restTruePeakDb:-0.2});
  assert.equal(spread.ok,false);assert.equal(spread.startOnly,false);assert.equal(spread.hint,undefined);
  // A clean head with a hot body is likewise not a priming problem.
  const body=masterAudioVerdict({integratedLufs:-16,truePeakDb:0.3,headTruePeakDb:-4,restTruePeakDb:0.3});
  assert.equal(body.startOnly,false);assert.equal(body.hint,undefined);
});

test('the cause is claimed only from measurements that exist',()=>{
  for(const extra of [{},{headTruePeakDb:0.3},{restTruePeakDb:-1.5},{headTruePeakDb:NaN,restTruePeakDb:-1.5},{headTruePeakDb:0.3,restTruePeakDb:-Infinity}]) {
    const v=masterAudioVerdict({integratedLufs:-16,truePeakDb:0.3,...extra});
    assert.equal(v.ok,false,'still a failure');
    assert.equal(v.startOnly,false,`unattributed without both windows: ${JSON.stringify(extra)}`);
    assert.equal(v.hint,undefined);
  }
});

test('loudness outside the window fails on its own and alongside a hot peak',()=>{
  const quiet=masterAudioVerdict({integratedLufs:-19,truePeakDb:-1.5});
  assert.equal(quiet.ok,false);assert.equal(quiet.loudness,false);assert.equal(quiet.peak,true);
  assert.match(quiet.problems[0],/integrated loudness -19\.0 LUFS/);
  const both=masterAudioVerdict({integratedLufs:-12,truePeakDb:0.3});
  assert.equal(both.problems.length,2);
  for(const bad of [NaN,Infinity])assert.equal(masterAudioVerdict({integratedLufs:bad,truePeakDb:-1.5}).ok,false);
});

test('an unmeasurable number fails without being described as a level',()=>{
  const v=masterAudioVerdict({integratedLufs:NaN,truePeakDb:NaN});
  assert.equal(v.ok,false);
  assert.deepEqual(v.problems,['integrated loudness could not be measured from the written master','true peak could not be measured from the written master']);
  for(const p of v.problems)assert.doesNotMatch(p,/NaN|above the/);
  assert.equal(v.startOnly,false);
});

test('both normalization passes use the same target and reject unusable measurements',()=>{
  const first=loudnormFilter();
  assert.equal(first,'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json');
  const measured={input_i:'-25',input_tp:'-10',input_lra:'3',input_thresh:'-35',target_offset:'0.1',normalization_type:'dynamic'};
  const second=loudnormFilter(measured);
  assert.ok(second.startsWith('loudnorm=I=-16:TP=-1.5:LRA=11:'));
  assert.match(second,/measured_I=-25/);assert.match(second,/linear=true$/);
  for(const value of ['-inf','NaN','not-a-number'])assert.throws(()=>loudnormFilter({...measured,input_i:value}));
});
