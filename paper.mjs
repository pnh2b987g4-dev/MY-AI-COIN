const KEY='my-ai-coin:paper-v1', MARKETS=['spot','usds'], SIDES=['long','short'];
export const QUOTE_AGE=30000;
const positive=x=>Number.isFinite(x)&&x>0;
const costOK=x=>Number.isFinite(x)&&x>=0&&x<=.02;
const marketOK=q=>MARKETS.includes(q?.market)&&typeof q.symbol==='string'&&q.symbol.endsWith('USDT')&&(!q.quote||q.quote==='USDT');
const mul=(side,entry)=>side==='long'?(entry?1:-1):(entry?-1:1);
const execution=(price,side,entry,slip)=>price*(1+mul(side,entry)*slip);
const gross=(side,entry,exit,qty)=>(side==='long'?1:-1)*(exit-entry)*qty;
const error=s=>{throw new RangeError(s)};
export const positionKey=p=>p.market+':'+p.symbol;
export function quoteReady(q,now=Date.now()){
 return marketOK(q)&&positive(q.bid)&&positive(q.ask)&&q.ask>=q.bid&&Number.isFinite(q.quoteAt)&&q.quoteAt>=now-QUOTE_AGE&&q.quoteAt<=now+5000;
}
const boundsOK=(side,entry,stop,target)=>side==='long'?stop<entry&&target>entry:stop>entry&&target<entry;
export function riskSize({balance,riskPct,entry,stop,target,side='long',leverage=1,fee=.001,slip=.0005}){
 if(![balance,riskPct,entry,stop,target].every(positive)||riskPct>100||!SIDES.includes(side)||!boundsOK(side,entry,stop,target)||!Number.isInteger(leverage)||leverage<1||leverage>10||!costOK(fee)||!costOK(slip))error('자산·가격·위험률과 손절/목표가 관계를 확인하세요.');
 const e=execution(entry,side,true,slip),s=execution(stop,side,false,slip),t=execution(target,side,false,slip);
 const unitNet=x=>gross(side,e,x,1)-fee*(e+x);
 const maxLoss=balance*riskPct/100, qty=Math.min(maxLoss/-unitNet(s),balance/(e/leverage+fee*e));
 if(!positive(qty))error('이 가격으로는 규모를 계산할 수 없어요.');
 const exitBreakEven=side==='long'?e*(1+fee)/(1-fee):e*(1-fee)/(1+fee);
 return {qty,notional:e*qty,margin:e*qty/leverage,maxLoss,estimatedLoss:-unitNet(s)*qty,estimatedGain:unitNet(t)*qty,
  fees:fee*(e+t)*qty,rr:unitNet(t)/-unitNet(s),breakEven:exitBreakEven/(1+mul(side,false)*slip),weight:(e*qty/leverage+e*qty*fee)/balance*100};
}
export function createLedger(initial=1000){
 if(!positive(initial)||initial>1e9)error('가상 원금은 0보다 크고 10억 USDT 이하여야 해요.');
 return {initial,cash:initial,nextId:1,positions:[],trades:[]};
}
export function openPaper(ledger,q,{side='long',margin,leverage=1,fee=.001,slip=.0005,stop=null,target=null}={},now=Date.now()){
 if(!quoteReady(q,now))error('USDT 종목의 최신 매수·매도 호가가 필요해요.');
 if(!SIDES.includes(side)||!positive(margin)||!costOK(fee)||!costOK(slip)||!Number.isInteger(leverage)||leverage<1||leverage>10||(q.market==='spot'&&(side!=='long'||leverage!==1)))error('시장·방향·가상 원금·레버리지·비용을 확인하세요.');
 if(ledger.positions.length>=30)error('동시에 보유할 수 있는 가상 포지션은 30개까지예요.');
 const entry=execution(side==='long'?q.ask:q.bid,side,true,slip);
 if(stop!==null&&(!positive(stop)||(side==='long'?stop>=entry:stop<=entry)))error('손절 가격이 가상 진입가의 반대 방향이어야 해요.');
 if(target!==null&&(!positive(target)||(side==='long'?target<=entry:target>=entry)))error('목표 가격이 가상 진입가의 수익 방향이어야 해요.');
 const qty=margin*leverage/entry,entryFee=fee*entry*qty, debit=margin+entryFee;
 if(debit>ledger.cash)error('수수료를 포함해 사용할 수 있는 가상 잔액이 부족해요.');
 const p={id:ledger.nextId,market:q.market,symbol:q.symbol,side,entry,qty,margin,leverage,fee,slip,entryFee,stop,target,openedAt:now};
 return {...ledger,cash:ledger.cash-debit,nextId:ledger.nextId+1,positions:[...ledger.positions,p]};
}
export function paperMark(position,q,now=Date.now()){
 if(positionKey(position)!==positionKey(q??{})||!quoteReady(q,now)||q.quoteAt<position.openedAt-QUOTE_AGE)return null;
 const price=position.side==='long'?q.bid:q.ask,exit=execution(price,position.side,false,position.slip);
 const exitFee=position.fee*exit*position.qty, rawCredit=position.margin+gross(position.side,position.entry,exit,position.qty)-exitFee;
 const credit=Math.max(0,rawCredit),net=credit-position.margin-position.entryFee;
 let flag=null;
 if(rawCredit<=0&&position.market==='usds')flag='margin';
 else if(position.stop!==null&&(position.side==='long'?price<=position.stop:price>=position.stop))flag='stop';
 else if(position.target!==null&&(position.side==='long'?price>=position.target:price<=position.target))flag='target';
 return {price,exit,exitFee,credit,net,flag};
}
export function closePaper(ledger,id,q,now=Date.now(),automatic=false){
 const p=ledger.positions.find(x=>x.id===id);
 if(!p)error('보유 중인 가상 포지션이 아니에요.');
 const result=paperMark(p,q,now);
 if(!result)error('해당 종목의 최신 호가가 있어야 가상 청산할 수 있어요.');
 if(automatic&&!result.flag)return ledger;
 return {...ledger,cash:ledger.cash+result.credit,positions:ledger.positions.filter(x=>x!==p),trades:[...ledger.trades,{...p,
  exit:result.exit,exitFee:result.exitFee,net:result.net,closedAt:now,reason:result.flag??'manual'}]};
}
export function applyPaperQuotes(ledger,quotes,now=Date.now()){
 const map=new Map(quotes.filter(q=>quoteReady(q,now)).sort((a,b)=>a.quoteAt-b.quoteAt).map(q=>[positionKey(q),q]));
 let next=ledger;
 for(const p of ledger.positions){const q=map.get(positionKey(p));if(q)next=closePaper(next,p.id,q,now,true);}
 return next;
}
export function ledgerStats(ledger,quotes=[],now=Date.now()){
 const map=new Map(quotes.filter(q=>quoteReady(q,now)).sort((a,b)=>a.quoteAt-b.quoteAt).map(q=>[positionKey(q),q]));
 const marks=ledger.positions.map(p=>paperMark(p,map.get(positionKey(p)),now));
 const complete=marks.every(Boolean);
 const realized=ledger.trades.reduce((a,b)=>a+b.net,0);
 const equity=complete?ledger.cash+marks.reduce((a,b)=>a+b.credit,0):null;
 return {realized,equity,roi:equity===null?null:(equity/ledger.initial-1)*100,marks};
}
function restore(storage){
 try{
 const x=JSON.parse(storage?.getItem(KEY)??'null');
 if(!x||!positive(x.initial)||!Number.isFinite(x.cash)||x.cash<0||!Number.isSafeInteger(x.nextId)||x.nextId<1||!Array.isArray(x.positions)||!Array.isArray(x.trades)||
 [...x.positions,...x.trades].some(p=>!marketOK(p)||!SIDES.includes(p.side)||![p.entry,p.qty,p.margin,p.leverage,p.openedAt].every(positive)||!costOK(p.fee)||!costOK(p.slip)||!Number.isFinite(p.entryFee))||
 x.trades.some(t=>!positive(t.exit)||!Number.isFinite(t.net)||!positive(t.closedAt)))return createLedger();
 return x;
 }catch{return createLedger()}
}
const ko=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:8});
const format=x=>Number.isFinite(x)?ko.format(x):'—';
const directions={long:'롱 / 매수',short:'숏 / 매도'},reasons={manual:'수동 정리',margin:'가상 증거금 소진',stop:'자동 손절',target:'자동 익절'};
const one=x=>Number(x.value);
const optional=x=>x.value===''?null:one(x);
const when=x=>new Date(x).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
function say(parent,value){if(parent.textContent!==value)parent.textContent=value}
function el(doc,type,t=''){const a=doc.createElement(type);a.textContent=t;return a}
function label(doc,field,name){const x=el(doc,'label',name+' ');x.append(field);return x}
function number(doc,value,min='0',max='',step='any'){
 const i=el(doc,'input');i.type='number';i.inputMode='decimal';i.value=value;i.min=min;i.max=max;i.step=step;return i;
}
function button(doc,name,type='button'){const b=el(doc,'button',name);b.type=type;return b}
function selectSide(doc){
 const s=el(doc,'select');for(const key of SIDES){const o=el(doc,'option',directions[key]);o.value=key;s.append(o);}return s;
}
function row(doc,form,...items){const r=el(doc,'div');r.style.display='flex';r.style.flexWrap='wrap';r.style.alignItems='center';r.style.gap='.55rem';r.style.margin='.5rem 0';r.append(...items);form.append(r);}
function compact(...fields){for(const f of fields){f.style.maxWidth='9rem';f.style.boxSizing='border-box';}}
function curve(doc,ledger){
 const a=[ledger.initial];for(const x of ledger.trades)a.push(a.at(-1)+x.net);
 if(a.length<2)return el(doc,'p','가상 거래를 정리하면 실현 손익 그래프가 표시돼요.');
 const points=a.slice(-121), lo=Math.min(...points),hi=Math.max(...points);
 const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 500 100');svg.setAttribute('role','img');svg.setAttribute('aria-label','최근 '+(points.length-1)+'건의 실현 누적 손익 그래프');
 const p=doc.createElementNS(ns,'polyline');p.setAttribute('points',points.map((v,i)=>(6+i*488/(points.length-1))+','+(hi===lo?50:94-88*(v-lo)/(hi-lo))).join(' '));p.setAttribute('fill','none');p.setAttribute('stroke','var(--mint,#279378)');p.setAttribute('stroke-width','3');
 svg.append(p);svg.style.width='100%';svg.style.maxWidth='500px';return svg;
}
export function mountPaper({paperRoot,calculatorRoot,getContext=()=>null,getQuote=null,storage}={}){
 const doc=paperRoot?.ownerDocument??calculatorRoot?.ownerDocument;
 if(!doc)throw Error('Missing paper-trading root');
 if(storage===undefined){try{storage=globalThis.localStorage}catch{}}
 let ledger=restore(storage), last=new Map(), data={};
 let persisted=!!storage, destroyed=false;
 const save=()=>{try{if(!storage)throw Error();storage.setItem(KEY,JSON.stringify(ledger));persisted=true}catch{persisted=false}};
 const get=()=>{try{return getContext()}catch{return null}};
 const record=q=>{if(!quoteReady(q))return;const k=positionKey(q),prev=last.get(k);if(!prev||prev.quoteAt<=q.quoteAt)last.set(k,q);};
 const quotes=()=>[...last.values()];
 function render(force=false){
  if(!paperRoot||destroyed)return;
  const stats=ledgerStats(ledger,quotes()), context=get(), market=context?.market, p=data;
  const fresh=quoteReady(context);
  say(p.context,marketOK(context)?context.symbol+' · '+(market==='spot'?'현물':'USDT 선물')+(fresh?' · 가상 체결에 사용할 호가 확인':' · 최신 호가 대기'):'현물 또는 USDT 선물 거래쌍을 선택하세요.');
  p.side.disabled=market==='spot';if(market==='spot')p.side.value='long';
  p.leverage.disabled=market==='spot';if(market==='spot')p.leverage.value='1';
  p.open.disabled=!fresh;
  p.set.disabled=ledger.trades.length>0||ledger.positions.length>0;
  say(p.summary,'가상 원금 '+format(ledger.initial)+' USDT · 남은 잔액 '+format(ledger.cash)+' USDT · 실현 손익 '+format(stats.realized)+' USDT · 총 평가 '+format(stats.equity)+' USDT · 누적 '+(stats.roi===null?'최신 호가 부족':format(stats.roi)+'%'));
  if (force || p.initialShown !== ledger.initial) {p.balance.value=ledger.initial;p.initialShown=ledger.initial;}
  say(p.storage,persisted?'기록은 이 브라우저에만 저장됩니다.':'브라우저 저장소를 쓸 수 없어 탭 종료 시 기록이 사라질 수 있어요.');
  const openKey=JSON.stringify([ledger.nextId,stats.marks.map(m=>m?[m.net,m.price]:null),ledger.positions.map(b=>b.id)]);
  if(force||p.openKey!==openKey){
   p.openKey=openKey;p.current.replaceChildren();
   if(!ledger.positions.length)p.current.append(el(doc,'p','가상 보유 종목 없음'));
   ledger.positions.forEach((x,i)=>{
    const m=stats.marks[i], line=el(doc,'div'),close=button(doc,'가상 청산');
    close.disabled=!m;close.addEventListener('click',()=>{try{tick();const live=last.get(positionKey(x));ledger=closePaper(ledger,x.id,live);save();render(true);say(p.message,x.symbol+' 가상 청산 완료')}catch(e){say(p.message,e.message)}});
    row(doc,p.current,el(doc,'span',x.symbol+' · '+directions[x.side]+' · '+x.leverage+'배 · 수량 '+format(x.qty)+' · 진입 '+format(x.entry)+' · 손절 '+format(x.stop)+' · 목표 '+format(x.target)+' · '+(m?'순평가손익 '+format(m.net)+' USDT':'최신 호가 없음')),close);
   });
  }
  if(force||p.tradeCount!==ledger.trades.length){
   p.tradeCount=ledger.trades.length;p.history.replaceChildren();p.graph.replaceChildren(curve(doc,ledger));
   if(!ledger.trades.length)p.history.append(el(doc,'p','가상 정리 기록 없음'));
   for(const x of [...ledger.trades].reverse().slice(0,50)){
    p.history.append(el(doc,'li',when(x.closedAt)+' · '+x.symbol+' '+directions[x.side]+' · '+(reasons[x.reason]??'정리')+' · '+format(x.entry)+' → '+format(x.exit)+' · 순손익 '+format(x.net)+' USDT'));
   }
  }
 }
 function tick(input=[]){
  if(destroyed)return;
  const current=get();record(current);
  for(const q of Array.isArray(input)?input:[input])record(q);
  if(getQuote)for(const p of ledger.positions){try{record(getQuote(p))}catch{}}
  for(const [k,q] of last)if(!quoteReady(q))last.delete(k);
  const next=applyPaperQuotes(ledger,quotes());
  if(next!==ledger){ledger=next;save();if(data.message){const trade=ledger.trades.at(-1);say(data.message,trade.symbol+' · '+reasons[trade.reason]);}}
  render();
 }
 if(paperRoot){
  const p=data, form=el(doc,'form'), setup=el(doc,'form');
  p.context=el(doc,'p');p.message=el(doc,'p');p.message.setAttribute('role','status');p.summary=el(doc,'p');p.storage=el(doc,'p');
  p.balance=number(doc,ledger.initial,'0.01','1000000000');p.set=button(doc,'가상 원금 적용','submit');
  row(doc,setup,label(doc,p.balance,'가상 원금(USDT)'),p.set);setup.addEventListener('submit',e=>{e.preventDefault();try{if(ledger.trades.length||ledger.positions.length)error('거래 기록이 생기면 원금을 덮어쓰지 않아요.');ledger=createLedger(one(p.balance));save();render(true);say(p.message,'가상 원금 적용 완료');}catch(err){say(p.message,err.message)}});
  const margin=number(doc,'50','0.01'),fee=number(doc,'.10','0','2'),slip=number(doc,'.05','0','2'),stop=number(doc,''),target=number(doc,'');
  p.side=selectSide(doc);p.planFields={stop,target,margin};p.leverage=number(doc,'1','1','10','1');p.open=button(doc,'가상 진입','submit');compact(margin,fee,slip,stop,target,p.balance,p.leverage);
  row(doc,form,label(doc,p.side,'방향'),label(doc,margin,'가상 투입액(USDT)'),label(doc,p.leverage,'배율'),label(doc,fee,'편도 수수료(%)'),label(doc,slip,'편도 슬리피지(%)'));
  row(doc,form,label(doc,stop,'손절가(선택)'),label(doc,target,'목표가(선택)'),p.open);
  form.addEventListener('submit',e=>{e.preventDefault();try{const q=get();ledger=openPaper(ledger,q,{side:p.side.value,margin:one(margin),leverage:one(p.leverage),fee:one(fee)/100,slip:one(slip)/100,stop:optional(stop),target:optional(target)});record(q);save();render(true);say(p.message,q.symbol+' 가상 진입 완료');}catch(err){say(p.message,err.message)}});
  p.current=el(doc,'div');p.history=el(doc,'ol');p.graph=el(doc,'div');const details=el(doc,'details');details.append(el(doc,'summary','가상 거래 기록 (최신 50건)'),p.history);
  paperRoot.replaceChildren(el(doc,'h2','모의투자'),el(doc,'p','실제 주문 없음. 모의 자동 손절·익절은 페이지를 열고 해당 종목의 최신 호가가 들어오는 동안만 동작해요. 새 호가가 들어온 가격에 체결한 것으로 계산하므로 지정한 가격을 건너뛸 수 있어요.'),el(doc,'p','USDT 잔액을 사용하는 단순 가상 증거금 모델입니다. 수수료·슬리피지는 가정이며 펀딩비·유지증거금 구간·거래소 실제 청산가는 반영하지 않아요. 가상 증거금과 주문 수수료를 넘는 손실은 이 모형에서 반영되지 않아요.'),p.context,setup,form,p.message,p.summary,p.storage,el(doc,'h3','모의 보유 현황'),p.current,el(doc,'h3','실현 누적 손익'),p.graph,details);
 }
 if(calculatorRoot)mountCalculator({root:calculatorRoot,getContext,initial:ledger.initial});
 tick();
 function loadPlan({side,stop,target,margin}={}){
  if(!paperRoot||!marketOK(get())||!SIDES.includes(side)||!positive(stop)||!positive(target)||get().market==='spot'&&side!=='long')return false;
  data.side.value=side;data.planFields.stop.value=stop;data.planFields.target.value=target;if(positive(margin))data.planFields.margin.value=margin;
  say(data.message,'분석 조건을 가져왔어요. 가상 진입 버튼을 눌러야 체결합니다.');return true;
 }
 return {tick,loadPlan,refresh:()=>tick(),getState:()=>JSON.parse(JSON.stringify(ledger)),destroy:()=>{destroyed=true;}};
}


export function mountCalculator({root:calculatorRoot,getContext=()=>null,initial=1000}={}){
 if(!calculatorRoot)return;const doc=calculatorRoot.ownerDocument;
 const get=()=>{try{return getContext()}catch{return null}};
  const form=el(doc,'form'), result=el(doc,'div'), state=el(doc,'p');state.setAttribute('role','status');
  const balance=number(doc,initial,'0.01'),risk=number(doc,'1','0.01','100'),entry=number(doc,''),stop=number(doc,''),target=number(doc,''),lev=number(doc,'1','1','10','1'),fee=number(doc,'.10','0','2'),slip=number(doc,'.05','0','2'),side=selectSide(doc);
  compact(balance,risk,entry,stop,target,lev,fee,slip);
  const prefill=button(doc,'선택한 USDT 시세 넣기');
  prefill.addEventListener('click',()=>{const q=get();if(!marketOK(q)||!positive(q.price)){say(state,'USDT 종목의 가격을 확인할 수 없어요.');return;}entry.value=q.price;say(state,q.symbol+' 참고 가격을 넣었어요. 실제 체결가는 아닙니다.');});
  row(doc,form,label(doc,balance,'전체 자산(USDT)'),label(doc,risk,'거래당 최대 손실(%)'),label(doc,side,'방향'),label(doc,lev,'배율'));
  row(doc,form,label(doc,entry,'진입가'),label(doc,stop,'손절가'),label(doc,target,'목표가'),prefill);
  row(doc,form,label(doc,fee,'편도 수수료(%)'),label(doc,slip,'편도 슬리피지(%)'),button(doc,'규모 계산','submit'));
  form.addEventListener('submit',e=>{e.preventDefault();try{
   const x=riskSize({balance:one(balance),riskPct:one(risk),side:side.value,leverage:one(lev),entry:one(entry),stop:one(stop),target:one(target),fee:one(fee)/100,slip:one(slip)/100});
   const list=el(doc,'ul');for(const v of ['계산한 수량 '+format(x.qty),'포지션 규모 '+format(x.notional)+' USDT · 예상 증거금 '+format(x.margin)+' USDT','손절 시 예상 손실 '+format(x.estimatedLoss)+' USDT (설정 한도 '+format(x.maxLoss)+')','목표가 도달 시 예상 순손익 '+format(x.estimatedGain)+' USDT · 거래 수수료 '+format(x.fees)+' USDT','손익분기 가격 '+format(x.breakEven)+' USDT · 예상 손익비 '+format(x.rr)+':1','전체 자산 대비 투입 비중 '+format(x.weight)+'%'])list.append(el(doc,'li',v));
   result.replaceChildren(list);say(state,'비용을 반영한 계산 결과입니다.');
  }catch(err){result.replaceChildren();say(state,err.message)}});
  calculatorRoot.replaceChildren(el(doc,'h2','투자금 계산기'),el(doc,'p','설정한 최대 손실 범위에서 수량을 계산합니다. 급변·체결 지연으로 실제 손실이 더 커질 수 있어요. 강제청산 모델은 아닙니다.'),form,state,result);
}
