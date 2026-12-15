export const markets={XRP:'리플',DOGE:'도지코인',ADA:'에이다',LINK:'체인링크',XLM:'스텔라루멘',AVAX:'아발란체'};
export const M=60000;
export const limits={ttl:120000,hold:900000,quoteAge:12000,tradeAge:20000,spread:0.003,rr:1.5,price:100000};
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
const continuous=(a,n)=>a.every((b,i)=>!i||b.t-a[i-1].t===n*M);
export function setup(bars,now){
 const closed=bars.filter(b=>b.t+M<=now),a=closed.slice(-21),three=aggregate(closed,3,now).slice(-15);
 if(a.length<21||three.length<15||!continuous(a,1)||!continuous(three,3)||now-(a.at(-1).t+M)>80000)return {state:'waiting',why:'최근 마감 봉이 충분하지 않거나 중간에 빈 구간이 있어'};
 const last=a.at(-1),trend=three.at(-1).c>ema(three.map(b=>b.c),12);
 if(!trend)return {state:'waiting',why:'3분봉 종가가 EMA12 위에 있지 않아'};
 const prior=a.slice(-13,-1),pivot=Math.max(...prior.map(b=>b.h)),trigger=round(pivot+tick(pivot),true);
 if(last.c<trigger)return {state:'waiting',why:'1분봉 종가가 직전 12봉 고점을 넘지 않았어',trigger};
 const atr=a.slice(-14).reduce((sum,b,i)=>{const prev=a[a.length-15+i].c;return sum+Math.max(b.h-b.l,Math.abs(b.h-prev),Math.abs(b.l-prev))},0)/14;
 const cap=round(trigger+Math.max(tick(trigger),atr*.35)),stop=round(trigger-Math.max(tick(trigger)*2,atr*1.1));
 const target=round(cap+(cap-stop)*2.4,true);
 if(stop<=0||cap<=stop)return {state:'waiting',why:'유효한 손절 기준을 만들 수 없어'};
 return {state:'setup',why:'3분봉 추세와 마감된 1분봉 돌파 확인',trigger,cap,stop,target,at:last.t+M,expiry:last.t+M+limits.ttl};
}
export function costs(entry,exit,fee=5,slip=5){const f=fee/1e4,s=slip/1e4;return exit*(1-s)*(1-f)-entry*(1+s)*(1+f)}
export function evaluate({bars,quote,trade,now,online,position,fee,slip,plan}){
 const fresh=(t,age)=>Number.isFinite(t)&&now-t>=-2000&&now-t<=age;
 const known=online&&quote&&trade&&fresh(quote.t,limits.quoteAge)&&fresh(trade.t,limits.tradeAge)&&quote.bid>0&&quote.ask>=quote.bid&&trade.p>0;
 if(!known)return {state:'stale',why:position?'청산 조건 확인 불가 · 업비트에서 직접 확인':'실시간 호가 또는 체결가를 확인하는 중'};
 if(position){
  const {entry,stop,target,started,fee:recordFee,slip:recordSlip}=position;
  const state=quote.bid<=stop?'stop':quote.bid>=target?'target':now-started>=limits.hold?'timeout':'hold';
  return {state,why:'실제 매도 쪽 가격인 최우선 매수호가 기준',...position,estimatedNet:costs(entry,quote.bid,recordFee??fee,recordSlip??slip)*position.qty};
 }
 if(trade.p>=limits.price||quote.ask>=limits.price)return {state:'waiting',why:'1개당 10만 원 미만 조건을 벗어났어'};
 const p=plan??setup(bars,now); if(p.state!=='setup')return p;
 if(now>=p.expiry)return {...p,state:'waiting',why:'진입 후보의 유효시간이 지났어'};
 if(quote.ask>p.cap)return {...p,state:'chase',why:'현재 살 수 있는 호가가 매수 상한을 넘었어'};
 if(quote.bid<p.trigger||quote.ask<p.trigger)return {...p,state:'waiting',why:'돌파 가격 위에 매수·매도 호가가 유지되지 않아'};
 const spread=2*(quote.ask-quote.bid)/(quote.ask+quote.bid);
 if(spread>limits.spread)return {...p,state:'waiting',why:'매수·매도 호가 차이가 0.30%를 넘었어'};
 const upside=costs(p.cap,p.target,fee,slip),loss=-costs(p.cap,p.stop,fee,slip);
 if(!(upside>0&&loss>0&&upside/loss>=limits.rr))return {...p,state:'waiting',why:'수수료·슬리피지 차감 후 손익비가 1.5 미만이야'};
 return {...p,state:'entry',rr:upside/loss};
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
