import test from 'node:test';
import assert from 'node:assert/strict';
import {sheetEdges} from '../scripts/cut-edge-sheets.mjs';

test('cut sheets cover every edge that removes audio and time it on the master',()=>{
  const edges=sheetEdges([{in:10,out:12},{in:12,out:13},{in:5,out:6.5}]);
  assert.deepEqual(edges.map(e=>[e.clip,e.side,e.source,e.master]),[[1,'in',10,0],[2,'out',13,3],[3,'in',5,3],[3,'out',6.5,4.5]]);
});
test('a clip from the start of the source has no in edge to inspect',()=>{
  assert.deepEqual(sheetEdges([{in:0,out:2}]).map(e=>e.side),['out']);
});
test('invalid clips are refused',()=>{
  assert.throws(()=>sheetEdges([]),/valid in and out/);
  assert.throws(()=>sheetEdges([{in:3,out:2}]),/valid in and out/);
});
