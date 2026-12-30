import './isolate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {snapshotFile} from '../scripts/lib/render-record.mjs';
import {checkEditorial,framingForEdit} from '../scripts/lib/editorial-review.mjs';
import {loadCascade,detectFaces} from '../scripts/lib/face-detect.mjs';
import {FRAMING_VERSION,FRAMING_DEFAULTS,cropGeometry,anchorForFace,keptRect,displaySize,
  shotSignals,framingCandidates,candidateForSegment,resolveSegmentFraming} from '../scripts/lib/framing.mjs';
import {PROFILES} from '../src/profiles.ts';

const vertical=PROFILES['vertical-1080'];
const temp=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'framing-test-'));
  t.after(()=>{const resolved=path.resolve(dir);if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!path.basename(resolved).startsWith('framing-test-'))throw new Error('Unsafe test cleanup.');fs.rmSync(resolved,{recursive:true,force:true});});
  return dir;
};

// A one-stage cascade whose only feature is area-balanced the way every
// trained Haar feature is: the enclosing rectangle against its top half.
const syntheticCascade=()=>loadCascade(`<?xml version="1.0"?>
<opencv_storage><cascade type_id="opencv-cascade-classifier"><stageType>BOOST</stageType>
<featureType>HAAR</featureType><height>24</height><width>24</width>
<stageParams><maxWeakCount>1</maxWeakCount></stageParams>
<featureParams><maxCatCount>0</maxCatCount></featureParams><stageNum>1</stageNum>
<stages><_><maxWeakCount>1</maxWeakCount><stageThreshold>0.</stageThreshold><weakClassifiers>
<_><internalNodes>0 -1 0 -2.0000000000000000e-01</internalNodes>
<leafValues>1. -1.</leafValues></_></weakClassifiers></_></stages>
<features><_><rects><_>0 0 24 24 -1.</_><_>0 0 24 12 2.</_></rects></_></features>
</cascade></opencv_storage>`);

test('the cascade reader accepts a stump cascade and refuses anything it would mis-evaluate',()=>{
  const cascade=syntheticCascade();
  assert.equal(cascade.windowWidth,24);
  assert.equal(cascade.features,1);
  assert.equal(cascade.stumps,1);
  assert.throws(()=>loadCascade('<nope/>'),/Not an OpenCV cascade/);
  assert.throws(()=>loadCascade('<opencv_storage><stageType>LBP</stageType></opencv_storage>'),/stageType/);
});

// The bug this guards: scaling a feature's rectangles to whole pixels breaks
// the trained area ratio, so the feature stops reading zero on a flat patch
// and every window shifts by a constant. Detection then depends on overall
// brightness, and at scales above 1 the cascade rejects everything.
const brightnessInvariant=(cascade,options)=>{
  const width=220,height=160;
  const base=new Uint8Array(width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    // Texture with light and dark bands at several sizes, so windows at more
    // than one scale have something to fire on.
    base[y*width+x]=Math.min(200,40+((x*7+y*13)%90)+(y<height/2?0:45));
  }
  const brighter=base.map(v=>Math.min(255,v+40));
  const before=detectFaces(base,width,height,cascade,options);
  const after=detectFaces(brighter,width,height,cascade,options);
  return {before,after};
};

test('feature values stay brightness-invariant at every scale, so detections do not depend on exposure',()=>{
  const {before,after}=brightnessInvariant(syntheticCascade(),{minSize:24,maxSize:96,minNeighbors:1});
  assert.ok(before.length>0,'the synthetic pattern should fire at least once');
  assert.deepEqual(after,before);
});

test('the installed cascade, when present, is also brightness-invariant across scales',t=>{
  let file;
  try{file=JSON.parse(fs.readFileSync(process.env.STUDIO_CONFIG,'utf8').replace(/^﻿/,'')).tools?.faceCascade;}catch{file=undefined;}
  if(!file||!fs.existsSync(file))return t.skip('pinned face cascade not provisioned');
  const cascade=loadCascade(fs.readFileSync(file,'utf8'));
  assert.equal(cascade.windowWidth,24);
  assert.ok(cascade.stages>=10&&cascade.stumps>=100,'a real cascade has many stages and stumps');
  const {before,after}=brightnessInvariant(cascade,{minSize:24,maxSize:96,minNeighbors:1});
  assert.deepEqual(after,before);
});

test('detectFaces refuses a frame that does not match its declared size',()=>{
  assert.throws(()=>detectFaces(new Uint8Array(10),100,100,syntheticCascade()),/expected 10000/);
});

test('a 16:9 source into 9:16 keeps 608 px of width and has no vertical freedom',()=>{
  const g=cropGeometry(1920,1080,vertical);
  assert.equal(Math.round(g.keepWidth),608);
  assert.equal(Math.round(g.keepHeight),1080);
  assert.ok(Math.abs(g.rangeY)<1,'a 1080-tall source exactly fills a 1920-tall frame');
  assert.ok(g.rangeX>2000);
  // A face on the centre line puts the crop in the middle; one at the right
  // edge pins it right, and nothing ever leaves the frame.
  assert.ok(Math.abs(anchorForFace({centreX:960,centreY:540,sourceWidth:1920,sourceHeight:1080,profile:vertical}).x-0.5)<0.01);
  assert.equal(anchorForFace({centreX:1900,centreY:540,sourceWidth:1920,sourceHeight:1080,profile:vertical}).x,1);
  assert.equal(anchorForFace({centreX:10,centreY:540,sourceWidth:1920,sourceHeight:1080,profile:vertical}).x,0);
  assert.equal(anchorForFace({centreX:960,centreY:540,sourceWidth:1920,sourceHeight:1080,profile:vertical}).y,null);
  const rect=keptRect({mode:'fill',x:0.5},1920,1080,vertical);
  assert.equal(rect.width,608);
  assert.equal(rect.height,1080);
  assert.ok(rect.x>600&&rect.x<700);
});

test('rotated footage is measured as displayed, not as stored',()=>{
  assert.deepEqual(displaySize({width:1920,height:1080,side_data_list:[{rotation:-90}]}),{width:1080,height:1920,rotated:true});
  assert.deepEqual(displaySize({width:1920,height:1080}),{width:1920,height:1080,rotated:false});
});

const samples=(count,make)=>Array.from({length:count},(_,i)=>({time:i/2,faces:make(i)}));
const face=(cx,width=300)=>[{x:cx-width/2,y:400,width,height:width,neighbors:6}];

test('a steady, frame-filling face becomes a plain anchor proposal',()=>{
  const [candidate]=framingCandidates({
    segments:[{label:'Hook',in:0,out:10}],
    perSegmentSamples:[samples(20,()=>face(700))],
    sourceWidth:1920,sourceHeight:1080,profile:vertical,settings:FRAMING_DEFAULTS});
  assert.equal(candidate.kind,'anchor');
  assert.equal(candidate.id,'f-001');
  assert.equal(candidate.signals.coverage,1);
  assert.ok(candidate.proposed.x>0&&candidate.proposed.x<1);
  assert.equal(candidate.proposed.mode,'fill');
});

test('a small inset face-cam is reported as an inset, never as a confident anchor',()=>{
  const [candidate]=framingCandidates({
    segments:[{label:'Screen demo',in:0,out:10}],
    perSegmentSamples:[samples(20,()=>face(1726,62))],
    sourceWidth:1920,sourceHeight:1080,profile:vertical,settings:FRAMING_DEFAULTS});
  assert.equal(candidate.kind,'face-inset');
  assert.match(candidate.note,/picture-in-picture/);
  assert.ok(candidate.signals.faceWidthFraction<0.04);
});

test('too few detections, a moving subject and a second face each stay a human decision',()=>{
  const build=(make,label)=>framingCandidates({segments:[{label,in:0,out:10}],perSegmentSamples:[samples(20,make)],
    sourceWidth:1920,sourceHeight:1080,profile:vertical,settings:FRAMING_DEFAULTS})[0];
  assert.equal(build(i=>(i<4?face(900):[]),'Sparse').kind,'low-coverage');
  assert.equal(build(()=>[...face(900),{x:200,y:400,width:300,height:300,neighbors:5}],'Two').kind,'multi-face');
  // Moving across more than a quarter of the 608 px kept width.
  assert.equal(build(i=>face(700+i*20),'Walking').kind,'drift');
  assert.equal(build(()=>[],'Nobody').proposed,null);
});

test('shot signals describe coverage and movement without inventing a face',()=>{
  const signals=shotSignals({samples:samples(10,i=>(i%2?face(900):[])),sourceWidth:1920,sourceHeight:1080,profile:vertical});
  assert.equal(signals.samples,10);
  assert.equal(signals.detected,5);
  assert.equal(signals.coverage,0.5);
  const empty=shotSignals({samples:samples(4,()=>[]),sourceWidth:1920,sourceHeight:1080,profile:vertical});
  assert.equal(empty.centreX,null);
  assert.equal(empty.driftPx,null);
});

test('decisions choose the framing; an accepted shot uses the measured anchor and an adjusted one does not',()=>{
  const candidate={id:'f-001',proposed:{mode:'fill',x:0.8}};
  assert.deepEqual(resolveSegmentFraming(candidate,{id:'f-001',decision:'accept',reason:'ok'}),{mode:'fill',x:0.8});
  assert.deepEqual(resolveSegmentFraming(candidate,{id:'f-001',decision:'adjust',reason:'ok',x:0.2}),{mode:'fill',x:0.2});
  assert.deepEqual(resolveSegmentFraming(candidate,{id:'f-001',decision:'fit',reason:'ok'}),{mode:'fit'});
  assert.throws(()=>resolveSegmentFraming(candidate,{id:'f-001',decision:'review',reason:'ok'}),/unresolved/);
  assert.throws(()=>resolveSegmentFraming(candidate,undefined),/No framing decision/);
  assert.throws(()=>resolveSegmentFraming(candidate,{id:'f-001',decision:'adjust',reason:'ok'}),/no x between 0 and 1/);
  assert.throws(()=>resolveSegmentFraming({id:'f-002',proposed:null},{id:'f-002',decision:'accept',reason:'ok'}),/no anchor could be measured/);
});

test('a segment that moved since the review cannot silently inherit another shot framing',()=>{
  const candidates=[{id:'f-001',start:0,end:10},{id:'f-002',start:12,end:20}];
  assert.equal(candidateForSegment(candidates,{in:12,out:20}).id,'f-002');
  assert.throws(()=>candidateForSegment(candidates,{in:12,out:21}),/Segments changed since the framing review/);
});

// The recorded-evidence contract, shared with take and pacing review.
function reviewFixture(t,{decision='accept',visual=true,extra={}}={}) {
  const dir=temp(t);
  const source=path.join(dir,'source.mov');
  fs.writeFileSync(source,'not really a movie, but a stable fingerprint');
  const review=path.join(dir,'review.json'),decisions=path.join(dir,'decisions.json');
  const candidates=framingCandidates({segments:[{label:'One',in:0,out:10}],
    perSegmentSamples:[samples(20,()=>face(700))],sourceWidth:1920,sourceHeight:1080,profile:vertical,settings:FRAMING_DEFAULTS});
  fs.writeFileSync(review,JSON.stringify({schemaVersion:2,algorithmVersion:FRAMING_VERSION,kind:'framing',
    inputs:{source:snapshotFile(source)},ranges:[{from:0,to:10}],candidates}));
  fs.writeFileSync(decisions,JSON.stringify({reviewSha256:snapshotFile(review).sha256,
    decidedBy:'Synthetic fixture only',
    ...(visual?{visualReview:{status:'complete',notes:'Synthetic regression; no owner inspection.'}}:{}),
    decisions:[{id:'f-001',decision,reason:'Synthetic regression; no owner approval.',...extra}]}));
  return {dir,source,review,decisions};
}

test('framing review passes its own contract and binds to the footage it measured',t=>{
  const f=reviewFixture(t);
  const result=checkEditorial(f.review,f.decisions,{kind:'framing'});
  assert.equal(result.status,'pass');
  assert.equal(result.kind,'framing');
  fs.appendFileSync(f.source,'changed');
  assert.throws(()=>checkEditorial(f.review,f.decisions,{kind:'framing'}),/Changed editorial input/);
});

test('framing decisions need a framing action, an inspected picture and an anchor when adjusted',t=>{
  assert.throws(()=>checkEditorial(...Object.values(reviewFixture(t,{decision:'keep'})).slice(2),{kind:'framing'}),/accept, adjust, fit, review/);
  assert.throws(()=>{const f=reviewFixture(t,{visual:false});checkEditorial(f.review,f.decisions,{kind:'framing'});},/visual inspection of the proof frames/);
  assert.throws(()=>{const f=reviewFixture(t,{decision:'adjust'});checkEditorial(f.review,f.decisions,{kind:'framing'});},/needs x between 0 and 1/);
  const ok=reviewFixture(t,{decision:'adjust',extra:{x:0.25}});
  assert.equal(checkEditorial(ok.review,ok.decisions,{kind:'framing'}).status,'pass');
});

test('an unresolved shot keeps the master a preview and blocks a final render',t=>{
  const f=reviewFixture(t,{decision:'review'});
  assert.equal(checkEditorial(f.review,f.decisions,{kind:'framing'}).status,'needs-review');
  const edit={source:f.source,segments:[{in:0,out:10}],framingReview:f.review,framingDecisions:f.decisions};
  assert.equal(framingForEdit(edit).status,'needs-review');
  assert.throws(()=>framingForEdit(edit,{final:true}),/Unresolved/);
  assert.throws(()=>framingForEdit({source:f.source,segments:[]}),/required before assembly/);
});
