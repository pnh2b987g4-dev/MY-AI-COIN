import {RATE_URL,readKrwRate,krwFromUSDT,inBand,BAND_NAMES} from './price-bands.mjs?v=1';
import {feeds,screen} from './binance-grade.mjs?v=krw1';
import {closedCandles,freshness,recentChange,chartSegments} from './binance-feed.mjs?v=1';
import {labels,listURL,readMarkets,filterMarkets,candleURL,original} from './binance-markets.mjs?v=3';
const $=id=>document.getElementById(id);
const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:10});
const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const fmt=(n,unit)=>number.format(n)+' '+unit;
const cache=new Map();
let pro=null,wanted=null;
let period=1, request=null, timer=null;
let market='usds', selected={symbol:'BTCUSDT',base:'BTC',quote:'USDT',contract:'PERPETUAL'}, page=0;
const ranked=new Map();let rankRequest=null;
let rankExpanded=false,band='all',cachedRate=null;
const bands=[...document.querySelectorAll('[data-band]')];
const bandKey=(m=market,b=band)=>m+':'+b;
const won=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
async function getRate(){
 if(cachedRate&&Date.now()-cachedRate.receivedAt<60000)return cachedRate;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5500);
 try{
  const r=await fetch(RATE_URL,{signal:controller.signal,credentials:'omit',cache:'no-store'});
  if(!r.ok)return null;
  const value=readKrwRate(await r.json());
  if(value)cachedRate=value;return value;
 }catch{return null}finally{clearTimeout(timeout)}
}
const catalogTimes=new Map();
const catalogs=new Map(), inflight=new Map(), remembered=new Map([['usds',selected]]), pageSize=30;
const marketButtons=[...document.querySelectorAll('[data-market]')];
const key=()=>market+':'+selected?.symbol+':'+period;
function contractLabel(row){return row.contract==='PERPETUAL'?'무기한':row.contract?'만기형':''}
function showMarkets(){
 for(const b of marketButtons)b.setAttribute('aria-pressed',String(b.dataset.market===market));
 const all=catalogs.get(market), onlyUSDT=$('market-usdt').checked, onlyFav=$('market-fav').checked, order=$('market-sort').value;
 const v=[...filterMarkets((all??[]).filter(r=>(!onlyUSDT||r.quote==='USDT')&&(!onlyFav||pro?.fav.has(market+':'+r.symbol))),$('market-search').value)];
 if(order!=='symbol'){
  const value=r=>{const t=pro?.feed.tick(market,r.symbol);return (order==='change'?t?.change:t?.turnover)??-Infinity;};
  v.sort((a,b)=>{const x=value(a),y=value(b);return x===y?a.symbol.localeCompare(b.symbol):y>x?1:-1});
 }
 const pages=Math.max(1,Math.ceil(v.length/pageSize));
 page=Math.max(0,Math.min(page,pages-1));
 $('market-status').textContent=all?'거래 중 '+all.length.toLocaleString('ko-KR')+'쌍 · 검색 결과 '+v.length.toLocaleString('ko-KR')+'쌍':inflight.has(market)?'바이낸스 목록 확인 중':'목록을 불러오지 못했어요. 지금 갱신을 눌러 다시 시도해 주세요.';
 $('market-page').textContent=v.length?(page+1)+' / '+pages:v.length===0&&all?'결과 없음':'';
 $('prev').disabled=page===0;$('next').disabled=page+1>=pages;
 const options=v.slice(page*pageSize,(page+1)*pageSize).map((row,i)=>{
  const b=document.createElement('button');b.type='button';
  const order=document.createElement('span');order.className='list-order';order.textContent=String(page*pageSize+i+1);
  const name=document.createElement('span');name.className='list-symbol';name.textContent=row.base+'/'+row.quote+(row.symbol.includes('_')?' · '+(contractLabel(row)==='무기한'?'무기한':row.symbol.split('_').at(-1)):'');
  b.append(order,name);
  const t=pro?.feed.tick(market,row.symbol);
  if(t){const sub=document.createElement('small');sub.className='market-tick';sub.textContent=fmt(t.price,row.quote)+' · '+(t.change>0?'+':'')+t.change.toFixed(2)+'%'+(Date.now()-t.at>90000?' · 지연':'');b.append(sub);}
  b.title=row.symbol+(row.contract?' · '+row.contract:'');b.setAttribute('aria-label',row.symbol+(row.contract?' · '+contractLabel(row):''));b.setAttribute('aria-pressed',String(selected?.symbol===row.symbol));
  b.addEventListener('click',()=>openRow(row));return b;
 });
 $('market-list').replaceChildren(...options);
}
async function lookup(m){
 if(inflight.has(m)||Date.now()-(catalogTimes.get(m)??0)<5*60000)return;
 const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),12000);
 inflight.set(m,controller);if(m===market)showMarkets();
 let changed=false;
 try{
  const r=await fetch(listURL(m),{credentials:'omit',signal:controller.signal,cache:'no-store'});
  if(!r.ok)throw Error('Unavailable');
  const items=readMarkets(await r.json(),m);catalogs.set(m,items);catalogTimes.set(m,Date.now());
  if(m===market&&wanted){const match=items.find(r=>r.symbol===wanted);wanted=null;if(match)openRow(match);}
  if(m===market&&(!selected||!items.some(x=>x.symbol===selected.symbol))){
   selected=items.find(x=>x.symbol===(m==='coin'?'BTCUSD_PERP':'BTCUSDT'))??items[0]??null;
   if(selected)remembered.set(m,selected);changed=true;
  }
 }catch{}finally{clearTimeout(timeout);inflight.delete(m);if(m===market){showMarkets();if(changed)chartLoading();if(catalogs.has(m)&&!ranked.has(bandKey(m)))void refreshRank();}}
}
function openRow(row){selected=row;remembered.set(market,row);showMarkets();chartLoading();if(pro)pro.openDetail();else document.querySelector('[data-pro-panel=detail]').hidden=false;}
function chartLoading(){
 pro?.selectionChanged();
 render(selected?(cache.has(key())?'갱신 중 · 마지막으로 받은 값':'바이낸스 공개 시세 확인 중'):'목록에서 종목을 선택하세요.');
 if(selected)void refresh();
}
for(const b of marketButtons)b.addEventListener('click',()=>{
 const m=b.dataset.market;if(m===market)return;
 request?.controller.abort();request=null;$('refresh').disabled=false;
 rankRequest?.controller.abort();rankRequest=null;
 market=m;selected=remembered.get(m)??null;page=0;rankExpanded=false;renderRank();if(catalogs.has(m)&&!ranked.has(bandKey(m)))void refreshRank();
 showMarkets();chartLoading();void lookup(m);
});
$('market-search').addEventListener('input',()=>{page=0;showMarkets()});
for(const id of ['market-usdt','market-fav','market-sort'])$(id).addEventListener('change',()=>{page=0;showMarkets()});
$('prev').addEventListener('click',()=>{page--;showMarkets();$('market-title').scrollIntoView({block:'nearest'});});
$('next').addEventListener('click',()=>{page++;showMarkets();$('market-title').scrollIntoView({block:'nearest'});});
const buttons=[...document.querySelectorAll('[data-period]')];
const svg=(tag,attrs={})=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);return node};
function draw(rows){
 const p=$('plot');p.replaceChildren();if(!rows.length)return;
 const w=680,h=170,pad=12,lo=Math.min(...rows.map(r=>r.l)),hi=Math.max(...rows.map(r=>r.h));
 const t0=rows[0].t,t1=rows.at(-1).t,span=t1-t0||1;
 const x=r=>pad+(r.t-t0)/span*(w-pad*2),y=r=>h-pad-(r.c-lo)/(hi-lo||1)*(h-pad*2);
 const plot=svg('svg',{viewBox:'0 0 '+w+' '+h,role:'img','aria-label':'바이낸스 '+selected.symbol+' '+period+'분봉 종가 흐름'});
 for(const level of [0.25,0.5,0.75])plot.append(svg('line',{x1:0,x2:w,y1:h*level,y2:h*level,stroke:'#31415a'}));
 for(const part of chartSegments(rows,period)){
  if(part.length===1){const b=part[0];plot.append(svg('circle',{cx:x(b),cy:y(b),r:3,fill:'#8fedc5'}));continue}
  plot.append(svg('polyline',{points:part.map(b=>x(b)+','+y(b)).join(' '),fill:'none',stroke:'#8fedc5','stroke-width':3,'stroke-linejoin':'round'}));
 }
 p.append(plot);
}
function render(status=''){
 const rows=selected?(cache.get(key())??[]):[],last=rows.at(-1),ch=recentChange(rows,period);
 $('chart-title').textContent=selected?selected.symbol+' · '+labels[market]+' 가격 흐름':labels[market]+' · 가격 흐름';
 $('exchange-link').hidden=!selected;
 if(selected)$('exchange-link').href=original(market,selected);
 $('volume-label').textContent=market==='coin'?'해당 봉 거래량':'해당 봉 거래대금';
 const state=freshness(rows,period,Date.now());
 $('feed-status').textContent=status||(state==='stale'?'지연된 데이터 · 현재 시세 아님':state==='fresh'?'공개 시세 수신 · '+period+'분봉':'아직 확인된 데이터 없음');
 $('close').textContent=last?fmt(last.c,selected.quote):'—';
 $('change').textContent=ch===null?'—':(ch>0?'+':'')+ch.toFixed(2)+'%';
 $('volume').textContent=last?fmt(last.amount,market==='coin'?selected.base:selected.quote):'—';
 $('chartNote').textContent=last?'마지막 마감 '+date.format(last.closeTime)+' KST · 마감된 '+period+'분봉 '+rows.length+'개 · 누락 구간은 선을 잇지 않아요.':'마감된 봉만 표시합니다.';
 draw(rows);
}
async function refresh(){
 if(!selected)return;const p=period,k=key(),m=market,s=selected.symbol;if(request?.k===k)return;
 request?.controller.abort();
 const state={k,controller:new AbortController()};request=state;
 const timeout=setTimeout(()=>state.controller.abort(),9000);
 $('refresh').disabled=true;
 try{
  const res=await fetch(candleURL(m,s,p),{signal:state.controller.signal,cache:'no-store',credentials:'omit'});
  if(!res.ok)throw new Error('Unavailable');
  const rows=closedCandles(await res.json(),p,Date.now());if(!rows.length)throw new Error('No closed candles');
  if(request!==state)return;
  cache.set(k,rows);render();
 }catch{
  if(request===state)render(cache.has(k)?'갱신 실패 · 마지막으로 받은 값':'바이낸스 공개 시세에 연결하지 못했어요.');
 }finally{
  clearTimeout(timeout);if(request===state){request=null;$('refresh').disabled=false;}
 }
}
const rankLimit=4;
function renderRank(){
 const view=ranked.get(bandKey()), supported=Object.hasOwn(feeds,market), pending=rankRequest?.key===bandKey();
 for(const button of bands){button.setAttribute('aria-pressed',String(button.dataset.band===band));button.disabled=!supported;}
 $('rank-fx').textContent=view?.rate?'참고 환산 · 1 USDT ≈ '+won.format(view.rate.krw)+'원 · Coinbase 조회 '+date.format(view.rate.receivedAt)+' KST':'원화는 참고 환산가예요. 실제 원화 거래 가격과 다를 수 있어요.';
 const expired=view&&Date.now()-view.checkedAt>120000;
 $('rank-refresh').disabled=!supported||pending||!catalogs.has(market);
 const status=$('rank-status'), main=$('rank-summary'), list=$('rank-list'), more=$('rank-more');
 list.replaceChildren();more.hidden=true;main.dataset.state='neutral';status.textContent='';
 const note=(headline,detail='',state='neutral')=>{if(main.textContent!==headline)main.textContent=headline;main.dataset.state=state;status.textContent=detail;};
 if(!supported){note('이 시장은 등급을 매기지 않아요','COIN-M은 종목 목록과 차트에서 확인할 수 있어요.');return}
 if(pending){note('등급 계산 중','최근 마감 1분봉과 매수·매도 호가를 확인하고 있어요.');return}
 if(!view){note(catalogs.has(market)?'등급 계산 대기':'바이낸스 목록 확인 중',catalogs.has(market)?'다시 계산을 눌러 최신 등급을 볼 수 있어요.':'');return}
 if(view.fxError){note('원화 환산 정보 없음','가격대로 분류할 수 없어요. 전체 등급은 그대로 볼 수 있어요.');return}
 if(view.error){note('시세 연결 실패','지금은 등급을 매길 수 없어요. 잠시 뒤 다시 계산해 주세요.');return}
 if(!view.candidates&&band!=='all'){note('이 가격대 후보 없음',BAND_NAMES[band]+' · 거래대금과 시세 조건을 확인한 결과예요.');return}
 const watched=view.results.filter(r=>r.watch).length;
 note(expired?'지난 등급이에요':!view.results.length?'등급 보류':watched?'관찰 후보 '+watched+'개':'지금은 관망',
  BAND_NAMES[band]+' · '+date.format(view.checkedAt)+' KST · '+view.results.length+'/'+view.candidates+'개 평가'+(view.results.length<view.candidates?' · 데이터 부족 제외':''),
  !expired&&watched?'watch':'neutral');
 if(!view.results.length)return;
 const slice=rankExpanded?view.results:view.results.slice(0,rankLimit);
 more.hidden=view.results.length<=rankLimit;more.setAttribute('aria-expanded',String(rankExpanded));
 more.textContent=rankExpanded?'상위 '+rankLimit+'개만 보기':'전체 '+view.results.length+'개 보기';
 slice.forEach((r,i)=>{
  const item=document.createElement('button');item.type='button';item.className='rank-row';item.setAttribute('aria-label',(i+1)+'위 '+r.symbol+' '+r.grade+'등급 상세 보기');
  const desc=document.createElement('span');desc.className='rank-main';
  const title=document.createElement('strong'),badge=document.createElement('span'),state=document.createElement('span'),line=document.createElement('span'),top=document.createElement('span');
  top.className='rank-topline';title.textContent=(i+1)+'. '+r.symbol;
  badge.className='rank-badge';badge.dataset.grade=r.grade;badge.textContent=r.grade+'등급 · '+r.score+'점';
  state.className='rank-state';state.textContent=expired?'지난 값':r.watch?'상승 관찰':'대기';state.dataset.watch=String(!expired&&r.watch);
  top.append(title,badge,state);
  line.className='rank-subline';const kw=krwFromUSDT(r.snapshotPrice,view.rate);line.textContent=(kw===null?'':'약 '+won.format(kw)+'원 · ')+'5분 '+(r.move>0?'+':'')+r.move.toFixed(2)+'% · 거래대금 '+r.relative.toFixed(2)+'배 · 호가차 '+r.spread.toFixed(3)+'%';
  desc.append(top,line);const arrow=document.createElement('span');arrow.className='list-chevron';arrow.setAttribute('aria-hidden','true');arrow.textContent='›';
  item.addEventListener('click',()=>{const row=catalogs.get(market)?.find(x=>x.symbol===r.symbol);if(row)openRow(row);});
  item.append(desc,arrow);list.append(item);
 });
}
$('rank-more').addEventListener('click',()=>{rankExpanded=!rankExpanded;renderRank()});
for(const button of bands) button.addEventListener('click',()=>{
 const b=button.dataset.band;if(b===band||!Object.hasOwn(BAND_NAMES,b))return;
 rankRequest?.controller.abort();rankRequest=null;band=b;rankExpanded=false;
 const existing=ranked.get(bandKey());renderRank();
 if(!existing||existing.error||existing.fxError||Date.now()-existing.checkedAt>=120000)void refreshRank();
});
async function refreshRank(){
 const m=market,b=band,key=bandKey(m,b),catalog=catalogs.get(m);
 if(!Object.hasOwn(feeds,m)||!catalog||rankRequest?.key===key)return;
 const state={key,controller:new AbortController()};rankRequest=state;renderRank();
 const timeout=setTimeout(()=>state.controller.abort(),26000);
 try{
  const lookupRate=getRate();
  const rate=b==='all'?null:await lookupRate;
  if(rankRequest!==state)return;
  if(b!=='all'&&!rate){ranked.set(key,{fxError:true});return}
  const data=await screen({market:m,catalog,parseCandles:closedCandles,
    include:t=>b==='all'||inBand(b,krwFromUSDT(t.lastPrice,rate)),
    getJSON:async url=>{const res=await fetch(url,{credentials:'omit',cache:'no-store',signal:state.controller.signal});if(!res.ok)throw Error('Public data unavailable');return res.json();}
  });
  const finalRate=b==='all'?await lookupRate:rate;
  if(rankRequest===state)ranked.set(key,{...data,rate:finalRate});
 }catch{if(rankRequest===state)ranked.set(key,{error:true});}
 finally{clearTimeout(timeout);if(rankRequest===state){rankRequest=null;renderRank();}}
}
function schedule(){clearTimeout(timer);if(document.hidden)return;timer=setTimeout(()=>{void refresh();void lookup(market);renderRank();schedule()},60000-Date.now()%60000+1700)}
for(const b of buttons)b.addEventListener('click',()=>{
 const p=Number(b.dataset.period);if(p===period)return;
 period=p;for(const other of buttons)other.setAttribute('aria-pressed',String(other===b));
 chartLoading();
});
$('refresh').addEventListener('click',()=>{void lookup(market);void refresh()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();schedule()});
showMarkets();chartLoading();void lookup(market);schedule();
import('./pro-view.mjs?v=list1').then(({mountPro})=>{
 pro=mountPro({
  getMarket:()=>market,getSelection:()=>selected,getCatalog:m=>catalogs.get(m),
  onListRefresh:()=>{if(!document.activeElement?.closest?.('#market-list'))showMarkets();},
  selectMarket:m=>marketButtons.find(b=>b.dataset.market===m)?.click(),
  focusChart:s=>{const row=catalogs.get(market)?.find(r=>r.symbol===s);
   if(!row){if(!catalogs.has(market)){wanted=s;void lookup(market);}return;}openRow(row);}
 });$('pro-boot').hidden=true;
}).catch(err=>{console.error(err);$('pro-boot').textContent='확장 기능을 불러오지 못했어요. 기본 차트와 등급표는 계속 사용할 수 있어요.';});
