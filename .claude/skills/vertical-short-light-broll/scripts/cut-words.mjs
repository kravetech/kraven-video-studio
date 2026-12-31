// Finds words that a clip edge cuts through, by comparing every edge with the
// word timings of the RAW recording. A transcript of the edited master cannot
// show this: Whisper writes the whole word from its first syllable.
//
// SUSPECT  the planned first/last word of the clip continues past the edge
// UNSURE   the raw transcript has another word there, and it continues past the edge
//
// It reads the raw Whisper JSON and the 16 kHz WAV beside it (pnpm transcribe
// writes both), so it takes about a second. Many flagged edges turn out whole; it
// says where to look first. It approves nothing and replaces neither cuts:sheet
// nor listening.
//
// Usage: node .claude/skills/vertical-short-light-broll/scripts/cut-words.mjs <edit.json> <master.cuts.json> <raw.json>
// Exit code: 0 nothing flagged, 1 edges flagged, 2 the check could not run.
import {readFileSync} from 'node:fs';

const LOST=0.06;      // seconds of the word on the removed side that count as a cut
const LEAD_DB=18;     // a word start before an in edge must be this close to speech level
const RUNS_DB=12;     // same, for a word the raw transcript hears differently
const RATE=16000;

const norm=w=>w.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,'');
const near=(a,b)=>b!==undefined&&Math.abs(a-b)<0.001;

// Taglish spelling varies between passes ("eto"/"ito"), so allow small differences.
function same(a,b) {
  if(a===b)return true;
  let row=Array.from({length:b.length+1},(_,j)=>j);
  for(let i=1;i<=a.length;i++) {
    const next=[i];
    for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    row=next;
  }
  return row[b.length]<=(Math.max(a.length,b.length)>=6?2:a.length>2&&b.length>2?1:0);
}

function readWav(file) {
  const buf=readFileSync(file);
  if(buf.toString('latin1',0,4)!=='RIFF')throw new Error(`${file} is not a WAV file.`);
  let at=12,format;
  while(at+8<=buf.length) {
    const id=buf.toString('latin1',at,at+4),size=buf.readUInt32LE(at+4);
    if(id==='fmt ')format={channels:buf.readUInt16LE(at+10),rate:buf.readUInt32LE(at+12),bits:buf.readUInt16LE(at+22)};
    if(id==='data') {
      if(format?.channels!==1||format.rate!==RATE||format.bits!==16)throw new Error(`${file} must be 16 kHz mono 16-bit, as pnpm transcribe writes it.`);
      const count=Math.min(size,buf.length-at-8)>>1,samples=new Float32Array(count);
      // Two high-pass stages at 200 Hz: wind and handling noise are not speech.
      const k=Math.exp(-2*Math.PI*200/RATE);let x1=0,y1=0,x2=0,y2=0;
      for(let i=0;i<count;i++) {
        const x=buf.readInt16LE(at+8+i*2)/32768,y=k*(y1+x-x1),z=k*(y2+y-x2);
        x1=x;y1=y;x2=y;y2=z;samples[i]=z;
      }
      return samples;
    }
    at+=8+size+(size%2);
  }
  throw new Error(`${file} has no audio data.`);
}

export function findCutWords({segments,clips,words,samples}) {
  const level=t=>{
    const from=Math.max(0,Math.round(t*RATE)),to=Math.min(samples.length,from+RATE*0.02);let sum=0;
    for(let i=from;i<to;i++)sum+=samples[i]**2;
    return 10*Math.log10(sum/(RATE*0.02)+1e-12);
  };
  const loudest=(edge,side,removed,ms)=>{
    const forward=(side==='out')===removed;
    return Math.max(...Array.from({length:ms/20},(_,n)=>level(forward?edge+n*0.02:edge-(n+1)*0.02)));
  };
  const flags=[];let master=0,edges=0;
  clips.forEach((clip,i)=>{
    const index=clip.segment??i,planned=(segments[index]?.words??'').split(/\s+/).map(norm).filter(Boolean);
    if(!planned.length)throw new Error(`Segment ${index+1} has no planned words to check against.`);
    for(const side of ['in','out']) {
      const x=clip[side],neighbour=clips[side==='in'?i-1:i+1];
      if(near(x,side==='in'?neighbour?.out:neighbour?.in))continue; // nothing removed here
      edges++;
      // Pause tightening splits a segment, so an inner edge may touch any of its words.
      const inner=neighbour!==undefined&&(neighbour.segment??(side==='in'?i-1:i+1))===index;
      const wanted=inner?planned:[side==='in'?planned[0]:planned.at(-1)];
      const word=words.find(w=>w.from<x-0.001&&w.to>x+0.001);
      if(!word)continue;
      const lost=side==='out'?word.to-x:x-word.from;
      if(lost<LOST)continue;
      const gap=ms=>loudest(x,side,false,200)-loudest(x,side,true,ms);
      const isPlanned=wanted.some(w=>same(w,norm(word.text)));
      let kind;
      // Whisper stretches a word's start back over the silence before it, so an
      // in edge also needs real sound right before the cut.
      if(isPlanned&&(side==='out'||gap(60)<LEAD_DB))kind='SUSPECT';
      else if(!isPlanned&&gap(60)<RUNS_DB) {
        // Unsure only when the planned edge word is nowhere near this edge.
        const close=words.some(w=>wanted.some(p=>same(p,norm(w.text)))&&(side==='out'?w.to>x-0.35&&w.to<=x+LOST:w.from<x+0.35&&w.from>=x-LOST));
        if(!close)kind='UNSURE';
      }
      if(!kind)continue;
      const around=words.filter(w=>w.to>x-1.2&&w.from<x+1.2).map(w=>w===word?`[${w.text}]`:w.text).join(' ');
      flags.push({kind,clip:i+1,side,label:clip.label??'',masterSec:master+(side==='out'?clip.out-clip.in:0),sourceSec:x,
        planned:inner?word.text:wanted[0],heard:word.text,lostMs:Math.round(lost*1000),wordFrom:word.from,wordTo:word.to,around});
    }
    master+=clip.out-clip.in;
  });
  return {edges,flags};
}

function main() {
  const [editPath,cutsPath,rawPath,...extra]=process.argv.slice(2);
  if(!rawPath||extra.length)throw new Error('Usage: cut-words.mjs <edit.json> <master.cuts.json> <raw.json>');
  const json=file=>JSON.parse(readFileSync(file,'utf8'));
  const {segments}=json(editPath),{clips}=json(cutsPath),raw=json(rawPath).transcription;
  if(!Array.isArray(segments)||!Array.isArray(clips)||!clips.length)throw new Error('The edit needs segments and the cuts file needs clips.');
  if(!Array.isArray(raw))throw new Error(`${rawPath} is not a Whisper transcript. Use <name>.json from pnpm transcribe, not <name>.captions.json.`);
  const words=raw.map(w=>({text:w.text.trim(),from:w.offsets.from/1000,to:w.offsets.to/1000})).filter(w=>norm(w.text));
  const samples=readWav(rawPath.replace(/\.json$/i,'.wav')),length=samples.length/RATE;
  if(clips.some(c=>c.out>length+0.1))throw new Error(`The cuts go past the end of the raw audio (${length.toFixed(1)} s). Is this the transcript of the same recording?`);
  const {edges,flags}=findCutWords({segments,clips,words,samples});
  const count=kind=>flags.filter(f=>f.kind===kind).length;
  console.log(`${edges} edges checked: ${count('SUSPECT')} suspect, ${count('UNSURE')} unsure.`);
  for(const f of flags) {
    console.log(`${f.kind.padEnd(8)} clip ${f.clip} ${f.side}  preview ${f.masterSec.toFixed(2)}s  raw ${f.sourceSec.toFixed(3)}s  "${f.planned}"${f.kind==='UNSURE'?` planned, raw hears "${f.heard}"`:''}: ${f.lostMs} ms past the cut, word is ${f.wordFrom.toFixed(2)}-${f.wordTo.toFixed(2)}s  (${f.label})`);
    console.log(`         ${f.around}`);
  }
  if(flags.length)console.log('Look at each one on its cuts:sheet tile. Move the edge, or note why the word is whole.');
  process.exitCode=flags.length?1:0;
}

if(import.meta.main)try{main();}catch(error){console.error(`Cut-word check failed: ${error.message}`);process.exitCode=2;}
