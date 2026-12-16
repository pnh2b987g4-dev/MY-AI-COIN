const config={
 spot:{root:'https://data-api.binance.vision/api/v3', ws:'wss://data-stream.binance.vision/ws/!miniTicker@arr'},
 usds:{root:'https://fapi.binance.com/fapi/v1',ws:'wss://fstream.binance.com/market/ws/!miniTicker@arr'},
 coin:{root:'https://dapi.binance.com/dapi/v1',ws:'wss://dstream.binance.com/ws/!miniTicker@arr'}
};
export const intervals=['1m','3m','5m','15m','30m','1h','4h','1d'];
const allowed=(m)=>Object.hasOwn(config,m);
export function publicURL(market,path,params={}){
 if(!allowed(market)||!['ticker/24hr','ticker/bookTicker','klines'].includes(path))throw Error('지원하지 않는 요청');
 return config[market].root+'/'+path+(Object.keys(params).length?'?'+new URLSearchParams(params):'');
}
const positive=x=>Number.isFinite(+x)&&+x>0;
export function decodeTick(x,market,now=Date.now()){
 const symbol=x?.s??x?.symbol, price=+(x?.c??x?.lastPrice),start=+(x?.o??x?.openPrice);
 const at=+(x?.E??x?.closeTime), v=+(x?.v??x?.volume), q=+(x?.q??x?.quoteVolume), baseV=+(x?.baseVolume);
 if(typeof symbol!=='string'||!positive(price)||!positive(start)||!positive(at)||at>now+10000)return null;
 return {symbol,price,change:(price/start-1)*100,at,volume:Number.isFinite(v)&&v>=0?v:null,
 turnover:market!=='coin'&&Number.isFinite(q)&&q>=0?q:null,
 baseVolume:market==='coin'&&Number.isFinite(baseV)&&baseV>=0?baseV:null};
}
export function decodeQuote(raw,symbol,at,market){
 const row=Array.isArray(raw)?raw.find(x=>x.symbol===symbol):raw;
 const bid=+(row?.bidPrice),ask=+(row?.askPrice),declared=+(row?.time??row?.T);
 if(row?.symbol!==symbol||!positive(bid)||!positive(ask)||ask<bid)return null;
 if(market!=='spot'&&!positive(declared))return null;
 const quoteAt=market==='spot'&&!positive(declared)?at:declared;
 return positive(quoteAt)&&quoteAt<=at+10000?{bid,ask,quoteAt}:null;
}
export function createMarketFeed({onUpdate=()=>{},fetchImpl=globalThis.fetch,WebSocketImpl=globalThis.WebSocket,clock=Date.now}={}){
 const states=new Map(Object.keys(config).map(m=>[m,{ticks:new Map(),seen:0,snapshot:0,status:'연결 준비',loading:false}]));
 const quotes=new Map(), pending=new Map(), histories=new Map();
 let market=null,socket=null,retry=null,backoff=3000,visible=true,generation=0,lastNotify=0;
 const notify=(force=false)=>{const now=clock();if(force||now-lastNotify>=900){lastNotify=now;onUpdate()}};
 async function request(url,ttl=12000,ms=9000){
  const prior=pending.get(url);if(prior&&clock()-prior.at<ttl)return prior.job;
  const job=(async()=>{const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),ms);
   try{const res=await fetchImpl(url,{credentials:'omit',cache:'no-store',signal:ctrl.signal});if(!res.ok)throw Error('HTTP '+res.status);return await res.json()}
   finally{clearTimeout(timer)}
  })();
  pending.set(url,{at:clock(),job});if(pending.size>120){for(const k of pending.keys()){if(k!==url){pending.delete(k);break}}}
  try{return await job}catch(err){if(pending.get(url)?.job===job)pending.delete(url);throw err}
 }
 function updateTick(s,x,m){
  const tick=decodeTick(x,m,clock());if(!tick)return;
  const prev=s.ticks.get(tick.symbol);
  if(!prev||tick.at>=prev.at){if(tick.turnover===null&&prev&&prev.turnover!==null&&m!=='coin')tick.turnover=prev.turnover;s.ticks.set(tick.symbol,tick)}
 }
 async function snapshot(m=market){
  if(!allowed(m))return;
  const s=states.get(m);if(s.loading||clock()-s.snapshot<55000)return;
  s.loading=true;
  try{
   const result=await request(publicURL(m,'ticker/24hr',m==='spot'?{type:'MINI'}:{}),55000);
   if(!Array.isArray(result))throw Error('Invalid ticker list');
   for(const row of result)updateTick(s,row,m);
   s.snapshot=clock();
   if(clock()-s.seen>18000)s.status='REST 스냅샷 · 실시간 스트림 대기';
  }catch{if(clock()-s.seen>18000)s.status='시세 조회 실패 · 기존 값 확인';
  }finally{s.loading=false;notify(true)}
 }
 function disconnect(){generation++;clearTimeout(retry);retry=null;const old=socket;socket=null;if(old)old.close()}
 function connect(){
  if(!market||!visible||!WebSocketImpl||socket)return;
  const m=market,s=states.get(m),stamp=++generation;let ws;
  const retryLater=()=>{if(stamp!==generation||!visible)return;
   socket=null;s.status='재연결 대기 · REST로 보완';notify(true);
   clearTimeout(retry);const wait=backoff;backoff=Math.min(backoff*2,60000);retry=setTimeout(()=>{retry=null;connect()},wait);void snapshot(m);};
  try{ws=new WebSocketImpl(config[m].ws);socket=ws}catch{retryLater();return}
  ws.onmessage=e=>{if(stamp!==generation)return;let p;try{p=JSON.parse(e.data)}catch{return}
    const a=Array.isArray(p)?p:Array.isArray(p?.data)?p.data:[p?.data??p];
    if(!a.some(x=>decodeTick(x,m,clock())))return;
    for(const row of a)updateTick(s,row,m);s.seen=clock();backoff=3000;s.status='WebSocket 실시간 수신';notify();
  };
  ws.onerror=()=>{if(stamp===generation)ws.close()};ws.onclose=retryLater;
  const created=clock();ws.started=created;
 }
 async function quote(row){
  if(!row?.symbol||!allowed(row.market))return null;const m=row.market, key=m+':'+row.symbol;
  try{
   const data=await request(publicURL(m,'ticker/bookTicker',{symbol:row.symbol}),8500);
   const live=decodeQuote(data,row.symbol,clock(),m);if(live)quotes.set(key,live);
   return live;
  }catch{return null}
 }
 function context(row){
  if(!row?.symbol||!allowed(row.market))return null;
  const m=row.market,s=states.get(m),tick=s.ticks.get(row.symbol),q=quotes.get(m+':'+row.symbol);
  const good=q&&clock()-q.quoteAt<=18000;
  return {...row,price:tick&&clock()-tick.at<90000?tick.price:good?(q.bid+q.ask)/2:null,
    ticker:tick, source:tick&&clock()-tick.at<90000?'공개 체결가':good?'호가 중간값':'데이터 대기',
    bid:good?q.bid:null,ask:good?q.ask:null,quoteAt:good?q.quoteAt:null};
 }
 async function history(row,interval,limit=225,minAge=15000){
  if(!row?.symbol||!intervals.includes(interval)||!Number.isInteger(limit)||limit<1||limit>250)throw Error('Invalid chart');
  const url=publicURL(row.market,'klines',{symbol:row.symbol,interval,limit}),entry=histories.get(url);
  if(entry&&clock()-entry.at<minAge)return entry.rows;
  const rows=await request(url,minAge,11000);if(!Array.isArray(rows))throw Error('Missing bars');
  histories.set(url,{at:clock(),rows});if(histories.size>55)histories.delete(histories.keys().next().value);
  return rows;
 }
 return {
  setMarket(m){if(!allowed(m)||market===m)return;disconnect();market=m;backoff=3000;void snapshot();connect();notify(true)},
  setVisible(v){if(v===visible)return;visible=v;if(!v)disconnect();else{void snapshot();connect();}},
  maintain(){if(!visible)return;void snapshot();const s=states.get(market);if(socket&&s&&clock()-Math.max(s.seen,socket.started)>38000){socket.close()}else if(!socket&&!retry)connect();},
  stop(){visible=false;disconnect()}, snapshot,quote,context,history,tick:(m,s)=>states.get(m)?.ticks.get(s),
  status(m){const s=states.get(m);return s?.status.startsWith('WebSocket')&&clock()-s.seen>18000?'스트림 지연 · 마지막 값':s?.status},
  snapshotTime:m=>states.get(m)?.snapshot
 };
}
