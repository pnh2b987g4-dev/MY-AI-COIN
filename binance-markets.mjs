const sources={
 spot:{origin:'https://data-api.binance.vision',prefix:'/api/v3',label:'현물'},
 usds:{origin:'https://fapi.binance.com',prefix:'/fapi/v1',label:'USDⓈ-M 선물'},
 coin:{origin:'https://dapi.binance.com',prefix:'/dapi/v1',label:'COIN-M 선물'}
};
export const labels=Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.label]));
function source(market){const s=Object.hasOwn(sources,market)?sources[market]:null;if(!s)throw new Error('Invalid market');return s}
export function listURL(market){const s=source(market);return s.origin+s.prefix+'/exchangeInfo'+(market==='spot'?'?symbolStatus=TRADING&showPermissionSets=false':'')}
const valid=x=>typeof x==='string'&&x.length>0&&x.length<=80&&!/\s|[/?#&]/u.test(x);
export function readMarkets(data,market){
 source(market);if(!Array.isArray(data?.symbols))throw new Error('Invalid catalog');
 const out=new Map();
 for(const x of data.symbols){
  if(!x|| (market==='coin'?(x.contractStatus??x.status):x.status)!=='TRADING'||
    (market==='spot'&&x.isSpotTradingAllowed===false) || ![x.symbol,x.baseAsset,x.quoteAsset].every(valid))continue;
  out.set(x.symbol,{symbol:x.symbol,base:x.baseAsset,quote:x.quoteAsset,contract:market==='spot'?'':(x.contractType??''),underlying:x.underlyingType??''});
 }
 return [...out.values()].sort((a,b)=>a.symbol.localeCompare(b.symbol,'en'));
}
export function filterMarkets(rows,query){
 const key=query.toUpperCase().replace(/[\s/\-]/g,'');
 if(!key)return rows;
 const matches=rows.filter(r=>r.symbol.toUpperCase().includes(key)||(r.base+r.quote).toUpperCase().includes(key));
 return matches.sort((a,b)=>rank(a)-rank(b));
 function rank(r){const s=r.symbol.toUpperCase();return s===key?0:s.startsWith(key)?1:2}
}
export function candleURL(market,symbol,minutes){
 const s=source(market);if(!valid(symbol)||![1,5].includes(minutes))throw new Error('Invalid candle request');
 return s.origin+s.prefix+'/klines?'+new URLSearchParams({symbol,interval:minutes+'m',limit:'65'});
}
export function original(market,row){
 if(market==='spot')return 'https://www.binance.com/en/trade/'+encodeURIComponent(row.base+'_'+row.quote);
 if(market==='coin')return 'https://www.binance.com/en/delivery/'+encodeURIComponent(row.symbol);
 return 'https://www.binance.com/en/futures/'+encodeURIComponent(row.symbol);
}
