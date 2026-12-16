const allowedHosts = {
  'DL News': new Set(['dlnews.com', 'www.dlnews.com']),
  'U.S. SEC': new Set(['sec.gov', 'www.sec.gov']),
  'Federal Reserve Board': new Set(['federalreserve.gov', 'www.federalreserve.gov']),
};
const aliases = Object.freeze({
  BTC:['Bitcoin'], ETH:['Ethereum','Ether'], SOL:['Solana'], XRP:['Ripple'], DOGE:['Dogecoin'],
  ADA:['Cardano'], LINK:['Chainlink'], BNB:['Binance Coin','BNB Chain'], AVAX:['Avalanche'],
  XLM:['Stellar Lumens','Stellar blockchain'], DOT:['Polkadot'], LTC:['Litecoin'],
  BCH:['Bitcoin Cash'], HBAR:['Hedera'], TRX:['Tron network'], SUI:['Sui network'],
  SHIB:['Shiba Inu'], UNI:['Uniswap'], OP:['Optimism network'], ARB:['Arbitrum'],
  NEAR:['Near Protocol'], TON:['Toncoin','The Open Network'], AAVE:['Aave protocol'],
  ATOM:['Cosmos Hub'], INJ:['Injective'], PEPE:['Pepe coin'], USDT:['Tether'], USDC:['USD Coin'],
});
const fullDate = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const day = 86400000;
const quoteAssets = ['FDUSD','USDT','USDC','BUSD','USDP','TUSD','USD','EUR','BTC','ETH','BNB','TRY','BRL','JPY'];
const utc = v => typeof v==='string' && /Z$/.test(v) ? Date.parse(v) : NaN;
const e = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const boundary = (s,flags='u') => new RegExp('(?:^|[^\\p{L}\\p{N}])'+e(s)+'(?:$|[^\\p{L}\\p{N}])',flags);
const date = t => fullDate.format(t)+' KST';
export function baseFromContext(context={}){
  if (typeof context?.base==='string' && /^[A-Za-z0-9]{2,18}$/.test(context.base))return context.base.toUpperCase();
  const symbol=String(context?.symbol||'').toUpperCase().split('_')[0];
  return quoteAssets.find(q=>symbol.endsWith(q)&&symbol!==q) ? symbol.slice(0,-quoteAssets.find(q=>symbol.endsWith(q)&&symbol!==q).length) : symbol;
}
export function authorizedLink(source,value){
  if(!Object.hasOwn(allowedHosts, source))return false;
  try{const u=new URL(value);return u.protocol==='https:'&&allowedHosts[source].has(u.hostname)&&!u.username&&!u.password&&(!u.port||u.port==='443')&&u.pathname!=='/'}catch{return false}
}
export function validateNews(cache,now=Date.now()){
  const checkedAt=utc(cache?.checkedAt);
  if(cache?.schema!==1||!Number.isFinite(checkedAt)||checkedAt>now+5*60000||!Array.isArray(cache.articles))throw Error('Invalid news cache');
  const unique=new Set();
  const articles=[];
  for(const row of cache.articles.slice(0,500)){
    const time=utc(row?.publishedAt);
    if(!row||typeof row.title!=='string'||!row.title.trim()||typeof row.url!=='string'||!authorizedLink(row.source,row.url)||
       !Number.isFinite(time)||time>now+5*60000||time<now-30*day||unique.has(row.url))continue;
    unique.add(row.url);
    articles.push({title:row.title.trim().slice(0,250),source:row.source,url:row.url,publishedAt:time,
      tags:Array.isArray(row.tags)?row.tags.filter(t=>typeof t==='string').slice(0,12):[]});
  }
  const errorCount=Object.keys(allowedHosts).filter(name=>cache.sources?.[name]?.status!=='ok').length;
  return {checkedAt,articles:articles.sort((a,b)=>b.publishedAt-a.publishedAt),errorCount};
}
export function matchNews(article,base){
  if(!/^[A-Z0-9]{2,18}$/.test(base))return false;
  const list=[article.title,...article.tags], symbol=boundary(base);
  const names=Object.hasOwn(aliases,base)?aliases[base].map(name=>boundary(name,'iu')):[];
  return list.some(field=>symbol.test(field)||names.some(re=>re.test(field)));
}
export function headlineTone(title){
  // A simple literal headline-direction match, not article analysis or a prediction.
  const up=/\b(?:rall(?:y|ies|ied|ying)|surge(?:s|d)?|soar(?:s|ed)?|gain(?:s|ed)?|ris(?:e|es|ing)|rose|jumps?|new record high)\b/i.test(title);
  const down=/\b(?:plung(?:e|es|ed|ing)|slump(?:s|ed)?|crash(?:es|ed)?|tumble(?:s|d)?|drop(?:s|ped)?|fall(?:s|ing)?|fell|sinks?|sell-off)\b/i.test(title);
  return up!==down?(up?'상승 표현':'하락 표현'):'명확한 방향 없음';
}
const newsURL=new URL('./data/public-news.json',import.meta.url);
export function mountNews({root,getContext=()=>({}),fetcher=globalThis.fetch?.bind(globalThis)}){
  if(!root||typeof fetcher!=='function')return null;
  const doc=root.ownerDocument, create=(type,text,cl)=>{
    const n=doc.createElement(type);if(text)n.textContent=text;if(cl)n.className=cl;return n;
  };
  const controls=create('div','','actions'), related=create('button','선택 종목'), all=create('button','전체 최신'), reload=create('button','뉴스 새로 확인');
  for(const b of [related,all,reload])b.type='button';
  controls.append(related,all,reload);
  const state=create('p','','small');state.setAttribute('role','status');
  const explanation=create('p','DL News 기사와 미 SEC·연준 공식 발표만 최근 30일 범위에서 표시해요. 제목에서 방향 단어만 찾아 표시합니다. 예상 시장 영향은 미평가이며, 제목 기반 분류의 신뢰도는 낮습니다.','small');
  const items=create('ul');
  root.append(controls,state,explanation,items);
  let snapshot=null,loading=false,failed=false,mode='related';
  function paint(){
    const base=baseFromContext(getContext()), contextRelated=mode==='related'&&base;
    for(const [b,value] of [[related,mode==='related'],[all,mode==='all']]) b.setAttribute('aria-pressed',String(value));
    related.disabled=!base;reload.disabled=loading;
    items.replaceChildren();
    if(!snapshot){
      state.textContent=loading?'공개 뉴스 제목을 불러오는 중':failed?'뉴스 캐시를 불러오지 못했어요.':'뉴스 자료 없음';
      return;
    }
    const stale=Date.now()-snapshot.checkedAt>24*3600000;
    const flags=[stale?'오래된 캐시':null,snapshot.errorCount?'일부 출처 갱신 불가':null,failed?'요청 실패: 이전 자료':null].filter(Boolean);
    const found=contextRelated?snapshot.articles.filter(row=>matchNews(row,base)):snapshot.articles;
    const lines=[(contextRelated?base+' 관련':'전체')+' '+found.length+'건', '수집 확인 '+date(snapshot.checkedAt), ...flags];
    state.textContent=lines.join(' · ')+(found.length?'':' · 최근 발행 목록에 일치하는 기사가 없어요.');
    for(const row of found.slice(0,12)){
      const li=create('li'), a=create('a',row.title), meta=create('p',row.source+' · '+date(row.publishedAt)+' · '+headlineTone(row.title),'small');
      a.href=row.url;a.target='_blank';a.rel='noopener noreferrer';li.append(a,meta);items.append(li);
    }
  }
  async function refresh(){
    if(loading)return;
    loading=true;failed=false;paint();
    const signal=new AbortController(),timeout=setTimeout(()=>signal.abort(),10000);
    try{
      const r=await fetcher(newsURL,{cache:'reload',credentials:'omit',signal:signal.signal});
      if(!r.ok)throw Error('News server unavailable');
      snapshot=validateNews(await r.json());
    }catch{failed=true}finally{clearTimeout(timeout);loading=false;paint()}
  }
  related.addEventListener('click',()=>{mode='related';paint()});
  all.addEventListener('click',()=>{mode='all';paint()});
  reload.addEventListener('click',()=>void refresh());
  paint();void refresh();
  return {refresh,updateContext:paint};
}
