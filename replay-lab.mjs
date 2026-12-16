const DAY=86_400_000;
const SOURCES=Object.freeze({
 spot:'https://data-api.binance.vision/api/v3/klines',
 usds:'https://fapi.binance.com/fapi/v1/klines',
 coin:'https://dapi.binance.com/dapi/v1/klines'
});
export const WINDOWS=[7,30,90,180,365];
export const STRATEGY='ma20-breakout20-atr14-v1';
const pct=(n)=>100*n;
const mean=(xs)=>xs.reduce((s,x)=>s+x,0)/xs.length;
export function historyWindow({days,now=Date.now()}){
 if(!WINDOWS.includes(days)||!Number.isFinite(now))throw new TypeError('지원하지 않는 기간');
 const interval=days===7?'15m':'1h',step=days===7?900_000:3_600_000;
 const end=Math.floor(now/step)*step;return {days,interval,step,start:end-days*DAY,end};
}
export function historyChunks(w,limit=750){
 if(!Number.isInteger(limit)||limit<1||limit>1000)throw new RangeError('조회 개수 오류');
 const chunks=[];
 for(let s=w.start;s<w.end;s+=limit*w.step){const end=Math.min(s+limit*w.step,w.end);chunks.push({start:s,end,limit:(end-s)/w.step});}
 return chunks;
}
function parse(raw,w){
 if(!Array.isArray(raw))throw new Error('시세 응답 형식이 잘못됐어요.');
 const result=new Map();
 for(const x of raw){
  if(!Array.isArray(x))continue;
  const [t,o,h,l,c]=x.slice(0,5).map(Number),close=Number(x[6])+1;
  if(![t,o,h,l,c,close].every(Number.isFinite)||t<w.start||t>=w.end||t%w.step||close!==t+w.step||l<=0||h<Math.max(o,c)||l>Math.min(o,c))continue;
  result.set(t,{t,o,h,l,c,end:close});
 }
 return [...result.values()].sort((a,b)=>a.t-b.t);
}
export function contiguousSuffix(bars,w){
 const last=bars.at(-1);
 if(!last||last.t!==w.end-w.step)return [];
 let from=bars.length-1;while(from>0&&bars[from].t-bars[from-1].t===w.step)from--;
 return bars.slice(from);
}
export async function fetchHistory({market,symbol,days,now=Date.now(),getJSON,signal,onProgress=()=>{}}){
 if(!Object.hasOwn(SOURCES,market)||typeof symbol!=='string'||!symbol.trim())throw new Error('먼저 종목을 선택해 주세요.');
 const w=historyWindow({days,now}),chunks=historyChunks(w).reverse(),rows=[];
 let interrupted=null;
 for(const [i,c] of chunks.entries()){
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const url=new URL(SOURCES[market]);url.search=new URLSearchParams({symbol,interval:w.interval,startTime:c.start,endTime:c.end-1,limit:c.limit});
  try{
   const raw=await getJSON(url.href,signal);rows.push(...parse(raw,{...w,start:c.start,end:c.end}));
  }catch(e){if(e.name==='AbortError'||!rows.length)throw e;interrupted=e.message;break;}
  onProgress(i+1,chunks.length);
 }
 rows.sort((a,b)=>a.t-b.t);
 const bars=contiguousSuffix(rows,w);
 return {w,bars,received:rows.length,expected:(w.end-w.start)/w.step,complete:!interrupted&&bars.length===(w.end-w.start)/w.step,interrupted};
}
function signalAt(bars,i,direction){
 const b=bars[i],p=bars.slice(i-20,i),dir=direction==='short'?-1:1;
 const trigger=dir===1?Math.max(...p.map(v=>v.h)):Math.min(...p.map(v=>v.l));
 const ma=mean(p.map(v=>v.c));
 const atr=mean(bars.slice(i-13,i+1).map((v,j)=>{
  const prev=bars[i-14+j].c;return Math.max(v.h-v.l,Math.abs(v.h-prev),Math.abs(v.l-prev));
 }));
 if(dir*(b.c-trigger)<=0||dir*(b.c-ma)<=0||atr/b.c<.001)return null;
 return {close:b.c,atr,dir};
}
function exitAt(b,p){
 if(p.dir===1){
  if(b.o<=p.stop)return [b.o,'손절 갭'];
  if(b.o>=p.target)return [p.target,'목표'];
  if(b.l<=p.stop)return [p.stop,'손절'];
  if(b.h>=p.target)return [p.target,'목표'];
 }else{
  if(b.o>=p.stop)return [b.o,'손절 갭'];
  if(b.o<=p.target)return [p.target,'목표'];
  if(b.h>=p.stop)return [p.stop,'손절'];
  if(b.l<=p.target)return [p.target,'목표'];
 }
 return null;
}
function closeP(p,raw,b,reason,fee,slip,market){
 const exit=raw*(1-p.dir*slip), movement=market==='coin'?p.dir*(1-p.entry/exit):p.dir*(exit/p.entry-1);
 const exitCost=market==='coin'?p.entry/exit:exit/p.entry;
 const gross=p.dir*(market==='coin'?1-p.rawEntry/raw:raw/p.rawEntry-1);
 return {...p,exitAt:b.end,exit,reason,net:Math.max(-1,movement-fee*(1+exitCost)),gross:Math.max(-1,gross)};
}
export function summarizeTrades(trades){
 let equity=1,grossEquity=1,peak=1,mdd=0,wins=0,lossStreak=0,maxLossStreak=0,total=0,winSum=0,lossSum=0;
 const curve=[1];
 for(const t of trades){
  total+=t.net;
  if(t.net>0){wins++;winSum+=t.net;lossStreak=0;}
  else if(t.net<0){lossSum-=t.net;maxLossStreak=Math.max(maxLossStreak,++lossStreak);}
  else lossStreak=0;
  equity*=1+t.net;grossEquity*=1+t.gross;peak=Math.max(peak,equity);mdd=Math.max(mdd,1-equity/peak);curve.push(equity);
 }
 const losses=trades.filter(x=>x.net<0).length;
 return {trades:trades.length,winRate:trades.length?wins/trades.length:null,averageReturn:trades.length?total/trades.length:null,
 cumulativeReturn:equity-1,grossReturn:grossEquity-1,mdd,avgRiskReward:wins&&losses?(winSum/wins)/(lossSum/losses):null,
 maxLossStreak,profitFactor:lossSum>0?winSum/lossSum:null,curve};
}
export function replay({bars,step,direction='long',market='spot',feeBps=5,slipBps=5}){
 if(!Object.hasOwn(SOURCES,market)||!['long','short'].includes(direction)||market==='spot'&&direction==='short')throw new Error('지원하지 않는 시장 또는 방향');
 if(![feeBps,slipBps].every(n=>Number.isFinite(n)&&n>=0&&n<=100)||!Number.isFinite(step)||step<=0)throw new Error('비용 또는 봉 간격을 확인해 주세요.');
 if(bars.length<48)throw new Error('연속 마감 봉 48개 이상이 필요해요.');
 for(let i=0;i<bars.length;i++){
  const b=bars[i];if(![b.t,b.end,b.o,b.h,b.l,b.c].every(Number.isFinite)||b.end!==b.t+step||b.l<=0||b.h<Math.max(b.o,b.c)||b.l>Math.min(b.o,b.c)||(i&&b.t-bars[i-1].t!==step))throw new Error('연속 시세 데이터가 부족해요.');
 }
 const cut=Math.floor(bars.length/2),fee=feeBps/1e4,slip=slipBps/1e4,trades=[];
 let p=null,prevSignal=null;
 for(let i=cut;i<bars.length;i++){
  const b=bars[i];
  if(!p&&prevSignal&&i<bars.length-1){
   const {dir,atr,close}=prevSignal,dist=1.5*atr;
   // Oversized gaps are skipped; no entry is made at a historical signal close.
   if(Math.abs(b.o-close)<=atr&&dist<.25*b.o){
    const entry=b.o*(1+dir*slip);
    p={entryAt:b.t,rawEntry:b.o,entry,dir,stop:entry-dir*dist,target:entry+2*dir*dist,i};
   }
  }
  prevSignal=null;
  if(p){
   const touch=exitAt(b,p);
   if(touch||i-p.i>=7||i===bars.length-1){
    const [exit,reason]=touch??[b.c,i===bars.length-1?'검증 종료':'8봉 만료'];trades.push(closeP(p,exit,b,reason,fee,slip,market));p=null;
   }
  }
  if(!p&&i<bars.length-2)prevSignal=signalAt(bars,i,direction);
 }
 return {strategy:STRATEGY,warmupBars:cut,testBars:bars.length-cut,testStart:bars[cut].t,testEnd:bars.at(-1).end,
  ...summarizeTrades(trades),tradeLog:trades};
}
function elem(tag,t){const el=document.createElement(tag);if(t!==undefined)el.textContent=t;return el;}
const tk=t=>new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul',hourCycle:'h23'}).format(t)+' KST';
const pp=x=>x==null?'—':pct(x).toFixed(2)+'%';
export function mountReplay({root,getContext}){
 const intro=elem('p','실제 마감 봉을 사용해 고정 돌파 규칙을 검증해요. 현재 S~D 등급이나 AI 전략의 수익 검증은 아니에요.');
 const form=elem('form');form.className='form replay-form';
 const range=elem('select'),direction=elem('select'),fee=elem('input'),slip=elem('input');
 for(const d of WINDOWS){const o=elem('option',d+'일');o.value=String(d);range.append(o);}
 for(const [v,t] of [['long','롱 / 현물 매수'],['short','숏 (선물만)']]){const o=elem('option',t);o.value=v;direction.append(o);}
 for(const i of [fee,slip]){i.type='number';i.min='0';i.max='1';i.step='0.01';i.required=true;i.value='0.05';}
 for(const [name,input] of [['기간',range],['방향',direction],['편도 수수료 (%)',fee],['편도 슬리피지 (%)',slip]]){const l=elem('label',name+' ');l.append(input);form.append(l);}
 const button=elem('button','백테스트 실행');button.type='submit'; const cancel=elem('button','중지');cancel.type='button';cancel.hidden=true;form.append(button,cancel);
 const status=elem('p');status.setAttribute('role','status');const result=elem('div');root.append(intro,form,status,result);
 let ctrl=null;
 cancel.addEventListener('click',()=>ctrl?.abort());
 const getJSON=async(u,signal)=>{
  const local=new AbortController(),abort=()=>local.abort(),timer=setTimeout(abort,8000);
  signal.addEventListener('abort',abort,{once:true});
  try{if(signal.aborted)abort();const raw=await fetch(u,{credentials:'omit',signal:local.signal});
   if(raw.status===418||raw.status===429)throw new Error('거래소 요청 한도에 도달했어요. 잠시 뒤 다시 시도해 주세요.');
   if(!raw.ok){const e=new Error('바이낸스 과거 데이터 요청 실패 ('+raw.status+')');e.retryable=raw.status>=500;throw e;}
   return await raw.json();
  }catch(e){if(!signal.aborted&&e.name==='AbortError'){const x=new Error('과거 데이터 조회 시간이 초과됐어요.');x.retryable=true;throw x;}throw e;}
  finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
 };
 const retryJSON=async(u,signal)=>{
  for(let i=0;;i++){try{return await getJSON(u,signal);}catch(e){if(i||signal.aborted||!(e.retryable||e instanceof TypeError))throw e;}}
 };
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(ctrl)return;
  const ctx=getContext();if(!ctx?.symbol){status.textContent='먼저 거래쌍을 선택해 주세요.';return;}
  const market=ctx.market,side=direction.value;
  if(!Object.hasOwn(SOURCES,market)||market==='spot'&&side==='short'){status.textContent='현물은 매수 방향만 모의 검증할 수 있어요.';return;}
  const current=ctrl=new AbortController();button.disabled=true;cancel.hidden=false;result.replaceChildren();
  const bps1=fee.valueAsNumber*100,bps2=slip.valueAsNumber*100;
  status.textContent=ctx.symbol+' 과거 시세 조회 중';
  try{
   const data=await fetchHistory({market,symbol:ctx.symbol,days:Number(range.value),getJSON:retryJSON,signal:current.signal,
    onProgress:(i,n)=>{status.textContent=ctx.symbol+' 과거 시세 조회 '+i+'/'+n;}});
   const {bars,w,received,expected,complete}=data;
   const coverage=elem('p','조회 기간 '+tk(w.start)+' ~ '+tk(w.end)+' · '+w.interval+'봉 · 수신 '+received.toLocaleString()+' / '+expected.toLocaleString()+'봉. '+(complete?'전 구간 확인.':'불완전: 마지막 연속 구간 '+bars.length.toLocaleString()+'봉만 검증에 사용해요.'));
   result.append(coverage);if(data.interrupted)result.append(elem('p','이전 구간 조회가 중단됐어요: '+data.interrupted));
   if(bars.length<48){status.textContent='데이터 부족: 최근 마감부터 연속된 봉이 48개 미만이라 결과를 계산하지 않았어요.';return;}
   const r=replay({bars,step:w.step,direction:side,market,feeBps:bps1,slipBps:bps2});
   status.textContent=ctx.symbol+' · '+(side==='short'?'숏':'롱')+(complete?' · 검증 완료':' · 일부 구간만 검증');
   result.append(elem('p','앞 '+r.warmupBars.toLocaleString()+'봉은 지표 준비에만 사용. 뒤 '+r.testBars.toLocaleString()+'봉 검증: '+tk(r.testStart)+' ~ '+tk(r.testEnd)+'.'));
   const dl=elem('dl');const show=x=>x==null?'—':x.toFixed(2);
   for(const [name,value] of [['전체 거래',r.trades+'건'],['승률',pp(r.winRate)],['평균 순수익률',pp(r.averageReturn)],
     ['비용 전 누적수익률',pp(r.grossReturn)],['비용 후 누적수익률',pp(r.cumulativeReturn)],['최대 낙폭 (종료된 거래 기준)',pp(r.mdd)],
     ['평균 이익/손실 비율',show(r.avgRiskReward)],['최대 연속 손실',r.maxLossStreak+'회'],['수익 팩터',show(r.profitFactor)]]){
    dl.append(elem('dt',name),elem('dd',value));
   }
   result.append(dl,elem('p','20봉 돌파 마감 다음 봉 시가 진입 추정. 손절 1.5 ATR, 목표는 손절 거리의 2배, 최대 8봉 보유. 한 봉에 손절과 목표가를 모두 닿으면 손절 우선. 1배 노출 추정이며 펀딩비, 과거 호가, 강제청산은 미반영.'));
   if(!r.trades)result.append(elem('p','검증 구간에 조건을 만족한 모의 체결이 없었어요. 0%는 전략의 검증된 기대 수익이 아니에요.'));
  }catch(e){status.textContent=e.name==='AbortError'?'조회를 중지했어요.':e.message;}
  finally{ctrl=null;button.disabled=false;cancel.hidden=true;}
 });
 return {cancel:()=>ctrl?.abort()};
}
