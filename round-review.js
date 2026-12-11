const percent = value => (value > 0 ? "+" : "") + value.toFixed(2) + "%";

function roundDay(game, bar) {
  return bar - (game.openingBar ?? (game.candles.at(-1)[0] - game.completed));
}

function priceChange(from, to) {
  return (to / from - 1) * 100;
}

function completedTrades(game, player) {
  const trades = [];
  let buy;
  for (const mark of game.markers) {
    if (mark.player !== player) continue;
    if (mark.side === "B") {
      buy = mark;
    } else if (mark.side === "S" && buy) {
      // An opening sale ends exposure before that day's range. Settlement includes it.
      const end = mark.settlement ? mark.bar : mark.bar - 1;
      const held = game.candles.slice(buy.bar - 1, end);
      const low = Math.min(buy.price, mark.price, ...held.map(row => row[3]));
      const peakClose = Math.max(buy.price, ...held.map(row => row[4]));
      trades.push({
        buy,
        sell: mark,
        entryStep: roundDay(game, buy.bar),
        exitStep: roundDay(game, mark.bar),
        settlement: mark.settlement,
        heldDays: held.length,
        gain: priceChange(buy.price, mark.price),
        drawdown: priceChange(buy.price, low),
        peakGain: priceChange(buy.price, peakClose)
      });
      buy = undefined;
    }
  }
  return trades;
}

// Astra-reviewed settlement v2. All predicates use exact decimal rationals.
// Public values are Numbers only after decisions are made; this file is shared by Worker and browser.
const SETTLEMENT_VERSION = "v2-astra-2026-12-07";
const SETTLEMENT_HEADLINE_VERSION = "v2-astra-headline-2026-12-07";
const srGcd = (a,b) => { a=a<0n?-a:a; b=b<0n?-b:b; while(b){[a,b]=[b,a%b];} return a||1n; };
function srQ(n,d=1n) { if(d===0n) throw Error("zero denominator"); if(d<0n){n=-n;d=-d;} const g=srGcd(n,d);return [n/g,d/g]; }
function srDecimal(v) {
  if(typeof v!=="number" || !Number.isFinite(v)) return null;
  const m=String(v).match(/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i);
  if(!m)return null;
  const f=m[3]||"", e=Number(m[4]||0)-f.length;let n=BigInt(m[2]+f)*(m[1]?-1n:1n);
  return e>=0?srQ(n*10n**BigInt(e)):srQ(n,10n**BigInt(-e));
}
const srZero=srQ(0n), srOne=srQ(1n);
const srAdd=(a,b)=>srQ(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
const srNeg=a=>[-a[0],a[1]], srSub=(a,b)=>srAdd(a,srNeg(b));
const srMul=(a,b)=>srQ(a[0]*b[0],a[1]*b[1]), srDiv=(a,b)=>srQ(a[0]*b[1],a[1]*b[0]);
const srCmp=(a,b)=>a[0]*b[1]<b[0]*a[1]?-1:a[0]*b[1]>b[0]*a[1]?1:0;
const srAbs=a=>a[0]<0n?srNeg(a):a, srScale=(a,b)=>srMul(a,srDecimal(b));
const srMax=(...a)=>a.reduce((x,y)=>srCmp(x,y)>=0?x:y),srMin=(...a)=>a.reduce((x,y)=>srCmp(x,y)<=0?x:y);
const srNum=a=>a==null?null:Number(a[0])/Number(a[1]);
const srReturn=(from,to)=>srScale(srSub(srDiv(to,from),srOne),100);
function srMedian(a) { if(!a.length)return null; const s=[...a].sort(srCmp),i=Math.floor(s.length/2);return s.length%2?s[i]:srScale(srAdd(s[i-1],s[i]),.5); }
const srAtLeast=(v,t)=>v==null?null:srCmp(v,t)>=0;
const srAtMost=(v,t)=>v==null?null:srCmp(v,t)<=0;
function srAnd(...v){return v.includes(false)?false:v.includes(null)?null:true;}
function srOr(...v){return v.includes(true)?true:v.includes(null)?null:false;}
function srBar(game,bar) {
  const r=game.candles[bar-1]; if(!r || r[0]!==bar)return null;
  const [o,h,l,c]=r.slice(1,5).map(srDecimal),v=srDecimal(r[5]);
  if(![o,h,l,c].every(x=>x&&srCmp(x,srZero)>0)||srCmp(h,srMax(o,c))<0||srCmp(l,srMin(o,c))>0)return null;
  return {o,h,l,c,v:v&&srCmp(v,srZero)>=0?v:null};
}
function srGrid(game,e,cap=null){
  const trs=[];
  for(let t=e-10;t<e;t++){
    const b=srBar(game,t),prev=srBar(game,t-1)?.c ?? (t===1?srDecimal(game.previousClose):null);
    if(b&&prev&&srCmp(prev,srZero)>0)trs.push(srReturn(prev,srAdd(prev,srSub(srMax(b.h,prev),srMin(b.l,prev)))));
  }
  const raw=trs.length>=5?srMedian(trs):null;
  const effective=raw??srDecimal(3), min=srDecimal(1.5);
  let grid=srMax(min,effective);if(cap!==null)grid=srMin(grid,srDecimal(cap));
  return {raw,grid,source:raw===null?"default_3":trs.length===10?"median_10":"partial_median",validCount:trs.length,lowerClamped:srCmp(effective,min)<0,upperClamped:cap!==null&&srCmp(effective,srDecimal(cap))>0};
}
function srEntry(game,e,g) {
  const b=srBar(game,e-1),before=srBar(game,e-2),base=srBar(game,e-6);
  const ten=Array.from({length:10},(_,i)=>srBar(game,e-10+i));
  const vol=Array.from({length:10},(_,i)=>srBar(game,e-11+i)?.v);
  const prior5=b&&base&&Array.from({length:6},(_,i)=>srBar(game,e-6+i)).every(Boolean)?srReturn(base.c,b.c):null;
  let pos=null;
  if(ten.every(Boolean)){
    const low=srMin(...ten.map(q=>q.l)),high=srMax(...ten.map(q=>q.h));
    pos=srCmp(low,high)===0?srDecimal(.5):srDiv(srSub(b.c,low),srSub(high,low));
  }
  const priorRise=b&&before?srReturn(before.c,b.c):null;
  const baseVol=vol.every(Boolean)?srMedian(vol):null;
  const volumeRatio=baseVol&&srCmp(baseVol,srZero)>0&&b?.v?srDiv(b.v,baseVol):null;
  const flatBar=b?srCmp(b.h,b.l)===0:null;
  const location=b&&!flatBar?srDiv(srSub(b.c,b.l),srSub(b.h,b.l)):null;
  const left=srAnd(srAtMost(prior5,srScale(g,-2)),srAtMost(pos,srDecimal(.25)));
  const trend=srAnd(srAtLeast(prior5,srScale(g,2)),srAtLeast(pos,srDecimal(.75)));
  const impulse=srAnd(srAtLeast(priorRise,srScale(g,1.25)),srAtLeast(volumeRatio,srDecimal(1.5)),srAtLeast(location,srDecimal(.70)));
  const impulseHigh=srAnd(impulse,srAtLeast(pos,srDecimal(.75)));
  const fill=srBar(game,e); const fillGap=fill&&b?srReturn(b.c,fill.o):null;
  return {prior5,pos,priorRise,volumeRatio,location,flatBar,baseVol,left,trend,impulse,impulseHigh,fillGap,
    bullishBody:b?srCmp(b.c,b.o)>0:null,inputMaxBar:e-1};
}
function srTail(path,predicate){
  if(!path.length || predicate(path.at(-1))!==true)return [];
  let i=path.length-1;while(i>0 && predicate(path[i-1])===true)i--;
  return path.slice(i);
}
function srCountHolds(events){return events.filter(v=>v.canSell===true&&v.action==="hold").length;}
function srPath(game,player,trade,g){
  const e=trade.buy.bar,x=trade.sell.bar,entry=srDecimal(trade.buy.price),final=srReturn(entry,srDecimal(trade.sell.price));
  const end=x-1; // Both exit types have the same last actionable close: x-1.
  const events=[];
  for(let t=e;t<=end;t++){
    const current=srBar(game,t),next=srBar(game,t+1),day=roundDay(game,t),action=game.history?.[day]?.moves?.[player]?.action??null;
    events.push({bar:t,day,r:current?srReturn(entry,current.c):null,closePrice:srNum(current?.c),nextOpen:next?srReturn(entry,next.o):null,nextOpenPrice:srNum(next?.o),action,canSell:action==="sell"||action==="hold"?true:action==null?null:false});
  }
  const known=events.every(ev=>ev.r!==null && ev.canSell===true);
  const z=events.at(-1)??null;
  const mfe=known&&events.length?srMax(...events.map(v=>v.r)):null;
  const mae=known&&events.length?srMin(...events.map(v=>v.r)):null;
  const peak=mfe?events.findLast(v=>srCmp(v.r,mfe)===0):null;
  const deep=v=>srAtMost(v.r,srScale(g,-2));
  const first=events.find(v=>deep(v)===true)??null;
  const missed=first&&known?srCountHolds(events.filter(v=>v.bar>=first.bar)):null;
  const deepTail=srTail(events,deep),s=deepTail[0]??null,deepHolds=srCountHolds(deepTail);
  const aggravation=s&&z?.r?srSub(s.r,z.r):null;
  const aggravates=srAtLeast(aggravation,srScale(g,.75));
  const Q=r=>mfe===null||r===null?null:srCmp(mfe,srScale(g,2))>=0&&srCmp(srSub(mfe,r),srMax(srScale(g,1.5),srScale(mfe,.5)))>=0;
  const giveTail=srTail(events,v=>Q(v.r)),giveHolds=srCountHolds(giveTail);
  const risk=known?(!trade.settlement&&first!==null&&missed<=1):null;
  const delay=known?(!trade.settlement&&deepHolds>=3&&aggravates===true):null;
  const forced=known?(Boolean(trade.settlement)&&deepHolds>=3):null;
  const give=known?giveHolds>=1:null;
  const post=[];
  for(let t=x+(trade.settlement?1:0);t<x+(trade.settlement?1:0)+5;t++){const b=srBar(game,t);if(b)post.push(srReturn(srDecimal(trade.sell.price),b.c));else break;}
  const held=Array.from({length:x-e+(trade.settlement?1:0)},(_,i)=>srBar(game,e+i));
  const validHeld=held.every(Boolean);
  const allClose=validHeld?[srZero,final,...held.map(b=>srReturn(entry,b.c))]:null;
  const allIntradayHigh=validHeld?[srZero,final,...held.map(b=>srReturn(entry,b.h))]:null;
  const allIntradayLow=validHeld?[srZero,final,...held.map(b=>srReturn(entry,b.l))]:null;
  return {events,known,z,mfe,mae,peak,first,missed,s,deepHolds,aggravation,aggravates,risk,delay,forced,give,giveTail,giveHolds,final,realizedGiveback:known&&events.length===0?false:Q(final),post,
    fullMFE:allClose?srMax(...allClose):null,fullMAE:allClose?srMin(...allClose):null,
    intradayMFE:allIntradayHigh?srMax(...allIntradayHigh):null,intradayMAE:allIntradayLow?srMin(...allIntradayLow):null};
}
const SR_FAMILY_ORDER=["forced","give","risk","delay","trend","impulse","left"];
const SR_TITLES={forced:"扛到结算",give:"浮盈回吐后还在拿",risk:"险中脱身",delay:"深亏后仍续持",trend:"顺着趋势进场",impulse:"放量急拉后买入",left:"左侧入场"};
const SR_LABELS={forced:"深亏持到结算",give:"回吐后仍续持",risk:"风险快退",delay:"深亏续持后恶化",trend:"趋势高位入场",impulse:"放量急拉后买入",left:"左侧低位入场"};
function srHeadline(facts,total) {
  const n=facts.length;if(!n)return {branch:"empty",detail:"",title:"不动如山",evidence:"全程空仓",quip:"买入键今天休了个假。"};
  const sumW=facts.reduce((s,f)=>srAdd(s,f.w),srZero);
  const completeW=facts.every(f=>f.trade.path.known);
  const candidates=SR_FAMILY_ORDER.map((key,rank)=>{
    const hits=facts.filter(f=>f.tags.includes(key));const count=hits.length;
    const w=hits.reduce((s,f)=>srAdd(s,f.w),srZero);
    return {key,rank,count,B:srQ(BigInt(count),BigInt(n)),V:srCmp(sumW,srZero)===0?srQ(BigInt(count),BigInt(n)):srDiv(w,sumW)};
  }).filter(c=>completeW&&srCmp(c.B,srDecimal(.5))>0&&srCmp(c.V,srDecimal(.5))>0)
    .sort((a,b)=>(a.rank<4?0:1)-(b.rank<4?0:1)||srCmp(b.B,a.B)||srCmp(b.V,a.V)||a.rank-b.rank);
  if(candidates.length){const c=candidates[0];return {branch:c.rank<4?"behavior":"entry",detail:c.key,title:SR_TITLES[c.key],evidence:c.count+"笔 / 共"+n+"笔 · "+SR_LABELS[c.key],quip:"本局权益振幅覆盖 "+(srNum(c.V)*100).toFixed(1)+"%。",count:c.count,B:srNum(c.B),V:srNum(c.V)};}
  const sign=srCmp(total,srZero),outcome=sign>0?"收涨":sign<0?"收跌":"持平";
  if(n===1)return {branch:"single",detail:"",title:"单笔"+outcome,evidence:"整局 "+percent(srNum(total)),quip:"这一局只出手了一次。"};
  const absTotal=facts.reduce((s,f)=>srAdd(s,srAbs(f.c)),srZero);
  const key=facts.findIndex(f=>srCmp(srAbs(f.c),srZero)>0&&srCmp(srAbs(f.c),srScale(srSub(absTotal,srAbs(f.c)),2))>=0);
  if(key>=0){const f=facts[key];return {branch:"key",detail:String(key+1),title:"关键第 "+(key+1)+" 笔",evidence:"权益贡献 "+percent(srNum(f.c))+" · "+(f.tags.map(t=>SR_LABELS[t]).join("、")||"本笔 "+percent(f.trade.finalGain)),quip:"这一笔对整局成绩影响最大。"};}
  const nonzero=facts.filter(f=>srCmp(f.c,srZero)!==0);
  if(nonzero.length&&nonzero.every(f=>srCmp(f.c,srZero)===srCmp(nonzero[0].c,srZero))){
    const positive=srCmp(nonzero[0].c,srZero)>0;
    return {branch:"same_sign",detail:positive?"1":"-1",title:positive?"多笔攒出盈利":"多笔亏损累积",evidence:nonzero.length+"笔"+(positive?"盈利":"亏损")+" · "+percent(srNum(total)),quip:positive?"一笔一笔攒起来的成绩。":"几笔小账合起来也不小。"};
  }
  const pos=facts.reduce((s,f)=>srCmp(f.c,srZero)>0?srAdd(s,f.c):s,srZero),neg=facts.reduce((s,f)=>srCmp(f.c,srZero)<0?srAdd(s,f.c):s,srZero);
  return {branch:"outcome",detail:"",title:"本局"+outcome,evidence:"盈利贡献 "+percent(srNum(pos))+" · 亏损贡献 "+percent(srNum(neg)),quip:nonzero.length?"有赚有亏，最后看总账。":"每一笔都持平。"};
}
function settlementRoundCard(game,player) {
  if(game.settlementCards?.[player])return game.settlementCards[player];
  const trades=completedTrades(game,player), facts=[];
  let capital=srDecimal(10000);const initial=capital;
  for(const [i,trade] of trades.entries()){
    const e=trade.buy.bar,x=trade.sell.bar;const gs=srGrid(game,e),g=gs.grid;const en=srEntry(game,e,g),p=srPath(game,player,trade,g);
    const c=srScale(srDiv(srMul(capital,srScale(p.final,.01)),initial),100);
    const w=p.known?srMul(capital,srScale(srSub(srMax(srZero,p.mfe??srZero),srMin(srZero,p.mae??srZero)),.01)):srZero;
    const tags=SR_FAMILY_ORDER.filter(k=>({forced:p.forced,give:p.give,risk:p.risk,delay:p.delay,trend:en.trend,impulse:en.impulse,left:en.left})[k]===true);
    const high=srOr(en.trend,en.impulseHigh),pathTrapped=srAtMost(p.mae,srNeg(g)),finalTrapped=srAtMost(p.final,srNeg(g));
    const t={index:i+1,entryDay:trade.entryStep,exitDay:trade.exitStep,entryPrice:trade.buy.price,exitPrice:trade.sell.price,settlement:Boolean(trade.settlement),
      rawGrid:srNum(gs.raw),grid:srNum(g),gridSource:gs.source,gridValidTR:gs.validCount,gridLowerClamped:gs.lowerClamped,gridUpperClamped:false,baselineCap5:srNum(srGrid(game,e,5).grid),
      entry:{prior5Trend:srNum(en.prior5),position10:srNum(en.pos),priorDayGain:srNum(en.priorRise),priorDayVolumeRatio:srNum(en.volumeRatio),volumeBaseline:srNum(en.baseVol),closeLocation:srNum(en.location),flatBar:en.flatBar,bullishBody:en.bullishBody,inputMaxDay:roundDay(game,en.inputMaxBar),
        left:en.left,trend:en.trend,impulse:en.impulse,impulseHigh:en.impulseHigh,neutral:en.left===false&&en.trend===false&&en.impulse===false,unknown:[en.left,en.trend,en.impulse].some(v=>v===null)},
      fillGapPct:srNum(en.fillGap),lowerFill:srAtMost(en.fillGap,srNeg(srScale(g,.5)))===null?null:srCmp(en.fillGap,srScale(g,-.5))<0,
      finalGain:srNum(p.final),lastVisibleDay:p.z?.day??null,lastVisibleGain:srNum(p.z?.r),decisionMFE:srNum(p.mfe),decisionMAE:srNum(p.mae),lastPeakDay:p.peak?.day??null,
      peakToExitOpportunities:p.peak?srCountHolds(p.events.filter(v=>v.bar>=p.peak.bar)):null,
      firstDeepLossDay:p.first?.day??null,missedExitOpportunities:p.missed,riskOpportunityNumber:p.risk?p.missed+1:null,riskExitInZone:p.risk?srAtMost(p.z?.r,srScale(g,-2)):null,
      deepTailStart:p.s?.day??null,deepTailHolds:p.deepHolds,observableAggravation:p.s?p.aggravates:false,observableAggravationPct:srNum(p.aggravation),settlementAggravationPct:p.s?srNum(srSub(p.s.r,p.final)):null,
      givebackTailStart:p.giveTail[0]?.day??null,givebackTailHolds:p.giveHolds,realizedGiveback:p.realizedGiveback,
      realizedGivebackPct:p.mfe?srNum(srSub(p.mfe,p.final)):null,
      executionGapPct:p.z&&p.z.r?srNum(srSub(p.final,p.z.r)):null,
      path:{known:p.known,risk:p.risk,delay:p.delay,forced:p.forced,give:p.give},
      chaseTrapped:srAnd(high,srOr(pathTrapped,finalTrapped)),chaseTrappedPath:pathTrapped,chaseTrappedFinal:finalTrapped,
      events:p.events.map(v=>({signalDay:v.day,responseDay:v.day+1,visibleClosePrice:v.closePrice,visibleCloseGain:srNum(v.r),nextOpenPrice:v.nextOpenPrice,nextOpenGain:srNum(v.nextOpen),canSell:v.canSell,action:v.action,executionPrice:v.action==="sell"?v.nextOpenPrice:null})),
      fullHoldingMFE:srNum(p.fullMFE),fullHoldingMAE:srNum(p.fullMAE),intradayMFE:srNum(p.intradayMFE),intradayMAE:srNum(p.intradayMAE),
      posthoc:{days:p.post.length,complete:p.post.length===5,maxCloseGain:p.post.length?srNum(srMax(...p.post)):null,minCloseGain:p.post.length?srNum(srMin(...p.post)):null},
      tags,entryAmount:srNum(capital),contributionPct:srNum(c),visibleAmplitudeAmount:srNum(w)};
    facts.push({trade:t,tags,c,w,g});capital=srMul(capital,srAdd(srOne,srScale(p.final,.01)));
  }
  const total=srScale(srSub(srDiv(capital,initial),srOne),100);
  const headline=srHeadline(facts,total);
  const sum=(sign)=>srNum(facts.reduce((a,f)=>srCmp(f.c,srZero)===sign?srAdd(a,f.c):a,srZero));
  // Exact input is retained in the saved game itself. FNV-1a is a stable snapshot identifier,
  // not a cryptographic security primitive; exclude subsequently editable notes.
  let hash=2166136261;const source=JSON.stringify([game.round,game.candles,game.history?.map(h=>h.moves?.[player]?.action),trades.map(t=>[t.buy.bar,t.buy.price,t.sell.bar,t.sell.price,t.settlement])]);
  for(let i=0;i<source.length;i++){hash=Math.imul(hash^source.charCodeAt(i),16777619)>>>0;}
  return {version:SETTLEMENT_VERSION,headlineVersion:SETTLEMENT_HEADLINE_VERSION,inputHash:hash.toString(16).padStart(8,"0"),
    headline,roundGain:srNum(total),positiveContribution:sum(1),negativeContribution:sum(-1),roundGrid:srNum(srMedian(facts.map(f=>f.g))),
    parameters:{gridMinimumPct:1.5,gridMaximumPct:null,gridDefaultPct:3,gridWindow:10,minimumValidTR:5,trendGridMultiple:2,lowPosition:.25,highPosition:.75,impulseGridMultiple:1.25,impulseVolumeRatio:1.5,impulseCloseLocation:.70,deepLossGridMultiple:2,aggravationGridMultiple:.75,riskExitMaxMissed:1,deepHoldMin:3,profitPeakGridMultiple:2,givebackGridMultiple:1.5,givebackFraction:.5,chaseLossGridMultiple:1,postWindow:5,headlineMajority:.5,keyContributionMultiple:2},trades:facts.map(f=>f.trade)};
}
function reviewRoundPlayer(game,player) {
  const card=settlementRoundCard(game,player);
  return {...card.headline,version:card.version,headlineVersion:card.headlineVersion};
}
