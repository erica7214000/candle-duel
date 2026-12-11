import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import worker from "../dist/server/index.js";
import {withLegacyProfile} from "./profile-fixture.mjs";

const game = JSON.parse(readFileSync(new URL("./fixtures/completed-round.json", import.meta.url), "utf8"));
const db = {
  prepare(sql) {
    return {
      bind(...args) { this.params = args; return this; },
      async first() {
        if (sql.includes("count(*)")) return { count: 1 };
        return { state: JSON.stringify(game), completed_at: game.completedAt, tags: "[]", note: "" };
      },
      async all() {
        return { results: [{ completed_at: game.completedAt, state: JSON.stringify(game) }] };
      }
    };
  }
};

async function invoke(name, args = {}, authenticated = true) {
  const response = await worker.fetch(new Request("https://test.invalid/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(authenticated ? { "oai-authenticated-user-id": "test-user" } : {})
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name, arguments: args }
    })
  }), { DB: withLegacyProfile(db) });
  assert.equal(response.status, 200);
  return (await response.json()).result;
}

test("read-only solo review shows all daily actions and completed trades", async () => {
  const result = await invoke("solo_review", { round: game.id });
  assert.equal(result.isError, undefined);
  const review = result.structuredContent;
  assert.equal(review.round, game.id);
  assert.equal(review.steps.length, 30);
  assert.equal(review.steps[0].action, game.seats.xixi.history[0].move.action);
  assert.equal(review.trades.length, review.buyCount);
  assert.ok(Number.isFinite(review.gain));
  assert.ok(Number.isFinite(review.givebackFromHighestClose));
  assert.ok(review.highestCloseGain >= review.gain);
  assert.equal("candles" in review, false);
});

test("solo review lists compact records and requires authenticated identity", async () => {
  const list = (await invoke("solo_review", { limit: 1 })).structuredContent;
  assert.equal(list.total, 1);
  assert.equal(list.records.length, 1);
  assert.equal(list.records[0].round, game.id);
  assert.equal("steps" in list.records[0], false);
  const denied = await invoke("solo_review", { round: game.id }, false);
  assert.equal(denied.isError, true);
});

test("an older duel_postgame connection can read solo moves without writing", async () => {
  const detail = (await invoke("duel_postgame", { round: "solo:" + game.id })).structuredContent;
  assert.equal(detail.steps.length, 30);
  const list = (await invoke("duel_postgame", { round: "solo:list" })).structuredContent;
  assert.equal(list.records[0].round, game.id);
  const rejected = await invoke("duel_postgame", { round: "solo:" + game.id, message: "edit" });
  assert.equal(rejected.isError, true);
});

test("final successful move freezes new Astra card in live and archived state", async () => {
  const ongoing=structuredClone(game);
  ongoing.seats.xixi.history.pop();
  delete ongoing.completedAt;
  let persisted, archived;
  const fake={
    prepare(sql){return {sql,bind(...params){this.params=params;return this;},async first(){return {revision:8,state:JSON.stringify(ongoing)};}}},
    async batch(statements){
      persisted=JSON.parse(statements[0].params[0]);
      // archiveStatement receives the same serialized game as the live-state update.
      archived=JSON.parse(statements[1].params[9]);
      return statements.map(()=>({meta:{changes:1}}));
    }
  };
  const response=await worker.fetch(new Request("https://test.invalid/api/solo",{method:"POST",headers:{"Origin":"https://test.invalid","content-type":"application/json","oai-authenticated-user-id":"test-user"},body:JSON.stringify({round:game.id,turn:30,action:"skip"})}),{DB:withLegacyProfile(fake)});
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.phase,"finished");
  assert.equal(persisted.settlementCards.xixi.version,"v2-astra-2026-12-07");
  assert.deepEqual(data.settlementCards,persisted.settlementCards);
  assert.deepEqual(archived.settlementCards,persisted.settlementCards);
});

test("only the agent can edit its live practice observations; marks do not advance or trade", async () => {
  const live=structuredClone(game);
  live.seats.xixi.history.pop();
  delete live.completedAt;
  let saved=live, revision=1;
  const fake={prepare(sql){return {bind(...params){this.params=params;return this;},async first(){return {revision,state:JSON.stringify(saved)};},async run(){assert.match(sql,/UPDATE solo_sessions/);saved=JSON.parse(this.params[0]);revision++;return {meta:{changes:1}};}};}};
  const headers={"Origin":"https://test.invalid","content-type":"application/json","oai-authenticated-user-id":"test-user"};
  const body={round:live.id,turn:30,bar:live.candles.length-1,marked:true};
  const post=async (path,payload)=>worker.fetch(new Request("https://test.invalid"+path,{method:"POST",headers,body:JSON.stringify({action:"observe",...payload})}),{DB:withLegacyProfile(fake)});
  const call=async (payload)=>{const res=await worker.fetch(new Request("https://test.invalid/mcp",{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"duel_observe",arguments:payload}})}),{DB:withLegacyProfile(fake)});return (await res.json()).result;};
  assert.equal((await post("/api/solo/watch",body)).status,403);
  assert.equal((await post("/api/solo/agent",body)).status,403);
  const marked=await call(body);
  assert.ok(marked.structuredContent.observations.includes(body.bar));
  assert.equal(saved.seats.xixi.history.length,live.seats.xixi.history.length);
  assert.equal(saved.seats.xixi.cash,live.seats.xixi.cash);
  assert.equal((await call({...body,bar:live.candles.length})).isError,true);
  // Spectator cannot remove a real agent mark.
  assert.equal((await post("/api/solo/watch",{...body,marked:false})).status,403);
  assert.ok(saved.seats.xixi.observations.includes(body.bar));
  assert.ok(!(await call({...body,marked:false})).structuredContent.observations.includes(body.bar));
});

test("agent observation on a finished round persists to its private archive, spectator cannot alter it", async () => {
  let saved=structuredClone(game);
  const fake={prepare(sql){return {bind(...params){this.params=params;return this;},async first(){return {revision:1,state:JSON.stringify(saved)};},async run(){assert.match(sql,/UPDATE solo_session_history/);saved=JSON.parse(this.params[0]);return {meta:{changes:1}};}};}};
  const headers={"Origin":"https://test.invalid","content-type":"application/json","oai-authenticated-user-id":"test-user"};
  const args={round:game.id,turn:30,bar:1,marked:true,mode:"watch"};
  const res=await worker.fetch(new Request("https://test.invalid/mcp",{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"duel_observe",arguments:args}})}),{DB:withLegacyProfile(fake)});
  assert.equal(res.status,200);
  assert.ok((await res.json()).result.structuredContent.observations.includes(1));
  assert.equal(saved.seats.xixi.history.length,30);
  const denied=await worker.fetch(new Request("https://test.invalid/api/solo/watch",{method:"POST",headers,body:JSON.stringify({...args,action:"observe",marked:false})}),{DB:withLegacyProfile(fake)});
  assert.equal(denied.status,403);
  assert.ok(saved.seats.xixi.observations.includes(1));
});

test("watch review stores the agent's own summary and favorite without changing trades", async () => {
  let saved=structuredClone(game);
  const fake={prepare(sql){return {bind(...params){this.params=params;return this;},async first(){return {revision:1,state:JSON.stringify(saved)};},async run(){assert.match(sql,/UPDATE solo_session_history/);assert.equal(this.params[1],JSON.stringify(["test-user","default"]));saved=JSON.parse(this.params[0]);return {meta:{changes:1}};}};}};
  const headers={"content-type":"application/json","oai-authenticated-user-id":"test-user"};
  const call=async(name,args)=>{const response=await worker.fetch(new Request("https://test.invalid/mcp",{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})}),{DB:withLegacyProfile(fake)});return (await response.json()).result;};
  const summary="这一局值得回看。";
  const result=await call("watch_review",{round:game.id,summary,favorite:true});
  assert.equal(result.structuredContent.summary,summary);
  assert.equal(result.structuredContent.favorite,true);
  assert.deepEqual(saved.seats,game.seats);
  const view=await worker.fetch(new Request("https://test.invalid/api/solo/watch",{headers}),{DB:withLegacyProfile(fake)});
  const projection=await view.json();
  assert.equal(projection.favorite,true);assert.equal(projection.yuanReview,summary);
  const unmark=await call("duel_postgame",{round:"watch-favorite:"+game.id,message:"unmark"});
  assert.equal(unmark.structuredContent.favorite,false);
});
