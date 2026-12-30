import './isolate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,mkdirSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {assertCardContent,assertCardTiming,cardHoldMs,parseCardNumber,MIN_READING_MS} from '../src/broll/validation.ts';
import {LOOKS} from '../src/broll/looks.ts';
import {GLYPHS,glyphNames} from '../src/broll/glyphs.ts';
import {planBrollBatch,cardTiming} from '../scripts/lib/broll-plan.mjs';
import {assertSafeOutput,PROTECTED_ROOTS} from '../scripts/lib/guard.mjs';

const fixture=fn=>{
  const dir=mkdtempSync(path.join(tmpdir(),'broll-safety-'));
  try {const cuesPath=path.join(dir,'cues.json');writeFileSync(cuesPath,'synthetic input');return fn({dir,cuesPath,outDir:path.join(dir,'output')});}
  finally {rmSync(dir,{recursive:true,force:true});}
};
const good={id:'01-card',variant:'keyword',primary:'CLEAR IDEA'};
const invalid=[
  {variant:'stat',primary:'Efficiency'}, {variant:'stat',primary:'120%'}, {variant:'stat',primary:'50'},
  {variant:'steps',primary:'Ask → Understand → Apply → Verify'},
  {variant:'aiWorkflow',primary:'Notes'}, {variant:'aiWorkflow',primary:'Notes → → Script'},
  {variant:'beforeAfter',primary:'Old'}, {variant:'problemSolution',primary:'Pain → Fix → Extra'},
  {variant:'mythReality',primary:'Myth / '}, {variant:'keyword',primary:' '},
];

test('all shipped B-roll examples preserve content and pass the existing default timing',()=>{
  for(const name of ['broll-cues.example.json','broll-cues-169.example.json'])for(const cue of JSON.parse(readFileSync(path.join('examples',name),'utf8')).cues) {
    assert.doesNotThrow(()=>assertCardContent(cue));
    assert.doesNotThrow(()=>assertCardTiming(cue,cardTiming));
  }
});

test('malformed cards refuse missing, extra and invented content',()=>{
  for(const cue of invalid)assert.throws(()=>assertCardContent(cue));
  assert.doesNotThrow(()=>assertCardContent({variant:'steps',primary:'One'}));
  assert.doesNotThrow(()=>assertCardContent({variant:'aiWorkflow',primary:'Notes → Script'}));
});

test('steps cards can continue a list with startAt',()=>{
  assert.doesNotThrow(()=>assertCardContent({variant:'steps',primary:'Audio → Checks → Export',startAt:7}));
  assert.throws(()=>assertCardContent({variant:'keyword',primary:'ONE',startAt:2}));
  assert.throws(()=>assertCardContent({variant:'steps',primary:'One → Two',startAt:0}));
  assert.throws(()=>assertCardContent({variant:'steps',primary:'One → Two',startAt:1.5}));
  assert.throws(()=>assertCardContent({variant:'steps',primary:'One → Two → Three',startAt:98}));
});

test('numeric cards preserve signs/decimals and reject nonnumeric or malformed claims',()=>{
  assert.deepEqual(parseCardNumber('-1,250.50 hours'),{prefix:'',value:-1250.5,suffix:' hours',decimals:2});
  assert.equal(parseCardNumber('₱127').value,127);
  for(const text of ['Efficiency','12,34','1e999','10/20','1.2.3'])assert.equal(parseCardNumber(text),null);
  for(const text of ['0%','39%','100%'])assert.doesNotThrow(()=>assertCardContent({variant:'stat',primary:text}));
});

test('short holds refuse before the final reveal and accept the exact reading-time boundary',()=>{
  const cue={variant:'steps',primary:'Ask → Understand → Apply'};
  const valid=assertCardTiming(cue,cardTiming);
  assert.equal(valid.revealEndMs,3160);
  assert.equal(valid.minimumHoldMs,3360);
  assert.equal(MIN_READING_MS,900);
  assert.throws(()=>assertCardTiming({...cue,holdMs:100},cardTiming),/at least 3360/);
  assert.throws(()=>assertCardTiming({...cue,holdMs:3359},cardTiming),/too short/);
  assert.doesNotThrow(()=>assertCardTiming({...cue,holdMs:3360},cardTiming));
  assert.throws(()=>assertCardTiming({variant:'beforeAfter',primary:'Old vs New',holdMs:1500},cardTiming),/at least 1940/);
});

test('unsafe IDs and case-insensitive collisions refuse without creating directories',()=>fixture(options=>{
  for(const id of ['../escaped','..\\escaped','/absolute','C:drive','CON','com1','LPT9','trailing.','has space','nested/card'])assert.throws(()=>planBrollBatch({cues:[{...good,id}]},options),/Unsafe/);
  assert.throws(()=>planBrollBatch({cues:[good,{...good,id:'01-CARD'}]},options),/Duplicate/);
  assert.equal(existsSync(options.outDir),false);
}));

test('cards default to a hold long enough to read; an explicit hold is never changed',()=>{
  const steps={variant:'steps',primary:'Ask → Understand → Apply'};
  assert.equal(cardHoldMs(steps,cardTiming),3360);
  assert.equal(cardHoldMs({...steps,primary:'Ask'},cardTiming),cardTiming.holdMs);
  assert.equal(cardHoldMs({...steps,holdMs:100},cardTiming),100);
  assert.equal(cardHoldMs({variant:'quote',primary:'One idea'},cardTiming),cardTiming.holdMs);
});

test('holds written for the earlier card designs are still long enough',()=>{
  // Reveal ends of the previous designs, on their 1.8x scene clock.
  const words=n=>Array.from({length:n},()=>'one').join(' '),note=1276;
  for(let n=1;n<=5;n++)for(const secondary of [undefined,'a short note']) {
    const support=secondary?note:0,ends=(variant,primary)=>assertCardTiming({variant,primary,secondary},cardTiming).revealEndMs;
    assert.ok(ends('phrase',words(n))<=((n-1)*55+580)*1.8,`phrase ${n}`);
    assert.ok(ends('quote',words(n))<=Math.max((460+(n-1)*42)*1.8,support),`quote ${n}`);
    assert.ok(ends('warning',words(n))<=Math.max((580+(n-1)*55)*1.8,support),`warning ${n}`);
    assert.ok(ends('humanReview',words(n))<=Math.max((620+(n-1)*55)*1.8,support,1188),`humanReview ${n}`);
    assert.ok(ends('number','127')<=1420&&ends('stat','39%')<=1420);
    assert.ok(ends('beforeAfter','Old vs New')<=1744&&ends('mythReality','Old / New')<=1996);
  }
});

test('a card is light or dark glass, from its own look or the batch',()=>fixture(options=>{
  assert.throws(()=>assertCardContent({...good,look:'neon'}),/light or dark/);
  const looks=file=>planBrollBatch(file,options).renders.map(render=>render.props.look);
  assert.deepEqual(looks({cues:[good]}),['light']);
  assert.deepEqual(looks({look:'dark',cues:[good,{...good,id:'02',look:'light'}]}),['dark','light']);
  assert.deepEqual(Object.keys(LOOKS.light),Object.keys(LOOKS.dark));
}));

test('every icon is drawable, uniquely named and usable on a card',()=>{
  assert.equal(glyphNames.length,90);
  assert.equal(new Set(glyphNames).size,90);
  const drawings=new Set(glyphNames.map(name=>JSON.stringify(GLYPHS[name])));
  assert.equal(drawings.size,90,'two icons share one drawing');
  for(const name of glyphNames) {
    assert.ok(GLYPHS[name].length>0&&GLYPHS[name].some(layer=>layer[1]===1),`${name} has no full-ink layer`);
    for(const [path,tone,line,delay,,,scale] of GLYPHS[name])assert.ok(/^M[\d\s.,a-zA-Z-]+$/.test(path)&&[0,1,2,3].includes(tone)&&line>=0&&delay>=0&&scale>0,name);
    assert.doesNotThrow(()=>assertCardContent({variant:'keyword',primary:'ONE IDEA',icons:[name]}));
  }
});

test('one icon on a problem and solution card belongs to the solution',()=>{
  const cue={variant:'problemSolution',primary:'AI model → Booster'};
  assert.doesNotThrow(()=>assertCardContent({...cue,icons:['bolt']}));
  assert.doesNotThrow(()=>assertCardContent({...cue,icons:['cross','bolt']}));
  assert.throws(()=>assertCardContent({...cue,icons:['cross','bolt','check']}),/one per part/);
});

test('standalone clips refuse a card sound instead of dropping it silently',()=>fixture(options=>{
  assert.throws(()=>planBrollBatch({cues:[{...good,sound:'auto'}]},options),/silent/);
}));

test('standalone cards keep their icons',()=>fixture(options=>{
  const {renders}=planBrollBatch({cues:[{id:'icons',variant:'steps',primary:'Memory → Handoff',icons:['save','handoff']}]},options);
  assert.deepEqual(renders[0].props.icons,['save','handoff']);
}));

test('existing clips and manifest refuse without consent and remain byte-identical',()=>fixture(options=>{
  mkdirSync(options.outDir);
  for(const name of ['01-card.mp4','manifest.json']) {
    const file=path.join(options.outDir,name);writeFileSync(file,'synthetic existing output');
    assert.throws(()=>planBrollBatch({cues:[good]},options),/exists/);
    assert.equal(readFileSync(file,'utf8'),'synthetic existing output');
    assert.doesNotThrow(()=>planBrollBatch({cues:[good]},{...options,force:true}));
    rmSync(file);
  }
}));

test('input collisions and protected raw output refuse even with force',()=>fixture(options=>{
  mkdirSync(options.outDir);
  const source=path.join(options.outDir,'manifest.json');writeFileSync(source,'synthetic source');
  assert.throws(()=>planBrollBatch({cues:[good]},{...options,cuesPath:source,force:true}),/input/);
  assert.throws(()=>planBrollBatch({cues:[good]},{...options,outDir:path.join(PROTECTED_ROOTS[0],'broll'),force:true}),/protected/);
}));

test('junction aliases cannot bypass protected raw paths or escape the chosen directory',()=>fixture(options=>{
  const raw=path.join(options.dir,'raw');mkdirSync(raw);
  const link=path.join(options.dir,'alias');symlinkSync(raw,link,process.platform==='win32'?'junction':'dir');
  const module=pathToFileURL(path.resolve('scripts/lib/broll-plan.mjs')).href;
  const script=`import {planBrollBatch} from ${JSON.stringify(module)}; planBrollBatch(${JSON.stringify({cues:[good]})},${JSON.stringify({...options,outDir:link,force:true})});`;
  const r=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',env:{...process.env,KRAVEN_PROTECTED_ROOTS:raw}});
  assert.notEqual(r.status,0);assert.match(r.stderr,/protected/);
  mkdirSync(options.outDir);const outside=path.join(options.dir,'outside.mp4');writeFileSync(outside,'synthetic target');
  const aliasFile=path.join(options.outDir,'01-card.mp4');
  // Directory junction also tests escaped leaf paths without requiring file-symlink privileges.
  symlinkSync(raw,path.join(options.outDir,'manifest.json'),process.platform==='win32'?'junction':'dir');
  assert.throws(()=>planBrollBatch({cues:[good]},{...options,force:true}),/escaped/);
  assert.equal(existsSync(aliasFile),false);assert.equal(readFileSync(outside,'utf8'),'synthetic target');
}));

test('configured raw-root aliases and aliased source paths cannot bypass output protection',()=>fixture(options=>{
  const raw=path.join(options.dir,'raw');mkdirSync(raw);
  const alias=path.join(options.dir,'configured-raw');symlinkSync(raw,alias,process.platform==='win32'?'junction':'dir');
  const module=pathToFileURL(path.resolve('scripts/lib/guard.mjs')).href;
  const output=path.join(raw,'must-not-be-written.mp4');
  const script=`import {assertSafeOutput} from ${JSON.stringify(module)}; assertSafeOutput(${JSON.stringify(output)},{force:true});`;
  const r=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',env:{...process.env,KRAVEN_PROTECTED_ROOTS:alias}});
  assert.notEqual(r.status,0);assert.match(r.stderr,/protected/);assert.equal(existsSync(output),false);
  const source=path.join(raw,'source.mp4');writeFileSync(source,'synthetic source sentinel');
  assert.throws(()=>assertSafeOutput(path.join(alias,'source.mp4'),{sources:[source],force:true}),/input/);
  assert.equal(readFileSync(source,'utf8'),'synthetic source sentinel');
}));

test('CLI validates the entire batch before bundling or writing partial output',()=>fixture(options=>{
  for(const cue of [...invalid,{variant:'steps',primary:'Ask → Understand → Apply',holdMs:100},{...good,id:'../escaped'}]) {
    writeFileSync(options.cuesPath,JSON.stringify({cues:[good,{...cue,id:cue.id??'02-bad'}]}));
    const input=readFileSync(options.cuesPath,'utf8');
    const r=spawnSync(process.execPath,['scripts/render-broll.mjs',options.cuesPath,options.outDir],{encoding:'utf8'});
    assert.notEqual(r.status,0,r.stdout);
    assert.equal(existsSync(options.outDir),false);
    assert.equal(readFileSync(options.cuesPath,'utf8'),input);
  }
}));
