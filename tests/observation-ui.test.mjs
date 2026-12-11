import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const methods=source.slice(source.indexOf("function observationOwners("),source.indexOf("function drawObservations("));
const target=source.slice(source.indexOf("function observationTarget("),source.indexOf("function updateObservationButton("));
function setup(watch){
 const state={observations:[42],opponentObservations:[42,43],openingBar:40,completed:4};
 const c=vm.createContext({agentBoard:()=>watch,state,busy:false,chartRows:()=>[[42],[43]],chartWindow:{index:0}});
 vm.runInContext(methods+target,c);
 return c;
}
test("duel uses non-overlapping shape positions even when both players marked one day",()=>{
 const c=setup(false),g=c.observationGroups(c.state,100);
 assert.equal(g[0].player,"xixi");assert.equal(g[1].player,"yuan");
 assert.ok(g[0].marked.has(42)&&g[1].marked.has(42));
 assert.ok(Math.abs(g[0].y-g[1].y)>12);
 assert.deepEqual(Array.from(c.observationOwners(c.state,42)),["xixi","yuan"]);
 c.chartWindow.index=1;
 assert.equal(c.observationTarget().marked,false);
 assert.equal(c.observationTarget().canEdit,true);
});
test("watch displays only yuan's observations and never enables editing",()=>{
 const c=setup(true),g=c.observationGroups(c.state,100);
 assert.equal(g.length,1);assert.equal(g[0].player,"yuan");assert.ok(g[0].marked.has(42));
 assert.equal(c.observationTarget().canEdit,false);
 assert.match(source,/byId\("observe"\).hidden = idle \|\| agent/);
});

// Execute the ENTIRE chart drawing function with a recording canvas instead of
// testing only the observation helpers. An undefined variable anywhere along
// the drawing path must fail this test even when no observations were marked.
const drawing=source.slice(source.indexOf("const OBSERVATION_RADIUS"),source.indexOf("function setChartEnd("));
for(const [name,watch,obs,opponent,expectedIcons] of [
 ["solo no marks",false,[],undefined,0],
 ["solo with mark",false,[42],undefined,1],
 ["sync player marks",false,[42],[42,43],3],
 ["duel opponent only",false,[],[43],1],
 ["watch agent mark",true,[43],undefined,1],
 ["watch no marks",true,[],undefined,0],
]){
 test("full chart renders: "+name,()=>{
  const candles=[[40,10,11,9.7,10.5,100],[41,10.5,11.4,10.1,11,120],[42,11,11.4,10.3,10.5,90],[43,10.5,11,10.1,10.7,80]];
  const elements=new Map(),filled=[],rects=[],lines=[];
  const noop=()=>{};
  const ctx={setTransform:noop,beginPath:noop,moveTo:noop,lineTo:(x,y)=>lines.push([x,y]),stroke:noop,
    fillText:noop,measureText:()=>({width:15}),setLineDash:noop,fillRect:(...args)=>rects.push(args),
    save:noop,restore:noop,translate:noop,fill:path=>filled.push(path)};
  let finished=false;
  const c=vm.createContext({
   ctx,agentBoard:()=>watch,window:{devicePixelRatio:2},
   state:{candles,observations:obs,opponentObservations:opponent,markers:[],openingBar:40,total:30,completed:3},
   chartRows:()=>candles,chart:{getBoundingClientRect:()=>({width:360,height:360})},
   chartEnd:null,visibleCount:40,selected:null,chartWindow:null,tradeTargets:[],
   averageControls:[{control:{checked:true},period:2}],movingAverage:()=>[10.2,10.5,10.8,10.6],
   priceGrid:()=>({low:9,high:12,ticks:[9,10,11,12],decimals:0}),
   markerPlayer:m=>m.player,volumeInTenThousands:v=>String(v),roundDay:(g,b)=>b-g.openingBar,
   boxAround:()=>({}),getComputedStyle:()=>({getPropertyValue:k=>k==="--volume-opacity"?"0.87":"#aaa"}),
   byId:id=>{if(!elements.has(id))elements.set(id,{getAttribute:()=>id});return elements.get(id);},
   Path2D:class {constructor(d){this.d=d}},
   drawTrades:()=>[],showDailyStrip:noop,showSelection:noop,showTradeReason:noop,dayRangeLabel:(a,b)=>a+"–"+b,
   updateObservationButton:()=>{finished=true;},MIN_COUNT:12,MAX_COUNT:70
  });
  vm.runInContext(drawing,c);
  assert.doesNotThrow(()=>c.draw());
  assert.equal(rects.length,2*candles.length,"every candle body and volume column must draw");
  assert.equal(filled.length,expectedIcons,"all visible observation icons must draw");
  assert.ok(finished,"chart must finish updating controls");
  assert.ok(lines.length>0);
  assert.equal(elements.get("chart-range").textContent,"0–3");
 });
}

test("Yuan's observation is a single-outline heart; trade flowers keep the existing single-outline style",()=>{
 assert.match(source,/<path id="observation-heart-shape"/);
 assert.match(source,/yuan: new Path2D\(byId\("observation-heart-shape"\)/);
 assert.doesNotMatch(source,/paintFlowerCenter|trade-flower-icon|observation-flower-shape/);
});
