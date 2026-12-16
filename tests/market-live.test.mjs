import {test} from 'node:test';import assert from 'node:assert/strict';
import {decodeTick,decodeQuote,publicURL,createMarketFeed} from '../market-live.mjs';
const t=1800000000000;
test('public snapshots and stream preserve true price, baseline, timestamp and units',()=>{
 const a=decodeTick({s:'BTCUSDT',c:'102',o:'100',v:'12',q:'1200',E:t},'usds',t);
 assert.ok(Math.abs(a.change-2)<1e-9);assert.equal(a.turnover,1200);
 const c=decodeTick({symbol:'BTCUSD_PERP',lastPrice:'102',openPrice:'100',baseVolume:'0.8',volume:'20',closeTime:t},'coin',t);
 assert.equal(c.baseVolume,.8);assert.equal(c.turnover,null);assert.equal(decodeTick({s:'BTC',c:1,o:1,E:t+15000},'spot',t),null);
});
test('book validation and endpoint types',()=>{
 assert.equal(decodeQuote({symbol:'ETHUSDT',bidPrice:100,askPrice:101},'BTCUSDT',t,'spot'),null);
 assert.equal(decodeQuote({symbol:'BTCUSDT',bidPrice:102,askPrice:101},'BTCUSDT',t,'spot'),null);
 assert.equal(decodeQuote([{symbol:'BTCUSD_PERP',bidPrice:100,askPrice:101,time:t}],'BTCUSD_PERP',t,'coin').quoteAt,t);
 assert.throws(()=>publicURL('usds','order'));assert.match(publicURL('spot','klines',{symbol:'BTCUSDT'}),/data-api\.binance\.vision/);
});
test('snapshot dedupe, stream priority, and expired quote gating',async()=>{
 let now=t,fetches=0,last;class WS{constructor(u){this.url=u;last=this}close(){}}
 const source=createMarketFeed({clock:()=>now,WebSocketImpl:WS,fetchImpl:async u=>{fetches++;return {ok:true,json:async()=>u.includes('bookTicker')?{symbol:'BTCUSDT',bidPrice:99,askPrice:101,time:now}:[{symbol:'BTCUSDT',lastPrice:102,openPrice:100,closeTime:now}]}}});
 source.setMarket('usds');void source.snapshot('usds');await new Promise(setImmediate);assert.equal(fetches,1);
 assert.match(last.url,/fstream\.binance\.com\/market/);
 now+=1000;last.onmessage({data:JSON.stringify([{s:'BTCUSDT',c:105,o:100,E:now}])});assert.equal(source.tick('usds','BTCUSDT').price,105);
 const row={market:'usds',symbol:'BTCUSDT'};await source.quote(row);assert.equal(source.context(row).bid,99);
 now+=19000;assert.equal(source.context(row).bid,null);source.stop();
});
