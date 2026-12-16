import {endpoint,closedCandles,freshness,recentChange,chartSegments} from './binance-feed.mjs?v=1';
const $=id=>document.getElementById(id);
const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2});
const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const price=n=>number.format(n)+' USDT';
const cache=new Map();
let period=1, request=null, timer=null;
const buttons=[...document.querySelectorAll('[data-period]')];
const svg=(tag,attrs={})=>{const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);return node};
function draw(rows){
 const p=$('plot');p.replaceChildren();if(!rows.length)return;
 const w=680,h=170,pad=12,lo=Math.min(...rows.map(r=>r.l)),hi=Math.max(...rows.map(r=>r.h));
 const t0=rows[0].t,t1=rows.at(-1).t,span=t1-t0||1;
 const x=r=>pad+(r.t-t0)/span*(w-pad*2),y=r=>h-pad-(r.c-lo)/(hi-lo||1)*(h-pad*2);
 const plot=svg('svg',{viewBox:'0 0 '+w+' '+h,role:'img','aria-label':'바이낸스 BTCUSDT '+period+'분봉 종가 흐름'});
 for(const level of [0.25,0.5,0.75])plot.append(svg('line',{x1:0,x2:w,y1:h*level,y2:h*level,stroke:'#31415a'}));
 for(const part of chartSegments(rows,period)){
  if(part.length===1){const b=part[0];plot.append(svg('circle',{cx:x(b),cy:y(b),r:3,fill:'#8fedc5'}));continue}
  plot.append(svg('polyline',{points:part.map(b=>x(b)+','+y(b)).join(' '),fill:'none',stroke:'#8fedc5','stroke-width':3,'stroke-linejoin':'round'}));
 }
 p.append(plot);
}
function render(status=''){
 const rows=cache.get(period)??[],last=rows.at(-1),ch=recentChange(rows,period);
 const state=freshness(rows,period,Date.now());
 $('feed-status').textContent=status||(state==='stale'?'지연된 데이터 · 현재 시세 아님':state==='fresh'?'공개 시세 수신 · '+period+'분봉':'아직 확인된 데이터 없음');
 $('close').textContent=last?price(last.c):'—';
 $('change').textContent=ch===null?'—':(ch>0?'+':'')+ch.toFixed(2)+'%';
 $('volume').textContent=last?price(last.amount):'—';
 $('chartNote').textContent=last?'마지막 마감 '+date.format(last.closeTime)+' KST · 마감된 '+period+'분봉 '+rows.length+'개 · 누락 구간은 선을 잇지 않아요.':'마감된 봉만 표시합니다.';
 draw(rows);
}
async function refresh(){
 const p=period;if(request?.p===p)return;
 request?.controller.abort();
 const state={p,controller:new AbortController()};request=state;
 const timeout=setTimeout(()=>state.controller.abort(),9000);
 $('refresh').disabled=true;
 try{
  const res=await fetch(endpoint(p),{signal:state.controller.signal,cache:'no-store',credentials:'omit'});
  if(!res.ok)throw new Error('Unavailable');
  const rows=closedCandles(await res.json(),p,Date.now());if(!rows.length)throw new Error('No closed candles');
  if(request!==state)return;
  cache.set(p,rows);render();
 }catch{
  if(request===state)render(cache.has(p)?'갱신 실패 · 마지막으로 받은 값':'바이낸스 공개 시세에 연결하지 못했어요.');
 }finally{
  clearTimeout(timeout);if(request===state){request=null;$('refresh').disabled=false;}
 }
}
function schedule(){clearTimeout(timer);if(document.hidden)return;timer=setTimeout(()=>{void refresh();schedule()},60000-Date.now()%60000+1700)}
for(const b of buttons)b.addEventListener('click',()=>{
 const p=Number(b.dataset.period);if(p===period)return;
 period=p;for(const other of buttons)other.setAttribute('aria-pressed',String(other===b));
 render(cache.has(p)?'갱신 중 · 마지막으로 받은 값':'바이낸스 공개 시세 확인 중');void refresh();
});
$('refresh').addEventListener('click',()=>void refresh());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();schedule()});
void refresh();schedule();
