const spot='https://data-api.binance.vision',usds='https://fapi.binance.com',coin='https://dapi.binance.com';
const venues={spot:{url:spot,prefix:'/api/v3'},usds:{url:usds,prefix:'/fapi/v1'},coin:{url:coin,prefix:'/dapi/v1'}};
const MIN=60000;
const n=v=>v===null||v===undefined||v===''?NaN:Number(v);
const validTime=(t,now,max)=>Number.isFinite(t)&&t<=now+10000&&now-t<=max;
const change=(next,previous)=>Number.isFinite(next)&&Number.isFinite(previous)&&previous>0?(next/previous-1)*100:null;
const path=(base,p,q={})=>base+p+(Object.keys(q).length?'?'+new URLSearchParams(q):'');
const rows=x=>Array.isArray(x)?x:[];
const latest=(raw,time='timestamp')=>rows(raw).filter(x=>Number.isFinite(n(x?.[time]))).sort((a,b)=>n(a[time])-n(b[time])).at(-1);
export function moodFromTickers(raw,now=Date.now()){
 const set=new Map();
 for(const row of rows(raw)){
  if(!row||!String(row.symbol).endsWith('USDT')||!validTime(n(row.closeTime),now,5*MIN)||
   !(n(row.openPrice)>0&&n(row.lastPrice)>0&&n(row.quoteVolume)>0))continue;
  const old=set.get(row.symbol);if(!old||n(row.closeTime)>n(old.closeTime))set.set(row.symbol,row);
 }
 const alt=[...set.values()].filter(x=>!['BTCUSDT','ETHUSDT'].includes(x.symbol));
 const bitcoin=set.get('BTCUSDT'),ethereum=set.get('ETHUSDT');
 const b=change(n(bitcoin?.lastPrice),n(bitcoin?.openPrice)),e=change(n(ethereum?.lastPrice),n(ethereum?.openPrice));
 const up=alt.filter(x=>n(x.lastPrice)>n(x.openPrice)).length,down=alt.filter(x=>n(x.lastPrice)<n(x.openPrice)).length;
 const breadth=alt.length?up/alt.length:null,turnover=[...set.values()].reduce((s,x)=>s+n(x.quoteVolume),0);
 const ranges=[bitcoin,ethereum].map(x=>x?change(n(x.highPrice),n(x.lowPrice)):null);
 const score=alt.length>=20&&b!==null&&e!==null?Math.round(Math.min(10,Math.max(0,5+(breadth-.5)*7+Math.max(-2,Math.min(2,(b+e)/2)) ))*10)/10:null;
 const state=score===null?'판단 보류':ranges.some(x=>x!==null&&x>=6)?'고변동성 시장':score>=6.3?'강세 우위':score<=3.7?'약세 우위':'횡보·혼조';
 const stamps=[bitcoin,ethereum].filter(Boolean).map(x=>n(x.closeTime));
 return {state,score,at:stamps.length===2?Math.min(...stamps):null,b,e,up,down,flat:alt.length-up-down,count:alt.length,breadth,turnover: set.size?turnover:null};
}
export function readFutures({funding,oi,history,ratio},now=Date.now(),market='usds'){
 const f=Array.isArray(funding)?latest(funding,'time'):funding, fr=n(f?.lastFundingRate),ft=n(f?.time);
 const interest=n(oi?.openInterest), ot=n(oi?.time);
 const list=rows(history).filter(x=>validTime(n(x?.timestamp),now,15*MIN)).sort((a,b)=>n(a.timestamp)-n(b.timestamp));
 const end=list.at(-1), prior=list.at(-2);
 const r=latest(ratio),rt=n(r?.timestamp),lv=n(r?.longAccount),sv=n(r?.shortAccount),rv=n(r?.longShortRatio);
 const elapsed=n(end?.timestamp)-n(prior?.timestamp);
 return {
  rate:validTime(ft,now,3*MIN)&&Number.isFinite(fr)?fr*100:null,
  fundingAt:validTime(ft,now,3*MIN)?ft:null,
  nextFunding:typeof f?.nextFundingTime==='number'&&f.nextFundingTime>now?f.nextFundingTime:null,
  mark:validTime(ft,now,3*MIN)&&n(f?.markPrice)>0?n(f.markPrice):null,
  interest:validTime(ot,now,3*MIN)&&interest>=0?interest:null,interestAt:validTime(ot,now,3*MIN)?ot:null,
  interestUnit:market==='coin'?'계약':'수량',
  oiMove:elapsed===5*MIN?change(n(end?.sumOpenInterest),n(prior?.sumOpenInterest)):null,
  oiMoveAt:validTime(n(end?.timestamp),now,15*MIN)?n(end.timestamp):null,
  ratio:validTime(rt,now,15*MIN)&&rv>=0&&lv>=0&&lv<=1&&sv>=0&&sv<=1?{ratio:rv,long:lv*100,short:sv*100,at:rt}:null
 };
}
export function readFlow({trades,depth},now=Date.now(),market='spot'){
 const denom=(p,q)=>market==='coin'?q:p*q;
 const data=rows(trades).filter(x=>x&&n(x.p)>0&&n(x.q)>0&&typeof x.m==='boolean'&&validTime(n(x.T),now,5*MIN))
  .map(x=>({price:n(x.p),size:denom(n(x.p),n(x.q)),time:n(x.T),side:x.m?'sell':'buy'}))
  .sort((a,b)=>b.time-a.time);
 const sizes=data.map(x=>x.size).sort((a,b)=>a-b), midpoint=Math.floor(sizes.length/2);
 const median=sizes.length>=20?(sizes.length%2?sizes[midpoint]:(sizes[midpoint-1]+sizes[midpoint])/2):null;
 const large=median>0?data.filter(x=>x.size>=median*5):[];
 const buy=data.filter(x=>x.side==='buy').reduce((s,x)=>s+x.size,0),sell=data.filter(x=>x.side==='sell').reduce((s,x)=>s+x.size,0);
 const sum=raw=>rows(raw).slice(0,20).reduce((s,r)=>s+(Array.isArray(r)&&n(r[0])>0&&n(r[1])>0?denom(n(r[0]),n(r[1])):0),0);
 const bid=sum(depth?.bids),ask=sum(depth?.asks);
 const bt=n(depth?.T??depth?.E);
 const depthValid=(market==='spot'?depth&&typeof depth.lastUpdateId==='number':validTime(bt,now,2*MIN))&&bid>0&&ask>0;
 return {count:data.length,median,largeBuy:median===null?null:large.filter(x=>x.side==='buy').length,largeSell:median===null?null:large.filter(x=>x.side==='sell').length,buy:data.length?buy:null,sell:data.length?sell:null,imbalance:depthValid?(bid-ask)/(bid+ask)*100:null,
  takerBuyShare:buy+sell>0?buy/(buy+sell)*100:null,
  top:[...data].sort((a,b)=>b.size-a.size).slice(0,5), earliest:data.at(-1)?.time??null,latest:data[0]?.time??null,depthAt:depthValid?(market==='spot'?now:bt):null};
}
export function endpoints({market,symbol,contract}){
 if(!Object.hasOwn(venues,market)||typeof symbol!=='string'||symbol.length>80)return null;
 const {url,prefix}=venues[market], query={symbol}, s={agg:path(url,prefix+'/aggTrades',{...query,limit:100}),depth:path(url,prefix+'/depth',{...query,limit:20})};
 if(market==='spot')return s;
 const derivatives={period:'5m',limit:2,...(market==='coin'?{pair:symbol.split('_')[0],...(contract?{contractType:contract}:{})}:query)};
 return {...s,info:path(url,prefix+'/openInterest',query),fund:path(url,prefix+'/premiumIndex',query),history:path(url,'/futures/data/openInterestHist',derivatives),ratio:path(url,'/futures/data/globalLongShortAccountRatio',derivatives)};
}
const fmt=(x,places=2)=>Number.isFinite(x)?new Intl.NumberFormat('ko-KR',{maximumFractionDigits:places}).format(x):'확인 불가';
const pc=(x,p=2)=>Number.isFinite(x)?fmt(x,p)+'%':'확인 불가';
const kst=x=>Number.isFinite(x)?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(x)+' KST':'시각 미확인';
function el(tag,val,cls){const n=document.createElement(tag);if(val)n.textContent=val;if(cls)n.className=cls;return n}
function view(root,label,initial){if(!root)return null;const b=el('button','데이터 갱신'),status=el('p',initial,'small'),result=el('div','','market-panel-result');const row=el('div','','row');row.append(el('b',label),b);b.type='button';status.setAttribute('role','status');root.replaceChildren(row,status,result);return {b,status,result}}
function fill(v,lines,note){v.result.replaceChildren(...lines.map(([key,value])=>{const p=el('p');p.append(el('strong',key+' · '),document.createTextNode(value));return p}));if(note)v.result.append(el('p',note,'small'))}
export function mountMarketPanels({moodRoot,futuresRoot,flowRoot,getContext,onMood}={}){
 const moodView=view(moodRoot,'바이낸스 현물 시장','USDT 시장의 공개 집계를 불러옵니다.');
 const futuresView=view(futuresRoot,'선물 포지션 지표','선물 종목 선택 후 데이터 갱신을 누르세요.');
 const flowView=view(flowRoot,'공개 호가·체결 표본','데이터 갱신을 누르면 선택한 종목을 확인합니다.');
 const cache=new Map(), pending=new Map();let mood=null, generation=0, ctxKey='';
 const now=()=>Date.now();
 async function read(url){
  const old=cache.get(url);if(old&&now()-old.at<20000)return old.value;
  if(pending.has(url))return pending.get(url);
  const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),9000);
  const job=(async()=>{try{const r=await fetch(url,{credentials:'omit',signal:ctrl.signal,cache:'no-store'});if(!r.ok)throw Error('Unavailable');const value=await r.json();if(value&&'code' in Object(value)&&!Array.isArray(value))throw Error('Invalid');cache.set(url,{value,at:now()});if(cache.size>180)cache.delete(cache.keys().next().value);return value}finally{clearTimeout(timeout);pending.delete(url)}})();
  pending.set(url,job);return job;
 }
 const settled=async o=>Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k,u])=>{try{return [k,await read(u)]}catch{return [k,null]}})));
 async function refreshMood(){
  if(!moodView||moodView.b.disabled)return;moodView.b.disabled=true;moodView.status.textContent='최근 24시간 시장 데이터 조회 중';
  try{
   const r=await read(spot+'/api/v3/ticker/24hr?type=MINI');mood=moodFromTickers(r,now());onMood?.(mood);
   moodView.status.textContent=mood.state+' · '+kst(mood.at);
   fill(moodView,[['비트코인 24시간 변동',pc(mood.b)],['이더리움 24시간 변동',pc(mood.e)],['알트코인 등락',mood.count?'상승 '+mood.up+' · 하락 '+mood.down+' · 보합 '+mood.flat+' / '+mood.count+'쌍':'확인 불가'],['24시간 거래대금',mood.turnover===null?'확인 불가':fmt(mood.turnover,0)+' USDT']],'바이낸스 현물 USDT 거래쌍 중 최근 집계·거래가 확인된 표본만 사용해요. 전 세계 거래대금, 비트코인 도미넌스, 공포·탐욕 지수, 뉴스·경제 일정은 이 집계에 포함되지 않아요.');
  }catch{mood=null;onMood?.(null);moodView.status.textContent='시장 데이터 연결 실패 · 판단 보류';moodView.result.replaceChildren()}
  finally{moodView.b.disabled=false}
 }
 async function selected(which){
  updateContext();const v=which==='flow'?flowView:futuresView,c=getContext?.()??{},ep=endpoints(c);
  if(!v||v.b.disabled||!ep)return;
  if(which==='futures'&&c.market==='spot'){v.status.textContent='현물에는 펀딩비와 미결제약정이 없어요.';return}
  const g=generation;v.b.disabled=true;v.status.textContent=c.symbol+' · 공개 데이터 조회 중';
  try{
   if(which==='flow'){
    const data=await settled({trades:ep.agg,depth:ep.depth});if(g!==generation)return;
    const f=readFlow(data,now(),c.market),unit=c.market==='coin'?'계약':(c.quote??'호가 통화');
    const amount=x=>Number.isFinite(x)?fmt(x,2)+' '+unit:'확인 불가';
    v.status.textContent=c.symbol+' · '+(f.count||f.imbalance!==null?'조회 '+kst(now()):'체결·호가 확인 불가');
    const lines=[['공개 체결 표본',f.count?f.count+'건 · '+kst(f.earliest)+' ~ '+kst(f.latest):'최근 5분 체결 확인 불가'],['공격적 매수 / 매도',amount(f.buy)+' / '+amount(f.sell)],['공격적 매수 비중',pc(f.takerBuyShare)],['표본 중앙값의 5배 이상',f.median===null?'표본 20건 미만':'매수 '+f.largeBuy+'건 / 매도 '+f.largeSell+'건'],['상위 20호가 불균형',f.imbalance===null?'확인 불가':(f.imbalance>0?'매수 잔량 우위 ':f.imbalance<0?'매도 잔량 우위 ':'균형 ')+pc(Math.abs(f.imbalance))+' · '+kst(f.depthAt)]];
    f.top.forEach((x,i)=>lines.push(['표본 대량 체결 '+(i+1),(x.side==='buy'?'매수':'매도')+' '+amount(x.size)+' · '+kst(x.time)]));
    fill(v,lines,'최근 최대 100건의 집계 체결 중 5분 이내 표본이에요. 전체 체결이 아니며, 호가는 취소될 수 있어요. 거래자의 신원이나 의도는 알 수 없어요.');
   }else{
    const data=await settled({funding:ep.fund,oi:ep.info,history:ep.history,ratio:ep.ratio});if(g!==generation)return;
    const f=readFutures(data,now(),c.market);
    v.status.textContent=c.symbol+' · '+([f.rate,f.interest,f.oiMove,f.ratio].some(x=>x!==null)?'조회 '+kst(now()):'선물 지표 확인 불가');
    fill(v,[['펀딩비',pc(f.rate,5)+(f.rate===null?'':' · '+kst(f.fundingAt))],['다음 펀딩',f.nextFunding?kst(f.nextFunding):'확인 불가'],['기준 가격',fmt(f.mark,8)],['미결제약정',f.interest===null?'확인 불가':fmt(f.interest)+' '+f.interestUnit+' · '+kst(f.interestAt)],['최근 5분 미결제약정 변화',f.oiMove===null?'확인 불가':pc(f.oiMove)+' · '+kst(f.oiMoveAt)+(Math.abs(f.oiMove)>=3?' · ±3% 비교 기준 초과':'')],['롱 / 숏 계정 비중',f.ratio?pc(f.ratio.long)+' / '+pc(f.ratio.short)+' · '+kst(f.ratio.at):'확인 불가']],'롱·숏 계정 비중은 포지션 규모나 방향 확률이 아니에요. 개인 포지션의 청산가는 거래소의 증거금 조건과 계좌 상태가 필요해 여기서 표시하지 않아요.');
   }
  }finally{if(g===generation)v.b.disabled=false}
 }
 function updateContext(){
  const c=getContext?.()??{},key=c.market+':'+c.symbol;if(key===ctxKey)return;ctxKey=key;generation++;
  if(futuresView){futuresView.b.disabled=!c.symbol||c.market==='spot';futuresView.status.textContent=c.market==='spot'?'현물에는 펀딩비와 미결제약정이 없어요.':c.symbol?c.symbol+' · 데이터 갱신으로 확인하세요.':'선물 종목을 선택하세요.';futuresView.result.replaceChildren();}
  if(flowView){flowView.b.disabled=!c.symbol;flowView.status.textContent=c.symbol?(c.symbol+' · 데이터 갱신으로 확인하세요.'):'종목을 선택하세요.';flowView.result.replaceChildren();}
 }
 moodView?.b.addEventListener('click',()=>void refreshMood());futuresView?.b.addEventListener('click',()=>void selected('futures'));flowView?.b.addEventListener('click',()=>void selected('flow'));
 updateContext();void refreshMood();
 return {refresh:()=>Promise.all([refreshMood(),selected('futures'),selected('flow')]),updateContext,getMood:()=>mood&&now()-mood.at<5*MIN?mood:null};
}
