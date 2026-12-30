// Spectrogram sheets of every cut edge, for the editor to inspect before a
// preview. Energy QC and transcription both miss words cut at a quiet consonant
// (docs/CUT-QC.md). Writes pictures only: it judges and approves nothing.
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {assertSafeOutput} from './lib/guard.mjs';

const BEFORE=0.6,SPAN=1.5,W=600,H=160,COLS=3,ROWS=6,PARALLEL=6;
const USAGE='Usage: pnpm cuts:sheet <master.cuts.json> [outDir] [--force]';

// Edges that remove audio, in clip order, with their time on the master.
export function sheetEdges(clips) {
  if(!Array.isArray(clips)||!clips.length||clips.some(c=>!Number.isFinite(c.in)||!Number.isFinite(c.out)||c.in<0||c.out<=c.in))throw new Error('The cuts file needs clips with valid in and out times.');
  const edges=[];let master=0;
  clips.forEach((clip,i)=>{
    const length=clip.out-clip.in,near=(a,b)=>b!==undefined&&Math.abs(a-b)<0.0005;
    if(clip.in>0&&!near(clip.in,clips[i-1]?.out))edges.push({clip:i+1,side:'in',source:clip.in,master});
    if(!near(clip.out,clips[i+1]?.in))edges.push({clip:i+1,side:'out',source:clip.out,master:master+length});
    master+=length;
  });
  return edges;
}

const run=args=>new Promise((resolve,reject)=>{
  const child=spawn('ffmpeg',['-v','error','-y',...args],{windowsHide:true});let err='';
  child.stderr.on('data',d=>err+=d);child.once('error',reject);
  child.once('close',code=>code?reject(new Error(`FFmpeg failed: ${err.trim().slice(0,400)}`)):resolve());
});

async function main() {
  const args=process.argv.slice(2),positional=[];let force=false;
  for(let i=0;i<args.length;i++) {
    if(args[i]==='--force')force=true;
    else if(args[i].startsWith('--'))throw new Error(`Unknown option ${args[i]}. ${USAGE}`);
    else positional.push(args[i]);
  }
  const [cutsPath,outArg]=positional;
  if(!cutsPath||positional.length>2)throw new Error(USAGE);
  const cuts=JSON.parse(readFileSync(cutsPath,'utf8'));
  if(typeof cuts.source!=='string'||!existsSync(cuts.source))throw new Error('The source video named in the cuts file is missing.');
  const edges=sheetEdges(cuts.clips);
  if(!edges.length){console.log('No edge removes audio; nothing to inspect.');return;}
  const name=path.basename(cutsPath).replace(/(\.cuts)?\.json$/i,'');
  const outDir=path.resolve(outArg??path.join('out','cut-sheets',name));
  const perSheet=COLS*ROWS,sheets=Array.from({length:Math.ceil(edges.length/perSheet)},(_,i)=>path.join(outDir,`${name}-edges-${String(i+1).padStart(2,'0')}.png`));
  for(const file of sheets) {
    assertSafeOutput(file,{sources:[cutsPath,cuts.source],force});
    if(existsSync(file)&&!force)throw new Error(`${file} exists; use a new folder or --force.`);
  }
  const font=process.env.WINDIR?`fontfile='${path.join(process.env.WINDIR,'Fonts','arial.ttf').replaceAll('\\','/').replace(':','\\:')}':`:'';
  const work=mkdtempSync(path.join(tmpdir(),'cut-sheets-'));
  try {
    let next=0;
    const tile=async()=>{
      while(next<edges.length) {
        const n=next++,edge=edges[n],start=Math.max(0,edge.source-BEFORE),x=Math.round((edge.source-start)/SPAN*W);
        const kept=edge.side==='in'?`x=${x}:w=${W-x}`:`x=0:w=${Math.max(1,x)}`;
        const title=String(cuts.clips[edge.clip-1].label??'').replace(/[^\p{L}\p{N} .-]/gu,'').slice(0,28);
        const label=`${edge.clip} ${edge.side}  ${title}   preview ${edge.master.toFixed(2)}s   raw ${edge.source.toFixed(2)}s`;
        // Pad so a window that runs past the end of the source keeps its scale.
        await run(['-ss',String(start),'-t',String(SPAN),'-i',cuts.source,'-vn','-lavfi',
          `aformat=channel_layouts=mono,aresample=16000,apad=whole_dur=${SPAN},highpass=f=150,highpass=f=150,showspectrumpic=s=${W}x${H}:legend=0:scale=log:stop=6000:gain=6:drange=70:color=viridis,`+
          `drawbox=x=${x}:y=0:w=2:h=${H}:color=red:t=fill,drawbox=${kept}:y=${H-6}:h=6:color=lime:t=fill,`+
          `drawtext=${font}text='${label}':fontsize=17:fontcolor=white:box=1:boxcolor=black:x=3:y=3`,
          '-frames:v','1',path.join(work,`${String(n).padStart(4,'0')}.png`)]);
      }
    };
    await Promise.all(Array.from({length:PARALLEL},tile));
    mkdirSync(outDir,{recursive:true});
    for(const [i,file] of sheets.entries())await run(['-start_number',String(i*perSheet),'-i',path.join(work,'%04d.png'),'-vf',`tile=${COLS}x${ROWS}:padding=4:color=white`,'-frames:v','1',file]);
  } finally {rmSync(work,{recursive:true,force:true});}
  console.log(`${edges.length} edges on ${sheets.length} sheets. Look at every one before showing a preview:\n${sheets.join('\n')}`);
}

if(import.meta.main)main().catch(error=>{console.error(`Cut sheets failed: ${error.message}`);process.exitCode=1;});
