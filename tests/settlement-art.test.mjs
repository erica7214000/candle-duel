import { readPageSource } from "../page-source.mjs";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import {withLegacyProfile} from "./profile-fixture.mjs";
const html=readPageSource();
const source=html.slice(html.indexOf("function settlementArtKey("),html.indexOf("function awardFlowers("));
const ctx=vm.createContext({});vm.runInContext(source,ctx);
const key=(gain,branch,detail)=>ctx.settlementArtKey(gain,{headline:{branch,detail}}, "round-a");
test("eight art families and strict 30% thresholds",()=>{
 assert.equal(key(30.01,"key"),"extremeWin");
 assert.equal(key(-30.01,"behavior","delay"),"extremeLoss");
 assert.equal(key(30,"key"),"keyWin");
 assert.equal(key(-30,"key"),"keyLoss");
 assert.ok(["smallWin","sheep"].includes(key(5.9,"same_sign")));
 assert.equal(key(10.01,"single"),"keyWin");
 assert.equal(key(.5,"single"),"flat");
 assert.equal(key(-.5,"single"),"flat");
 assert.equal(key(-3.44,"single"),"smallLoss");
 assert.equal(key(0,"empty"),"idle");
 assert.equal(key(0,"outcome"),"flat");
});
test("dynamic review fields remain in source",()=>{
 assert.match(html,/priceChange\(game\.openingClose,game\.candles\.at\(-1\)\[4\]\)/);
});
test("deployed page permits same-origin art and every tile is served byte-for-byte",async()=>{
 const {default:worker}=await import("../dist/server/index.js");
 const page=await worker.fetch(new Request("https://test.invalid/"),{});
 assert.match(page.headers.get("Content-Security-Policy"),/img-src 'self'/);
 const pageHtml=await page.text();
 const versions=JSON.parse(pageHtml.match(/const AWARD_ASSET_VERSIONS = (\{[^;]+\});/)[1]);
 const wordmarkSrc=pageHtml.match(/<img src="([^"]+)" alt="K 线茶话会"/)[1];
 assert.equal(wordmarkSrc,"/art/settlement/site-wordmark.webp?v="+versions["site-wordmark"]);
 const wordmark=await worker.fetch(new Request("https://test.invalid"+wordmarkSrc),{});
 assert.equal(wordmark.status,200);
 assert.deepEqual(Buffer.from(await wordmark.arrayBuffer()),readFileSync(new URL("../art/tiles/site-wordmark.webp",import.meta.url)));
 for(const k of [...["keyWin","smallWin","smallLoss","keyLoss","idle","flat","extremeWin","extremeLoss","sheep"].map(k=>"layer-"+k),...[1,2,3,5].map(i=>"duo-"+i),"flowers","site-wordmark"]){
  const file=readFileSync(new URL("../art/tiles/"+k+".webp",import.meta.url));
  assert.equal(versions[k],createHash("sha256").update(file).digest("hex").slice(0,16));
  const response=await worker.fetch(new Request("https://test.invalid/art/settlement/"+k+".webp?v="+versions[k]),{});
  assert.equal(response.status,200);
  assert.equal(response.headers.get("Content-Type"),"image/webp");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),readFileSync(new URL("../art/tiles/"+k+".webp",import.meta.url)));
 }
});
test("normal analysis excludes marked retrains while history retains both",async()=>{
 const {default:worker}=await import("../dist/server/index.js");
 const queries=[];
 const db={prepare(sql){queries.push(sql);return {bind(){return this},async all(){return {results:[]}}}},async batch(){return [{results:[]},{results:[{total:0,retrains:0}]}]}};
 const headers={"oai-authenticated-user-id":"test"};
 await worker.fetch(new Request("https://test.invalid/api/replays?kind=solo&all=1",{headers}),{DB:withLegacyProfile(db)});
 assert.match(queries.at(-1),/retrain.*= 0/);
 await worker.fetch(new Request("https://test.invalid/api/replays?kind=solo&history=1&loss=retrain",{headers}),{DB:withLegacyProfile(db)});
 assert.ok(queries.some(q=>q.includes("retrain'),0) = 1")&&q.includes("LIMIT")));
});
test("solo illustration uses eight independent assets and dynamic curved titles",()=>{
 const source=html.slice(html.indexOf("const AWARD_LAYER_ART"),html.indexOf("function awardFlowers("));
 let svg;
 const document={createElement:()=>({append(){}}),createElementNS:()=>svg={attrs:{},setAttribute(k,v){this.attrs[k]=v},querySelector(){return {set textContent(v){svg.title=v}}}}};
 const c=vm.createContext({document});vm.runInContext(source,c);
 for(const key of ["keyWin","smallWin","smallLoss","keyLoss","idle","flat","extremeWin","extremeLoss"]){
  c.awardLayeredHeader(key,{textContent:"兜兜转转，刚好持平"});
  assert.equal(svg.title,"兜兜转转，刚好持平");
  assert.match(svg.innerHTML,new RegExp("/art/settlement/layer-"+key+"\\.webp\\?v="));
  assert.match(svg.innerHTML,/<textPath href="#award-layer-.*-baseline"/);
  assert.equal(svg.attrs["aria-label"],svg.title);
 }
 assert.match(html,/if\(duel\)box\.append\(nameLabel,score,heading\)/);
});
test("sheep plaque straddles the paper join, and only hedgehog paw is lifted",()=>{
 const source=html.slice(html.indexOf("const AWARD_LAYER_ART"),html.indexOf("function awardFlowers("));
 let svg;
 const document={createElement:()=>({append(){}}),createElementNS:()=>svg={attrs:{},setAttribute(k,v){this.attrs[k]=v},querySelector(){return {set textContent(v){svg.title=v}}}}};
 const c=vm.createContext({document});vm.runInContext(source,c);
 c.awardLayeredHeader("sheep",{textContent:"左侧入场"});
 assert.match(svg.innerHTML,/data-sheep-side-fill="true"/);
 assert.match(svg.innerHTML,/<path transform="translate\(0 112\)"/);
 assert.match(svg.innerHTML,/<g transform="translate\(0 40\)">/);
 c.awardLayeredHeader("flat",{textContent:"还好留了一口"});
 assert.doesNotMatch(svg.innerHTML,/data-sheep-side-fill/);
 assert.match(svg.innerHTML,/<g transform="translate\(58\.75033025099075 2\) scale\(/);
 c.awardLayeredHeader("smallWin",{textContent:"有赚有得"});
 assert.doesNotMatch(svg.innerHTML,/data-sheep-side-fill/);
 assert.match(svg.innerHTML,/<g transform="translate\(59\.915404871626066 12\) scale\(/);
});
test("each duel pairing renders a shared layered header with live title",()=>{
 const source=html.slice(html.indexOf("const AWARD_LAYER_ART"),html.indexOf("function awardFlowers("));
 let svg;
 const document={createElementNS:()=>svg={attrs:{},setAttribute(k,v){this.attrs[k]=v}}};
 const c=vm.createContext({document});vm.runInContext(source,c);
 for(const i of [1,2,3,5]){
  const header=c.awardDuoHeader(i);
  assert.equal(header.svg,svg);
  assert.match(svg.innerHTML,new RegExp("/art/settlement/duo-"+i+"\\.webp\\?v="));
  assert.match(svg.innerHTML,/>双人局结算<\/text>/);
  assert.match(svg.innerHTML,/fill="#fffdfa"/);
  assert.ok(header.bodyStart>0.4&&header.bodyStart<0.6);
 }
 assert.match(html,/AWARD_DUO_ACTIVE=\[1,2,3,5\]/);
 assert.match(html,/use.dataset.reviewMarker=player/);
 assert.doesNotMatch(html,/detail.textContent="查看详情/);
 assert.match(html,/<filter id="award-foliage-tone"/);
 assert.match(html,/filter:url\(#award-foliage-tone\)/);
});

test("the header-to-paper join and footer use the same size-scaled white outline",()=>{
 const source=html.slice(html.indexOf("const AWARD_LAYER_ART"),html.indexOf("function awardFlowers("));
 let svg,style;
 const document={createElement:()=>({append(){},style:style={values:{},setProperty(k,v){this.values[k]=v}}}),createElementNS:()=>svg={attrs:{},setAttribute(k,v){this.attrs[k]=v},querySelector(){return {set textContent(v){svg.title=v}}}}};
 const c=vm.createContext({document});vm.runInContext(source,c);
 const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8);
 for(const key of ["smallWin","smallLoss","keyLoss","idle","extremeWin","extremeLoss","keyWin","flat","sheep"]){
   c.awardLayeredHeader(key,{textContent:"结算"});
   const m=svg.innerHTML.match(/<path transform="translate\(0 [^"]+\)" d="M([\d.]+) 321 [^"]+" fill="#fffdfa" stroke="#fffdf9" stroke-width="([\d.]+)"/);
   assert.ok(m,key);
   const width=Number(m[2]);
   close(Number(m[1])-width/2,64.5);
   close(style.values["--award-outline-ratio"]*870.5,width);
   assert.ok(width>10 && width<11);
 }
 for(const i of [1,2,3,5]){
   const header=c.awardDuoHeader(i);
   const m=svg.innerHTML.match(/<path d="M([\d.]+) [^"]+" fill="#fffdfa" stroke="#fffdf9" stroke-width="([\d.]+)"/);
   assert.ok(m);
   close(Number(m[1])-Number(m[2])/2,64.5);
   close(header.outlineRatio*870.5,Number(m[2]));
 }
 assert.match(html,/--award-bottom-inset:calc\(var\(--award-paper-width\) \* var\(--award-outline-ratio\)\)/);
 assert.equal((html.match(/border:var\(--award-bottom-inset\) solid #fffdf9/g)||[]).length,2);
 assert.match(html,/margin-inline:calc\(var\(--award-bottom-inset\) - 9px\)/);
});
