import { createServer } from 'node:http';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDatabase } from './sqlite-adapter.mjs';

const COOKIE = 'candle_session';
const MAX_BODY = 1024 * 1024;
const randomSecret = () => randomBytes(32).toString('base64url');
function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
function credentials(dir) {
  mkdirSync(dir, {recursive:true,mode:0o700});
  const path = join(dir, 'credentials.json');
  try { writeFileSync(path, JSON.stringify({webPassword:randomSecret(),mcpToken:randomSecret()}, null, 2)+'\n', {flag:'wx',mode:0o600}); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  chmodSync(path, 0o600);
  const config = JSON.parse(readFileSync(path,'utf8'));
  if (![config.webPassword,config.mcpToken].every(s=>typeof s==='string'&&s.length>=32)) throw Error('Invalid local credentials');
  return {config,path};
}
function cookieValue(header) {
  return (header ?? '').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
}
async function bodyOf(request) {
  const chunks=[]; let length=0;
  for await (const chunk of request) {
    length+=chunk.length;
    if(length>MAX_BODY)throw Object.assign(new Error('Request too large'),{status:413});
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
const loginPage = `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>K线茶话会 · 登录</title><style>body{background:#f4f6eb;color:#39443d;font:16px system-ui;display:grid;place-items:center;min-height:90vh;margin:16px}form{padding:24px;background:white;border:1px solid #d8decf;border-radius:16px;max-width:340px;width:85%;box-sizing:border-box}input,button{font:inherit;display:block;box-sizing:border-box;width:100%;padding:12px;margin-top:12px;border:1px solid #bac9b8;border-radius:8px}button{background:#557663;color:white;cursor:pointer}</style><form action="/_login" method="post"><h1>K 线茶话会</h1><p>请输入安装时生成的网页访问密码。</p><label>访问密码<input name="password" type="password" autocomplete="current-password" required></label><button>进入茶话会</button></form></html>`;
// Native form POSTs inherit Referrer-Policy. no-referrer can make Origin
// null in a browser; same-origin preserves the legitimate origin without
// disclosing it cross-site. The strict Origin checks below still apply.
const loginHeaders = {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'Referrer-Policy':'same-origin'};
function send(res,status,headers,body='') { res.writeHead(status,headers);res.end(body); }
function problem(res,status,message,headers={}) { send(res,status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers},JSON.stringify({error:message})); }

// Standalone installations host one private household. The browser password and
// MCP bearer token grant access to that same household, via distinct channels.
// Never trust an incoming platform identity header.
export async function startServer({port=8787,bind='127.0.0.1',publicOrigin,dataDir=resolve('runtime')}={}) {
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid CANDLE_PORT');
  if(!['127.0.0.1','::1'].includes(bind)&&!publicOrigin)throw Error('Non-loopback binding requires an HTTPS CANDLE_ORIGIN');
  const origin = publicOrigin ? new URL(publicOrigin) : null;
  if(origin && (origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash))throw Error('CANDLE_ORIGIN must be an HTTPS origin without a path');
  const {config,path:credentialsPath}=credentials(dataDir);
  const session=createHash('sha256').update('candle-web-session\0'+config.webPassword).digest('base64url');
  const {default:worker}=await import('./dist/server/index.js');
  const DB=openDatabase(join(dataDir,'game.sqlite'));
  const server=createServer(async (req,res)=>{
    try {
      const host=req.headers.host;
      const address=server.address();
      const allowedHosts=origin?[origin.host]:[`127.0.0.1:${address.port}`,`localhost:${address.port}`,`[::1]:${address.port}`];
      if(!allowedHosts.includes(host))return problem(res,400,'Invalid Host');
      const base=origin?.origin??`http://${host}`;
      const url=new URL(req.url,base);
      if(url.origin!==base)return problem(res,400,'Invalid request URL');
      const method=req.method??'GET';
      const isMcp=url.pathname==='/mcp';
      const requestOrigin=req.headers.origin;
      if(requestOrigin&&requestOrigin!==base)return problem(res,403,'Invalid Origin');
      if(!isMcp&&method==='POST'&&requestOrigin!==base)return problem(res,403,'Invalid Origin');
      const webAuth=equal(cookieValue(req.headers.cookie),session);
      if(isMcp) {
        if(!equal(req.headers.authorization,`Bearer ${config.mcpToken}`))return problem(res,401,'MCP token required',{'WWW-Authenticate':'Bearer'});
        if(method!=='POST')return problem(res,405,'Use POST for stateless MCP',{'Allow':'POST'});
      } else if(url.pathname==='/_login') {
        if(method==='GET')return send(res,200,loginHeaders,loginPage);
        if(method!=='POST')return problem(res,405,'Method not allowed');
        const form=new URLSearchParams((await bodyOf(req)).toString('utf8'));
        if(!equal(form.get('password'),config.webPassword))return send(res,401,loginHeaders,'访问密码不正确。<a href="/_login">返回登录</a>');
        return send(res,303,{'Location':'/','Cache-Control':'no-store','Set-Cookie':`${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict${origin?'; Secure':''}`});
      } else if(!webAuth) {
        if(method==='GET'&&url.pathname==='/')return send(res,303,{'Location':'/_login','Cache-Control':'no-store'});
        return problem(res,401,'请先登录茶话会。');
      }
      const headers=new Headers();
      for(const [key,value] of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value);
      headers.delete('oai-authenticated-user-id');headers.delete('authorization');headers.delete('cookie');
      headers.set('oai-authenticated-user-id','standalone-household');
      const body=['GET','HEAD'].includes(method)?undefined:await bodyOf(req);
      const response=await worker.fetch(new Request(url,{method,headers,body:body?.length?body:undefined}),{DB});
      const output=Object.fromEntries(response.headers);output['X-Content-Type-Options']='nosniff';
      send(res,response.status,output,Buffer.from(await response.arrayBuffer()));
    } catch(error) { if(!res.headersSent)problem(res,error.status??500,error.status?'请求过大。':'对局暂时连不上。');else res.destroy();if(!error.status)console.error('Request error:',error.message); }
  });
  try { await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,bind,resolve);}); }
  catch(error){DB.close();throw error;}
  return {server,credentialsPath,url:origin?.origin??`http://${bind==='::1'?'[::1]':bind}:${server.address().port}`,async close(){await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));DB.close();}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try {
    const app=await startServer({port:Number(process.env.CANDLE_PORT??8787),bind:process.env.CANDLE_BIND??'127.0.0.1',publicOrigin:process.env.CANDLE_ORIGIN,dataDir:resolve(process.env.CANDLE_DATA_DIR??'runtime')});
    console.log(`K 线茶话会：${app.url}\nMCP：${app.url}/mcp\n访问凭据：${app.credentialsPath}`);
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
