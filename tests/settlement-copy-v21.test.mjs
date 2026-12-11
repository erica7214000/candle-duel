import { readPageSource } from "../page-source.mjs";
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const html=readPageSource();
const context=vm.createContext({});
vm.runInContext(html.slice(html.indexOf('function settlementArtKey('),html.indexOf('function awardLayeredHeader(')),context);
const trade=(index,finalGain,contributionPct)=>({index,entryDay:1,exitDay:4,finalGain,contributionPct,tags:[],decisionMFE:0,intradayMAE:0});
const card=(trades,roundGain)=>({trades,roundGain,headline:{branch:'outcome'}});
const game={round:'r',total:15};
test('last-trade reversal is factual, stable and supplies genuine paired short copy',()=>{
 const c=card([trade(1,-5,-5),trade(2,10,9.5)],4.5);
 const a=context.awardFact(c,game,'xixi');assert.equal(JSON.stringify(a),JSON.stringify(context.awardFact(c,game,'xixi')));
 assert.match(a.short,/翻红|扭亏为盈/);assert.ok(!a.evidence.includes('{'));
});
test('empty uses actual game length, and near-flat art does not claim exact zero',()=>{
 const c=card([],0); const a=context.awardFact(c,game,'xixi');assert.ok(!a.evidence.includes('{'));assert.equal(context.settlementArtKey(.4,card([trade(1,.4,.4)],.4),'r'),'flat');
 assert.notEqual(context.awardFact(card([trade(1,.4,.4)],.4),game,'xixi').title,'原封奉还');
});
