const oneMinute=60000;
export const MAX_AGE=120000;
export function endpoint(minutes){
 if(![1,5].includes(minutes))throw new RangeError('Unsupported candle interval');
 return "https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval="+minutes+"m&limit=65";
}
export function closedCandles(raw,minutes,now){
 const step=minutes*oneMinute;
 if(![1,5].includes(minutes)||!Number.isFinite(now)||!Array.isArray(raw)) throw new Error('Invalid candle response');
 const rows=new Map();
 for(const x of raw){
  if(!Array.isArray(x)||x.length<8) continue;
  const t=Number(x[0]), closeTime=Number(x[6])+1;
  const [o,h,l,c,amount]=[1,2,3,4,7].map(i=>Number(x[i]));
  if(!Number.isSafeInteger(t)||t<=0||t%step!==0||closeTime!==t+step||closeTime>now||
     ![o,h,l,c,amount].every(Number.isFinite)||l<=0||l>Math.min(o,c)||h<Math.max(o,c)||amount<0) continue;
  rows.set(t,{t,closeTime,o,h,l,c,amount});
 }
 return [...rows.values()].sort((a,b)=>a.t-b.t).slice(-60);
}
export function freshness(rows,minutes,now){
 const last=rows.at(-1);if(!last)return 'missing';
 return now-last.closeTime>=minutes*oneMinute+MAX_AGE?'stale':'fresh';
}
export function recentChange(rows,minutes){
 const a=rows.at(-2),b=rows.at(-1);
 return a&&b&&b.t-a.t===minutes*oneMinute?(b.c/a.c-1)*100:null;
}
export function chartSegments(rows,minutes){
 const segments=[];
 for(const [i,b] of rows.entries()){
  if(!i||b.t-rows[i-1].t!==minutes*oneMinute)segments.push([]);
  segments.at(-1).push(b);
 }
 return segments;
}
