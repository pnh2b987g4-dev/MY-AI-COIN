// Read-only rules; all inputs are closed candles in chronological UTC epoch milliseconds.
export const TIMEFRAMES=Object.freeze({'1m':60000,'3m':180000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000});
export const MODES=Object.freeze({scalp:{label:'스캘핑',entry:'1m',higher:['3m','5m','15m'],hold:'1~15분'},intraday:{label:'초단기',entry:'5m',higher:['15m','30m','1h'],hold:'15분~1시간'},day:{label:'단타',entry:'15m',higher:['30m','1h','4h','1d'],hold:'1~24시간'},swing:{label:'단기 스윙',entry:'1h',higher:['4h','1d'],hold:'1~7일'}});
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length, clamp=(n,max)=>Math.min(max,Math.max(0,n));
const val=v=>typeof v==='number'||(typeof v==='string'&&v.trim()) ? Number(v):NaN;
const good=(...a)=>a.every(Number.isFinite);
const MAX_BARS=2000;
// Supports raw public Binance kline arrays or {t,o,h,l,c,volume,amount,closeTime} objects.
export function normalizeBars(raw,interval,now=Date.now()){
 const step=TIMEFRAMES[interval];if(!step||!Array.isArray(raw)||!Number.isFinite(now))return [];
 const map=new Map();
 for(const x of raw.slice(-MAX_BARS)){
  if(!x||typeof x!=='object')continue;
  const a=Array.isArray(x);
  const t=val(a?x[0]:x.t),o=val(a?x[1]:x.o),h=val(a?x[2]:x.h),l=val(a?x[3]:x.l),c=val(a?x[4]:x.c);
  const end=val(a?x[6]:x.closeTime),closeTime=t+step;
  const vol=val(a?x[5]:(x.volume??x.v)), amount=val(a?x[7]:x.amount);
  if(!good(t,o,h,l,c)||!Number.isSafeInteger(t)||t<0||t%step||l<=0||l>Math.min(o,c)||h<Math.max(o,c)||closeTime>now||
     (Number.isFinite(end)&&end!==closeTime&&end!==closeTime-1))continue;
  map.set(t,{t,closeTime,o,h,l,c,volume:Number.isFinite(vol)&&vol>=0?vol:null,amount:Number.isFinite(amount)&&amount>=0?amount:null});
 }
 const all=[...map.values()].sort((a,b)=>a.t-b.t);
 // Do not look across a missing bar in any momentum or volatility calculation.
 let i=all.length-1;for(;i>0&&all[i].t-all[i-1].t===step;i--){}
 return all.slice(Math.max(i,0));
}
function ema(a,n){
 const arr=Array(a.length).fill(null);if(a.length<n)return arr;
 let e=mean(a.slice(0,n));arr[n-1]=e;const alpha=2/(n+1);
 for(let i=n;i<a.length;i++)arr[i]=e+=alpha*(a[i]-e);
 return arr;
}
function wilder(a,n){
 const arr=Array(a.length).fill(null);if(a.length<n)return arr;
 let e=mean(a.slice(0,n));arr[n-1]=e;
 for(let i=n;i<a.length;i++)arr[i]=e+=(a[i]-e)/n;
 return arr;
}
const last=a=>a.at(-1)??null;
const level=(a,k,fn)=>fn(...a.map(b=>b[k]));
export function indicators(b){
 if(b.length<35)return null;
 const cs=b.map(x=>x.c), c=cs.at(-1), emaValues=Object.fromEntries([9,20,50,200].map(n=>[n,last(ema(cs,n))]));
 const changes=cs.slice(1).map((v,i)=>v-cs[i]);
 const gain=last(wilder(changes.map(x=>Math.max(x,0)),14)), loss=last(wilder(changes.map(x=>Math.max(-x,0)),14));
 const rsi=loss===0?(gain===0?50:100):100-100/(1+gain/loss);
 const fast=ema(cs,12),slow=ema(cs,26);
 const macdSeries=fast.slice(25).map((x,i)=>x-slow[i+25]),macd=last(macdSeries), macdSignal=last(ema(macdSeries,9));
 const recent=b.slice(-20),avg=mean(cs.slice(-20)),sd=Math.sqrt(mean(cs.slice(-20).map(x=>(x-avg)**2)));
 const tr=[],p=[],m=[];
 for(let i=1;i<b.length;i++){
  const x=b[i],y=b[i-1],up=x.h-y.h,dn=y.l-x.l;
  tr.push(Math.max(x.h-x.l,Math.abs(x.h-y.c),Math.abs(x.l-y.c)));
  p.push(up>dn&&up>0?up:0);m.push(dn>up&&dn>0?dn:0);
 }
 const trs=wilder(tr,14),ps=wilder(p,14),ms=wilder(m,14),atr=last(trs);
 const dx=trs.slice(13).map((t,i)=>t&&ps[i+13]+ms[i+13]?100*Math.abs(ps[i+13]-ms[i+13])/(ps[i+13]+ms[i+13]):0);
 const adx=last(wilder(dx,14));
 const validVol=b.slice(-31).every(x=>x.volume!==null&&Number.isFinite(x.volume));
 const window=b.slice(-30), v=validVol?window.reduce((a,x)=>a+x.volume,0):0;
 const vwap=v>0?window.reduce((a,x)=>a+(x.h+x.l+x.c)/3*x.volume,0)/v:null;
 const obv=validVol?window.reduce((a,x,i)=>i?a+Math.sign(x.c-window[i-1].c)*x.volume:a,0):null;
 const baseVolume=validVol?mean(b.slice(-21,-1).map(x=>x.volume)):null;
 const relativeVolume=baseVolume>0?b.at(-1).volume/baseVolume:null;
 const recentClosed=b.slice(-21,-1),floor=level(recentClosed,'l',Math.min),ceil=level(recentClosed,'h',Math.max);
 const lo=level(recent,'l',Math.min),hi=level(recent,'h',Math.max);
 const p01=hi>lo?clamp((c-lo)/(hi-lo),1):.5;
 const slope=mean(cs.slice(-5))-mean(cs.slice(-10,-5));
 const trend=c>emaValues[20]&&emaValues[9]>emaValues[20]&&slope>0?1:c<emaValues[20]&&emaValues[9]<emaValues[20]&&slope<0?-1:0;
 return {at:b.at(-1).closeTime,c,ema:emaValues,rsi,macd,macdSignal,histogram:macd-macdSignal,bollinger:{mid:avg,lower:avg-2*sd,upper:avg+2*sd},vwap,atr,adx,obv,relativeVolume,
  volumeAverage:baseVolume,support:floor,resistance:ceil,recentHigh:hi,recentLow:lo,trendLineSlope:slope,trend,
  position:{ratio:p01,label:['발목','무릎','허리','어깨','머리'][Math.min(4,Math.floor(p01*5))]}};
}
function situation({i,dir,align,conflict,spread,quote,active,room,minRoom}){
 if(!quote)return 'data-hold';
 if(conflict||spread>.003||room<minRoom)return 'watch';
 const overheated=dir===1?i.rsi>75:i.rsi<25;
 if(overheated)return 'overbought';
 if(!align||i.trend!==dir)return 'watch';
 if(active&&i.relativeVolume>=1.25)return 'conditional-ready';
 if(dir*(i.c-i.ema[20])>0&&Math.abs(i.c-i.ema[20])>=i.atr*.9)return 'pullback-wait';
 return 'breakout-wait';
}
const levelGrade=n=>n>=90?'S':n>=80?'A':n>=70?'B':n>=60?'C':'D';
const KEYS=[['trend','추세 및 모멘텀',20],['liquidity','거래량 및 유동성',15],['technical','기술적 지표',15],['timing','진입 타이밍',15],['reward','위험 관리 및 손익비',20],['mood','시장 분위기',10],['reliability','데이터 신뢰도',5]];
// marketMood is optional observed bullish breadth in [0,1]. Quote has explicit time; do not make missing spread/flow up.
export function analyzeTechnical({timeframes={},mode='scalp',direction='long',now=Date.now(),bid,ask,quoteAt,
 feeBps=5,slippageBps=5,marketMood,quoteVolume24h}={}){
 const cfg=Object.hasOwn(MODES,mode)?MODES[mode]:MODES.scalp, dir=direction==='short'?-1:1;
 const frames=Object.fromEntries(Object.entries(TIMEFRAMES).map(([k,step])=>{
  const rows=normalizeBars(timeframes?.[k],k,now), i=indicators(rows);
  return [k,{count:rows.length,at:i?.at??null,stale:!i||now-i.at>=step*2,trend:i?.trend??null,indicators:i}];
 }));
 const base=frames[cfg.entry], i=base.indicators, higher=cfg.higher.map(k=>frames[k]);
 const warnings=[];
 if(base.stale)warnings.push('진입 시간봉의 최근 연속 마감 데이터가 부족하거나 오래됐어요.');
 const covered=higher.filter(f=>!f.stale), align=covered.length===higher.length&&covered.every(f=>f.trend===dir), conflict=covered.some(f=>f.trend===-dir);
 if(conflict)warnings.push('상위 시간봉과 진입 방향이 충돌합니다.');
 if(covered.length<higher.length)warnings.push('일부 상위 시간봉을 검증하지 못했습니다.');
 if(!i||base.stale||!good(i.atr)||i.atr<=0)return {status:'data-hold',score:null,grade:null,components:[],indicators:i,frames,plan:null,risk:null,position:i?.position??null,warnings,at:base.at,mode:cfg,direction};
 bid=val(bid);ask=val(ask);quoteAt=val(quoteAt);
 const quote=good(bid,ask,quoteAt)&&bid>0&&ask>=bid&&quoteAt<=now&&now-quoteAt<90000;
 const spread=quote?2*(ask-bid)/(ask+bid):null;
 if(!quote)warnings.push('최우선 매수·매도 호가가 없거나 오래돼 진입 검토를 보류합니다.');
 const liquidity24=val(quoteVolume24h), liquidity=Number.isFinite(liquidity24)&&liquidity24>0;
 const mood=Number.isFinite(marketMood)&&marketMood>=0&&marketMood<=1;
 const f=val(feeBps),s=val(slippageBps), costs=good(f,s)&&f>=0&&s>=0&&(f+s)<500 ? (f+s)/10000 : null;
 const support=dir===1?i.support:i.resistance, trigger=dir===1?i.resistance:i.support;
 const atr=i.atr, pad=atr*.12, min=trigger+Math.min(0,dir*.3*atr),max=trigger+Math.max(0,dir*.3*atr);
 const entry=dir===1?max:min;
 const stop=dir===1?Math.max(support-pad,trigger-1.6*atr):Math.min(support+pad,trigger+1.6*atr);
 const height=dir*(entry-stop), band=dir===1?i.bollinger.upper:i.bollinger.lower;
 // The nearest band in the matching direction limits target 1; further targets are explicitly model projections.
 const atrT1=entry+dir*height*1.65, bandRoom=dir*(band-entry);
 const target1=bandRoom>0&&bandRoom<height*1.65?band:atrT1;
 const targets=[target1,entry+dir*height*2.4,entry+dir*height*3.15];
 const validPlan=costs!==null&&height>0&&[entry,stop,...targets].every(v=>v>0&&Number.isFinite(v));
 const roundTrip=validPlan?costs*2+(spread??0):null;
 const net=validPlan?targets.map(t=>dir*(t-entry)/entry-roundTrip):[];
 const loss=validPlan?height/entry+roundTrip:null;
 const rr=validPlan?net[0]/loss:null;
 const active=quote&&dir*(i.c-trigger)>0&&(dir===1?ask>=min&&ask<=max:bid>=min&&bid<=max);
 const status=situation({i,dir,align,conflict,spread,quote,active,room:rr??0,minRoom:1.5});
 const plan=validPlan?{entryRange:[min,max],entry,stop,targets,trigger,rr,netReturns:net,lossRate:loss,
  costRate:roundTrip,costIncludesSpread:quote,hold:cfg.hold,invalidAt:stop,
  appearsAt:i.at,conditions:'확정 종가가 최근 20봉 고점·저점을 벗어나고 상위 추세가 일치하며 거래량·호가·비용 기준을 통과할 때만 검토',
  invalidation:'손절선 도달, 상위 추세 충돌, 또는 최신 데이터와 호가가 끊길 때 기존 판단 무효'}:null;
 if(!mood)warnings.push('시장 분위기 데이터 없음: 해당 배점은 부여하지 않습니다.');
 if(!liquidity)warnings.push('24시간 거래대금 없음: 유동성 점수를 제한합니다.');
 if(rr===null||rr<1.5)warnings.push('비용 반영 1차 목표 손익비가 1.5 미만이거나 계산할 수 없습니다.');
 const parts={
  trend:[(i.trend===dir?10:0)+covered.filter(f=>f.trend===dir).length/higher.length*10,
    '진입 방향과 상위 '+higher.length+'개 시간봉 중 '+covered.filter(f=>f.trend===dir).length+'개 추세가 일치'],
  liquidity:[(liquidity?clamp((Math.log10(liquidity24)-5)*2,7):0)+(i.relativeVolume===null?0:clamp(i.relativeVolume*3,5))+(quote?clamp(3-spread*1000,3):0),
    '24시간 거래대금, 최근 거래량 배수와 최우선 호가 차이'],
  technical:[(dir*i.histogram>0?4:0)+(i.adx>=18?3:0)+((dir===1?i.rsi>=45&&i.rsi<=72:i.rsi>=28&&i.rsi<=55)?3:0)+(i.vwap!==null&&dir*(i.c-i.vwap)>0?3:0)+(i.obv!==null&&dir*i.obv>0?2:0),
    'MACD, ADX, RSI, VWAP, OBV'],
  timing:[(active?8:0)+(i.relativeVolume>=1.25?4:0)+(align?3:0),'확정봉 돌파, 현재 호가 진입 범위, 평소보다 많은 거래량과 추세 정렬'],
  reward:[quote&&rr!==null?clamp(rr*9,20):0,'비용 반영 1차 목표 손익비'],
  mood:[mood?10*(dir===1?marketMood:1-marketMood):null,mood?'제공된 실제 시장 상승·하락 비중':'시장 데이터 없이 계산하지 않음'],
  reliability:[(quote?2:0)+covered.length/higher.length*2+(i.relativeVolume!==null?1:0),'최근 연속 마감봉, 거래량, 호가의 가용성']
 };
 const components=KEYS.map(([key,label,max])=>({key,label,max,points:parts[key][0]===null?null:Math.round(clamp(parts[key][0],max)*10)/10,reason:parts[key][1]}));
 const score=Math.round(components.reduce((sum,x)=>sum+(x.points??0),0));
 const volatilityRisk=clamp(atr/i.c*4000,30), executionRisk=quote?clamp(spread*5000,20):null;
 const liquidityRisk=liquidity?clamp((8-Math.log10(liquidity24))*5,20):null;
 const continuityRisk=(quote?0:12)+(higher.length-covered.length)*3+(conflict?12:0);
 const rparts={volatility:Math.round(volatilityRisk),spread:executionRisk===null?null:Math.round(executionRisk),liquidity:liquidityRisk===null?null:Math.round(liquidityRisk),data:continuityRisk};
 const risk={score:Math.round(clamp(volatilityRisk+(executionRisk??0)+(liquidityRisk??0)+continuityRisk,100)),parts:rparts,partial:!quote||!liquidity,leveragedLiquidation:null};
 const cap=!quote||conflict||covered.length<higher.length||rr===null||rr<1.5||spread>.003||risk.score>=65?69:!liquidity||!mood?79:score;
 return {status,score,grade:levelGrade(Math.min(score,cap)),scoreGrade:levelGrade(score),components,indicators:i,frames,plan,risk,position:i.position,warnings,at:i.at,mode:cfg,direction};
}
