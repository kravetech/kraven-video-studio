import './isolate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));

test('Windows Node survives fetch rejection during forced shutdown',{
  skip:process.platform!=='win32',
},()=>{
  // Regression for nodejs/node#56645 / #61999: V8 must not queue a delayed
  // task onto a closed libuv handle after process.exit(). Local synthetic HTTP only.
  const source=`import http from 'node:http';
    http.createServer((req,res)=>res.writeHead(302,{Location:'/'}).end())
      .listen(0,'127.0.0.1',async function(){
        try { await fetch('http://127.0.0.1:'+this.address().port); } catch {}
        process.exit(0);
      });`;
  for(let attempt=1;attempt<=5;attempt++){
    const result=spawnSync(process.execPath,['--input-type=module','--eval',source],{
      encoding:'utf8',windowsHide:true,timeout:15000,
    });
    assert.ifError(result.error);
    assert.equal(result.status,0,`Shutdown trial ${attempt} failed: ${result.stderr}`);
  }
});

test('CI and the installer pin the same Node runtime',()=>{
  const lock=JSON.parse(fs.readFileSync(path.join(root,'installer/toolchain.lock.json'),'utf8'));
  const workflow=fs.readFileSync(path.join(root,'.github/workflows/check.yml'),'utf8');
  assert.equal(workflow.match(/node-version:\s*'([^']+)'/)?.[1],lock.node.version);
});

test('Doctor rejects a stale Node runtime before checking other tools',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kvs-node-doctor-'));
  t.after(()=>{
    assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));
    assert.ok(!fs.lstatSync(dir).isSymbolicLink());
    fs.rmSync(dir,{recursive:true,force:true});
  });
  for(const name of ['scripts','installer'])fs.mkdirSync(path.join(dir,name));
  fs.copyFileSync(path.join(root,'scripts/check-tools.mjs'),path.join(dir,'scripts/check-tools.mjs'));
  fs.writeFileSync(path.join(dir,'installer/toolchain.lock.json'),JSON.stringify({node:{version:'0.0.0'}}));
  const config=path.join(dir,'studio.test.json');
  fs.writeFileSync(config,JSON.stringify({tools:{node:process.execPath,pnpm:'unused',ffmpeg:'unused',whisper:'unused',claude:'unused'}}));
  const result=spawnSync(process.execPath,[path.join(dir,'scripts/check-tools.mjs')],{
    encoding:'utf8',windowsHide:true,env:{...process.env,STUDIO_CONFIG:config},timeout:15000,
  });
  assert.ifError(result.error);
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Node .* does not match the pinned runtime 0\.0\.0/);
});
