import test from 'node:test';import assert from 'node:assert/strict';
import {moodFromTickers,readFlow,readFutures,endpoints} from '../market-panels.mjs';
const t=1800000000000, minute=60000;
const ticker=(symbol,lastPrice=102,closeTime=t)=>({symbol,openPrice:'100',lastPrice,highPrice:'105',lowPrice:'100',quoteVolume:'100',closeTime});
test('USDT mood uses fresh BTC/ETH, excludes them from alt breadth, drops duplicate/non-USDT/stale',()=>{
 const alt=Array.from({length:25},(_,i)=>ticker('T'+i+'USDT',i===1?100:102));
 const m=moodFromTickers([ticker('BTCUSDT'),ticker('ETHUSDT'),...alt,ticker('T0USDT',91,t-minute),ticker('xxxBTC'),ticker('staleUSDT',102,t-6*minute)],t);
 assert.equal(m.state,'강세 우위');assert.equal(m.count,25);assert.equal(m.up,24);assert.equal(m.flat,1);assert.equal(m.turnover,2700);assert.equal(m.at,t);
 assert.equal(moodFromTickers(alt,t).score,null);
});
test('mood high-volatility and sparse data are distinct',()=>{
 const alt=Array.from({length:25},(_,i)=>ticker(i+'USDT'));
 assert.equal(moodFromTickers([{...ticker('BTCUSDT'),highPrice:'107'},ticker('ETHUSDT'),...alt],t).state,'고변동성 시장');
 assert.equal(moodFromTickers([ticker('BTCUSDT'),ticker('ETHUSDT')],t).state,'판단 보류');
});
test('futures measures time bounds, uses only consecutive samples for 5m OI',()=>{
 const r=readFutures({funding:{time:t,markPrice:'100',lastFundingRate:'-0.0002',nextFundingTime:t+minute},
  oi:{time:t,openInterest:'100'},history:[{timestamp:t-5*minute,sumOpenInterest:100},{timestamp:t,sumOpenInterest:110}],
  ratio:[{timestamp:t-10*minute,longAccount:.7,shortAccount:.3,longShortRatio:2.33}]},t);
 assert.equal(r.rate,-.02);assert.equal(r.mark,100);assert.equal(r.interest,100);assert.ok(Math.abs(r.oiMove-10)<1e-9);assert.equal(r.ratio.long,70);
 assert.equal(readFutures({oi:{time:t-4*minute,openInterest:'100'},history:[{timestamp:t-10*minute,sumOpenInterest:100},{timestamp:t,sumOpenInterest:110}]},t).oiMove,null);
 assert.equal(readFutures({oi:{time:t-4*minute,openInterest:'100'}},t).interest,null);
 assert.equal(readFutures({funding:[{time:t,lastFundingRate:'0.0001'}]},t,'coin').rate,0.01);
});
test('taker side and top trade amount are source-derived and COIN-M uses contracts',()=>{
 const trades=[{p:'100',q:'2',T:t,m:false},{p:'100',q:'1',T:t-1000,m:true},{p:'100',q:'50',T:t-6*minute,m:true}];
 const depth={bids:[['100','2']],asks:[['101','1']],lastUpdateId:123,T:t};
 assert.equal(readFlow({trades,depth},t,'spot').buy,200);
 assert.equal(readFlow({trades,depth},t,'spot').sell,100);
 assert.equal(readFlow({trades,depth},t,'coin').top[0].size,2);
 assert.ok(readFlow({trades,depth},t,'usds').imbalance>0);
 assert.equal(readFlow({trades,depth:{...depth,T:t-3*minute}},t,'usds').imbalance,null);
});
test('correct spot, USD and COIN market families; encoded symbol input',()=>{
 assert.match(endpoints({market:'spot',symbol:'XRPUSDT'}).agg,/data-api.binance.vision\/api\/v3\/aggTrades/);
 assert.equal(endpoints({market:'spot',symbol:'XRPUSDT'}).fund,undefined);
 assert.match(endpoints({market:'usds',symbol:'XRPUSDT'}).history,/fapi\.binance\.com.*symbol=XRPUSDT/);
 assert.match(endpoints({market:'coin',symbol:'BTCUSD_PERP',contract:'PERPETUAL'}).ratio,/pair=BTCUSD&contractType=PERPETUAL/);
 assert.match(endpoints({market:'coin',symbol:'Y&X'}).agg,/symbol=Y%26X/);
 assert.equal(endpoints({market:'constructor',symbol:'BTCUSDT'}),null);
});

test('large-flow flag uses observed median without signaling small samples',()=>{
 const batch=Array.from({length:20},(_,i)=>({p:100,q:i===0?7:1,T:t,m:i===1}));
 const r=readFlow({trades:batch},t);assert.equal(r.median,100);assert.equal(r.largeBuy,1);assert.equal(r.largeSell,0);
 assert.equal(readFlow({trades:batch.slice(0,19)},t).largeBuy,null);
});
