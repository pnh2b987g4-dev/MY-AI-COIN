import {createMarketFeed,intervals} from './market-live.mjs?v=pro1';
import {analyzeTechnical,MODES,TIMEFRAMES} from './technical.mjs?v=pro1';
import {mountCalculator} from './paper.mjs?v=analysis1';
import {mountReplay} from './replay-lab.mjs?v=pro1';
import {mountMarketPanels} from './market-panels.mjs?v=pro1';
import {mountRecords} from './records.mjs?v=pro1';

const by=id=>document.getElementById(id), el=(tag,text,cl)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cl)x.className=cl;return x};
const number=new Intl.NumberFormat('ko-KR',{maximumSignificantDigits:9});
const kst=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const num=n=>Number.isFinite(n)?number.format(n):'—', pc=n=>Number.isFinite(n)?num(n)+'%':'—';
const statusLabels={'data-hold':'데이터 보류',watch:'관망',overbought:'과열 주의','conditional-ready':'진입 조건 충족 · 모의 후보','pullback-wait':'눌림목 대기','breakout-wait':'돌파 확인 대기'};
const trend=n=>n===1?'상승':n===-1?'하락':n===0?'중립':'미확인';
const load=(k,alt)=>{try{return JSON.parse(localStorage.getItem(k))??alt}catch{return alt}};
const save=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const card=(label,value)=>{const w=el('div',undefined,'datum');w.append(el('small',label),el('b',value));return w};
const timed=(at)=>Number.isFinite(at)?kst.format(at)+' KST':'미확인';
const info=[
 ['RSI','가격 상승·하락 속도. 높으면 과열 가능성도 커요.'],['MACD','빠른 평균과 느린 평균의 간격으로 추세 힘을 봐요.'],
 ['EMA','최근 가격에 더 큰 비중을 둔 평균 가격이에요.'],['볼린저밴드','평균가 주변에서 변동 범위를 보여줘요.'],
 ['VWAP','최근 30봉의 거래량 가중 평균이에요.'],['ATR','봉마다 평균적으로 얼마나 움직였는지 보여줘요.'],
 ['ADX','상승·하락 방향이 아니라 추세 강도를 나타내요.'],['OBV','최근 30봉에서 가격 방향별로 거래량을 누적한 값이에요.'],
 ['지지·저항','최근 확정봉의 저점과 고점을 기준으로 한 가격대예요. 돌파 여부는 다음 봉까지 확인해요.']
];
export function mountPro({getSelection,getMarket,getCatalog,onListRefresh,selectMarket,focusChart}){
 const tabs=[...document.querySelectorAll('[data-pro-tab]')],panels=[...document.querySelectorAll('[data-pro-panel]')];
 const marked=load('my-ai-coin-favourites',[]);const fav=new Set(Array.isArray(marked)?marked.filter(x=>typeof x==='string').slice(0,500):[]);
 const preferences=load('my-ai-coin-pro-preferences',{});let theme=preferences?.theme==='light'?'light':'dark';document.documentElement.dataset.theme=theme;
 let activeTab='home', detailOrigin='home', detailScroll=0, detailHadHistory=false, generation=0, analysis=null, currentKey='', activeMode='scalp', lastAnalysisAt=0, analysisBusy=false, lastList=0, lastQuote=0,lastObservation=0;
 const sampled=new Map();let marketMood=null, marketPanels, news;
 const feed=createMarketFeed({onUpdate:handleFeed});
 const getRow=()=>{const selected=getSelection();return selected?{...selected,market:getMarket()}:null};
 const getContext=()=>feed.context(getRow())??getRow();
 const marks=el('button','관심 종목에 추가');by('live-favourite').replaceChildren(marks);
 marks.addEventListener('click',()=>{
  const row=getRow();if(!row)return;const key=row.market+':'+row.symbol;
  if(fav.has(key))fav.delete(key);else if(fav.size<500)fav.add(key);
  save('my-ai-coin-favourites',[...fav]);drawLive();drawFavorites();onListRefresh();
 });
 mountCalculator({root:by('pro-calc'),getContext});
 const records=mountRecords({recordRoot:by('pro-records'),settingsRoot:by('pro-alerts'),alertRoot:by('pro-live-alert'),getContext});
 mountReplay({root:by('pro-backtest'),getContext});
 marketPanels=mountMarketPanels({moodRoot:by('pro-mood'),futuresRoot:by('pro-futures'),flowRoot:by('pro-flow'),getContext,onMood:v=>{marketMood=v}});
 import('./news.mjs?v=pro1').then(m=>{news=m.mountNews({root:by('pro-news'),getContext});news.updateContext?.()}).catch(()=>{by('pro-news').textContent='뉴스 모듈을 불러오지 못했어요.'});
 const details=by('pro-indicator-help');for(const [term,description] of info)details.append(el('p',term+': '+description));
 by('theme-button').addEventListener('click',()=>{theme=theme==='light'?'dark':'light';document.documentElement.dataset.theme=theme;save('my-ai-coin-pro-preferences',{theme});by('theme-button').textContent=theme==='light'?'다크 모드':'라이트 모드';});
 by('theme-button').textContent=theme==='light'?'다크 모드':'라이트 모드';
 function chooseTab(name){
  if(!panels.some(p=>p.dataset.proPanel===name))return;
  activeTab=name;
  for(const p of panels)p.hidden=p.dataset.proPanel!==name;
  document.documentElement.dataset.coinView=name;
  for(const t of tabs)t.setAttribute('aria-current',t.dataset.proTab===name&&(!t.dataset.marketTab||t.dataset.marketTab===getMarket())?'page':'false');
  if(name==='analysis')void runAnalysis();
  if(name!=='detail'&&name!=='home')window.scrollTo(0,0);
  if(name==='scan')drawScanner();
  if(name==='favorites')drawFavorites();
  if(['mood','futures','flow'].includes(name))marketPanels.refresh();
  if(name==='news')news?.refresh?.();
 }
 for(const t of tabs)t.addEventListener('click',()=>{
  if(t.dataset.marketTab)selectMarket(t.dataset.marketTab);
  chooseTab(t.dataset.proTab);
  const disclosure=by('more-nav');if(disclosure?.contains(t))disclosure.open=false;
 });
 by('pro-mode').addEventListener('change',e=>{activeMode=e.target.value;generation++;analysisBusy=false;void runAnalysis()});
 by('pro-run').addEventListener('click',()=>void runAnalysis());
 by('scan-window').addEventListener('change',drawScanner);
 function drawLive(){
  const c=getContext(),t=c?.ticker,m=getMarket();
  by('live-status').textContent=feed.status(m)??'공개 시세 연결 준비';
  const age=t?Date.now()-t.at:Infinity;
  by('live-values').replaceChildren(card('현재 가격',c?.price?num(c.price)+' '+(c.quote??''):'—'),
   card('24시간 등락',t?pc(t.change):'—'),card(m==='coin'?'24시간 거래량 · 계약':'24시간 거래량',t?num(t.volume)+(m==='coin'?' 계약':' '+(c.base??'')):'—'),
   card(m==='coin'?'24시간 코인 거래량':'24시간 거래대금',t?num(m==='coin'?t.baseVolume:t.turnover)+' '+(m==='coin'?c.base:c.quote):'—'));
  by('live-time').textContent=c?.symbol?c.symbol+' · '+(c.source??'시세 없음')+' · '+timed(t?.at)+(age>90000&&t?' · 오래된 24시간 수치':''):'종목을 선택하세요.';
  marks.disabled=!c?.symbol;marks.textContent=c&&fav.has(c.market+':'+c.symbol)?'관심 종목에서 제거':'관심 종목에 추가';
 }
 function openDetail(){
  if(activeTab!=='detail'){
   detailOrigin=activeTab;detailScroll=window.scrollY;detailHadHistory=false;
   try{history.pushState({...history.state,coinDetail:true},'');detailHadHistory=true}catch{}
  }
  chooseTab('detail');window.scrollTo(0,0);by('chart-title').focus({preventScroll:true});
 }
 function closeDetail(){
  if(activeTab!=='detail')return;
  if(detailHadHistory&&history.state?.coinDetail){history.back();return}
  restoreDetailOrigin();
 }
 function restoreDetailOrigin(){
  const y=detailScroll;detailHadHistory=false;chooseTab(detailOrigin);requestAnimationFrame(()=>window.scrollTo(0,y));
 }
 window.addEventListener('popstate',e=>{
  if(e.state?.coinDetail&&activeTab!=='detail'){detailHadHistory=true;chooseTab('detail');window.scrollTo(0,0);}
  else if(activeTab==='detail'&&!e.state?.coinDetail)restoreDetailOrigin();
 });
 by('detail-back').addEventListener('click',closeDetail);
 function drawFavorites(){
  const root=by('favorites-list');root.replaceChildren();
  for(const key of fav){
   const [market,symbol]=key.split(':');if(!symbol||!['spot','usds','coin'].includes(market))continue;
   const b=el('button',symbol+' · '+(market==='spot'?'현물':market==='coin'?'COIN-M':'USDⓈ-M'));
   b.addEventListener('click',()=>{selectMarket(market);focusChart(symbol)});root.append(b);
  }
  if(!root.childElementCount)root.append(el('p','시세 화면에서 관심 종목을 추가하면 이곳에 나타나요.'));
 }
 function sample(){
  const now=Date.now(),m=getMarket(),epoch=Math.floor(now/60000)*60000;
  if(now-lastObservation<6000)return;lastObservation=now;
  const rows=getCatalog(m)??[];
  const map=sampled.get(m)??new Map();sampled.set(m,map);
  for(const r of rows){
   const t=feed.tick(m,r.symbol);if(!t||now-t.at>25000||now-t.at<0)continue;
   const a=map.get(r.symbol)??[];
   if(a.at(-1)?.minute===epoch)a[a.length-1]={minute:epoch,at:t.at,price:t.price};else a.push({minute:epoch,at:t.at,price:t.price});
   map.set(r.symbol,a.slice(-17));
  }
 }
 function drawScanner(){
  const wnd=Number(by('scan-window').value), now=Date.now(), current=sampled.get(getMarket())??new Map(), a=[];
  for(const [symbol,rows] of current){
   const last=rows.at(-1);if(!last||now-last.at>35000)continue;
   const prev=rows.find(v=>v.minute===last.minute-wnd*60000);
   if(!prev||Math.abs(last.at-prev.at-wnd*60000)>25000)continue;
   a.push({symbol,pct:(last.price/prev.price-1)*100});
  }
  by('scan-status').textContent=a.length+'개 비교 가능 · 실제 관측된 '+wnd+'분 전 가격만 사용. 탭을 막 열었다면 관측 시간이 필요해요. 급등은 매수 신호가 아니에요.';
  const list=by('scan-list');list.replaceChildren();
  for(const [title,sign] of [['상승',1],['하락',-1]]){
   const group=el('div');group.append(el('h3',title));
   for(const x of a.filter(v=>v.pct*sign>0).sort((x,y)=>sign*(y.pct-x.pct)).slice(0,8)){
    const b=el('button',x.symbol+' '+(x.pct>0?'+':'')+pc(x.pct));
    b.addEventListener('click',()=>{focusChart(x.symbol)});group.append(b);
   }
   if(group.childElementCount===1)group.append(el('p','해당 관측 없음','small'));list.append(group);
  }
 }
 function handleFeed(){
  drawLive();sample();if(activeTab==='scan')drawScanner();
  if(Date.now()-lastList>4800&&activeTab==='catalog'){lastList=Date.now();onListRefresh()}
 }
 function drawAnalysis(results,context){
  const root=by('analysis-result');root.replaceChildren();
  for(const r of results){
   const section=el('section',undefined,'pro-analysis-item');root.append(section);
   const side=r.direction==='short'?'숏':context.market==='spot'?'현물 상승':'롱';
   section.append(el('h3',side+' · '+(statusLabels[r.status]??'관망')));
   if(r.score===null){for(const w of r.warnings) section.append(el('p',w,'small'));continue}
   const metrics=el('div',undefined,'pro-metrics'); metrics.append(card('종합점수 · 추천 등급',num(r.score)+'점 · '+r.grade),card('위험 점수 · 높을수록 위험',num(r.risk?.score)+'점'+(r.risk?.partial?' (일부)':'')),card('최근 범위 가격 위치',r.position?.label??'—'));
   section.append(metrics);
   if(r.plan){
    const p=r.plan, plan=el('div',undefined,'pro-metrics');
    plan.append(card('조건부 진입범위',p.entryRange.map(num).join(' ~ ')),card('1·2·3차 목표',p.targets.map(num).join(' / ')),card('손절 기준',num(p.stop)),card('비용 반영 1차 손익비',num(p.rr)+' : 1'),card('비용 반영 목표별 수익률',p.netReturns.map(x=>pc(x*100)).join(' / ')),card('분석 모드의 보유 범위',p.hold));
    section.append(plan,el('p',p.conditions+'. '+p.invalidation+'. 표시 가격은 지정가·호가 단위에 맞춘 주문값이 아닙니다.','small'));
    if(context.quoteAt&&Number.isFinite(context.price))records.observeAnalysis({symbol:context.symbol,market:context.market,mode:activeMode,direction:r.direction,at:r.at,price:r.direction==='short'?context.bid:context.ask,score:r.score,grade:r.grade,status:r.status==='conditional-ready'?'candidate':r.status,stop:p.stop,targets:p.targets,warnings:r.warnings,reasons:r.components.map(x=>x.reason),favorite:fav.has(context.market+':'+context.symbol),trend:r.indicators?.trend===1?'up':r.indicators?.trend===-1?'down':undefined,risk:r.risk?.score,volumeRatio:r.indicators?.relativeVolume});

   }
   for(const w of r.warnings)section.append(el('p',w,'small pro-warning'));
   const det=el('details');det.append(el('summary','점수 근거와 시간봉, 지표 펼쳐 보기'));
   for(const c of r.components)det.append(el('p',c.label+' '+(c.points===null?'미확인':num(c.points))+' / '+c.max+' · '+c.reason,'small'));
   det.append(el('p',Object.entries(r.frames).map(([k,x])=>k+' '+(x.stale?'데이터 부족':trend(x.trend))).join(' · '),'small'));
   const i=r.indicators;if(i)det.append(el('p','RSI '+num(i.rsi)+' · MACD '+num(i.macd)+' / '+num(i.macdSignal)+' · EMA 9/20/50/200 '+[9,20,50,200].map(k=>num(i.ema[k])).join(' / ')+' · 볼린저 '+num(i.bollinger.lower)+' ~ '+num(i.bollinger.upper)+' · VWAP '+num(i.vwap)+' · ATR '+num(i.atr)+' · ADX '+num(i.adx)+' · OBV '+num(i.obv)+' · 거래량 평균 '+num(i.volumeAverage)+' · 지지 '+num(i.support)+' · 저항 '+num(i.resistance)+' · 추세선 기울기 '+num(i.trendLineSlope),'small'));
   section.append(det);
  }
 }
 const analysisKey=()=>{const row=getRow();return row?row.market+':'+row.symbol+':'+activeMode:''};
 async function runAnalysis(){
  const row=getRow(),key=analysisKey();
  if(!row){by('analysis-status').textContent='거래쌍을 먼저 선택하세요.';return}
  if(analysisBusy)return;
  const gen=++generation;analysisBusy=true;by('pro-run').disabled=true;
  by('analysis-status').textContent=row.symbol+' · 확정봉과 최신 호가 받는 중';
  by('analysis-result').replaceChildren();
  const start=Date.now(), frames={};
  try{
   await Promise.all(intervals.map(async interval=>{
    try{const last=Math.floor(start/TIMEFRAMES[interval])*TIMEFRAMES[interval];const prior=analysis?.key===key&&analysis.frames?.[interval];frames[interval]=prior&&prior.last===last?prior:{last,raw:await feed.history(row,interval,225,interval==='1m'?10000:20000)}}
    catch{frames[interval]=null}
   }));
   if(gen!==generation||key!==analysisKey())return;
   await feed.quote(row);
   if(gen!==generation||key!==analysisKey())return;
   const context=getContext(),mood=marketMood&&Date.now()-marketMood.at<300000&&Number.isFinite(marketMood.score)?marketMood.score/10:undefined;
   const settings={timeframes:Object.fromEntries(Object.entries(frames).map(([k,v])=>[k,v?.raw??[]])),mode:activeMode,
    bid:context.bid,ask:context.ask,quoteAt:context.quoteAt,quoteVolume24h:context.quote==='USDT'?context.ticker?.turnover:undefined,marketMood:mood};
   const results=(row.market==='spot'?['long']:['long','short']).map(direction=>analyzeTechnical({...settings,direction}));
   analysis={key,frames,results};lastAnalysisAt=Date.now();
   by('analysis-status').textContent=row.symbol+' · '+MODES[activeMode].label+' · 계산 '+timed(lastAnalysisAt)+' · 수수료·슬리피지 각 편도 0.05% 가정';
   drawAnalysis(results,context);
  }catch{if(gen===generation)by('analysis-status').textContent='데이터를 불러오지 못해 등급을 보류했어요. 다시 분석을 눌러주세요.';}
  finally{if(gen===generation){analysisBusy=false;by('pro-run').disabled=false}}
 }
 async function monitor(){
  if(document.hidden)return;feed.maintain();const row=getRow();if(!row)return;
  if(Date.now()-lastQuote>9500){
   lastQuote=Date.now();await feed.quote(row);drawLive();
   const c=feed.context(row);
   if(c?.quoteAt)records.tick({...c,price:(c.bid+c.ask)/2});
  }
  if(activeTab==='analysis'&&!analysisBusy&&(Math.floor(Date.now()/TIMEFRAMES[MODES[activeMode].entry])!==Math.floor(lastAnalysisAt/TIMEFRAMES[MODES[activeMode].entry])))void runAnalysis();
 }
 function selectionChanged(){
  const row=getRow(),key=row?row.market+':'+row.symbol:'';
  feed.setMarket(getMarket());drawLive();
  if(key!==currentKey){
   currentKey=key;generation++;analysisBusy=false;by('pro-run').disabled=false;analysis=null;lastAnalysisAt=0;
   by('analysis-result').replaceChildren();by('analysis-status').textContent=row?row.symbol+' · 다시 분석으로 시작':'거래쌍을 먼저 선택하세요.';
   marketPanels?.updateContext?.();news?.updateContext?.();if(activeTab==='analysis')void runAnalysis();if(row){lastQuote=0;void monitor()}
  }
 }
 const clock=setInterval(()=>void monitor(),9500);
 document.addEventListener('visibilitychange',()=>{feed.setVisible(!document.hidden);if(!document.hidden){lastQuote=0;void monitor()}});
 window.addEventListener('pagehide',()=>{feed.stop();clearInterval(clock)},{once:true});
 chooseTab('home');selectionChanged();
 return {selectionChanged,feed,fav,chooseTab,openDetail,drawLive};
}
