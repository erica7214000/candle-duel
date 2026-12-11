import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker from "../dist/server/index.js";
import {seedLegacy,sqliteDB} from "./profile-fixture.mjs";

const fixture=JSON.parse(readFileSync(new URL("./fixtures/completed-round.json",import.meta.url),"utf8"));
function duel(id,done=true){
 const game=structuredClone(fixture);game.id=id;game.mode="sync";game.pending={};
 game.seats.yuan=structuredClone(game.seats.xixi);
 if(!done){for(const seat of Object.values(game.seats))seat.history=[];delete game.completedAt}
 else game.completedAt="2026-12-10T12:00:00.000Z";
 return game;
}
function setup(){
 const sql=new DatabaseSync(":memory:");
 for(let i=0;i<5;i++){
  const file=["0000_initial","0001_replays","0002_solo_sessions","0003_solo_session_history","0004_round_chat"][i];
  sql.exec(readFileSync(new URL("../drizzle/"+file+".sql",import.meta.url),"utf8"));
 }
 const a=duel("old-duel");a.postgame={xixi:"旧结算卡的西西留言",yuan:"旧结算卡的远远留言"};
 const archive=sql.prepare("INSERT INTO replays(id,kind,completed_at,gain,traded,instrument,symbol,first_day,last_day,state) VALUES (?, 'duel',?,0,1,'测试','000001','2020-01-01','2020-02-01',?)");
 archive.run(a.id,a.completedAt,JSON.stringify(a));
 sql.prepare("INSERT INTO duel (slot,revision,state) VALUES (1,1,?)").run(JSON.stringify(a));
 sql.prepare("INSERT INTO round_chat(round_id,sender,day,body,sent_at) VALUES (?, 'xixi', 30, ?, ?)").run(a.id,"最后一根时的留言","2026-12-10T11:59:00.000Z");
 sql.exec(readFileSync(new URL("../drizzle/0005_postgame_chat.sql",import.meta.url),"utf8"));
 sql.exec(readFileSync(new URL("../drizzle/0006_profiles.sql",import.meta.url),"utf8"));
 sql.exec(readFileSync(new URL("../drizzle/0007_review_likes.sql",import.meta.url),"utf8"));
 sql.exec(readFileSync(new URL("../drizzle/0008_review_note_inbox.sql",import.meta.url),"utf8"));
 sql.exec(readFileSync(new URL("../drizzle/0009_review_comments.sql",import.meta.url),"utf8"));
 seedLegacy(sql);
 const DB=sqliteDB(sql);
 return {sql,DB,a,archive};
}
const origin="https://test.invalid";
const headers={"Origin":origin,"content-type":"application/json","oai-authenticated-user-id":"test-user"};
async function web(DB,body){
 const res=await worker.fetch(new Request(origin+"/api/round-chat",{method:"POST",headers,body:JSON.stringify(body)}),{DB});
 const data=await res.json();assert.equal(res.status,200,JSON.stringify(data));return data;
}
async function mcp(DB,name,args={},user="test-user"){
 const res=await worker.fetch(new Request(origin+"/mcp",{method:"POST",headers:{...headers,"oai-authenticated-user-id":user},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}})}),{DB});
 const data=(await res.json()).result;assert.equal(data.isError,undefined,JSON.stringify(data));return data.structuredContent;
}
test("legacy notes survive migration, settlement messages use the normal round thread",async()=>{
 const {sql,DB,a}=setup();
 let result=await mcp(DB,"duel_chat",{round:a.id,mode:"sync"});
 assert.equal(result.canSend,true);assert.equal(result.phase,"postgame");
 assert.deepEqual(result.messages.map(m=>[m.body,m.phase]),[["最后一根时的留言","play"],["旧结算卡的西西留言","postgame"],["旧结算卡的远远留言","postgame"]]);
 const body={round:a.id,mode:"sync",message:"这一局结束后才写的",client_id:"retry-1"};
 const first=await web(DB,body),again=await web(DB,body);
 assert.equal(first.message.phase,"postgame");assert.equal(first.message.id,again.message.id);
 const legacy=await mcp(DB,"duel_postgame",{round:a.id,message:"旧接口也进同一个留言系统"});
 assert.equal(legacy.yuan,"旧接口也进同一个留言系统");
 assert.equal(sql.prepare("SELECT count(*) AS n FROM round_chat WHERE round_id=?").get(a.id).n,5);
});
test("old-round unread notes survive a new round, can be replied to and acknowledged exactly once",async()=>{
 const {sql,DB,a}=setup();
 const b=duel("new-duel",false);
 sql.prepare("UPDATE duel SET state=?,revision=2").run(JSON.stringify(b));
 const sent=await web(DB,{round:a.id,mode:"sync",message:"上一局忘了告诉你",client_id:"late"});
 assert.equal(sent.message.phase,"postgame");
 const state=await mcp(DB,"duel_state",{mode:"sync"});
 assert.equal(state.round,b.id);
 assert.ok(state.postgameInbox.some(m=>m.id===sent.message.id&&m.round===a.id&&m.mode==="sync"));
 const reply=await mcp(DB,"duel_chat",{round:a.id,mode:"sync",message:"收到上一局留言",client_id:"reply"});
 assert.equal(reply.message.phase,"postgame");
 // A new message racing the acknowledgement must remain unread.
 const late=await web(DB,{round:a.id,mode:"sync",message:"再补一句",client_id:"late2"});
 await mcp(DB,"duel_postgame",{round:state.postgameInboxAck.round});
 const next=await mcp(DB,"duel_state",{mode:"sync"});
 assert.deepEqual(next.postgameInbox.map(m=>m.id),[late.message.id]);
 await mcp(DB,"duel_postgame",{round:next.postgameInboxAck.round});
 assert.equal((await mcp(DB,"duel_state",{mode:"sync"})).postgameInbox,undefined);
 const old=await mcp(DB,"duel_chat",{round:a.id,mode:"sync"});
 assert.equal(old.canSend,true);assert.ok(old.messages.some(m=>m.body==="收到上一局留言"));
 const active=await web(DB,{round:b.id,mode:"sync",message:"开局日",client_id:"now"});
 assert.equal(active.message.phase,"play");
});
test("watch postgame inbox is limited to the authenticated user's own practice history",async()=>{
 const {sql,DB}=setup();
 const row=structuredClone(fixture);row.id="private-watch";row.completedAt="2026-12-10T12:00:00.000Z";
 sql.prepare("INSERT INTO solo_session_history(slot,id,completed_at,state) VALUES (?,?,?,?)").run(JSON.stringify(["test-user","default"]),row.id,row.completedAt,JSON.stringify(row));
 const note=await web(DB,{round:row.id,mode:"watch",message:"私有围观赛后留言",client_id:"watch-note"});
 const self=await mcp(DB,"duel_state",{mode:"sync"});
 assert.ok(self.postgameInbox.some(m=>m.id===note.message.id&&m.mode==="watch"));
 await mcp(DB,"player_profiles",{action:"create",name:"其他小机"},"other-user");
 const other=await mcp(DB,"duel_state",{mode:"sync"},"other-user");
 assert.ok(!(other.postgameInbox??[]).some(m=>m.id===note.message.id));
 const ack=await mcp(DB,"duel_postgame",{round:"chat-ack:"+note.message.id},"other-user");
 assert.equal(ack.acknowledged,0);
});

async function observationWeb(DB, path, body){
 const response=await worker.fetch(new Request(origin+path,{method:body?"POST":"GET",headers,...(body?{body:JSON.stringify(body)}:{})}),{DB});
 const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;
}
test("both players can mark the same candle in a duel, and can remove only their own mark",async()=>{
 const {sql,DB}=setup();
 const game=duel("active-observations",false);
 const bar=game.candles.length-30-1;
 sql.prepare("UPDATE duel SET state=?,revision=2").run(JSON.stringify(game));
 const args={round:game.id,turn:1,bar,marked:true};
 await observationWeb(DB,"/api/player/v3",{action:"observe",...args,player:"yuan"});
 await mcp(DB,"duel_observe",{...args,mode:"sync",player:"xixi"});
 let human=await observationWeb(DB,"/api/player/v3");
 assert.deepEqual(human.observations,[bar]);
 assert.deepEqual(human.opponentObservations,[bar]);
 await observationWeb(DB,"/api/player/v3",{action:"observe",...args,marked:false,player:"yuan"});
 human=await observationWeb(DB,"/api/player/v3");
 assert.deepEqual(human.observations,[]);
 assert.deepEqual(human.opponentObservations,[bar]);
 const stored=JSON.parse(sql.prepare("SELECT state FROM duel WHERE slot=1").get().state);
 assert.deepEqual(stored.seats.yuan.observations,[bar]);
 assert.deepEqual(stored.seats.xixi.observations,[]);
});
test("latest sync mark stays private until jointly advancing; independent marks remain private until settlement",async()=>{
 const {sql,DB}=setup();
 const game=duel("private-observations",false);
 const bar=game.candles.length-30;
 sql.prepare("UPDATE duel SET state=?,revision=2").run(JSON.stringify(game));
 await mcp(DB,"duel_observe",{round:game.id,turn:1,bar,marked:true,mode:"sync"});
 assert.deepEqual((await observationWeb(DB,"/api/player/v3")).opponentObservations,[]);
 const synced=JSON.parse(sql.prepare("SELECT state FROM duel WHERE slot=1").get().state);
 for(const player of ["xixi","yuan"]) synced.seats[player].history.push({turn:1,open:1,close:1,move:{action:"skip"}});
 sql.prepare("UPDATE duel SET state=?,revision=3").run(JSON.stringify(synced));
 assert.deepEqual((await observationWeb(DB,"/api/player/v3")).opponentObservations,[bar]);
 synced.mode="independent";delete synced.pending;
 sql.prepare("UPDATE duel SET state=?,revision=4").run(JSON.stringify(synced));
 assert.equal((await observationWeb(DB,"/api/player/v3")).opponentObservations,undefined);
 await observationWeb(DB,"/api/player/v3",{action:"observe",round:game.id,turn:2,bar,marked:true});
 assert.equal((await mcp(DB,"duel_state",{mode:"independent"})).opponentObservations,undefined);
});
test("archive edits preserve both owners and live settled view reflects historical changes",async()=>{
 const {sql,DB,a}=setup();
 const args={round:a.id,turn:30,bar:10,marked:true};
 await observationWeb(DB,"/api/replays",{action:"observe",...args});
 // Legacy agent tools resolve the archived duel without a mode parameter.
 await mcp(DB,"duel_postgame",{round:"observe:"+a.id+":30:10",message:"mark"});
 const path="/api/replays?round="+a.id;
 let snapshot=await observationWeb(DB,path);
 assert.deepEqual(snapshot.observations,[10]);assert.deepEqual(snapshot.opponentObservations,[10]);
 await observationWeb(DB,"/api/replays",{action:"observe",...args,marked:false});
 snapshot=await observationWeb(DB,path);
 assert.deepEqual(snapshot.observations,[]);assert.deepEqual(snapshot.opponentObservations,[10]);
 const live=await observationWeb(DB,"/api/player/v3");
 assert.deepEqual(live.opponentObservations,[10]);
 const result=await mcp(DB,"duel_observe",{...args,marked:false,mode:"sync"});
 assert.deepEqual(result.observations,[]);
 assert.deepEqual((await observationWeb(DB,path)).opponentObservations,[]);
});
