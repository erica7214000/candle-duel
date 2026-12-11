import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import vm from "node:vm";
import worker from "../dist/server/index.js";
import {migrateAll,seedLegacy,sqliteDB} from "./profile-fixture.mjs";

function archive() {
  const sql = new DatabaseSync(":memory:");
  migrateAll(sql);seedLegacy(sql);
  const db=sqliteDB(sql);
  const insert = sql.prepare("INSERT INTO replays (id, kind, completed_at, gain, traded, instrument, symbol, first_day, last_day, state) VALUES (?,?,?,?,?,?,?,?,?,?)");
  function add(id, kind, gain, opponentGain, completed = "2026-12-11T00:00:00.000Z", extra = {}) {
    const state = {candles:[[0,10,10,10,10,100]], seats:{
      xixi: {cash:10000*(1+gain/100),units:0,history:[]},
      ...(kind === "duel" ? {yuan:{cash:10000*(1+opponentGain/100),units:0,history:[]}} : {})
    }, ...extra};
    insert.run(id,kind,completed,gain,Number(gain!==0),"测试","000000","2026-01-01","2026-02-01",JSON.stringify(state));
  }
  async function get(kind, filter, before = null, legacy = false) {
    const params = new URLSearchParams({kind,history:"1",[legacy?"loss":"filter"]:filter});
    if (before) params.set("before",before);
    const res = await worker.fetch(new Request("https://test.invalid/api/replays?"+params,{
      headers:{"oai-authenticated-user-id":"test-user"}
    }), {DB:db});
    return {status:res.status, body:await res.json()};
  }
  return {add,get,close:()=>sql.close()};
}

test("solo history profit / loss / favorites exclude flat results and keep legacy filters compatible", async () => {
  const a=archive();
  try {
    a.add("winner","solo",6,0,undefined,{favorite:1});
    a.add("loser","solo",-3,0);
    a.add("flat","solo",0,0);
    a.add("practice","solo",2,0,undefined,{retrain:true});
    const ids=async filter=>(await a.get("solo",filter)).body.rows.map(row=>row.id);
    assert.deepEqual(await ids("xixi_profit"),["winner","practice"]);
    assert.deepEqual(await ids("xixi"),["loser"]);
    assert.deepEqual(await ids("favorite"),["winner"]);
    assert.deepEqual((await a.get("solo","retrain",null,true)).body.rows.map(row=>row.id),["practice"]);
    assert.equal((await a.get("solo","yuan_profit")).status,400);
  } finally {a.close();}
});

test("duel gain filters measure absolute returns, not relative winner", async () => {
  const a=archive();
  try {
    a.add("both-up","duel",3,8);
    a.add("both-down","duel",-3,-8);
    a.add("xixi-up","duel",3,-8);
    a.add("yuan-up","duel",-3,8);
    a.add("flat","duel",0,0);
    const rows=async filter=>(await a.get("duel",filter)).body.rows;
    assert.deepEqual((await rows("xixi_profit")).map(row=>row.id),["xixi-up","both-up"]);
    assert.deepEqual((await rows("xixi")).map(row=>row.id),["yuan-up","both-down"]);
    assert.deepEqual((await rows("yuan_profit")).map(row=>row.id),["yuan-up","both-up"]);
    assert.deepEqual((await rows("yuan")).map(row=>row.id),["xixi-up","both-down"]);
    assert.deepEqual((await rows("both_profit")).map(row=>[row.id,row.winner]),[["both-up","yuan"]]);
    assert.deepEqual((await rows("both")).map(row=>[row.id,row.winner]),[["both-down","xixi"]]);
  } finally {a.close();}
});

test("history cursor traverses more than 50 matching records, ordered newest first with stable tied timestamps", async () => {
  const a=archive();
  try {
    for(let n=0;n<75;n++) a.add("r"+String(n).padStart(2,"0"),"solo",n%6===0?-3:3,0,
      n<40?"2026-12-10T00:00:00.000Z":"2026-12-11T00:00:00.000Z");
    const expected=Array.from({length:75},(_,n)=>n).filter(n=>n%6!==0).reverse().map(n=>"r"+String(n).padStart(2,"0"));
    let cursor=null,found=[],pages=0;
    do {
      const r=await a.get("solo","xixi_profit",cursor);
      assert.equal(r.status,200);
      found.push(...r.body.rows.map(row=>row.id));
      cursor=r.body.next;
      pages++;
      assert.ok(pages<5);
    } while(cursor);
    assert.ok(found.length>50);
    assert.deepEqual(found,expected);
  } finally {a.close();}
});

const page=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const pickerCode=page.slice(page.indexOf("function syncHistoryFilter("),page.indexOf("watchHistoryFilter.value = new URLSearchParams"));
const relatedCode=page.slice(page.indexOf("function renderRelatedReplays("),page.indexOf("async function loadAnalysis("));

test("the replay list shares mode-specific filters, preserves pages across replays and ignores stale requests", async () => {
  const elements=new Map(), requests=[];
  const byId=id=>{
    if(!elements.has(id)) elements.set(id,{scrollTop:0,rows:[],replaceChildren(...rows){this.rows=rows;}});
    return elements.get(id);
  };
  const c=vm.createContext({URLSearchParams,humanName:"西西",agentName:"远远",replay:{kind:"solo"},state:{round:"r1"},byId,
    syncPicker:()=>{},replayListButton:row=>row.id,
    request:(_body,path)=>new Promise(resolve=>requests.push({path,resolve}))});
  vm.runInContext(pickerCode+relatedCode,c);
  const options=["all","favorite","xixi_profit","xixi","yuan_profit","yuan","both_profit","both"].map(value=>({value,textContent:""}));
  const select={options,value:"yuan",get selectedOptions(){return options.filter(o=>o.value===this.value);}};
  c.syncHistoryFilter(select,"solo");
  assert.equal(select.value,"all");
  assert.equal(options.find(o=>o.value==="xixi_profit").textContent,"只看盈利");
  assert.equal(options.find(o=>o.value==="both_profit").hidden,true);
  c.syncHistoryFilter(select,"duel");
  assert.equal(options.find(o=>o.value==="both_profit").hidden,false);
  assert.equal(options.find(o=>o.value==="xixi_profit").textContent,"只看西西盈利");

  c.replay.related=c.newRelatedHistory("xixi_profit");
  let pending=c.loadRelatedReplays();
  assert.match(requests[0].path,/history=1&filter=xixi_profit/);
  requests[0].resolve({rows:[{id:"r1"},{id:"r2"}],next:"r2"});
  await pending;
  assert.deepEqual(byId("related-replay-list").rows,["r2"]);
  pending=c.loadRelatedReplays(true);
  assert.match(requests[1].path,/before=r2/);
  requests[1].resolve({rows:[{id:"r3"}],next:null});
  await pending;
  assert.deepEqual(byId("related-replay-list").rows,["r2","r3"]);
  c.state.round="r3";
  await c.loadRelatedReplays();
  assert.deepEqual(byId("related-replay-list").rows,["r1","r2"]);

  c.replay.related=c.newRelatedHistory("favorite");
  const stale=c.loadRelatedReplays();
  c.replay.related=c.newRelatedHistory("xixi");
  const fresh=c.loadRelatedReplays();
  requests[3].resolve({rows:[{id:"new"}],next:null});
  await fresh;
  requests[2].resolve({rows:[{id:"old"}],next:null});
  await stale;
  assert.deepEqual(byId("related-replay-list").rows,["new"]);
});

test("watch archive filters real agent rounds, paginates past 50, and isolates different users", async () => {
  const sql=new DatabaseSync(":memory:");
  migrateAll(sql);
  const demo=JSON.parse(readFileSync(new URL("./fixtures/completed-round.json",import.meta.url),"utf8"));
  const slot=JSON.stringify(["test-user","default"]);
  const other=JSON.stringify(["other-user","default"]);
  const archive=sql.prepare("INSERT INTO solo_session_history (slot,id,completed_at,state) VALUES (?,?,?,?)");
  const live=sql.prepare("INSERT INTO solo_sessions (slot,revision,state) VALUES (?,1,?)");
  const saved=(id,gain,favorite=false)=>{
    const game=structuredClone(demo);
    game.id=id;
    game.completedAt="2026-12-11T00:00:00.000Z";
    game.favorite=favorite;
    game.seats.xixi.cash=10000*(1+gain/100);
    game.seats.xixi.units=0;
    return game;
  };
  const add=(game,s=slot)=>archive.run(s,game.id,game.completedAt,JSON.stringify(game));
  const db=sqliteDB(sql);
  const get=async(filter,before=null)=>{
    const params=new URLSearchParams({history:"1",filter});
    if(before) params.set("before",before);
    const res=await worker.fetch(new Request("https://test.invalid/api/solo/watch?"+params,{headers:{"oai-authenticated-user-id":"test-user"}}),{DB:db});
    assert.equal(res.status,200);
    return res.json();
  };
  const traverse=async filter=>{
    const rows=[];let cursor=null,pages=0;
    do {
      const page=await get(filter,cursor);
      rows.push(...page.rows);
      cursor=page.next;
      assert.ok(++pages<6);
    } while(cursor);
    return rows;
  };
  try {
    for(let i=0;i<68;i++) add(saved("r"+String(i).padStart(2,"0"),i%5===0?-4:i===1?0:5,i%10===0));
    add(saved("private-other",9,true),other);
    const current=saved("r99",7,true);
    live.run(slot,JSON.stringify(current));
    const all=await traverse("all");
    const real=all.filter(row=>!row.demo);
    assert.equal(real.length,69);
    assert.equal(real[0].id,"r99");
    assert.equal(new Set(real.map(row=>row.id)).size,69);
    assert.ok(all.every(row=>!row.demo));
    assert.ok(!all.some(row=>row.id===demo.id));
    const profits=await traverse("xixi_profit");
    assert.ok(profits.length>50);
    assert.ok(profits.every(row=>!row.demo&&row.gain>0));
    const losses=await traverse("xixi");
    assert.ok(losses.length&&losses.every(row=>!row.demo&&row.gain<0));
    const favorite=await traverse("favorite");
    assert.ok(favorite.length&&favorite.every(row=>!row.demo&&row.favorite&&row.id!=="private-other"));
    add(current); // Archive and live refer to the same round; never duplicate it.
    assert.equal((await traverse("all")).filter(row=>!row.demo).length,69);
  } finally {sql.close();}
});

test("all three history views share the larger scroll box and load-more threshold without show-more buttons",()=>{
  for(const id of ["replay-list","related-replay-list","watch-list"]) {
    assert.match(page,new RegExp('id="'+id+'" class="[^"]*history-scroll[^"]*"'));
    assert.match(page,new RegExp('byId\\("'+id+'"\\)\\.addEventListener\\("scroll"'));
  }
  assert.match(page,/\.history-scroll\{max-height:640px;max-height:min\(640px,70svh\)/);
  assert.doesNotMatch(page,/id="more-(?:related-)?replays"|>显示更多<\/button>/);
  assert.match(page,/id="watch-history-filter"/);
  const c=vm.createContext({});
  vm.runInContext(page.slice(page.indexOf("function nearHistoryEnd("),page.indexOf("watchHistoryFilter.value = new URLSearchParams")),c);
  assert.equal(c.nearHistoryEnd({clientHeight:550,scrollHeight:900,scrollTop:300}),true);
  assert.equal(c.nearHistoryEnd({clientHeight:550,scrollHeight:900,scrollTop:0}),false);
  assert.equal(c.nearHistoryEnd({clientHeight:0,scrollHeight:0,scrollTop:0}),false);
});
