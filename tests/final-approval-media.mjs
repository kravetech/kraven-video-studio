import './isolate.mjs';
// One approval, end to end, on generated media: flagged cuts and an unapproved
// transcript render once with --for-approval, the CLI cannot release them, and
// only the dashboard request that carries the prepared package's token can.
// The approvals here are synthetic test data, never a person's consent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {syntheticTake} from './editorial-media.mjs';
import {sha256File} from '../scripts/lib/package.mjs';
import {openProject,saveRevision} from '../scripts/lib/review-studio.mjs';
import {preparePackage} from '../scripts/review-package.mjs';
import {startReview} from '../scripts/review.mjs';
import {nextEvent} from '../scripts/review-wait.mjs';

const work=path.join(process.env.KVS_TEST_RUN_DIR,'final-approval');
const dir=path.join(work,'Edited','Demo'),upload=path.join(work,'For Upload');
fs.mkdirSync(dir,{recursive:true});
const run=(command,args,expected=0)=>{
  const r=spawnSync(command,args,{encoding:'utf8',maxBuffer:32*1024*1024});
  assert.equal(r.status===0,expected===0,`${command} ${args.join(' ')}\n${r.stdout}\n${r.stderr}`);return r;
};
const node=(script,args,expected)=>run(process.execPath,[script,...args],expected);
const json=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2));
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const source=path.join(work,'source.mp4'),master=path.join(work,'master.mp4'),editPath=path.join(work,'edit.json'),caps=path.join(work,'captions.json');
run('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=1080x1920:rate=30:duration=6','-f','lavfi','-i','sine=frequency=440:duration=6','-af','loudnorm=I=-14:TP=-1.5:LRA=11','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-shortest',source]);
const words='One two three four five six seven eight nine ten';
const fixed={tighten:false,snapIn:[0,0],snapOut:[0,0],zoom:1};
const edit={source,profile:'vertical-1080',title:'One approval test',segments:[{label:'a',in:.5,out:2,words:'One two',...fixed},{label:'b',in:3,out:4.5,words:'six seven',...fixed}],
  post:{hook:'Ready to test?',lines:['Synthetic fixture only.','Review every output.'],closing:'Check before delivery.',hashtags:['#VideoStudio','#Testing','#Workflow']},...syntheticTake(source,work,'demo',words)};
json(editPath,edit);
assert.match(node('scripts/assemble-cut.mjs',[editPath,master],1).stderr,/Loudness flags at clip-1-in/);
const cuts=read(path.join(work,'master.cuts.json'));
json(caps,{captions:['One','two','six','seven'].map((text,i)=>({text,startMs:200+i*650,endMs:600+i*650,timestampMs:400+i*650,confidence:null})),review:{status:'needs-review'}});
const video=path.join(dir,'Demo.mp4'),render=[master,caps,'--edit',editPath,'--out',video,'--concurrency','2'];
node('scripts/render-final.mjs',render,1);
assert.equal(fs.existsSync(video),false,'an unapproved render without the flag must not deliver a file');
node('scripts/render-final.mjs',[...render,'--for-approval']);
assert.equal(read(path.join(dir,'Demo - render.json')).approval,'pending');
node('scripts/captions-to-srt.mjs',[caps,path.join(dir,'Demo.srt'),'--video',video,'--for-approval']);
node('scripts/make-post.mjs',[editPath,caps,'--out',path.join(dir,'Demo - post.txt'),'--for-approval']);
node('scripts/make-cover.mjs',[master,'--title','ONE|STOP','--at','1','--out',path.join(dir,'Demo-Cover.jpg')]);
for(const ext of ['cuts.json','edl'])fs.copyFileSync(path.join(work,'master.'+ext),path.join(dir,'Demo.'+ext));
json(path.join(dir,'Demo - project.json'),{...edit,master,fps:cuts.fps,masterDurationSec:cuts.masterDurationSec});
fs.writeFileSync(path.join(dir,'Demo - editing summary.md'),'Synthetic test only.\n');
node('scripts/validate-package.mjs',[dir,'--captions',caps]);
const validation=read(path.join(dir,'validation.json'));
assert.ok(validation.awaitingApproval.transcript.textHash);
assert.equal(validation.awaitingApproval.cutEdges.length,4);
assert.equal(validation.pacingReview,undefined);
// No command-line route around the owner.
assert.match(node('scripts/release.mjs',[dir,'--approved-by','Synthetic','--upload-dir',upload],1).stderr,/awaits the owner's final approval/);
assert.match(node('scripts/release.mjs',[dir,'--approved-by','Synthetic','--upload-dir',upload,'--review-validation',sha256File(path.join(dir,'validation.json'))],1).stderr,/awaits the owner's final approval/);
// A plain render record cannot carry an unapproved transcript.
const recordPath=path.join(dir,'Demo - render.json'),record=fs.readFileSync(recordPath,'utf8');
const plain=JSON.parse(record);delete plain.approval;json(recordPath,plain);
node('scripts/validate-package.mjs',[dir,'--captions',caps],1);
fs.writeFileSync(recordPath,record);node('scripts/validate-package.mjs',[dir,'--captions',caps]);

const root=path.join(work,'jobs'),job=path.join(root,'demo');fs.mkdirSync(job,{recursive:true});
fs.copyFileSync(source,path.join(job,'proxy.mp4'));fs.copyFileSync(path.join(dir,'Demo-Cover.jpg'),path.join(job,'c.jpg'));
json(path.join(job,'words.json'),{captions:words.split(' ').map((text,i)=>({text,startMs:300+i*500,endMs:750+i*500}))});
json(path.join(job,'review.json'),{title:'Demo',video:'proxy.mp4',transcript:'words.json',hooks:[{id:'H1',in:.5,out:2,words:'One two'}],covers:[{id:'C1',file:'c.jpg',at:1,title:'One stop'}],edit:{source,profile:'vertical-1080',segments:[{in:3,out:4.5,words:'six seven'}]}});
const opened=openProject(job);saveRevision(opened,{version:opened.version,base:0,...opened.initial});
preparePackage(job,dir,upload);
const {server,url}=await startReview(root);
try {
  const api=url+'projects/demo/',origin=new URL(url).origin;
  const post=(action,body)=>fetch(api+action,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
  let data=await (await fetch(api)).json();
  assert.deepEqual(data.release.joins,[1500]);
  assert.equal(data.release.captions[0].text.toLowerCase().includes('one'),true);
  assert.match(data.release.post,/Ready to test\?/);
  // Saving unchanged choices leaves the prepared final in place.
  data=await (await post('save',{...data.selection,version:data.version,base:1})).json();
  assert.equal(data.history.length,1);assert.ok(data.release);
  // A change request reaches the assistant once and approves nothing.
  assert.equal(data.stage,'approve');assert.equal(nextEvent(job),null);
  assert.equal((await post('changes',{token:data.release.token,note:'  '})).status,400);
  assert.equal((await post('changes',{token:'wrong',note:'Fix'})).status,409);
  const asked=await (await post('changes',{token:data.release.token,note:'0:01 Fix this cut'})).json();
  assert.equal(asked.stage,'changes');assert.equal(asked.change.note,'0:01 Fix this cut');
  assert.equal(nextEvent(job).note,'0:01 Fix this cut');assert.equal(nextEvent(job),null);
  assert.equal(fs.existsSync(path.join(upload,'Demo')),false);
  assert.equal((await post('release',{token:'wrong',reviewer:'Synthetic'})).status,409);
  assert.equal((await post('release',{token:data.release.token,reviewer:' '})).status,400);
  assert.equal(fs.existsSync(path.join(upload,'Demo')),false);
  const held=await post('release',{token:data.release.token,reviewer:'Synthetic QA'});
  assert.equal(held.status,409);assert.equal(fs.existsSync(path.join(upload,'Demo')),false);
  await post('changes',{token:data.release.token,note:'Second note'});
  await post('changes',{token:data.release.token,note:'Third note'});
  assert.equal(nextEvent(job).note,'Second note');assert.equal(nextEvent(job).note,'Third note');
  preparePackage(job,dir,upload);
  data=await (await fetch(api)).json();
  // A package that changed after preparation is refused.
  const postFile=path.join(dir,'Demo - post.txt'),original=fs.readFileSync(postFile);
  fs.appendFileSync(postFile,'changed');
  assert.equal((await post('release',{token:data.release.token,reviewer:'Synthetic'})).status,409);
  fs.writeFileSync(postFile,original);
  const released=await post('release',{token:data.release.token,reviewer:'Synthetic test fixture'});
  assert.equal(released.status,200,await released.clone().text());
  const manifest=read(path.join(upload,'Demo','manifest.json'));
  assert.equal(sha256File(path.join(upload,'Demo','Demo.mp4')),sha256File(video));
  assert.deepEqual(manifest.approval,{method:'review-studio-final',covers:['captions','cuts','cover','post','package'],transcript:validation.awaitingApproval.transcript,flaggedCutEdges:4});
  assert.equal(manifest.approvedBy,'Synthetic test fixture');
  assert.equal(nextEvent(job).event,'released');assert.equal(nextEvent(job),null);
  assert.equal((await (await fetch(api)).json()).stage,'released');
} finally {server.close();server.closeAllConnections();}
if(process.env.KVS_KEEP_FRAME)run('ffmpeg',['-v','error','-y','-ss','1','-i',video,'-frames:v','1',process.env.KVS_KEEP_FRAME]);
console.log('PASS one approval: single render, CLI refused, dashboard release recorded with 4 flagged edges.');
