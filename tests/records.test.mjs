import {test} from 'node:test';
import assert from 'node:assert/strict';
import {candidate,createRecordBook,HORIZONS,summarize,updateRecord} from '../records.mjs';

const t=1800000000000, m=60000;
const e=(over={})=>({symbol:'BTCUSDT',market:'usds',mode:'scalp',direction:'long',at:t,price:100,
  grade:'A',score:87,status:'candidate',stop:98,targets:[103,105,108],warnings:['짧은 구간'],...over});
const q=(p,at,over={})=>({symbol:'BTCUSDT',market:'usds',price:p,quoteAt:at,...over});
const memory=()=>{let value;return {getItem:()=>value,setItem:(_k,x)=>{value=x}}};

test('only fresh condition-confirmed records with direction-consistent targets and stops',()=>{
  assert.equal(candidate(e({status:'waiting'}),t),null);
  assert.equal(candidate(e({targets:[99]}),t),null);
  assert.equal(candidate(e({targets:[103,102]}),t),null);
  assert.equal(candidate(e(),t-1),null);
  assert.equal(candidate(e(),t+120001),null);
  assert.equal(candidate(e({market:'spot',direction:'short',stop:102,targets:[97]}),t),null);
  assert.equal(candidate(e({direction:'short',stop:102,targets:[97,95]}),t).direction,'short');
});

test('only a fresh matching price within a horizon is recorded, never too early or later backfilled',()=>{
  const r=candidate(e(),t);
  assert.equal(updateRecord(r,q(90,t+5*m-1),t+5*m).observations[5],undefined);
  assert.equal(updateRecord(r,q(110,t+5*m,{symbol:'ETHUSDT'}),t+5*m).observations[5],undefined);
  assert.equal(updateRecord(r,q(110,t+5*m,{market:'spot'}),t+5*m).observations[5],undefined);
  assert.equal(updateRecord(r,q(110,t+5*m),t+5*m+30001).observations[5],undefined);
  const observed=updateRecord(r,q(101,t+5*m+42),t+5*m+42);
  assert.ok(Math.abs(observed.observations[5].pct-1)<1e-8);
  assert.equal(observed.observations[15],undefined);
  const missed=updateRecord(r,q(110,t+6*m+1),t+6*m+1);
  assert.equal(missed.observations[5].state,'missing');
  assert.equal(updateRecord(missed,q(110,t+6*m+2),t+6*m+2).observations[5].state,'missing');
});

test('opposing direction has signed outcome; first observed stop stays when later prices rally',()=>{
  const r=candidate(e({direction:'short',stop:102,targets:[97,95]}),t);
  const loss=updateRecord(r,q(103,t+m),t+m);
  assert.equal(loss.threshold.type,'stop');
  const next=updateRecord(loss,q(97,t+5*m),t+5*m);
  assert.equal(next.threshold.type,'stop');
  assert.ok(next.observations[5].pct>0);
  const report=summarize([next]).find(r=>r.grade==='A');
  assert.deepEqual(report,{grade:'A',total:1,observed:1,positive:1,thresholdObserved:1,targets:0});
});

test('dedup, no failed-record deletion at capacity, save reload',()=>{
  let clock=t;const store=memory(),book=createRecordBook({storage:store,now:()=>clock,limit:1});
  book.observeAnalysis(e());book.observeAnalysis(e());assert.equal(book.getState().records.length,1);
  clock=t+m;book.tick(q(97,clock));book.observeAnalysis(e({at:clock}));
  assert.equal(book.getState().records[0].threshold.type,'stop');
  assert.equal(book.getState().records.length,1);
  const restored=createRecordBook({storage:store,now:()=>clock,limit:1});
  assert.equal(restored.getState().records[0].threshold.type,'stop');
});

test('new grade transitions and first observed target warn once; settings disable specific alerts',()=>{
  let clock=t;const book=createRecordBook({now:()=>clock});
  book.setSetting('volume',false);
  book.observeAnalysis(e({volumeRatio:3,grade:'S',score:93}));
  book.observeAnalysis(e({volumeRatio:3,grade:'S',score:93}));
  assert.deepEqual(book.getState().alerts.map(x=>x.type),['top']);
  clock=t+m;
  book.tick(q(105,clock));book.tick(q(105,clock));
  const targets=book.getState().alerts.filter(x=>x.type==='target');
  assert.equal(targets.length,1);
});

test('all requested time horizons have independently persistent missing states',()=>{
  const r=candidate(e(),t), out=updateRecord(r,null,t+1441*m+1);
  assert.deepEqual(Object.keys(out.observations).map(Number),HORIZONS);
  assert.ok(Object.values(out.observations).every(x=>x.state==='missing'));
});

test('browser panels render records and surface enabled alerts without starting background access',async()=>{
  const {mountRecords}=await import('../records.mjs');
  class Node{
    constructor(tag){this.tag=tag;this.textContent='';this.children=[];this.attrs={};this.handlers={};}
    append(...nodes){this.children.push(...nodes)}
    replaceChildren(...nodes){this.children=nodes}
    setAttribute(k,v){this.attrs[k]=v}
    addEventListener(k,fn){this.handlers[k]=fn}
  }
  const previous={document:globalThis.document,localStorage:globalThis.localStorage};
  globalThis.document={createElement:tag=>new Node(tag),createTextNode:s=>s};
  globalThis.localStorage=memory();
  try{
    const roots={recordRoot:new Node('section'),settingsRoot:new Node('section'),alertRoot:new Node('aside')};
    const mounted=mountRecords({...roots,getContext:()=>null});
    mounted.observeAnalysis(e({at:Date.now()-1000,grade:'S',score:93}));
    assert.equal(mounted.getState().records.length,1);
    assert.match(roots.alertRoot.textContent,/S등급 관측/);
    assert.equal(roots.alertRoot.hidden,false);
    assert.equal(roots.recordRoot.children[3].children[0].tag,'details');
    assert.equal(roots.settingsRoot.children[1].children.filter(n=>n.tag==='label').length,9);
  }finally{
    if(previous.document===undefined)delete globalThis.document;else globalThis.document=previous.document;
    if(previous.localStorage===undefined)delete globalThis.localStorage;else globalThis.localStorage=previous.localStorage;
  }
});
