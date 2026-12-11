import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../server.mjs';

test('fresh standalone install: secure browser login, MCP duel, saved history and restart',async()=>{
  const dataDir=mkdtempSync(join(tmpdir(),'candle-install-'));
  let app;
  try {
    app=await startServer({port:0,dataDir});
    const {webPassword,mcpToken}=JSON.parse(readFileSync(app.credentialsPath,'utf8'));
    const url=()=>app.url;
    const raw=(path,options={})=>fetch(url()+path,{redirect:'manual',...options});
    assert.equal((await raw('/')).status,303);
    const loginForm=await raw('/_login');assert.equal(loginForm.status,200);
    assert.equal(loginForm.headers.get('referrer-policy'),'same-origin');
    assert.equal((await raw('/_login',{method:'POST',headers:{Origin:'null','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password:webPassword})})).status,403);
    assert.equal((await raw('/api/profiles',{headers:{'oai-authenticated-user-id':'forged'}})).status,401);
    assert.equal((await raw('/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"jsonrpc":"2.0","id":1,"method":"tools/list"}'})).status,401);
    const login=await raw('/_login',{method:'POST',headers:{Origin:url(),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password:webPassword})});
    assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
    const web=async(path,body)=>{
      const response=await raw(path,{headers:{Cookie:cookie,...(body?{Origin:url(),'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
      const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));return result;
    };
    let rpcId=0;
    const rpc=async(method,params)=>{
      const response=await raw('/mcp',{method:'POST',headers:{Authorization:`Bearer ${mcpToken}`,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:++rpcId,method,params})});
      const result=await response.json();assert.equal(response.status,200);assert.ok(!result.error,JSON.stringify(result));return result.result;
    };
    const tool=async(name,args={})=>{const r=await rpc('tools/call',{name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent??JSON.parse(r.content[0].text);};
    const html=await raw('/',{headers:{Cookie:cookie}});assert.equal(html.status,200);assert.match(await html.text(),/<canvas/);
    const art=await raw('/art/settlement/site-wordmark.webp',{headers:{Cookie:cookie}});assert.equal(art.status,200);assert.equal(art.headers.get('content-type'),'image/webp');
    assert.equal((await raw('/api/profiles',{method:'POST',headers:{Cookie:cookie,Origin:'https://other.invalid','Content-Type':'application/json'},body:'{}'})).status,403);
    assert.equal((await raw('/api/profiles',{headers:{Authorization:`Bearer ${mcpToken}`}})).status,401);
    assert.equal((await raw('/mcp',{method:'POST',headers:{Cookie:cookie},body:'{}'})).status,401);
    const init=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'install-test',version:'1'}});assert.equal(init.serverInfo.name,'candle-duel');
    const tools=await rpc('tools/list');assert.ok(tools.tools.some(t=>t.name==='duel_move'));
    const fresh=await web('/api/profiles');assert.deepEqual(fresh.profiles,[]);
    const {profile}=await tool('player_profiles',{action:'create',name:'测试小机'});const profile_id=profile.id;
    const query='?profile_id='+profile_id;
    let solo=await web('/api/solo',{action:'new',turns:7,market_type:'stock'});assert.equal(solo.phase,'playing');
    for(let turn=1;turn<=7;turn++)solo=await web('/api/solo',{round:solo.round,turn,action:turn===1?'buy':turn===3?'sell':turn===2?'hold':'skip'});
    assert.equal(solo.phase,'finished');assert.equal((await web('/api/replays?round='+solo.round)).round,solo.round);
    let duel=await tool('duel_start',{profile_id,mode:'sync',market_type:'etf',turns:7});const round=duel.round;
    await tool('duel_observe',{profile_id,round,turn:1,marked:true,mode:'sync'});
    await web('/api/player/v3'+query,{action:'observe',round,turn:1,marked:true});
    await tool('duel_chat',{profile_id,round,mode:'sync',message:'安装测试留言'});
    for(let turn=1;turn<=7;turn++){
      const action=turn===1?'buy':turn===2?'hold':turn===3?'sell':'skip';
      const locked=await tool('duel_move',{profile_id,round,turn,action,note:turn===1?'安装测试理由':''});assert.equal(locked.phase,'locked');
      await web('/api/player/v3'+query,{round,turn,action});
      duel=await tool('duel_state',{profile_id,mode:'sync'});
    }
    assert.equal(duel.phase,'finished');assert.equal(duel.observations.length,1);assert.equal(duel.opponentObservations.length,1);
    const review=await tool('duel_review',{profile_id,round,summary:'安装测试复盘'});assert.equal(review.summary,'安装测试复盘');
    const replay=await web('/api/replays?round='+round+'&profile_id='+profile_id);assert.equal(replay.yuanReview,'安装测试复盘');
    await app.close();app=await startServer({port:0,dataDir});
    assert.equal((await web('/api/profiles')).profiles[0].id,profile_id);
    assert.equal((await web('/api/replays?round='+round+'&profile_id='+profile_id)).yuanReview,'安装测试复盘');
  } finally {if(app)await app.close();rmSync(dataDir,{recursive:true,force:true});}
});
