import {test} from 'node:test';import assert from 'node:assert/strict';
import {readKrwRate,krwFromUSDT,inBand} from '../price-bands.mjs';
import {selectCandidates} from '../binance-grade.mjs';
test('valid Coinbase quote and exact unrounded band boundaries',()=>{
 const fx=readKrwRate({data:{currency:'USDT',rates:{KRW:'1250'}}},1000);
 assert.equal(krwFromUSDT(.08,fx),100);assert.equal(inBand('100',100),true);assert.equal(inBand('100',999.999),true);
 assert.equal(inBand('100',1000),false);assert.equal(inBand('1000',1000),true);assert.equal(inBand('10000',10000),true);
 assert.equal(inBand('10000',100000),false);assert.equal(inBand('all',null),true);
});
test('wrong or missing currency must not pass price filters',()=>{
 assert.equal(readKrwRate({data:{currency:'USD',rates:{KRW:'1250'}}},1000),null);
 for(const v of [null,0,-1,NaN,''])assert.equal(inBand('100',krwFromUSDT(v,{krw:1200})),false);
});
test('price filtering happens before liquidity shortlist truncation',()=>{
 const c=['BIG','SMALL','SMALL2'].map(symbol=>({symbol,quote:'USDT',contract:'PERPETUAL'}));
 const tapes=[{symbol:'BIG',quoteVolume:10000,lastPrice:20},{symbol:'SMALL',quoteVolume:3000,lastPrice:.2},{symbol:'SMALL2',quoteVolume:7000,lastPrice:.3}];
 const r=selectCandidates(c,tapes,'usds',1,t=>inBand('100',krwFromUSDT(t.lastPrice,{krw:1300})));
 assert.equal(r[0].symbol,'SMALL2');
});
