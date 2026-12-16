import {test} from 'node:test';import assert from 'node:assert/strict';
import {historyWindow,historyChunks,fetchHistory,contiguousSuffix,replay,summarizeTrades} from '../replay-lab.mjs';
const H=3_600_000,N=1800000000000,end=Math.floor(N/H)*H;
const base=Array.from({length:50},(_,i)=>({t:end+i*H,end:end+(i+1)*H,o:100,h:101,l:99,c:100}));
const set=(at,props)=>base.map((row,i)=>i===at?{...row,...props}:{...row});
test('history uses closed time buckets and bounded sequential chunks',()=>{
 const w=historyWindow({days:365,now:N+109}),c=historyChunks(w);
 assert.equal(w.interval,'1h');assert.equal(w.end,end);assert.equal(c.length,12);
 assert.equal(c.at(-1).end,w.end);assert.equal(c.reduce((n,r)=>n+r.limit,0),8760);
 assert.ok(c.every(r=>r.limit<=750));
 assert.equal(historyWindow({days:7,now:N}).interval,'15m');
});
test('fetch history uses documented known endpoint and preserves actual omissions',async()=>{
 const w=historyWindow({days:7,now:N});const seen=[];
 const data=await fetchHistory({market:'coin',symbol:'BTCUSD_PERP',days:7,now:N,getJSON:async address=>{
  const u=new URL(address);seen.push(u.host);assert.equal(u.pathname,'/dapi/v1/klines');
  assert.equal(Number(u.searchParams.get('endTime')),w.end-1);
  return [w.end-4*w.step,w.end-2*w.step,w.end-w.step,w.end].map(t=>[t,'100','101','99','100','0',t+w.step-1]);
 }});
 assert.deepEqual(seen,['dapi.binance.com']);assert.equal(data.received,3);assert.equal(data.bars.length,2);assert.equal(data.complete,false);
 assert.deepEqual(contiguousSuffix(data.bars.slice(0,1),w),[]);
});
test('only uses next open for OOS signal and selects stop if both thresholds touch',()=>{
 const bars=set(25,{h:104,c:104});Object.assign(bars[26],{o:104,h:115,l:90,c:104});
 const r=replay({bars,step:H,feeBps:5,slipBps:5});
 assert.equal(r.tradeLog.length,1);assert.equal(r.tradeLog[0].entryAt,bars[26].t);
 assert.equal(r.tradeLog[0].reason,'손절');assert.ok(r.cumulativeReturn<r.grossReturn);
 assert.ok(Math.abs(r.mdd+r.cumulativeReturn)<1e-10);
});
test('rejects missing bars and spot short; pre-split spikes cannot enter',()=>{
 const bars=set(20,{h:104,c:104});assert.equal(replay({bars,step:H}).trades,0);
 assert.throws(()=>replay({bars:bars.filter((_,i)=>i!==24),step:H}),/연속/);
 assert.throws(()=>replay({bars,step:H,direction:'short'}),/시장/);
});
test('summarizes net statistics incl loss streak and PF without divide-by-zero',()=>{
 const r=summarizeTrades([.03,-.01,-.02,.04].map(net=>({net,gross:net+.002})));
 assert.equal(r.winRate,.5);assert.equal(r.maxLossStreak,2);
 assert.ok(Math.abs(r.profitFactor-7/3)<1e-8);assert.ok(Math.abs(r.avgRiskReward-7/3)<1e-8);
 assert.equal(summarizeTrades([]).profitFactor,null);
});
test('on an older page timeout retains recent contiguous history with incomplete status',async()=>{
 const w=historyWindow({days:90,now:N});let attempt=0;
 const data=await fetchHistory({market:'usds',symbol:'BTCUSDT',days:90,now:N,getJSON:async address=>{
  if(attempt++)throw new Error('조회 지연');
  const q=new URL(address).searchParams;
  assert.equal(Number(q.get('endTime')),w.end-1);
  return Array.from({length:50},(_,i)=>{const t=w.end-(i+1)*w.step;return [t,100,101,99,100,1,t+w.step-1];});
 }});
 assert.equal(data.bars.length,50);assert.equal(data.complete,false);assert.equal(data.interrupted,'조회 지연');
});
