import {readFileSync} from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const fn=html.slice(html.indexOf("function maybeOpenAward(game)"),html.indexOf("function showRoundReveal(game)"));
function run(storage=new Map()){
 const store={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
 const opened=[];
 const ctx=vm.createContext({localStorage:store,sessionStorage:store,replay:false,gameKind:"duel",watchedRound:null,byId:()=>({open:false}),openAward:g=>opened.push(g.round)});
 vm.runInContext("let lastAwardState;const seenAwards=new Set();"+fn,ctx);
 return {ctx,opened,step:(round,phase)=>ctx.maybeOpenAward({round,phase})};
}
test("first live settlement pops once; reopening even a fresh tab never pops it again",()=>{
 const data=new Map(), a=run(data);
 a.step("A","playing");a.step("A","finished");a.step("A","finished");
 assert.deepEqual(a.opened,["A"]);
 const b=run(data); b.step("A","finished"); assert.deepEqual(b.opened,[]);
 b.step("B","playing");b.step("B","finished");assert.deepEqual(b.opened,["B"]);
});
test("launching on a finished state and browsing history do not auto-open awards",()=>{
 const a=run();a.step("A","finished");a.ctx.replay=true;a.step("B","finished");a.ctx.replay=false;a.step("A","finished");
 assert.deepEqual(a.opened,[]);
});

test("settlement card offers bookmark and removes redundant live card, review jump and postgame shortcut",()=>{
 assert.match(html,/id="award-favorite"[^>]*>收藏本局/);
 assert.doesNotMatch(html,/id="live-award-row"|id="award-chat"|reviewAwardRound|revealRoundSummary/);
 assert.match(html,/人机对局 · /);
 assert.match(html,/watchDetails.hidden\|\|!watchedRound/);
 assert.match(html,/button.hidden=Boolean\(replay\)\|\|\(gameKind==="watch"&&Boolean\(watchedRound\)\)/);
});
test("sync notices overlay the chart without adding an inline status row",()=>{
 assert.match(html,/#turn-status\{[^}]*position:absolute/);
 assert.match(html,/positionTurnStatus\(rows,center,valueY,obstacles,w,volumeLabelY-8\)/);
 assert.match(html,/id="turn-status-tail"/);
 assert.match(html,/const inlineStatus=floating\?"":statusMessage/);
});
test("agent records keep the purple paw, while human records and controls use the original gold bookmark",()=>{
 assert.doesNotMatch(html,/🔖/);
 assert.match(html,/id="watch-favorite" type="button" aria-pressed="false"><svg class="favorite-paw"/);
 assert.match(html,/id="favorite-replay"[^>]*><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2h8v12l-4-3-4 3Z"/);
 assert.match(html,/if\(record.favorite\) title.insertAdjacentHTML\("beforeend", favoritePawBadge\)/);
 assert.match(html,/name.insertAdjacentHTML\("beforeend", '<svg class="history-bookmark"/);
});

test("summary scroll keeps a viewport-relative gap and the favorite paw has its own geometry",()=>{
 const shape=id=>html.match(new RegExp('<path id="'+id+'" d="([^"]+)"'))?.[1];
 assert.ok(shape("trade-cloud-shape"));
 assert.equal(shape("trade-paw-shape"),undefined);
 assert.ok(shape("favorite-paw-shape"));
 assert.notEqual(shape("trade-cloud-shape"),shape("favorite-paw-shape"));
 assert.equal((shape("trade-cloud-shape").match(/M/g)||[]).length,1);
 assert.match(html,/saved\?\.\[player\] === "paw" \? "cloud"/);
 assert.equal((html.match(/<use href="#favorite-paw-shape"/g)||[]).length,2);
});
