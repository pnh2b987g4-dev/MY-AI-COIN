import {shouldRefresh,analysisStamp} from './refresh.mjs?v=minute1';
import {analogTarget} from './analog.mjs?v=analog1';
import {markets,M,limits,candle,merge,aggregate,setup,evaluate,replay} from './engine.mjs';
const $=id=>document.getElementById(id),symbols=Object.keys(markets), codes=symbols.map(s=>'KRW-'+s);
const label={waiting:'대기',entry:'진입 조건 충족',chase:'추격 금지',stale:'신호 보류',hold:'보유',stop:'손절 조건 충족',target:'익절 조건 충족',timeout:'시간 만료'};
const db=Object.fromEntries(symbols.map(s=>[s,{bars:[],trade:null,quote:null,plan:null,planAt:null,pulled:0,error:false}]));
const key='my-ai-coin-v2';
let stash={positions:{},fee:5,slip:5};try{const s=JSON.parse(localStorage.getItem(key));if(s&&s.positions&&Number.isFinite(s.fee)&&Number.isFinite(s.slip))stash=s}catch{}
function save(){try{localStorage.setItem(key,JSON.stringify(stash));return true}catch{return false}}
let fallbackTickerAt=0,fallbackBookAt=0;
let coin='XRP',period=1,ws=null,online=false,lastSocket=0,nextAllowed=0,nextReconnect=0,backoff=11000,inFlight=false,lastState;

const num=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:8}),fmt=x=>Number.isFinite(x)?num.format(x)+'원':'—',tm=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});const kst=t=>Number.isFinite(t)?tm.format(t)+' KST':'—';const pc=x=>(100*x).toFixed(2)+'%';
const node=(tag,text,cl)=>{const x=document.createElement(tag);x.textContent=text;if(cl)x.className=cl;return x};
function marketButtons(){const frag=document.createDocumentFragment();for(const s of symbols){const b=node('button','');b.type='button';b.setAttribute('aria-pressed',String(coin===s));b.append(node('strong',markets[s]+' '+s),node('small',db[s].trade?fmt(db[s].trade.p):'시세 대기'));b.onclick=()=>{if(coin!==s){coin=s;loadForm();render();}};frag.append(b)}$('markets').replaceChildren(frag)}
for(const m of [1,3,5,15]){const b=node('button',m+'분');b.type='button';b.onclick=()=>{period=m;render()};b.dataset.m=m;$('periods').append(b)}
function datum(name,value){const w=node('div','','datum');w.append(node('small',name),node('b',value));return w}
function qrow(name,value){const w=node('div','','qrow');w.append(node('span',name),node('b',value));return w}
function livePlan(s,now){
 const d=db[s],current=setup(d.bars,now);
 if(current.state==='setup'&&d.planAt!==current.at){d.plan=current;d.planAt=current.at;}
 if(current.cause||!current.trend||!current.entryDue)d.plan=null;
 if(d.plan&&now<d.plan.expiry)return d.plan;
 return current;
}
function graph(rows){const p=$('plot');p.replaceChildren();
 if(!rows.length){p.append(node('p','마감된 봉이 모이면 차트가 나와요.','small'));return}
 const a=rows.slice(-54),w=730,h=158,pad=14;const lo=Math.min(...a.map(x=>x.l)),hi=Math.max(...a.map(x=>x.h)),range=hi-lo||1;
 const xy=(x,i)=>[pad+i*(w-2*pad)/Math.max(1,a.length-1),h-pad-(x-lo)*(h-2*pad)/range];
 const ns='http://www.w3.org/2000/svg',v=document.createElementNS(ns,'svg');v.setAttribute('viewBox','0 0 '+w+' '+h);v.setAttribute('role','img');v.setAttribute('aria-label',period+'분봉 종가 흐름');
 for(const frac of [.2,.5,.8]){const l=document.createElementNS(ns,'line');for(const [k,val] of Object.entries({x1:0,x2:w,y1:h*frac,y2:h*frac,stroke:'#31415a'}))l.setAttribute(k,val);v.append(l)}
 const line=document.createElementNS(ns,'polyline');line.setAttribute('points',a.map((x,i)=>xy(x.c,i).join(',')).join(' '));line.setAttribute('fill','none');line.setAttribute('stroke','#8fedc5');line.setAttribute('stroke-width','3');line.setAttribute('stroke-linejoin','round');v.append(line);p.append(v);
}
const rangeText=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?fmt(a)+' ~ '+fmt(b):'—';
function quoteValue(v,t,limit,now){return fmt(v)+(Number.isFinite(t)&&now-t>limit?' · 예전 값':'')}
function refreshAnalysis(d,now){
 const history=d.bars.length+':'+(d.bars.at(-1)?.t??'');
 if(shouldRefresh(d.analysis?.stamp,now,history)){
  const plan=livePlan(coin,now);
  const ready=Number.isFinite(plan.trigger);
  const model=ready?analogTarget(d.bars,plan,now):null;
  d.analysis={plan,model,stamp:analysisStamp(now,history,ready)};
 }
 return d.analysis;
}
function render(){
 const now=Date.now(),d=db[coin],p=stash.positions[coin],analysis=refreshAnalysis(d,now),plan=analysis.plan;
 $('connection').textContent=online?'업비트 실시간 연결':d.trade?'스냅샷 · 신호 보류':'업비트 연결 대기';
 $('coinName').textContent=markets[coin]+' · '+coin+'/KRW';
 $('sourceTime').textContent=d.trade?'체결 '+kst(d.trade.t):'체결 시각 대기';
 const model=!p&&now-plan.updated<=5*M?analysis.model:null;
 const refreshText='1분마다 자동 분석'+(analysis.stamp.ready?' · 마지막 분석 '+kst(analysis.stamp.at):' · 캔들 대기 중');
 if($('analysisRefresh').textContent!==refreshText)$('analysisRefresh').textContent=refreshText;
 const priced=model?.target?{...plan,target:model.target}:plan;
 let e=evaluate({bars:d.bars,trade:d.trade,quote:d.quote,now,online,position:p,fee:stash.fee,slip:stash.slip,plan:priced});
 if(!p&&!model?.target&&e.state==='entry')e={...e,state:'waiting',why:(model?.samples??0)<6?'가격 기준은 있지만 비교할 만한 과거 구간이 부족해 관망이야.':'비슷한 과거 구간에서 손절 전 상승 여유가 충분하지 않아 관망이야.'};
 lastState=e;
 $('modelBasis').textContent=p?'직접 저장한 손절·익절가 기준':model?.target?'유사 패턴 분석 · 과거 '+model.samples+'개 구간':(model?.samples??0)>=6?'유사 패턴 분석 · 상승 여유 부족':'차트 기준만 표시 · AI 표본 부족';
 const f=$('flag');const headline=label[e.state];if(f.textContent!==headline)f.textContent=headline;f.dataset.state=e.state;
 $('reason').textContent=e.why;
 const ref=$('analysis');ref.replaceChildren();
 if(!p&&Number.isFinite(e.trigger)){
  const buy='진입 기준: 직전 12개 1분봉의 고점 '+fmt(e.pivot)+'을 마감가로 넘는지 확인. '+fmt(e.cap)+' 위는 추격하지 않아.';
  const sell='손절 '+fmt(e.stop)+'은 최근 1분봉 평균 변동폭 '+fmt(e.atr)+'을 반영했어. '+(model?.target?'목표 '+fmt(e.target)+'은 비슷한 과거 '+model.samples+'개 구간에서 진입가 도달 후 최대 15분간 손절 전 상승폭의 중앙값을 반영했어. 기본 목표를 넘기지는 않아.':'표시된 '+fmt(e.target)+'은 차트 규칙의 참고 목표고, AI가 제시한 매도가는 아니야.');
  const trend='추세: 마감된 3분봉 '+fmt(e.threeClose)+' vs EMA12 '+fmt(e.average)+'. 1분봉 마지막 마감가 '+fmt(e.lastClose)+'.';
  ref.append(node('strong',e.state==='entry'?'조건 충족 근거':'조건부 가격을 계산한 이유'),node('p',buy),node('p',sell),node('p',trend));
  if(Number.isFinite(e.rr))ref.append(node('p','상한에 진입한다고 가정한 비용 차감 손익비 '+e.rr.toFixed(2)+' : 1. 목표에서 1개당 추정 +'+fmt(e.upside)+', 손절에서 추정 −'+fmt(e.loss)+'.'));
 }
 if(p)ref.append(node('strong','보유 중 정리 기준'),node('p','입력한 손절가와 목표가를 현재 팔 수 있는 최우선 매수호가와 비교해. 호가가 없으면 시세를 직접 확인해야 해.'));

 $('levels').replaceChildren(...(p?[datum('기록한 매수가',fmt(p.entry)),datum('손절 기준',fmt(p.stop)),datum('익절 기준',fmt(p.target)),datum('비용 반영 추정 손익',fmt(e.estimatedNet))]:[datum(e.state==='entry'?'지금 살 수 있는 호가':'조건부 매수 구간',e.state==='entry'?fmt(d.quote.ask):rangeText(e.trigger,e.cap)),datum('매수 상한 · 넘으면 관망',fmt(e.cap)),datum('팔기 · 손절가',fmt(e.stop)),datum(model?.target?'팔기 · AI 반영 목표가':'팔기 · 참고 목표가',fmt(e.target))]));
 $('validUntil').textContent=p?'보유 기록 '+kst(p.started)+(e.state==='hold'?' · 시간 만료 '+kst(p.started+limits.hold):''):e.state==='entry'&&e.expiry&&now<e.expiry?'신호 유효 '+kst(e.expiry)+(e.rr?' · 비용 차감 손익비 '+e.rr.toFixed(2):''):e.updated?'차트 기준 '+kst(e.updated)+' · 조건부 가격은 지금 매수하라는 뜻이 아니야.':'차트가 모이기 전에는 가격을 추정하지 않아요.';
 $('fill').disabled=!(e.state==='entry'&&e.stop&&e.target&&!p);
 const q=d.quote;const spread=q?2*(q.ask-q.bid)/(q.ask+q.bid):null;
 $('quotes').replaceChildren(qrow('마지막 체결가',quoteValue(d.trade?.p,d.trade?.t,limits.tradeAge,now)),qrow('매수 시 매도호가',quoteValue(q?.ask,q?.t,limits.quoteAge,now)),qrow('매도 시 매수호가',quoteValue(q?.bid,q?.t,limits.quoteAge,now)),qrow('호가 차이',spread===null?'—':pc(spread)),qrow('호가 수신',q?kst(q.t):'—'));
 $('openUpbit').href='https://upbit.com/exchange?code=CRIX.UPBIT.KRW-'+coin;
 for(const b of $('periods').children)b.setAttribute('aria-pressed',String(Number(b.dataset.m)===period));
 const bars=period===1?d.bars.filter(b=>b.t+M<=now):aggregate(d.bars,period,now);
 graph(bars);$('chartNote').textContent=(bars.length?'최근 최종 마감 '+kst(bars.at(-1).t+period*M):'')+(d.error?' · 과거 봉 요청 실패, 실시간 수집으로 보완 중':'');
 for(let i=0;i<symbols.length;i++){const b=$('markets').children[i];if(!b)continue;const s=symbols[i];b.setAttribute('aria-pressed',String(s===coin));b.querySelector('small').textContent=db[s].trade?fmt(db[s].trade.p):'시세 대기';}
}
function loadForm(){const f=$('position'),p=stash.positions[coin];for(const name of ['entry','qty','stop','target'])f.elements[name].value=p?.[name]??'';$('clear').hidden=!p;$('positionNote').textContent=p?'저장한 보유 기준이 있어. 기준을 편집하려면 수량과 가격을 다시 확인해줘.':'';showReplay()}
function showReplay(){const b=$('replay');const bars=db[coin].bars.filter(x=>x.t+M<=Date.now()).slice(-200);if(bars.length<80){b.textContent='최근 마감 1분봉이 80개 이상 모이면 모의 검증이 표시돼.';return}const r=replay(bars,stash.fee,stash.slip);const i=Math.floor(bars.length*.6);b.replaceChildren(node('p','검증 구간: 최근 마감 1분봉의 마지막 40% · '+(bars.length-i)+'봉'),node('p',r.trades?'모의 '+r.trades+'건 · 순수익률 '+pc(r.compound-1)+' · 최대 낙폭 '+pc(r.drawdown):'모의 체결 0건 · 성과 판단 불가'),node('p','호가 이력 없이 시가로 추정한 짧은 표본. 승률이나 실제 성과로 해석하지 마세요.','small'));if(bars[i])b.title=new Date(bars[i].t).toISOString();}
$('fill').onclick=()=>{if(lastState?.state!=='entry')return;const f=$('position');f.elements.entry.value=db[coin].quote.ask;f.elements.stop.value=lastState.stop;f.elements.target.value=lastState.target;f.elements.qty.focus();$('positionNote').textContent='주문에 실제로 체결된 가격과 수량을 직접 확인해서 입력해줘.'};
$('position').onsubmit=ev=>{ev.preventDefault();let f=ev.target,entry=f.elements.entry.valueAsNumber,qty=f.elements.qty.valueAsNumber,stop=f.elements.stop.valueAsNumber,target=f.elements.target.valueAsNumber,prior=stash.positions[coin];
 if(!([entry,qty,stop,target].every(Number.isFinite)&&qty>0&&stop>0&&stop<entry&&target>entry)){$('positionNote').textContent='손절가 < 매수가 < 익절가이고 수량이 양수여야 해.';return}
 stash.positions[coin]={entry,qty,stop,target,started:prior?.started??Date.now(),fee:prior?.fee??stash.fee,slip:prior?.slip??stash.slip};const ok=save();loadForm();$('positionNote').textContent=ok?'보유 기준을 저장했어. 실제 주문은 넣지 않았어.':'이 브라우저에서 저장할 수 없어. 이 탭에만 유지돼.';render()};
$('clear').onclick=()=>{if(!confirm('이 종목의 보유 입력값을 지울까요? 업비트 주문은 변경되지 않습니다.'))return;delete stash.positions[coin];save();loadForm();render()};
$('cost').elements.fee.value=stash.fee/100;$('cost').elements.slip.value=stash.slip/100;
$('cost').onsubmit=ev=>{ev.preventDefault();const f=ev.target;const a=f.elements.fee.valueAsNumber,b=f.elements.slip.valueAsNumber;if(!([a,b].every(x=>Number.isFinite(x)&&x>=0&&x<=5)))return;stash.fee=a*100;stash.slip=b*100;save();showReplay();render()};
function connect(now){if(ws||inFlight||now<nextReconnect||now<nextAllowed||document.hidden||!navigator.onLine)return;
 nextAllowed=now+11000;
 try{
  const s=new WebSocket('wss://api.upbit.com/websocket/v1');s.binaryType='arraybuffer';ws=s;lastSocket=now;
  const close=()=>{if(ws!==s)return;ws=null;online=false;nextReconnect=Date.now()+backoff;backoff=Math.min(backoff*2,120000)};
  s.onopen=()=>{if(ws!==s)return;lastSocket=Date.now();nextAllowed=Math.max(nextAllowed,lastSocket+11000);s.send(JSON.stringify([{ticket:'my-ai-coin-'+Date.now()},{type:'ticker',codes},{type:'orderbook',codes},{type:'candle.1m',codes},{format:'DEFAULT'}]));};
  s.onclose=close;s.onerror=()=>{s.close();close()};
  s.onmessage=event=>{if(ws!==s)return;try{
   const x=JSON.parse(typeof event.data==='string'?event.data:new TextDecoder().decode(event.data));const sym=(x.code??'').slice(4);const d=db[sym];if(!d)return;
   online=true;lastSocket=Date.now();backoff=11000;
   if(x.type==='ticker'&&x.trade_timestamp>=(d.trade?.t??0))d.trade={p:x.trade_price,t:x.trade_timestamp};
   if(x.type==='orderbook'&&x.timestamp>=(d.quote?.t??0)){const a=x.orderbook_units?.[0];if(a)d.quote={bid:a.bid_price,ask:a.ask_price,t:x.timestamp};}
   if(x.type==='candle.1m'){const old=d.bars.at(-1)?.t;d.bars=merge(d.bars,[candle(x)]);if(sym===coin&&old!==d.bars.at(-1)?.t)showReplay();}
  }catch{/* Ignore malformed feed frames. */}};
 }catch{nextReconnect=Date.now()+backoff;backoff=Math.min(backoff*2,120000)}
}
async function bootstrap(now){
 if(inFlight||now<nextAllowed||document.hidden||!navigator.onLine)return;
 const stale=s=>{const d=db[s];const a=d.bars.at(-1);return now-d.pulled>(d.error?180000:60000)&&(d.bars.length<50||!a||now-a.t>150000||now-d.pulled>600000);};
 const sym=[coin,...symbols.filter(s=>s!==coin)].find(stale);
 let kind='candles';
 if(!online&&(now-fallbackTickerAt>52000||!fallbackTickerAt)){kind='ticker';fallbackTickerAt=now;}
 else if((!online||(!db[coin].quote||now-db[coin].quote.t>limits.quoteAge))&&(now-fallbackBookAt>30000||!fallbackBookAt)&&(!sym||db[coin].bars.length>=45)){kind='orderbook';fallbackBookAt=now;}
 else if(!sym)return;
 const d=sym?db[sym]:null;
 if(kind==='candles')d.pulled=now;
 inFlight=true;nextAllowed=now+11000;
 const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),10000);
 try{
  const path=kind==='candles'?'candles/minutes/1?market=KRW-'+sym+'&count=200':kind+'?markets='+encodeURIComponent(codes.join(','));
  const r=await fetch('https://api.upbit.com/v1/'+path,{signal:ctrl.signal,cache:'no-store'});
  if(r.status===429||r.status===418)nextAllowed=Math.max(nextAllowed,Date.now()+(r.status===418?180000:35000),Date.now()+(Number(r.headers.get('Retry-After'))||0)*1000);
  if(!r.ok)throw Error('HTTP '+r.status);
  const x=await r.json();
  if(kind==='candles'){d.bars=merge(d.bars,x.map(candle));d.error=false;if(coin===sym)showReplay();}
  else for(const row of x){
   const v=db[(row.market??'').slice(4)];if(!v)continue;
   if(kind==='ticker'&&row.trade_timestamp>=(v.trade?.t??0))v.trade={p:row.trade_price,t:row.trade_timestamp};
   if(kind==='orderbook'&&row.timestamp>=(v.quote?.t??0)){const a=row.orderbook_units?.[0];if(a)v.quote={bid:a.bid_price,ask:a.ask_price,t:row.timestamp};}
  }
 }catch{if(kind==='candles'&&d)d.error=true}finally{clearTimeout(timer);inFlight=false}
}
function tick(){const now=Date.now();if(ws&&(now-lastSocket>35000||!navigator.onLine)){online=false;ws.close();}if(!ws&&(!nextReconnect||now>=nextReconnect&&now-lastSocket>55000))connect(now);void bootstrap(now);render()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
marketButtons();loadForm();tick();setInterval(()=>{if(!document.hidden)tick()},1000);
