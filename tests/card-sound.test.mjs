import './isolate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {assertCardContent,cardMoments} from '../src/broll/validation.ts';
import {beatIn,LANDED,landing,progress,smooth} from '../src/broll/motion.ts';
import {resolveSounds,soundFiles,soundPlacement} from '../src/edit/sounds.ts';
import {assertEnhancementTimeline,cutawayFrames} from '../src/edit/timing.ts';
import {PREMIUM_FILES} from '../src/audio/premium.ts';
import {effectLevel,encodeWav,peakMs,PREROLL_MS,renderPremium} from '../scripts/lib/premium-sfx.mjs';
import {checkSound,soundPath} from '../scripts/lib/sfx.mjs';

const flow={atMs:13021,variant:'aiWorkflow',primary:'Shoot → Edit → Approve',sound:'auto'};
const timing={inMs:700,holdMs:2200,outMs:450};

test('the shared curve runs from rest to rest and a landing is 90% of the way',()=>{
  assert.equal(smooth(-1),0);assert.equal(smooth(0),0);assert.equal(smooth(1),1);assert.equal(smooth(2),1);
  for(let x=0;x<1;x+=0.01)assert.ok(smooth(x+0.01)>=smooth(x));
  for(const move of [{at:0,dur:800},beatIn(1),beatIn(2)])assert.ok(Math.abs(progress(landing(move),move)-LANDED)<1e-6);
});

test('a peak meets its moment exactly at any frame rate',()=>{
  for(const fps of [24,25,30,50,60000/1001,60]) {
    const cut=cutawayFrames(flow,fps,timing).from*1000/fps;
    const sounds=resolveSounds({broll:[flow]},fps);
    assert.deepEqual(sounds.map(s=>s.sound),['glide','tap','resolve']);
    cardMoments(flow).forEach((moment,i)=>{
      const {from,trimBefore}=soundPlacement(sounds[i],fps);
      assert.ok(Number.isInteger(from)&&trimBefore>=0);
      assert.ok(trimBefore*1000/fps<=PREROLL_MS,'the trim reaches past the silence into the sound');
      const heard=(from-trimBefore)*1000/fps+PREMIUM_FILES[sounds[i].file].peakMs;
      assert.ok(Math.abs(heard-(cut+moment.ms))<0.01,`${sounds[i].file} at ${fps} fps`);
    });
  }
});

test('moving a card or changing its words moves its sounds with it',()=>{
  const at=(card)=>resolveSounds({broll:[card]},60).map(s=>s.targetMs-card.atMs);
  assert.deepEqual(at({...flow,atMs:1000}).map(Math.round),at({...flow,atMs:20000,primary:'Record everything → AI drafts the cut → You approve'}).map(Math.round));
  assert.equal(at({...flow,atMs:1000,primary:'Shoot → Approve'}).length,2);
});

test('every card type offers its own moment for a sound',()=>{
  const names=(card)=>resolveSounds({broll:[{atMs:5000,sound:'auto',...card}]},60).map(s=>s.sound);
  for(const [variant,primary] of [['number','127'],['stat','39%'],['beforeAfter','Old vs New'],['mythReality','Old / New'],['problemSolution','Old / New']])assert.deepEqual(names({variant,primary}),['glide','land'],variant);
  assert.deepEqual(names({variant:'phrase',primary:'Save on purpose'}),['glide','tap']);
  for(const variant of ['quote','warning','humanReview'])assert.deepEqual(names({variant,primary:'One idea'}),['glide'],variant);
});

test('takes rotate so neighbours never repeat, and resolve is kept for the last workflow card',()=>{
  const card=(atMs)=>({...flow,atMs});
  const sounds=resolveSounds({broll:[card(20000),card(1000),card(10000)]},60);
  for(const kind of ['glide','tap']) {
    const files=sounds.filter(s=>s.sound===kind).map(s=>s.file);
    files.slice(1).forEach((file,i)=>assert.notEqual(file,files[i]));
  }
  assert.deepEqual(sounds.filter(s=>s.sound==='resolve').map(s=>Math.round(s.targetMs/1000)),[23]);
  assert.deepEqual(resolveSounds({broll:[{...flow,sound:undefined}]},60),[]);
});

test('a glide with no room before the video is cut short instead of arriving late',()=>{
  const [glide]=resolveSounds({broll:[{...flow,atMs:100}]},60);
  assert.equal(glide.startMs,0);assert.ok(glide.skipMs>200);
  const {from,trimBefore}=soundPlacement(glide,60);
  assert.equal(from,0);
  assert.ok(Math.abs(PREMIUM_FILES[glide.file].peakMs-trimBefore*1000/60-100)<0.01);
});

test('the original effects still start at their cue, and premium cues peak at theirs',()=>{
  const sounds=resolveSounds({sfx:[{atMs:5000,sound:'tap'},{atMs:2241,sound:'whoosh',volume:2}]},30);
  assert.deepEqual(sounds[0],{sound:'whoosh',targetMs:2241,volume:2,file:'whoosh',startMs:2241,skipMs:0});
  assert.deepEqual(soundPlacement(sounds[0],30),{from:67,trimBefore:0});
  assert.equal(sounds[1].startMs+PREMIUM_FILES['tap-1'].peakMs,5000);
  assert.deepEqual(soundFiles({sfx:[{atMs:1,sound:'tick'}],broll:[flow]}).sort(),['glide-1','resolve','tap-1','tick']);
  const timeline=sfx=>assertEnhancementTimeline({broll:[],zooms:[],sfx},30,180,timing);
  assert.doesNotThrow(()=>timeline([{atMs:5900,sound:'resolve'}]));
  assert.throws(()=>timeline([{atMs:6100,sound:'resolve'}]),/outside/);
});

test('named card sounds need one entry per moment',()=>{
  const save={variant:'keyword',primary:'Intentional save',icons:['save']};
  assert.deepEqual(cardMoments(save).map(m=>m.name),['cut','latch','text']);
  assert.doesNotThrow(()=>assertCardContent({...save,sound:['glide','latch','none']}));
  assert.throws(()=>assertCardContent({...save,sound:['glide']}),/one per moment \(cut, latch, text\)/);
  assert.throws(()=>assertCardContent({...save,sound:['glide','whoosh','none']}),/sound: use/);
  assert.throws(()=>assertCardContent({...save,sound:'loud'}),/sound: use/);
});

test('generated sounds are repeatable, unclipped, matched in level and true to their recorded peak',()=>{
  const levels={};
  for(const [name,meta] of Object.entries(PREMIUM_FILES)) {
    const sound=renderPremium(name),again=renderPremium(name);
    assert.equal(sound.length,2);assert.deepEqual(sound,again);
    assert.ok(Math.abs(sound[0].length/48-meta.durationMs)<=1,name);
    assert.ok(Math.abs(peakMs(sound)-meta.peakMs)<=1,`${name} peaks at ${peakMs(sound)}`);
    assert.ok(sound.every(channel=>channel.every(value=>Number.isFinite(value)&&Math.abs(value)<0.75)),name);
    assert.ok(sound.every(channel=>channel.subarray(0,PREROLL_MS*48).every(value=>value===0)),`${name} has no lead silence`);
    levels[name]=effectLevel(sound);
  }
  for(const family of ['glide','tap'])for(const take of [2,3])assert.ok(Math.abs(levels[`${family}-1`]-levels[`${family}-${take}`])<0.2);
});

test('a replaced premium file with a different peak is refused, never played out of time',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'card-sound-')),home=process.cwd();
  try {
    process.chdir(dir);
    const file = soundPath('tap-1');
    mkdirSync(path.dirname(file), {recursive:true});
    const channels = renderPremium('tap-1');
    writeFileSync(file, encodeWav(channels));
    assert.doesNotThrow(()=>checkSound('tap-1'));
    // Move the peak while preserving duration and format to isolate the timing check.
    writeFileSync(file, encodeWav(channels.map(channel => channel.slice().reverse())));
    assert.throws(()=>checkSound('tap-1'),/Invalid sound asset tap-1/);
  } finally {process.chdir(home);rmSync(dir,{recursive:true,force:true});}
});
