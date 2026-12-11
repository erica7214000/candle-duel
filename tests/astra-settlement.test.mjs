import {readFileSync} from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";
const source=readFileSync(new URL("../round-review.js",import.meta.url),"utf8");
const context=vm.createContext({});
vm.runInContext(source+"\nthis.sr={srDecimal,srNum,srPath,srGrid,srEntry,settlementRoundCard,srHeadline};",context);
const sr=context.sr;
const make=(visible,finalGain,{forced=false,exitOpen=finalGain}={})=>{
 const candles=Array.from({length:40},(_,i)=>[i+1,100,101,99,100,100]);
 const openPrices=visible.map((v,i)=>i===0?100:100+visible[i-1]);
 const dayCount=visible.length+1;
 for(let i=0;i<visible.length;i++){
  const o=openPrices[i],c=100+visible[i];candles.push([41+i,o,Math.max(o,c)+1,Math.min(o,c)-1,c,100]);
 }
 const lastOpen=forced&&visible.length===0?100:100+exitOpen,lastClose=100+finalGain;
 candles.push([40+dayCount,lastOpen,Math.max(lastOpen,lastClose)+1,Math.min(lastOpen,lastClose)-1,lastClose,100]);
 const history=Array.from({length:dayCount},(_,i)=>({moves:{xixi:{action:i===0?"buy":i===dayCount-1&&!forced?"sell":"hold"}}}));
 const sell={player:"xixi",bar:40+dayCount,price:100+finalGain,side:"S",settlement:forced};
 const buy={player:"xixi",bar:41,price:100,side:"B"};
 const trade={buy,sell,settlement:forced};
 return {game:{round:"synthetic",openingBar:40,completed:dayCount,total:dayCount,candles,history,markers:[buy,sell]},trade};
};
const path=(v,f,opts={})=>{const {game,trade}=make(v,f,opts);return sr.srPath(game,"xixi",trade,sr.srDecimal(2));};
test("empty path: final-day entry cannot sell at that day's opening",()=>{
 const p=path([],4,{forced:true});assert.equal(p.z,null);assert.equal(p.mfe,null);assert.equal(p.mae,null);assert.equal(p.risk,false);assert.equal(p.delay,false);assert.equal(p.forced,false);assert.equal(p.give,false);
});
test("first risk opportunity and gap profit still count as prompt risk exit",()=>{
 const p=path([-4],5);assert.equal(p.risk,true);assert.equal(p.missed,0);assert.equal(sr.srNum(p.final),5);
});
test("second opportunity after recovery, two misses remain unlabelled",()=>{
 assert.equal(path([-4,1],2).risk,true);const p=path([-4,-5,-5],-5);assert.equal(p.missed,2);assert.equal(p.risk,false);assert.equal(p.delay,false);
});
test("stop delay requires actual deep holds and observable deterioration incl equality",()=>{
 const p=path([-4,-4,-4,-5.5],-4);assert.equal(p.deepHolds,3);assert.equal(p.delay,true);
 assert.equal(path([-4,-4,-4,-4],-10).delay,false);
});
test("forced terminal rebound never erases three observed deep holds",()=>{
 const p=path([-4,-4,-4],20,{forced:true});assert.equal(p.forced,true);assert.equal(p.deepHolds,3);
});
test("earlier deep segment followed by recovery does not count as forced hold",()=>{
 const p=path([-4,-5,-5,1],-1,{forced:true});assert.equal(p.deepHolds,0);assert.equal(p.forced,false);
});
test("right tail restarts after recovery",()=>{
 const p=path([-4,-5,1,-4,-5,-6,-6],-3);assert.equal(p.s.day,4);assert.equal(p.deepHolds,3);assert.equal(p.delay,true);
});
test("peak then gap out: realized giveback without observed hold",()=>{
 const p=path([8],2);assert.equal(p.realizedGiveback,true);assert.equal(p.give,false);
});
test("visible giveback then immediate sell versus hold",()=>{
 assert.equal(path([8,3],2).give,false);assert.equal(path([8,3,2],9).give,true);assert.equal(path([8,3,2],9).realizedGiveback,false);
});
test("giveback tail restarts after recovery and final day uses actual close",()=>{
 const p=path([8,2,7,3],1,{forced:true});assert.equal(p.giveTail[0].day,4);assert.equal(p.giveHolds,1);assert.equal(p.give,true);
});
test("repeated peak uses latest day; negative peak and all-positive valley are genuine",()=>{
 assert.equal(path([8,8,3],2).peak.day,2);assert.equal(sr.srNum(path([-1,-2],-1).mfe),-1);assert.equal(sr.srNum(path([1,2],3).mae),1);
});
test("missing history and flat bar unknown, exact 1.5 lower bound, no cap",()=>{
 const {game}=make([1],2),g=sr.srGrid(game,41);assert.equal(sr.srNum(g.grid),2);
 game.candles=game.candles.map(r=>[r[0],100,104,96,100,100]);
 assert.equal(sr.srNum(sr.srGrid(game,41).grid),8);assert.equal(sr.srNum(sr.srGrid(game,41,5).grid),5);
 game.candles[39]=[40,100,100,100,100,100];assert.equal(sr.srEntry(game,41,sr.srDecimal(2)).location,null);
 game.candles[39]=null;assert.equal(sr.srEntry(game,41,sr.srDecimal(2)).prior5,null);
});
test("exit price changes results, not behavior; entry fill changes no entry labels",()=>{
 for(const forced of [false,true]){
 const p=path([-4,-5,-6,-7],-30,{forced});const mid=path([-4,-5,-6,-7],0,{forced}),up=path([-4,-5,-6,-7],30,{forced});
 for(const q of [mid,up])for(const key of ["risk","delay","forced","give"])assert.equal(q[key],p[key]);
 }
 const {game}=make([1,2],3);const first=sr.srEntry(game,41,sr.srDecimal(2));
 game.candles[40]=[41,90,101,89,101,100];const second=sr.srEntry(game,41,sr.srDecimal(2));
 for(const k of ["left","trend","impulse"])assert.equal(first[k],second[k]);
});
test("card persistence is versioned, no posthoc data for forced final day",()=>{
 const {game}=make([8,2,1],6,{forced:true});const c=sr.settlementRoundCard(game,"xixi");
 assert.equal(c.version,"v2-astra-2026-12-07");assert.equal(c.trades[0].posthoc.days,0);assert.equal(c.trades[0].posthoc.maxCloseGain,null);
 game.settlementCards={xixi:c};assert.equal(sr.settlementRoundCard(game,"xixi"),c);
 assert.ok(JSON.parse(JSON.stringify(c)).inputHash);
});
