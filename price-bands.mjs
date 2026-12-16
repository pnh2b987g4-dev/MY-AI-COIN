export const RATE_URL='https://api.coinbase.com/v2/exchange-rates?currency=USDT';
export const BANDS=Object.freeze({all:null, '100':[100,1000], '1000':[1000,10000], '10000':[10000,100000]});
export const BAND_NAMES=Object.freeze({all:'전체', '100':'100원대', '1000':'1,000원대', '10000':'10,000원대'});
export function readKrwRate(raw,receivedAt=Date.now()){
 const currency=raw?.data?.currency, krw=Number(raw?.data?.rates?.KRW);
 if(currency!=='USDT'||!Number.isFinite(krw)||krw<=0||!Number.isFinite(receivedAt)||receivedAt<=0)return null;
 return {krw,receivedAt};
}
export function krwFromUSDT(usd,rate){
 if(usd===null||usd===''||!Number.isFinite(+usd)||+usd<=0||!Number.isFinite(rate?.krw)||rate.krw<=0)return null;
 return +usd*rate.krw;
}
export function inBand(band,krw){
 if(band==='all')return true;
 const bounds=Object.hasOwn(BANDS,band)?BANDS[band]:null;
 return Boolean(bounds&&Number.isFinite(krw)&&krw>=bounds[0]&&krw<bounds[1]);
}
