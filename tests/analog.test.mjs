import test from 'node:test';
import assert from 'node:assert/strict';
import {M} from '../engine.mjs';
import {analogTarget} from '../analog.mjs';
const bars=Array.from({length:200},(_,i)=>({t:i*M,o:1000+i,c:1001+i,h:1002+i,l:999+i}));
const now=200*M, plan={updated:now,atr:3,cap:1201,stop:1195,target:1217};
test('neighbors set a bounded target from prior completed 15-minute paths',()=>{
  const value=analogTarget(bars,plan,now);
  assert.ok(value.samples>=6&&value.samples<=10);
  assert.ok(value.target>plan.cap&&value.target<=plan.target);
});
test('does not include a forming or future candle; ignores expired scenarios',()=>{
  assert.deepEqual(analogTarget([...bars,{t:now,o:50000,c:50000,h:99999,l:1}],plan,now),analogTarget(bars,plan,now));
  assert.equal(analogTarget(bars,plan,now+6*M),null);
});
test('incomplete and thin timelines abstain',()=>{
  assert.equal(analogTarget(bars.slice(-40),plan,now).target,null);
  assert.equal(analogTarget(bars.filter((_,i)=>i%2===0||i===199),plan,now),null);
});
test('does not count highs after stop or from the same bar',()=>{
  const shock=bars.map(x=>({...x,l:x.o-20,h:x.o+5}));
  const value=analogTarget(shock,{...plan,atr:25},now);
  assert.ok(value.samples>=6); assert.equal(value.target,null);
});
