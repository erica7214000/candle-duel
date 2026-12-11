import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const code = source.slice(source.indexOf('function priceGrid('), source.indexOf('const OBSERVATION_RADIUS'));
const grid = vm.runInNewContext(code + '\npriceGrid');
const rows = (lo,hi) => [[0,lo,hi,lo,hi,1]];
test('price grid uses five readable whole-price ticks for screenshot-like range',()=>{
 const g=grid(rows(15,19.1));
 assert.deepEqual(Array.from(g.ticks),[15,16,17,18,19]);
 assert.equal(g.low,15-4.1*.07);
 assert.ok(Math.abs(g.high-(19.1+4.1*.07))<1e-10);
});
test('price grid stays within 4–6 ticks across price scales and spans',()=>{
 for(const mid of [.001,.01,.1,1,10,100,1000]) for(const fraction of [.0001,.015,.03,.07,.12,.3,.7,1.4,1.99]){
   const lo=mid*(1-fraction/2),hi=mid*(1+fraction/2);
   const g=grid(rows(lo,hi));
   assert.ok(g.ticks.length>=4&&g.ticks.length<=6,JSON.stringify({lo,hi,g}));
   assert.ok(g.ticks.every(v=>v>=g.low-1e-9&&v<=g.high+1e-9));
   assert.equal(new Set(g.ticks.map(v=>v.toFixed(g.decimals))).size,g.ticks.length);
 }
});
test('moving averages still affect axis bounds without changing spacing target',()=>{
 const g=grid(rows(15,19),[12,21,null]);
 assert.ok(g.low<12&&g.high>21);
 assert.ok(g.ticks.length>=4&&g.ticks.length<=6);
});
