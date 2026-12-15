export const markets={XRP:'리플',DOGE:'도지코인',ADA:'에이다',LINK:'체인링크',XLM:'스텔라루멘',AVAX:'아발란체'};
export const M=60000;
export const limits={ttl:120000,hold:900000,quoteAge:22000,tradeAge:20000,spread:0.003,rr:1.5,price:100000};
export function candle(x){const t=Date.parse(x.candle_date_time_utc+'Z'),o=x.opening_price,h=x.high_price,l=x.low_price,c=x.trade_price,ms=x.timestamp;return {t,o,h,l,c,ms}}
export function valid(b){return b&&[b.t,b.o,b.h,b.l,b.c].every(Number.isFinite)&&b.t%M===0&&b.l>0&&b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c)}
export function merge(a,b){const map=new Map();for(const x of [...a,...b])if(valid(x)){const y=map.get(x.t);if(!y||(x.ms??0)>=(y.ms??0))map.set(x.t,x)}return [...map.values()].sort((x,y)=>x.t-y.t).slice(-440)}
export function aggregate(bars,n,now){
 const g=new Map();for(const b of bars){const t=Math.floor(b.t/(M*n))*M*n;const a=g.get(t)||[];a.push(b);g.set(t,a)}
 return [...g].filter(([t,a])=>t+n*M<=now&&a.length===n&&a.every((v,i)=>v.t===t+i*M)).map(([t,a])=>({t,o:a[0].o,h:Math.max(...a.map(x=>x.h)),l:Math.min(...a.map(x=>x.l)),c:a.at(-1).c}));
}
const ticks=[[100000,100],[50000,50],[10000,10],[5000,5],[1000,1],[100,1],[10,.1],[1,.01],[.1,.001],[.01,.0001],[.001,.00001],[.0001,.000001],[.00001,.0000001],[0,.00000001]];
export function tick(p){return ticks.find(([from])=>p>=from)?.[1]??1}
export function round(p,up=false){const d=tick(p),q=up?Math.ceil(p/d-1e-8):Math.floor(p/d+1e-8);return +(q*d).toFixed(8)}
const ema=(a,n)=>a.reduce((x,y)=>x+(y-x)*2/(n+1),a[0]);
function observedTrend(closed,now){
 const buckets=new Map();
 for(const b of closed){
  const t=Math.floor(b.t/(3*M))*3*M;if(t+3*M>now)continue;
  buckets.set(t,b.c);
 }
 return [...buckets].slice(-15).map(([t,c])=>({t,c}));
}
export function scenario(bars,now){
 const closed=bars.filter(b=>valid(b)&&b.t+M<=now),a=closed.slice(-21),three=observedTrend(closed,now);
 if(a.length<21||three.length<15)return {state:'waiting',cause:'warmup',why:'마감된 캔들 이력을 모으는 중이야. 준비되면 가격을 계산해.'};
 const last=a.at(-1),t3=three.at(-1),average=ema(three.map(b=>b.c),12),trend=t3.c>average;
 const ago=now-(last.t+M),covered=last.t-a[0].t<=28*M&&t3.t-three[0].t<=57*M;
 if(ago>5*M||!covered)return {state:'waiting',cause:'candles',why:'최근 캔들이 오래됐거나 빈 구간이 많아 가격 기준을 보류해.',updated:last.t+M};
 const priorPivot=Math.max(...a.slice(-13,-1).map(b=>b.h)),priorTrigger=round(priorPivot+tick(priorPivot),true);
 const crossed=last.c>=priorTrigger,entryDue=ago<=80000&&now-(t3.t+3*M)<=5*M;
 const pivot=crossed?priorPivot:Math.max(...a.slice(-12).map(b=>b.h));
 const trigger=round(pivot+tick(pivot),true);
 const atr=a.slice(-14).reduce((sum,b,i)=>{const prev=a[a.length-15+i].c;return sum+Math.max(b.h-b.l,Math.abs(b.h-prev),Math.abs(b.l-prev));},0)/14;
 const cap=round(trigger+Math.max(tick(trigger),atr*.35)),stop=round(trigger-Math.max(tick(trigger)*2,atr*1.1));
 const target=round(cap+(cap-stop)*2.4,true);
 if(stop<=0||cap<=stop)return {state:'waiting',cause:'calc',why:'유효한 손절 기준을 계산할 수 없어.'};
 const why=!entryDue?'최근 1·3분봉이 충분히 최신이 아니라 진입은 보류해.':!trend?'3분봉 흐름이 아직 평균 아래야. 추세가 돌아설 때까지 대기.':!crossed?'3분봉 흐름은 위쪽이지만, 1분봉이 아직 돌파 기준을 넘지 않았어.':'3분봉 상승 조건과 마감된 1분봉 돌파를 확인했어.';
 return {state:entryDue&&trend&&crossed?'setup':'waiting',why,trigger,cap,stop,target,pivot,atr,trend,entryDue,threeClose:t3.c,average,lastClose:last.c,updated:last.t+M,at:last.t+M,expiry:last.t+M+limits.ttl};
}
export function setup(bars,now){return scenario(bars,now);}
export function costs(entry,exit,fee=5,slip=5){const f=fee/1e4,s=slip/1e4;return exit*(1-s)*(1-f)-entry*(1+s)*(1+f)}
export function evaluate({bars,quote,trade,now,online,position,fee,slip,plan}){
 const fresh=(t,age)=>Number.isFinite(t)&&now-t>=-2000&&now-t<=age;
 const quoteReady=quote&&fresh(quote.t,limits.quoteAge)&&quote.bid>0&&quote.ask>=quote.bid;
 const p=plan??scenario(bars,now);
 if(!online||!quoteReady){
  const why=position?'청산 조건 확인 불가 · 업비트에서 직접 확인':!online?'실시간 연결이 끊겨 진입 신호를 보류해. 아래 가격은 차트 기준이야.':'최우선 호가가 아직 없거나 오래됐어. 차트 가격은 참고만 해.';
  return {...p,state:'stale',why};
 }
 if(position){
  const {entry,stop,target,started,fee:recordFee,slip:recordSlip}=position;
  const state=quote.bid<=stop?'stop':quote.bid>=target?'target':now-started>=limits.hold?'timeout':'hold';
  return {state,why:'실제 매도 쪽 가격인 최우선 매수호가 기준',...position,estimatedNet:costs(entry,quote.bid,recordFee??fee,recordSlip??slip)*position.qty};
 }
 if(quote.ask>=limits.price)return {...p,state:'waiting',why:'현재 매도호가가 1개당 10만 원 이상이야.'};
 const upside=Number.isFinite(p.cap)?costs(p.cap,p.target,fee,slip):null,loss=Number.isFinite(p.cap)?-costs(p.cap,p.stop,fee,slip):null;
 const rr=upside>0&&loss>0?upside/loss:null;
 if(p.state!=='setup')return {...p,upside,loss,rr};
 if(now>=p.expiry)return {...p,state:'waiting',upside,loss,rr,why:'진입 후보의 유효시간이 지났어'};
 if(quote.ask>p.cap)return {...p,state:'chase',upside,loss,rr,why:'현재 살 수 있는 호가가 매수 상한을 넘었어'};
 if(quote.bid<p.trigger||quote.ask<p.trigger)return {...p,state:'waiting',upside,loss,rr,why:'돌파 가격 위에 매수·매도 호가가 유지되지 않아'};
 const spread=2*(quote.ask-quote.bid)/(quote.ask+quote.bid);
 if(spread>limits.spread)return {...p,state:'waiting',upside,loss,rr,why:'매수·매도 호가 차이가 0.30%를 넘었어'};
 if(!(rr>=limits.rr))return {...p,state:'waiting',upside,loss,rr,why:'수수료·슬리피지 차감 후 손익비가 1.5 미만이야.'};
 return {...p,state:'entry',upside,loss,rr};
}
export function replay(bars,fee,slip){
 const sum={trades:0,wins:0,compound:1,drawdown:0};let top=1,active=null;
 for(let i=Math.max(45,Math.floor(bars.length*.6));i<bars.length;i++){
  const b=bars[i],prior=bars[i-1];if(!valid(b))continue;
  if(!active&&prior&&b.t===prior.t+M){
   const p=setup(bars.slice(0,i),b.t);
   if(p.state==='setup'&&b.o>=p.trigger&&b.o<=p.cap&&costs(p.cap,p.target,fee,slip)>=1.5*-costs(p.cap,p.stop,fee,slip))active={...p,entry:b.o,start:b.t};
  }
  if(active){
   const stop=b.l<=active.stop,target=b.h>=active.target;
   const exit=stop?Math.min(b.o,active.stop):target?active.target:b.t-active.start>=limits.hold?b.o:i===bars.length-1?b.c:null;
   if(exit!==null){const p=costs(active.entry,exit,fee,slip)/active.entry;sum.trades++;if(p>0)sum.wins++;sum.compound*=1+p;top=Math.max(top,sum.compound);sum.drawdown=Math.max(sum.drawdown,1-sum.compound/top);active=null}
  }
 }
 return sum;
}
