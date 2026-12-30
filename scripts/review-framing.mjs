import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {snapshotFile} from './lib/render-record.mjs';
import {parseArgs,numberOption,writeEvidence,assertCurrent,checkEditorial,decisionReport,checkedProcess} from './lib/editorial-review.mjs';
import {FRAMING_VERSION,FRAMING_DEFAULTS,loadFaceCascade,faceCascadePath,sampleRange,framingCandidates,keptRect,displaySize} from './lib/framing.mjs';
import {assertSafeOutput} from './lib/guard.mjs';
import {profileFor} from '../src/profiles.ts';

// Measures where the face is in every selected shot and proposes a crop
// anchor for a cross-aspect render, with a proof frame per shot. It writes
// evidence only: no edit file is changed, no framing is chosen and no
// approval is recorded. See docs/FRAMING-REVIEW.md.

const FLAGS=['--check','--force','--out','--proof','--sample-fps','--detect-width','--min-neighbors','--report'];

function probeSource(source) {
  const meta=JSON.parse(checkedProcess('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type,width,height:stream_side_data=rotation:stream_tags=rotate','-of','json',source]).stdout);
  const video=meta.streams?.find(s=>s.codec_type==='video');
  if(!video)throw new Error('Framing review needs a source with a video stream.');
  const size=displaySize(video);
  const duration=Number(meta.format?.duration);
  if(!(size.width>0&&size.height>0)||!(duration>0))throw new Error('Source dimensions or duration are unreadable.');
  return {...size,duration};
}

// Two pictures per shot, because a crop cannot be judged from numbers: the
// source with the detected face and the proposed window drawn on it, and the
// vertical frame that window actually produces.
function proofFrames(candidate,{source,sourceWidth,sourceHeight,profile,dir,force}) {
  const mid=(candidate.start+candidate.end)/2;
  const at=+(candidate.signals.detected?Math.min(candidate.end-0.05,Math.max(candidate.start,mid)):mid).toFixed(3);
  const written=[];
  const sourceOut=path.join(dir,`${candidate.id}-source.jpg`);
  const filters=[];
  const thin=Math.max(3,Math.round(sourceWidth/480)),thick=Math.max(4,Math.round(sourceWidth/360));
  if(candidate.signals.centreX!==null&&candidate.signals.faceWidthPx) {
    const w=candidate.signals.faceWidthPx;
    filters.push(`drawbox=x=${Math.round(candidate.signals.centreX-w/2)}:y=${Math.round(candidate.signals.centreY-w/2)}:w=${w}:h=${w}:color=#00FF88:t=${thin}`);
  }
  if(candidate.proposed) {
    const r=keptRect(candidate.proposed,sourceWidth,sourceHeight,profile);
    filters.push(`drawbox=x=${r.x}:y=${r.y}:w=${r.width}:h=${r.height}:color=#FF3366:t=${thick}`);
  }
  filters.push('scale=960:-2');
  assertSafeOutput(sourceOut,{sources:[source],force});
  checkedProcess('ffmpeg',['-v','error','-ss',String(at),'-i',source,'-frames:v','1','-vf',filters.join(','),'-q:v','3','-y',sourceOut]);
  written.push({role:'source',file:sourceOut,time:at});
  if(candidate.proposed) {
    const verticalOut=path.join(dir,`${candidate.id}-${profile.id}.jpg`);
    const r=keptRect(candidate.proposed,sourceWidth,sourceHeight,profile);
    assertSafeOutput(verticalOut,{sources:[source],force});
    checkedProcess('ffmpeg',['-v','error','-ss',String(at),'-i',source,'-frames:v','1',
      '-vf',`crop=${r.width}:${r.height}:${r.x}:${r.y},scale=${profile.width}:${profile.height}:flags=lanczos`,'-q:v','3','-y',verticalOut]);
    written.push({role:profile.id,file:verticalOut,time:at});
  }
  return written;
}

async function generate(editPath,options) {
  const edit=JSON.parse(fs.readFileSync(editPath,'utf8').replace(/^﻿/,''));
  const source=edit.source;
  if(!source||!fs.existsSync(source))throw new Error(`Edit source not found: ${source}`);
  const profile=profileFor(edit.profile);
  const segments=edit.segments;
  if(!Array.isArray(segments)||!segments.length)throw new Error('The edit has no segments to frame.');
  const probe=probeSource(source);
  for(const segment of segments) {
    if(!(segment.in>=0)||!(segment.out>segment.in))throw new Error(`Segment ${segment.label??''} has an invalid range.`);
    if(segment.out>probe.duration+0.05)throw new Error(`Segment ${segment.label??''} ends past the source (${probe.duration.toFixed(2)} s).`);
  }

  const settings={
    ...FRAMING_DEFAULTS,
    sampleFps:numberOption(options['--sample-fps']??FRAMING_DEFAULTS.sampleFps,'sample-fps',0.2,10),
    detectWidth:Math.round(numberOption(options['--detect-width']??FRAMING_DEFAULTS.detectWidth,'detect-width',320,3840)),
    minNeighbors:Math.round(numberOption(options['--min-neighbors']??FRAMING_DEFAULTS.minNeighbors,'min-neighbors',1,10)),
  };
  const cascadeFile=faceCascadePath();
  const cascade=loadFaceCascade(cascadeFile);

  const run=async width=>{
    const out=[];
    for(const [index,segment] of segments.entries()) {
      process.stderr.write(`  shot ${index+1}/${segments.length} (${segment.label??'unlabeled'}) at ${width} px\r`);
      const {samples}=await sampleRange({source,from:segment.in,to:segment.out,cascade,
        sourceWidth:probe.width,sourceHeight:probe.height,settings:{...settings,detectWidth:width}});
      out.push(samples);
    }
    process.stderr.write('\n');
    return out;
  };
  const share=lists=>{
    const all=lists.flat();
    return all.length?all.filter(s=>s.faces.length).length/all.length:0;
  };

  let detectWidth=Math.min(settings.detectWidth,probe.width);
  let perSegment=await run(detectWidth);
  let escalated=false;
  // A small face - a picture-in-picture camera, or a wide shot - falls under
  // the cascade's 24 px window once the frame is scaled down. One retry at the
  // source width is cheaper than a framing decision made on no evidence.
  if(share(perSegment)<settings.escalateBelow&&detectWidth<probe.width) {
    console.log(`  Coverage ${(share(perSegment)*100).toFixed(0)}% at ${detectWidth} px; retrying at the source width ${probe.width} px.`);
    detectWidth=probe.width;
    perSegment=await run(detectWidth);
    escalated=true;
  }

  const candidates=framingCandidates({segments,perSegmentSamples:perSegment,
    sourceWidth:probe.width,sourceHeight:probe.height,profile,settings});

  const proofDir=options['--proof']??`${options['--out'].replace(/\.json$/i,'')}-proof`;
  fs.mkdirSync(proofDir,{recursive:true});
  const proof=candidates.flatMap(c=>proofFrames(c,{source,sourceWidth:probe.width,sourceHeight:probe.height,
    profile,dir:proofDir,force:!!options['--force']}).map(p=>({candidate:c.id,...p,file:path.resolve(p.file)})));

  const inputs={source:snapshotFile(source),cascade:snapshotFile(cascadeFile)};
  const review={
    schemaVersion:2,
    algorithmVersion:FRAMING_VERSION,
    kind:'framing',
    createdAt:new Date().toISOString(),
    inputs,
    ranges:segments.map(s=>({from:s.in,to:s.out})),
    settings:{...settings,detectWidth,escalated},
    source:{width:probe.width,height:probe.height,rotated:probe.rotated,durationSec:+probe.duration.toFixed(3)},
    profile:{id:profile.id,width:profile.width,height:profile.height},
    proof,
    candidates,
    note:'A detected face is where a person is, not what the shot is about. Nothing here crops anything: look at every proof frame, especially the vertical one, before recording a decision. Low coverage, an inset face-cam and a moving subject all need a human choice.',
  };
  assertCurrent(inputs);
  writeEvidence(options['--out'],review,{sources:[source,editPath,cascadeFile],force:!!options['--force']});
  const byKind=candidates.reduce((acc,c)=>({...acc,[c.kind]:(acc[c.kind]??0)+1}),{});
  console.log(`${candidates.length} shots measured -> ${options['--out']}`);
  console.log(`  ${Object.entries(byKind).map(([k,n])=>`${k}: ${n}`).join(', ')}`);
  console.log(`  Proof frames in ${path.resolve(proofDir)}. No framing was chosen and no approval was recorded.`);
}

try {
  const {options:o,positional:p}=parseArgs(process.argv.slice(2),FLAGS);
  if(o['--check']) {
    if(p.length!==2)throw new Error('Usage: pnpm framing:review --check <framing-review.json> <framing-decisions.json> [--report file.md]');
    const result=checkEditorial(p[0],p[1],{kind:'framing'});
    if(o['--report'])writeEvidence(o['--report'],decisionReport(...p),{sources:[...p,...Object.values(result.inputs).map(x=>x.path)],force:!!o['--force'],text:true});
    console.log(`${result.status.toUpperCase()}: ${result.candidates} shots accounted for; ${result.unresolved.length} unresolved. No human approval implied.`);
  } else {
    if(p.length!==1||!o['--out'])throw new Error('Usage: pnpm framing:review <edit.json> --out <framing-review.json> [--proof dir] [--sample-fps 2] [--detect-width 960]');
    await generate(p[0],o);
  }
} catch(error){console.error(`Framing review failed: ${error.message}`);process.exitCode=2;}
