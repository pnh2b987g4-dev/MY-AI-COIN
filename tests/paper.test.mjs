import {test} from 'node:test';
import assert from 'node:assert/strict';
import {riskSize,createLedger,quoteReady,openPaper,closePaper,applyPaperQuotes,ledgerStats,paperMark} from '../paper.mjs';
const t=1700000000000;
const q=(bid,ask,props={})=>({symbol:'BTCUSDT',market:'usds',quote:'USDT',price:(bid+ask)/2,bid,ask,quoteAt:t,...props});
const close=(a,b,eps=1e-8)=>assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`);
test('fees are deducted in both directions and long uses ask then bid',()=>{
 const first=openPaper(createLedger(1000),q(99,100),{margin:100,fee:.001,slip:0},t);
 const p=first.positions[0];assert.equal(p.entry,100);assert.equal(p.qty,1);close(first.cash,899.9);
 const done=closePaper(first,p.id,q(110,111),t);
 close(done.cash,1009.79);close(done.trades[0].net,9.79);assert.equal(done.trades[0].reason,'manual');
 close(ledgerStats(done).roi,.979);
});
test('short uses bid then ask with leveraged sizing and adverse slippage',()=>{
 const first=openPaper(createLedger(1000),q(100,101),{margin:50,side:'short',leverage:2,fee:0,slip:.001},t);
 const p=first.positions[0];close(p.entry,99.9);close(p.qty,100/99.9);
 const result=paperMark(p,q(89,90),t);close(result.exit,90.09);assert.ok(result.net>0);
});
test('spot rejects shorts/leverage and invalid capital, costs, or stop/target are rejected',()=>{
 assert.throws(()=>createLedger(-1));
 const s=q(99,100,{market:'spot'});
 const x=createLedger(100);
 for(const params of [{margin:50,side:'short'},{margin:10,leverage:2},{margin:100,fee:.01},{margin:10,fee:.1},{margin:10,stop:105},{margin:10,target:95}])assert.throws(()=>openPaper(x,s,params,t));
});
test('missing, stale or wrong quotes cannot close, or produce full equity',()=>{
 const x=openPaper(createLedger(100),q(99,100),{margin:10,stop:95,fee:0},t);
 const bad=[q(1,2,{symbol:'ETHUSDT'}),q(1,2,{quoteAt:t-31000}),q(2,1)];
 for(const v of bad){assert.throws(()=>closePaper(x,x.positions[0].id,v,t));assert.equal(applyPaperQuotes(x,[v],t),x);assert.equal(ledgerStats(x,[v],t).equity,null);}
 assert.equal(quoteReady(q(1,2,{market:'coin'}),t),false);
});
test('gap exits at observed bid not stop and checks only current instrument',()=>{
 const x=openPaper(createLedger(1000),q(99,100),{margin:100,stop:95,target:110,fee:0,slip:0},t);
 const bad=q(10,11,{symbol:'ETHUSDT'});assert.equal(applyPaperQuotes(x,[bad],t),x);
 const y=applyPaperQuotes(x,[q(93,94)],t);
 assert.equal(y.positions.length,0);assert.equal(y.trades[0].reason,'stop');assert.equal(y.trades[0].exit,93);
 assert.equal(y.cash,993);
});
test('short automatic target and virtual isolated loss cap',()=>{
 const x=openPaper(createLedger(1000),q(100,101),{margin:50,leverage:2,side:'short',target:90,fee:0,slip:0},t);
 const y=applyPaperQuotes(x,[q(88,89)],t);assert.equal(y.trades[0].reason,'target');assert.equal(y.cash,1011);
 const z=applyPaperQuotes(x,[q(180,181)],t);assert.equal(z.trades[0].reason,'margin');assert.equal(z.trades[0].net,-50);assert.equal(z.cash,950);
});
test('risk sizing respects budget and includes round-trip costs',()=>{
 const x=riskSize({balance:1000,riskPct:1,entry:100,stop:95,target:110,fee:.001,slip:.0005});
 close(x.estimatedLoss,10);assert.ok(x.qty<2);assert.ok(x.breakEven>100);assert.ok(x.rr<2);assert.ok(x.fees>0);
 const z=riskSize({balance:10,riskPct:1,entry:100,stop:100.001,target:99,side:'short',fee:0,slip:0});
 close(z.margin,10);assert.ok(z.estimatedLoss<z.maxLoss);close(z.breakEven,100);
});
test('newest quote wins if two arrive out of order',()=>{
 const x=openPaper(createLedger(100),q(99,100),{margin:10,stop:90,fee:0},t);
 assert.equal(applyPaperQuotes(x,[q(99,100,{quoteAt:t+1000}),q(80,81,{quoteAt:t-1000})],t+1000),x);
});
test('UI wiring: prefill never opens a position; submit and reload preserve the paper record',async()=>{
 const {mountPaper}=await import('../paper.mjs');
 class El {
  constructor(doc,type){this.ownerDocument=doc;this.type=type;this.children=[];this.events={};this.style={};this.attrs={};this.textContent='';this._value=''}
  set value(v){this._value=String(v)}get value(){return this._value}
  append(...xs){this.children.push(...xs)}replaceChildren(...xs){this.children=xs}setAttribute(k,v){this.attrs[k]=v}
  addEventListener(k,fn){this.events[k]=fn}
 }
 const doc={createElement:t=>new El(doc,t),createElementNS:(_,t)=>new El(doc,t)}, paperRoot=doc.createElement('section'), calculatorRoot=doc.createElement('section');
 const db=new Map(),storage={getItem:k=>db.get(k),setItem:(k,v)=>db.set(k,v)};
 const ctx=q(99,100,{quoteAt:Date.now()});
 const getContext=()=>ctx;
 const p=mountPaper({paperRoot,calculatorRoot,getContext,storage});
 assert.equal(p.loadPlan({side:'long',stop:95,target:110,margin:100}),true);
 assert.equal(p.getState().positions.length,0);
 const forms=paperRoot.children.filter(n=>n.type==='form'||n.events.submit);
 forms[1].events.submit({preventDefault(){}});
 assert.equal(p.getState().positions.length,1);assert.equal(p.getState().positions[0].target,110);
 p.tick({...ctx,bid:111,ask:112,quoteAt:Date.now()+50});
 assert.equal(p.getState().positions.length,0);assert.equal(p.getState().trades[0].reason,'target');
 const p2=mountPaper({paperRoot,calculatorRoot,getContext,storage});assert.equal(p2.getState().trades.length,1);
});
test('calculator alone neither loads nor writes legacy paper trades',async()=>{
 const {mountCalculator}=await import('../paper.mjs');
 class El {
  constructor(doc,type){this.ownerDocument=doc;this.type=type;this.children=[];this.events={};this.style={};this.textContent='';this.value=''}
  append(...xs){this.children.push(...xs)}replaceChildren(...xs){this.children=xs}setAttribute(){}
  addEventListener(k,fn){this.events[k]=fn}
 }
 const doc={createElement:t=>new El(doc,t)},root=doc.createElement('section');
 const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const writes=[];Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){writes.push('access');throw Error('must not load paper ledger')}});
 try{
  mountCalculator({root,getContext:()=>({market:'spot',symbol:'BTCUSDT',price:100,quote:'USDT'})});
  const every=n=>[n,...n.children.flatMap(every)];const nodes=every(root);
  assert.ok(nodes.some(x=>x.textContent==='규모 계산'));
  assert.ok(!nodes.some(x=>x.textContent==='가상 진입'));
  assert.deepEqual(writes,[]);
 }finally{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage;}
});
