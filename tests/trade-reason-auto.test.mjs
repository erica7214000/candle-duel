import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const methods=source.slice(source.indexOf("function arrivingMachineTrade("),source.indexOf("async function send(body)"));
const board=(completed,markers=[],mode="sync",round="a")=>({round,mode,completed,phase:completed===15?"finished":"playing",candles:Array.from({length:40+completed},(_,i)=>[i+1]),markers});
const mark=(bar,player="yuan",side="B",settlement=false)=>({bar,player,side,settlement});
function setup(previous,gameKind="duel",watchedRound=null){
 const c=vm.createContext({state:previous,gameKind,watchedRound,replay:undefined,reasonSelection:null,selected:null,chartEnd:null});
 vm.runInContext(methods,c);return c;
}
test("new machine trade auto-opens only once, closes on the next candle",()=>{
 const c=setup(board(0)),buy=mark(41);
 c.acceptLiveState(board(1,[buy]));
 assert.equal(c.reasonSelection.mark,buy);assert.equal(c.selected,40);
 c.acceptLiveState(board(1,[buy]));assert.equal(c.reasonSelection.mark,buy);
 // Use the actual bubble click handler, including when the connection is down
 // and no new server response can arrive.
 const panel={hidden:false,addEventListener(type,handler){assert.equal(type,"click");this.click=handler;}};
 c.byId=()=>panel;c.draw=()=>{};c.chart={focus(){}};
 vm.runInContext(source.slice(source.indexOf('byId("trade-reason").addEventListener("click"'),source.indexOf('byId("zoom-in").addEventListener("click"')),c);
 panel.click();assert.equal(panel.hidden,true);assert.equal(c.reasonSelection,null);
 c.acceptLiveState(board(1,[buy]));assert.equal(c.reasonSelection,null);
 const sell=mark(42,"yuan","S");
 c.acceptLiveState(board(2,[buy,sell]));assert.equal(c.reasonSelection.mark,sell);
 c.acceptLiveState(board(3,[buy,sell]));assert.equal(c.reasonSelection,null);assert.equal(c.selected,null);
});
test("a reconnect that skips candles dismisses the old automatic reason",()=>{
 const c=setup(board(0)),buy=mark(41);
 c.acceptLiveState(board(1,[buy]));assert.equal(c.reasonSelection.mark,buy);
 c.acceptLiveState(board(4,[buy]));assert.equal(c.reasonSelection,null);assert.equal(c.selected,null);
 c.acceptLiveState(board(4,[buy]));assert.equal(c.reasonSelection,null);
});
test("auto reason works for watch, but not historical, independent, human or automatic settlement marks",()=>{
 const buy=mark(41,"xixi");
 const watch=setup(board(0,[],"solo"),"watch");watch.acceptLiveState(board(1,[buy],"solo"));
 assert.equal(watch.reasonSelection.mark,buy);
 for(const [previous,next,kind,history] of [
  [undefined,board(1,[mark(41)]),"duel",null],
  [board(0,[],"independent"),board(1,[mark(41)],"independent"),"duel",null],
  [board(0,[],"solo"),board(1,[buy],"solo"),"watch","a"],
  [board(0),board(1,[buy]),"duel",null],
  [board(14),board(15,[mark(55,"yuan","S",true)]),"duel",null],
  [board(0),board(1,[mark(41)],"sync","b"),"duel",null]
 ]){
  const c=setup(previous,kind,history);c.acceptLiveState(next);assert.equal(c.reasonSelection,null);
 }
});
test("live polling does not pull a manually panned chart back to latest",()=>{
 const c=setup(board(0));c.chartEnd=35;c.selected=34;
 c.acceptLiveState(board(1,[mark(41)]));assert.equal(c.reasonSelection,null);assert.equal(c.selected,34);assert.equal(c.chartEnd,35);
});
test("the generic opponent-ready hint remains secret-action safe and yields to the trade bubble",()=>{
 assert.match(source,/state\.mode === "sync" && state\.opponentReady\) \{[\s\S]*?statusMessage = agentName\+"已落子，在等你。"/);
 assert.match(source,/panel\.hidden=!copy\.textContent\|\|index<0\|\|!byId\("trade-reason"\)\.hidden/);
});
