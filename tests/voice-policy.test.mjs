import './isolate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {voicePolicy,loudnessPlan,RAW_VOICE_REASON} from '../scripts/lib/voice-policy.mjs';
import {effectScaleFromCuts} from '../scripts/lib/sfx.mjs';
import {AUDIO_STANDARD,sfxGain,rawVoiceSfxScale,masterAudioVerdict} from '../src/audio/standard.ts';

test('voice policy defaults to standard, accepts raw and refuses anything it would have to guess',()=>{
  assert.equal(voicePolicy({}),'standard');
  assert.equal(voicePolicy({audio:{}}),'standard');
  assert.equal(voicePolicy({audio:{voice:'standard'}}),'standard');
  assert.equal(voicePolicy({audio:{voice:'raw'}}),'raw');
  for(const voice of ['Raw','rae','',null,true,1])assert.throws(()=>voicePolicy({audio:{voice}}),/audio\.voice must be one of/);
});

test('the policy is read from STUDIO_CONFIG, the file the studio launcher passes',t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'kvs-voice-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'studio.json');
  writeFileSync(file,'﻿'+JSON.stringify({audio:{voice:'raw'}}));
  const r=spawnSync(process.execPath,['--input-type=module','-e',"const {voicePolicy}=await import(process.argv[1]);console.log(voicePolicy())",new URL('../scripts/lib/voice-policy.mjs',import.meta.url).href],{encoding:'utf8',env:{...process.env,STUDIO_CONFIG:file}});
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stdout.trim(),'raw');
});

test('standard policy normalizes unless one edit opts out with a reason',()=>{
  assert.deepEqual(loudnessPlan({},'standard'),{normalize:true,reason:null,policy:'standard'});
  assert.deepEqual(loudnessPlan({voice:'highpass=f=80'},'standard').normalize,true,'a verified chain is still allowed');
  assert.deepEqual(loudnessPlan({loudness:{normalize:false,reason:' owner levels this one '}},'standard'),{normalize:false,reason:'owner levels this one',policy:'standard'});
  for(const reason of [undefined,'','  '])assert.throws(()=>loudnessPlan({loudness:{normalize:false,reason}},'standard'),/needs a "reason"/);
});

test('raw policy keeps the voice untouched and refuses an edit that would process it',()=>{
  assert.deepEqual(loudnessPlan({},'raw'),{normalize:false,reason:RAW_VOICE_REASON,policy:'raw'});
  assert.equal(loudnessPlan({loudness:{normalize:false,reason:'quoted owner preference'}},'raw').reason,'quoted owner preference');
  assert.throws(()=>loudnessPlan({voice:'highpass=f=80:poles=2'},'raw'),/sets a voice chain/);
  assert.throws(()=>loudnessPlan({loudness:{normalize:true}},'raw'),/asks for loudness normalization/);
});

test('a voice that is not normalized may be lowered by a recorded plain trim, never raised',()=>{
  const plan=loudnessPlan({loudness:{trimDb:-0.5,trimReason:'owner chose a 0.5 dB trim for a -0.9 dBTP peak'}},'raw');
  assert.deepEqual(plan,{normalize:false,reason:RAW_VOICE_REASON,policy:'raw',trimDb:-0.5,trimReason:'owner chose a 0.5 dB trim for a -0.9 dBTP peak'});
  assert.equal(loudnessPlan({loudness:{normalize:false,reason:'owner levels it',trimDb:-1,trimReason:'peak'}},'standard').trimDb,-1);
  for(const trimDb of [0,0.5,3,-6.5,NaN,'-0.5',null])assert.throws(()=>loudnessPlan({loudness:{trimDb,trimReason:'x'}},'raw'),/attenuation only/);
  for(const trimReason of [undefined,'',' '])assert.throws(()=>loudnessPlan({loudness:{trimDb:-0.5,trimReason}},'raw'),/needs a "trimReason"/);
  assert.throws(()=>loudnessPlan({loudness:{trimDb:-0.5,trimReason:'x'}},'standard'),/applies only to a voice that is not normalized/);
});

test('default effects follow a raw voice by the same dB gap; explicit cue volumes never move',()=>{
  assert.equal(rawVoiceSfxScale(AUDIO_STANDARD.targetLufs),1);
  const s=rawVoiceSfxScale(-34);
  assert.ok(Math.abs(s-10**(-18/20))<1e-12);
  assert.ok(Math.abs(sfxGain('whoosh',undefined,s)-0.3785)<1e-3);
  assert.ok(Math.abs(sfxGain('tick',undefined,s)-0.1259)<1e-3);
  assert.equal(sfxGain('whoosh',2,s),2,'a reviewed volume is not rescaled');
  assert.equal(sfxGain('hit',0,s),0,'zero stays a mute');
  assert.equal(sfxGain('whoosh',undefined,100),AUDIO_STANDARD.maxCueGain,'a loud raw voice cannot push a default past the cue ceiling');
  for(const bad of [0,-1,NaN,Infinity])assert.throws(()=>sfxGain('tick',undefined,bad),/scale/);
  for(const bad of [NaN,Infinity,-Infinity])assert.throws(()=>rawVoiceSfxScale(bad),/measured/);
});

test('the effect scale comes only from a cut list that recorded a raw voice and its level',()=>{
  assert.equal(effectScaleFromCuts(null),undefined);
  assert.equal(effectScaleFromCuts({}),undefined);
  assert.equal(effectScaleFromCuts({loudness:{normalized:true,targetLufs:-16}}),undefined);
  assert.equal(effectScaleFromCuts({loudness:{normalized:false,reason:'older list without a level'}}),undefined,'older cut lists keep unscaled defaults');
  assert.ok(Math.abs(effectScaleFromCuts({loudness:{normalized:false,reason:'raw',measuredLufs:-34}})-10**(-18/20))<1e-12);
});

test('an owner-mixed master reports its level but still fails clipping and an unmeasurable file',()=>{
  const quiet=masterAudioVerdict({integratedLufs:-34,truePeakDb:-15,ownerMixed:true});
  assert.deepEqual([quiet.ok,quiet.loudness,quiet.peak,quiet.ownerMixed],[true,false,true,true]);
  assert.deepEqual(quiet.problems,[]);
  const clipped=masterAudioVerdict({integratedLufs:-34,truePeakDb:0.2,ownerMixed:true});
  assert.equal(clipped.ok,false);assert.match(clipped.problems[0],/true peak 0\.2 dBTP/);
  assert.equal(masterAudioVerdict({integratedLufs:NaN,truePeakDb:-15,ownerMixed:true}).ok,false);
  assert.equal(masterAudioVerdict({integratedLufs:-34,truePeakDb:-15}).ok,false,'without the owner opting out, a quiet master is still refused');
});
