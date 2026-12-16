import {test} from 'node:test';import assert from 'node:assert/strict';
import {TIMEFRAMES,normalizeBars,indicators,analyzeTechnical} from '../technical.mjs';
const NOW=Date.UTC(2026,11,16,4,30,30);
function sample(k,{n=250,dir=1,flat=false}={}){
 const step=TIMEFRAMES[k],end=Math.floor(NOW/step)*step;
 return Array.from({length:n},(_,j)=>{
  const t=end-step*(n-j),c=100+(flat?0:dir*(j*.05+Math.sin(j)*.17));
  return [t,c-.04,c+.12,c-.13,c,100+(j===n-1?30:0),t+step-1,10000];
 });
}
const all=(dir=1)=>Object.fromEntries(Object.keys(TIMEFRAMES).map(k=>[k,sample(k,{dir})]));
test('normalize orders, deduplicates, rejects in-progress data and trusts only contiguous suffix',()=>{
 let a=sample('1m',{n:7});const step=TIMEFRAMES['1m'],t=a.at(-1)[0]+step;
 const open=[t,1,1.1,.9,1,100,t+step-1,100];
 const out=normalizeBars([a[4],a[6],a[4],a[5],a[0],open],'1m',NOW);
 assert.equal(out.length,3);assert.equal(out[0].t,a[4][0]);assert.equal(out.at(-1).c,a[6][4]);
});
test('constant prices yield neutral RSI with bounded indicators and exact 200-EMA',()=>{
 const d=indicators(normalizeBars(sample('1m',{flat:true}),'1m',NOW));
 assert.equal(d.rsi,50);assert.equal(d.ema[200],100);assert.equal(d.macd,0);assert.equal(d.adx,0);assert.equal(d.obv,0);
 assert.equal(d.bollinger.mid,100);assert.ok(d.atr>0);assert.equal(d.trend,0);
});
test('validated scoring, technical metrics and conditional long prices',()=>{
 const d=analyzeTechnical({timeframes:all(),now:NOW,bid:112.3,ask:112.31,quoteAt:NOW-2000,marketMood:.65,quoteVolume24h:1e9});
 assert.ok(d.score>=0&&d.score<=100);assert.equal(d.components.reduce((s,x)=>s+x.max,0),100);assert.ok(d.indicators.adx>=0&&d.indicators.adx<=100);
 assert.ok(d.plan.stop<d.plan.entry&&d.plan.targets.every(t=>t>d.plan.entry));assert.ok(d.plan.costIncludesSpread);assert.ok(d.indicators.vwap>0);assert.ok(d.risk.score>=0&&d.risk.score<=100);
});
test('a short conditional model puts targets below entry and stop above',()=>{
 const d=analyzeTechnical({timeframes:all(-1),direction:'short',mode:'swing',now:NOW,bid:87.6,ask:87.61,quoteAt:NOW-1,marketMood:.35,quoteVolume24h:1e8});
 assert.ok(d.plan.stop>d.plan.entry&&d.plan.targets.every(t=>t<d.plan.entry));assert.ok(d.frames['1d'].indicators);
 assert.equal(d.mode.hold,'1~7일');
});
test('no fresh quote blocks a live candidate; no sentiment claim is invented',()=>{
 const d=analyzeTechnical({timeframes:all(),now:NOW,bid:110,ask:110.1,quoteAt:NOW-120000});
 assert.equal(d.status,'data-hold');assert.equal(d.components.find(x=>x.key==='mood').points,null);
 assert.equal(d.plan.costIncludesSpread,false);assert.equal(d.risk.partial,true);
});
test('missing data returns withheld grade and a conflict never becomes ready',()=>{
 const empty=analyzeTechnical();assert.equal(empty.grade,null);assert.equal(empty.plan,null);
 const bars=all();bars['15m']=sample('15m',{dir:-1});
 const d=analyzeTechnical({timeframes:bars,now:NOW,bid:112.3,ask:112.31,quoteAt:NOW-5,marketMood:.75,quoteVolume24h:1e9});
 assert.notEqual(d.status,'conditional-ready');assert.ok(d.warnings.some(w=>w.includes('충돌')));assert.ok(['C','D'].includes(d.grade));
});
