export const MINUTE=60000;
export const DEPTH=12;
export const COST=.20; // percent; hypothetical two-sided fees and slippage, before the observed spread
export const feeds={
 spot:{ticker:'https://data-api.binance.vision/api/v3/ticker/24hr?type=MINI',book:'https://data-api.binance.vision/api/v3/ticker/bookTicker',candles:'https://data-api.binance.vision/api/v3/klines'},
 usds:{ticker:'https://fapi.binance.com/fapi/v1/ticker/24hr',book:'https://fapi.binance.com/fapi/v1/ticker/bookTicker',candles:'https://fapi.binance.com/fapi/v1/klines'}
};
const pct=(a,b)=>(a/b-1)*100;
const mean=(a,key)=>a.reduce((sum,x)=>sum+x[key],0)/a.length;
const clamp=(x,max)=>Math.min(max,Math.max(0,x));
export function selectCandidates(catalog,tickers,market,n=DEPTH,include=()=>true){
 if(!Array.isArray(tickers))throw Error('Invalid tickers');
 const eligible=new Set(catalog.filter(r=>r.quote==='USDT'&&(market==='spot'||(r.contract==='PERPETUAL'&&(!r.underlying||r.underlying==='COIN')))).map(r=>r.symbol));
 return tickers.filter(r=>eligible.has(r.symbol)&&include(r)&&Number.isFinite(Number(r.quoteVolume))&&Number(r.quoteVolume)>0)
  .sort((a,b)=>Number(b.quoteVolume)-Number(a.quoteVolume)||a.symbol.localeCompare(b.symbol)).slice(0,n);
}
export function grade(n){return n>=80?'A':n>=65?'B':n>=50?'C':'D'}
export function assess({ticker,book,bars,now=Date.now(),market='usds'}){
 const a=bars.slice(-25),last=a.at(-1);
 const bid=Number(book?.bidPrice),ask=Number(book?.askPrice);
 const quoteAt=market==='spot'?Number(book?.received):Number(book?.time);
 const volume24=Number(ticker.quoteVolume);
 if(!(bid>0&&ask>=bid&&quoteAt>0&&now-quoteAt<120000&&quoteAt-now<10000&&volume24>0&&a.length===25&&
        now-last.closeTime>=0&&now-last.closeTime<120000&&a.every((x,i)=>!i||x.t-a[i-1].t===MINUTE)))return null;
 const spread=100*2*(ask-bid)/(ask+bid);
 const move=pct(last.c,a.at(-6).c),prior=a.slice(-6,-1),pivot=Math.max(...prior.map(b=>b.h));
 const fast=a.slice(-5),slow=a.slice(-25,-5),priorVolume=mean(slow,'amount');
 if(priorVolume<=0)return null;
 const relative=mean(fast,'amount')/priorVolume;
 const range=100*(Math.max(...fast.map(b=>b.h))-Math.min(...fast.map(b=>b.l)))/last.c;
 const cost=COST+spread;
 // Transparent heuristic, not a probability. Grades are not forced to fit a distribution.
 const flow=clamp(8+move*55,25)+(last.c>pivot?10:0);
 const liquidity=clamp(13+9*Math.log10(volume24/10000000),25);
 const activity=clamp(relative*10,20);
 const execution=clamp(20-spread*80,20);
 const riskPenalty=(range>1.2?clamp((range-1.2)*12,16):0)+(range<cost?8:0);
 const raw=Math.round(clamp(flow+liquidity+activity+execution-riskPenalty,100));
 const score=spread>.20||range<cost?Math.min(raw,64):raw;
 const watch=score>=80&&last.c>pivot&&relative>=1.25&&range>=cost*1.5&&spread<=.10&&pct(ask,last.c)<=range*.3;
 return {symbol:ticker.symbol,score,grade:grade(score),move,relative,range,cost,spread,close:last.c,pivot,volume24,at:last.closeTime,watch};
}
export async function screen({market,catalog,getJSON,parseCandles,now=Date.now,maxItems=DEPTH,include=()=>true}){
 const f=feeds[market];if(!f)throw Error('Unsupported market');
 const [stats,books]=await Promise.all([getJSON(f.ticker),getJSON(f.book)]);
 if(!Array.isArray(books))throw Error('Invalid book');
 const received=now(),map=new Map(books.map(b=>[b.symbol,{...b,received}]));
 const candidates=selectCandidates(catalog,stats,market,maxItems,include);
 const results=[];
 for(let i=0;i<candidates.length;i+=4){
  const group=candidates.slice(i,i+4);
  results.push(...(await Promise.all(group.map(async ticker=>{
   try{
    const payload=await getJSON(f.candles+'?'+new URLSearchParams({symbol:ticker.symbol,interval:'1m',limit:'31'}));
    const t=now();const result=assess({ticker,book:map.get(ticker.symbol),bars:parseCandles(payload,1,t),now:t,market});return result?{...result,snapshotPrice:Number(ticker.lastPrice)}:null;
   }catch(e){if(e?.name==='AbortError')throw e;return null;}
  }))).filter(Boolean));
 }
 return {candidates:candidates.length,checkedAt:now(),results:results.sort((a,b)=>b.score-a.score||b.volume24-a.volume24||a.symbol.localeCompare(b.symbol))};
}
