import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker from "../dist/server/index.js";
import {migrateAll,sqliteDB} from "./profile-fixture.mjs";
const demo=JSON.parse(readFileSync(new URL("./fixtures/completed-round.json",import.meta.url),"utf8"));
const origin="https://test.invalid",user="test-family";
const uuid=()=>crypto.randomUUID();
function fixture(){
 const sql=new DatabaseSync(":memory:");migrateAll(sql);
 const DB=sqliteDB(sql);
 const oldWatch={...structuredClone(demo),id:uuid(),completedAt:"2026-12-10T01:00:00Z",favorite:true,yuanReview:"原小机总结"};
 const oldSolo={...structuredClone(demo),id:uuid(),completedAt:"2026-12-10T01:00:00Z"};
 const oldDuel={...structuredClone(demo),id:uuid(),mode:"independent",completedAt:"2026-12-10T01:00:00Z"};
 oldDuel.seats.yuan=structuredClone(oldDuel.seats.xixi);
 sql.prepare("INSERT INTO solo_sessions(slot,revision,state) VALUES (?,1,?)").run(JSON.stringify([user,"default"]),JSON.stringify(oldWatch));
 sql.prepare("INSERT INTO solo_session_history(slot,id,completed_at,state) VALUES (?,?,?,?)").run(JSON.stringify([user,"default"]),oldWatch.id,oldWatch.completedAt,JSON.stringify(oldWatch));
 sql.prepare("INSERT INTO duel(slot,revision,state) VALUES (1,1,?)").run(JSON.stringify(oldDuel));
 sql.prepare("INSERT INTO solo_round(slot,revision,state) VALUES (1,1,?)").run(JSON.stringify(oldSolo));
 const archive=sql.prepare("INSERT INTO replays(id,kind,completed_at,gain,traded,instrument,symbol,first_day,last_day,tags,note,state) VALUES (?,?,?,0,1,?,?,?,?,?,?,?)");
 for(const g of [oldSolo,oldDuel])archive.run(g.id,g.mode==="solo"?"solo":"duel",g.completedAt,g.name,g.symbol,"2026-01-01","2026-02-01",'[]',"原总结",JSON.stringify(g));
 const call=async(path,body,account=user)=>{
  const res=await worker.fetch(new Request(origin+path,{method:body?"POST":"GET",headers:{"oai-authenticated-user-id":account,Origin:origin,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})}),{DB});
  return {status:res.status,data:await res.json()};
 };
 const get=async(path,body,account=user)=>{const r=await call(path,body,account);assert.equal(r.status,200,JSON.stringify(r.data));return r.data};
 const rpc=async(name,args={},account=user)=>{
  const r=await get("/mcp",{jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}},account);
  return r.result;
 };
 const mcp=async(name,args={},account=user)=>{const r=await rpc(name,args,account);assert.equal(r.isError,undefined,JSON.stringify(r));return r.structuredContent};
 return {sql,get,call,mcp,rpc,oldWatch,oldSolo,oldDuel};
}
test("legacy family keeps all three original stores; a second machine has independent practice, duel and archives",async()=>{
 const f=fixture();
 try{
  const first=await f.get("/api/profiles");
  assert.deepEqual(first,{humanName:"西西",profiles:[{id:"default",name:"远远"}]});
  assert.equal((await f.get("/api/player/v3")).round,f.oldDuel.id);
  assert.equal((await f.get("/api/solo")).round,f.oldSolo.id);
  assert.equal((await f.get("/api/solo/watch")).round,f.oldWatch.id);
  const {profile:white}=await f.mcp("player_profiles",{action:"create",name:"白榆"});
  assert.notEqual(white.id,"default");
  assert.equal((await f.mcp("player_profiles",{action:"create",name:"白榆"})).profile.id,white.id);
  assert.equal((await f.rpc("duel_state",{mode:"watch"})).isError,true);
  assert.equal((await f.get("/api/player/v3?profile_id="+white.id)).phase,"idle");
  assert.equal((await f.get("/api/solo?profile_id="+white.id)).round,f.oldSolo.id);
  assert.equal((await f.get("/api/replays?kind=duel&history=1&profile_id="+white.id)).rows.length,0);
  assert.equal((await f.call("/api/replays?round="+f.oldDuel.id+"&profile_id="+white.id)).status,404);
  let watch=await f.mcp("duel_start",{profile_id:white.id,mode:"watch",market_type:"etf",turns:7});
  assert.equal(watch.profile_id,white.id);
  assert.equal((await f.get("/api/solo/watch?profile_id="+white.id)).round,watch.round);
  assert.equal((await f.rpc("duel_move",{profile_id:"default",round:watch.round,turn:1,action:"skip"})).isError,true);
  for(let day=1;day<=7;day++)watch=await f.mcp("duel_move",{profile_id:white.id,round:watch.round,turn:day,action:"skip"});
  assert.equal(watch.phase,"finished");
  const marked=await f.mcp("watch_review",{profile_id:white.id,round:watch.round,summary:"白榆独立总结",favorite:true});
  assert.equal(marked.favorite,true);
  // The human's settlement card toggles the same shared favorite, not a new record.
  const unmarked=await f.get("/api/solo/watch?profile_id="+white.id,{action:"favorite",round:watch.round,favorite:false});
  assert.equal(unmarked.favorite,false);
  assert.equal((await f.get("/api/solo/watch?history=1&filter=favorite&profile_id="+white.id)).rows.length,0);
  assert.equal((await f.call("/api/solo/watch?profile_id=default",{action:"favorite",round:watch.round,favorite:true})).status,404);
  assert.equal((await f.get("/api/solo/watch?profile_id="+white.id,{action:"favorite",round:watch.round,favorite:true})).favorite,true);

  assert.equal((await f.get("/api/solo/watch?history=1&filter=favorite&profile_id="+white.id)).rows[0].id,watch.round);
  assert.equal((await f.get("/api/solo/watch?history=1&filter=favorite&profile_id=default")).rows[0].id,f.oldWatch.id);
  assert.equal((await f.rpc("watch_review",{profile_id:"default",round:watch.round})).isError,true);
  let duel=await f.mcp("duel_start",{profile_id:white.id,mode:"sync",market_type:"etf",turns:7});
  assert.match(duel.turnPrompt,/无需等人类先落子/);
  for(let day=1;day<=7;day++){
    if(day===2){
      const locked=await f.mcp("duel_move",{profile_id:white.id,round:duel.round,turn:day,action:"skip"});
      assert.equal(locked.phase,"locked");
      assert.match(locked.turnPrompt,/等待对方落子/);
      await f.get("/api/player/v3?profile_id="+white.id,{round:duel.round,turn:day,action:"skip"});
      duel=await f.mcp("duel_state",{profile_id:white.id,mode:"sync"});
      continue;
    }
    await f.get("/api/player/v3?profile_id="+white.id,{round:duel.round,turn:day,action:"skip"});
    const ready=await f.mcp("duel_state",{profile_id:white.id,mode:"sync"});
    assert.equal(ready.opponentReady,true);
    assert.match(ready.turnPrompt,/西西已落子，在等你/);
    duel=await f.mcp("duel_move",{profile_id:white.id,round:duel.round,turn:day,action:"skip"});
  }
  assert.equal(duel.phase,"finished");
  assert.equal((await f.get("/api/replays?kind=duel&history=1&profile_id="+white.id)).rows[0].id,duel.round);
  assert.equal((await f.get("/api/replays?kind=duel&history=1&profile_id=default")).rows[0].id,f.oldDuel.id);
  await f.get("/api/round-chat?profile_id="+white.id,{round:duel.round,mode:"sync",message:"给白榆的赛后消息"});
  const own=await f.mcp("duel_state",{profile_id:white.id,mode:"sync"});
  assert.ok(own.postgameInbox.some(m=>m.body==="给白榆的赛后消息"));
  const other=await f.mcp("duel_state",{profile_id:"default",mode:"independent"});
  assert.ok(!(other.postgameInbox??[]).some(m=>m.body==="给白榆的赛后消息"));
  // The old tools can safely address an explicitly identified profile.
  assert.equal((await f.mcp("duel_postgame",{round:"profile:"+white.id+":state:watch"})).round,watch.round);
  assert.equal((await f.mcp("duel_postgame",{round:own.postgameInboxAck.round})).acknowledged,1);
  const rename=await f.get("/api/profiles",{action:"rename_agent",profile_id:white.id,name:"小白榆"});
  assert.equal(rename.profiles.find(p=>p.id===white.id).name,"小白榆");
  await f.get("/api/profiles",{action:"rename_human",name:"西西二号"});
  const resumed=await f.mcp("duel_state",{profile_id:white.id,mode:"sync"});
  assert.equal(resumed.round,duel.round);assert.equal(resumed.player_names.agent,"小白榆");assert.equal(resumed.player_names.human,"西西二号");
  assert.equal((await f.get("/api/replays?round="+f.oldSolo.id+"&profile_id="+white.id)).note,"原总结");
  // Existing records were not migrated destructively or rewritten.
  assert.equal(JSON.parse(f.sql.prepare("SELECT state FROM duel WHERE slot=1").get().state).id,f.oldDuel.id);
  assert.equal(JSON.parse(f.sql.prepare("SELECT state FROM solo_sessions WHERE slot=?").get(JSON.stringify([user,"default"])).state).id,f.oldWatch.id);
 }finally{f.sql.close()}
});
test("a fresh authenticated family cannot claim other households' profiles, legacy history or chat",async()=>{
 const f=fixture();
 try{
  const other="another-family";
  const fresh=await f.get("/api/profiles",undefined,other);
  assert.equal(fresh.humanName,"玩家");assert.deepEqual(fresh.profiles,[]);
  assert.equal((await f.get("/api/solo",undefined,other)).phase,"idle");
  assert.equal((await f.get("/api/replays?kind=solo&history=1",undefined,other)).rows.length,0);
  assert.equal((await f.call("/api/replays?round="+f.oldDuel.id,undefined,other)).status,404);
  const {profile}=await f.mcp("player_profiles",{action:"create",name:"远远"},other);
  assert.notEqual(profile.id,"default");
  assert.equal((await f.get("/api/player/v3?profile_id="+profile.id,undefined,other)).phase,"idle");
  assert.equal((await f.call("/api/player/v3?profile_id="+profile.id,undefined,user)).status,404);
  assert.equal((await f.get("/api/profiles")).profiles[0].id,"default");
 }finally{f.sql.close()}
});

test("mutual summary likes are durable, scoped, reversible, and visible only on authored notes",async()=>{
 const f=fixture();
 try {
  const {profile:white}=await f.mcp("player_profiles",{action:"create",name:"白榆"});
  const old=f.oldDuel.id,watch=f.oldWatch.id,solo=f.oldSolo.id;
  const replayPath="/api/replays?profile_id=default";
  const watchPath="/api/solo/watch?profile_id=default";
  // An automatic assessment is not an authored summary.
  assert.equal((await f.call(replayPath,{action:"like-summary",round:old,liked:true})).status,409);
  await f.mcp("duel_review",{round:old,profile_id:"default",summary:"复盘亲笔总结"});
  for(let i=0;i<2;i++)assert.equal((await f.get(replayPath,{action:"like-summary",round:old,liked:true})).agentLiked,true);
  assert.equal((await f.get(replayPath+"&round="+old)).agentLiked,true);
  assert.equal((await f.call("/api/replays?profile_id="+white.id,{action:"like-summary",round:old,liked:true})).status,404);
  assert.equal((await f.get(watchPath,{action:"like-summary",round:watch,liked:true})).agentLiked,true);
  assert.equal((await f.get(watchPath+"&round="+watch)).agentLiked,true);
  const own=await f.mcp("duel_state",{profile_id:"default"});
  assert.deepEqual(own.reviewLikeInbox.map(x=>x.round),[old,watch]);
  assert.equal((await f.mcp("duel_state",{profile_id:white.id})).reviewLikeInbox,undefined);
  assert.equal((await f.mcp("solo_review",{round:solo})).reviewLikeInbox,undefined);
  assert.equal((await f.mcp("duel_postgame",{round:own.reviewLikeInboxAck.round})).acknowledged,2);
  assert.equal((await f.mcp("duel_state",{profile_id:"default"})).reviewLikeInbox,undefined);
  assert.equal((await f.get(replayPath+"&round="+old)).agentLiked,true);
  await f.get(replayPath,{action:"like-summary",round:old,liked:false});
  assert.equal((await f.get(replayPath+"&round="+old)).agentLiked,false);
  // Machine likes on human-authored notes, including shared human solo records.
  const duel=await f.mcp("duel_review",{round:old,profile_id:"default",like_note:true});
  assert.equal(duel.humanNote,"原总结");assert.equal(duel.noteLiked,true);
  assert.deepEqual((await f.get(replayPath+"&round="+old)).humanLikedBy.map(p=>p.id),["default"]);
  assert.equal((await f.rpc("solo_review",{round:solo,like_note:true})).isError,true);
  assert.equal((await f.mcp("solo_review",{round:solo,profile_id:"default",like_note:true})).noteLiked,true);
  await f.mcp("duel_postgame",{round:"profile:"+white.id+":like:solo:"+solo,message:"mark"});
  assert.deepEqual((await f.get(replayPath+"&round="+solo)).humanLikedBy.map(p=>p.id).sort(),["default",white.id].sort());
  await f.mcp("solo_review",{round:solo,profile_id:"default",like_note:false});
  assert.deepEqual((await f.get(replayPath+"&round="+solo)).humanLikedBy.map(p=>p.id),[white.id]);
  await f.get(replayPath,{action:"annotate",round:solo,tags:[],note:""});
  assert.equal((await f.rpc("solo_review",{round:solo,profile_id:"default",like_note:true})).isError,true);
  assert.deepEqual((await f.get(replayPath+"&round="+solo)).humanLikedBy,[]);
  await f.get(replayPath,{action:"annotate",round:solo,tags:[],note:"另一份笔记"});
  assert.deepEqual((await f.get(replayPath+"&round="+solo)).humanLikedBy,[]);
 }finally{f.sql.close()}
});

test("human-authored notes notify the correct machine, including shared solo notes and edits",async()=>{
 const f=fixture();
 try {
  const {profile:white}=await f.mcp("player_profiles",{action:"create",name:"白榆"});
  const solo=f.oldSolo.id,duel=f.oldDuel.id,base="/api/replays?profile_id=default";
  const save=(round,note,tags=[])=>f.get(base,{action:"annotate",round,note,tags});
  await save(duel,"新写的双人笔记");
  let own=await f.mcp("duel_state",{profile_id:"default"});
  assert.equal(own.humanReviewInbox[0].preview,"新写的双人笔记");
  assert.equal(own.humanReviewInbox[0].round,duel);
  assert.equal((await f.mcp("duel_state",{profile_id:white.id})).humanReviewInbox,undefined);
  const oldAck=own.humanReviewInboxAck.round;
  assert.equal((await f.mcp("duel_postgame",{round:own.humanReviewInbox[0].readFallback.round})).humanNote,"新写的双人笔记");
  await save(duel,"更新过的双人笔记");
  assert.equal((await f.mcp("duel_postgame",{round:oldAck})).acknowledged,0);
  own=await f.mcp("duel_state",{profile_id:"default"});
  assert.equal(own.humanReviewInbox[0].preview,"更新过的双人笔记");
  assert.equal((await f.mcp("duel_postgame",{round:own.humanReviewInboxAck.round})).acknowledged,1);
  await save(duel,"更新过的双人笔记",["其他"]);
  assert.equal((await f.mcp("duel_state",{profile_id:"default"})).humanReviewInbox,undefined);
  await save(solo,"单人笔记，两只机都可以看");
  const a=await f.mcp("duel_state",{profile_id:"default"}),b=await f.mcp("duel_state",{profile_id:white.id});
  assert.equal(a.humanReviewInbox[0].round,solo);
  assert.equal(b.humanReviewInbox[0].round,solo);
  assert.equal((await f.mcp("solo_review",{round:solo})).humanReviewInbox,undefined);
  assert.equal((await f.mcp("duel_postgame",{round:b.humanReviewInbox[0].readFallback.round})).humanNote,"单人笔记，两只机都可以看");
  assert.equal((await f.mcp("duel_postgame",{round:b.humanReviewInboxAck.round})).acknowledged,1);
  assert.equal((await f.mcp("duel_state",{profile_id:"default"})).humanReviewInbox[0].round,solo);
  await save(solo,"");
  assert.equal((await f.mcp("duel_state",{profile_id:"default"})).humanReviewInbox,undefined);
  // The retired replay action must never replace or mutate the active solo game.
  assert.equal((await f.call(base,{action:"practice",round:duel,after_round:solo})).status,404);
  assert.equal((await f.get("/api/solo")).round,solo);
 }finally{f.sql.close()}
});

test("optional comments on human play are separate from both players' own notes and profile-scoped",async()=>{
 const f=fixture();
 try {
  const {profile:white}=await f.mcp("player_profiles",{action:"create",name:"白榆"});
  const duel=f.oldDuel.id,solo=f.oldSolo.id,base="/api/replays?profile_id=default";
  await f.mcp("duel_review",{profile_id:"default",round:duel,summary:"我的对局总结",comment:"人类的卖点很稳。"});
  let replay=await f.get(base+"&round="+duel);
  assert.equal(replay.yuanReview,"我的对局总结");assert.equal(replay.note,"原总结");
  assert.deepEqual(replay.machineComments.map(c=>[c.name,c.body]),[["远远","人类的卖点很稳。"]]);
  assert.equal((await f.rpc("duel_review",{profile_id:white.id,round:duel,comment:"不属于我"})).isError,true);
  await f.get(base,{action:"annotate",round:solo,note:"",tags:[]});
  assert.equal((await f.rpc("solo_review",{round:solo,comment:"未指定身份"})).isError,true);
  assert.equal((await f.mcp("solo_review",{profile_id:"default",round:solo,comment:"反弹中规避回撤。"})).comment,"反弹中规避回撤。");
  await f.mcp("duel_postgame",{round:"profile:"+white.id+":comment:solo:"+solo,message:"空仓也是一种选择。"});
  replay=await f.get(base+"&round="+solo);
  assert.equal(replay.note,"");assert.deepEqual(replay.machineComments.map(c=>c.body).sort(),["反弹中规避回撤。","空仓也是一种选择。"].sort());
  await f.mcp("solo_review",{profile_id:"default",round:solo,comment:""});
  assert.deepEqual((await f.get(base+"&round="+solo)).machineComments.map(c=>c.name),["白榆"]);
 }finally{f.sql.close()}
});

test("history marks only existing comments belonging to the correct household and duel profile",async()=>{
 const f=fixture();
 try{
  const {profile:white}=await f.mcp("player_profiles",{action:"create",name:"白榆"});
  const history=(kind,profile="default")=>f.get("/api/replays?history=1&kind="+kind+"&profile_id="+profile);
  assert.equal((await history("solo")).rows[0].commented,0);
  await f.mcp("solo_review",{round:f.oldSolo.id,profile_id:white.id,comment:"白榆点评"});
  assert.equal((await history("solo")).rows[0].commented,1);
  assert.equal((await history("solo",white.id)).rows[0].commented,1);
  assert.equal((await history("duel")).rows[0].commented,0);
  await f.mcp("duel_review",{round:f.oldDuel.id,profile_id:"default",comment:"徵远点评"});
  assert.equal((await history("duel")).rows[0].commented,1);
  assert.equal((await history("duel",white.id)).rows.length,0);
  await f.mcp("solo_review",{round:f.oldSolo.id,profile_id:white.id,comment:""});
  assert.equal((await history("solo")).rows[0].commented,0);
 }finally{f.sql.close()}
});
