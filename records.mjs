export const HORIZONS = Object.freeze([5,15,30,60,240,1440]);
export const RECORD_LIMIT = 320;
const ALERT_LIMIT=80, FRESH=30000, GRACE=60000, MINUTE=60000;
const SYMBOL=/^[\p{L}\p{N}_-]{1,40}$/u;
const GRADES=['S','A','B','C','D'];
const MARKETS=['spot','usds','coin'];
const MODES=['scalp','intraday','day','swing'];
const SIGNALS=['candidate'];
const TYPES={
  top:'새 S등급',favorite:'관심 종목 진입 조건',target:'목표가 관측',stop:'손절가 관측',
  volume:'거래량 급증',move:'급등·급락',grade:'등급 변경',trend:'추세 반전',futures:'선물 위험 증가'
};
const finite=Number.isFinite, price=n=>finite(n)&&n>0, time=n=>Number.isSafeInteger(n)&&n>0;
const due=(r,m)=>r.at+m*MINUTE;
const watchedKey=r=>[r.market,r.symbol,r.mode,r.direction].join(':');
const uniqueKey=r=>[watchedKey(r),Math.floor(r.at/MINUTE)].join(':');
const fmtTime=n=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(n)+' KST';
const number=n=>new Intl.NumberFormat('ko-KR',{maximumSignificantDigits:8}).format(n);
const result=(r,p)=>(p/r.price-1)*(r.direction==='short'?-100:100);
function cleanWords(raw){return Array.isArray(raw)?raw.filter(v=>typeof v==='string').slice(0,12).map(v=>v.slice(0,220)):[]}
export function candidate(e,now=Date.now()){
  if(!e||typeof e.symbol!=='string'||!SYMBOL.test(e.symbol)||!MARKETS.includes(e.market)||!MODES.includes(e.mode)||
     !['long','short'].includes(e.direction)||(e.market==='spot'&&e.direction==='short')||
     !time(e.at)||e.at>now||now-e.at>2*MINUTE||!price(e.price)||!price(e.stop)||
     !GRADES.includes(e.grade)||!finite(e.score)||e.score<0||e.score>100||!SIGNALS.includes(e.status)||
     !Array.isArray(e.targets)||e.targets.length<1||e.targets.length>3||!e.targets.every(price))return null;
  const sign=e.direction==='long'?1:-1;
  if(sign*(e.price-e.stop)<=0||e.targets.some((p,i)=>sign*(p-(i?e.targets[i-1]:e.price))<=0))return null;
  const fields={symbol:e.symbol,market:e.market,mode:e.mode,direction:e.direction,at:e.at,
    price:e.price,grade:e.grade,score:e.score,status:e.status,stop:e.stop,targets:e.targets.slice(),
    warnings:cleanWords(e.warnings),reasons:cleanWords(e.reasons)};
  return {...fields,id:uniqueKey(fields),observations:{},threshold:null};
}
function safeContext(ctx,now){
  if(!ctx||!MARKETS.includes(ctx.market)||typeof ctx.symbol!=='string'||!SYMBOL.test(ctx.symbol)||
     !price(ctx.price)||!time(ctx.quoteAt)||ctx.quoteAt>now||now-ctx.quoteAt>FRESH)return null;
  return ctx;
}
export function updateRecord(record,ctx,now=Date.now()){
  const q=safeContext(ctx,now),match=q&&q.symbol===record.symbol&&q.market===record.market&&q.quoteAt>record.at;
  let changed=false, observations=record.observations,threshold=record.threshold;
  for(const m of HORIZONS){
    if(observations[m])continue;
    const target=due(record,m);
    if(match&&q.quoteAt>=target&&q.quoteAt<=target+GRACE){
      if(!changed)observations={...observations};changed=true;
      observations[m]={state:'observed',at:q.quoteAt,price:q.price,pct:result(record,q.price)};
    }else if(now>target+GRACE){
      if(!changed)observations={...observations};changed=true;
      observations[m]={state:'missing'};
    }
  }
  if(match&&!threshold&&q.quoteAt<=due(record,HORIZONS.at(-1))){
    const sign=record.direction==='long'?1:-1;
    const type=sign*(q.price-record.stop)<=0?'stop':sign*(q.price-record.targets[0])>=0?'target':null;
    if(type){threshold={type,at:q.quoteAt,price:q.price};changed=true}
  }
  return changed?{...record,observations,threshold}:record;
}
export function summarize(records){
  return GRADES.map(grade=>{
    const group=records.filter(r=>r.grade===grade);
    const snapshots=group.map(r=>r.observations[5]).filter(x=>x?.state==='observed');
    const threshold=group.filter(r=>r.threshold);
    return {grade,total:group.length,observed:snapshots.length,positive:snapshots.filter(x=>x.pct>0).length,
      thresholdObserved:threshold.length,targets:threshold.filter(r=>r.threshold.type==='target').length};
  });
}
export function createRecordBook({storage,key='my-ai-coin-records-v1',now=Date.now,limit=RECORD_LIMIT}={}){
  let state={records:[],alerts:[],enabled:{...Object.fromEntries(Object.keys(TYPES).map(k=>[k,true]))},prior:{},error:false};
  try{
    const saved=JSON.parse(storage?.getItem(key)??'null');
    if(saved){
      state={
        ...state,
        // Keep existing records intact, even if a newer release set a smaller capture cap.
        records:Array.isArray(saved.records)?saved.records.filter(r=>r&&r.observations&&Array.isArray(r.targets)&&r.id):[],
        alerts:Array.isArray(saved.alerts)?saved.alerts.slice(-ALERT_LIMIT):[],
        enabled:{...state.enabled,...saved.enabled},
        prior:saved.prior&&typeof saved.prior==='object'?saved.prior:{}
      };
    }
  }catch{state.error=true}
  const persist=()=>{try{storage?.setItem(key,JSON.stringify({...state,error:undefined}));}catch{state.error=true}};
  function notice(type,text,id,at){
    if(!state.enabled[type]||state.alerts.some(x=>x.id===id))return false;
    state.alerts=[...state.alerts,{type,text,id,at}].slice(-ALERT_LIMIT);return true;
  }
  function observeAnalysis(e){
    const t=now(),r=candidate(e,t);
    if(!e||typeof e.symbol!=='string'||!SYMBOL.test(e.symbol)||!MARKETS.includes(e.market)||
      !MODES.includes(e.mode)||!['long','short'].includes(e.direction)||!GRADES.includes(e.grade)||
      !time(e.at)||e.at>t||t-e.at>2*MINUTE)return false;
    const base=watchedKey(e),id=uniqueKey(e),last=Object.hasOwn(state.prior,base)?state.prior[base]:null;
    // Older or repeated candles cannot generate new transition/burst alerts.
    if(last&&e.at<=last.at)return false;
    const stash=Object.entries({...state.prior,[base]:{at:e.at,grade:e.grade,trend:e.trend??null,
      risk:finite(e.risk)?e.risk:null}}).sort((a,b)=>b[1].at-a[1].at).slice(0,RECORD_LIMIT);
    state.prior=Object.fromEntries(stash);
    const prefix=e.symbol+' · ';
    if(e.grade==='S'&&last?.grade!=='S')notice('top',prefix+'S등급 관측',id+':top',e.at);
    if(r&&e.favorite===true)notice('favorite',prefix+'관심 종목 진입 조건 충족',id+':favorite',e.at);
    if(last?.grade&&last.grade!==e.grade)notice('grade',prefix+last.grade+' → '+e.grade,id+':grade',e.at);
    if(['up','down'].includes(last?.trend)&&['up','down'].includes(e.trend)&&last.trend!==e.trend)notice('trend',prefix+'추세 방향 변화',id+':trend',e.at);
    if(finite(e.volumeRatio)&&e.volumeRatio>=2)notice('volume',prefix+'비교 기준 대비 거래량 '+e.volumeRatio.toFixed(1)+'배',id+':volume',e.at);
    if(finite(e.movePct)&&Math.abs(e.movePct)>=1)notice('move',prefix+'분석 구간 가격 '+e.movePct.toFixed(2)+'%',id+':move',e.at);
    if(e.market!=='spot'&&last?.risk!=null&&finite(e.risk)&&e.risk>=70&&e.risk-last.risk>=15)notice('futures',prefix+'위험 점수 '+last.risk+' → '+e.risk,id+':futures',e.at);
    if(r&&state.records.length<limit&&!state.records.some(x=>x.id===r.id))state.records=[...state.records,r];
    persist();return true;
  }
  function tick(ctx){
    const t=now();let changed=false;
    const records=state.records.map(r=>{
      const next=updateRecord(r,ctx,t);
      if(next===r)return r;
      changed=true;
      if(!r.threshold&&next.threshold){
        const o=next.threshold;notice(o.type,r.symbol+' · '+TYPES[o.type]+' '+number(o.price),r.id+':'+o.type,o.at);
      }
      return next;
    });
    if(changed){state.records=records;persist()}
    return changed;
  }
  return {observeAnalysis,tick,getState:()=>state,limit,setSetting(type,enabled){if(!Object.hasOwn(TYPES,type))return;state.enabled={...state.enabled,[type]:Boolean(enabled)};persist()}};
}
function el(tag,text){const x=document.createElement(tag);if(text!=null)x.textContent=text;return x}
export function mountRecords({recordRoot,settingsRoot,alertRoot,getContext}){
  if(!recordRoot&&!settingsRoot)throw Error('Record mount target required');
  let storage;try{storage=globalThis.localStorage}catch{}
  if(alertRoot){alertRoot.setAttribute('role','status');alertRoot.setAttribute('aria-live','polite')}
  const book=createRecordBook({storage});let recordList,summary,noticeList,pager,page=0,alertList,lastAnnounced;
  if(recordRoot){
    summary=el('div');recordList=el('div');pager=el('div');pager.className='row';
    recordRoot.append(el('p','진입 조건을 충족한 분석만 이 브라우저에 저장해요. 실거래 이력이나 전략의 미래 승률이 아니에요.'),
      el('p','페이지가 열린 동안 해당 거래쌍의 신선한 공개 가격을 관측한 때만 기록해요. 정해진 시점부터 1분 안에 확인하지 못한 구간은 미관측으로 남아요.'),
      summary,recordList,pager);
  }
  if(settingsRoot){
    const choices=el('fieldset');choices.append(el('legend','페이지에서 표시할 알림'));
    for(const [k,v] of Object.entries(TYPES)){
      const label=el('label'),input=el('input');input.type='checkbox';input.checked=book.getState().enabled[k]===true;
      input.addEventListener('change',()=>book.setSetting(k,input.checked));label.append(input,document.createTextNode(' '+v));choices.append(label,el('br'));
    }
    noticeList=el('ol');alertList=el('p');alertList.setAttribute('role','status');alertList.setAttribute('aria-live','polite');
    settingsRoot.append(el('p','알림은 화면에서만 보이며 앱이 닫힌 동안 감시하거나 푸시하지 않아요. 같은 분석 시각의 같은 알림은 한 번만 표시해요.'),choices,alertList,noticeList);
  }
  function renderBanner(){
    if(!alertRoot)return;const latest=book.getState().alerts.at(-1),visible=latest&&Date.now()-latest.at<120000;
    alertRoot.hidden=!visible;const line=visible?fmtTime(latest.at)+' · '+latest.text:'';
    if(alertRoot.textContent!==line)alertRoot.textContent=line;
  }
  function render(){
    const s=book.getState();renderBanner();
    if(recordRoot){
      summary.replaceChildren(el('p','기록 '+s.records.length+' / '+book.limit+'개'+(s.records.length>=book.limit?' · 한도에 도달해 새 후보는 저장하지 않아요. 기존 성공·실패 기록은 유지해요.':'')+(!storage||s.error?' · 저장을 사용할 수 없어 이 탭에서만 유지될 수 있어요.':'')));
      for(const x of summarize(s.records).filter(x=>x.total)){
        summary.append(el('p',x.grade+'등급 · 기록 '+x.total+'개 · 5분 방향 일치 '+x.positive+'/'+x.observed+' (관측분) · 목표 우선 '+x.targets+'/'+x.thresholdObserved+' (손절·목표 중 먼저 관측한 건)'));
      }
      recordList.replaceChildren();pager.replaceChildren();
      if(!s.records.length)recordList.append(el('p','아직 기록할 조건 충족 후보가 없어요.'));
      const count=8, pages=Math.ceil(s.records.length/count);
      page=Math.max(0,Math.min(page,pages-1));
      for(const r of s.records.slice().reverse().slice(page*count,(page+1)*count)){
        const details=el('details');const first=r.threshold?' · '+TYPES[r.threshold.type]:'';
        details.append(el('summary',r.symbol+' · '+r.market.toUpperCase()+' · '+r.grade+' '+r.score+'점 · '+(r.direction==='short'?'숏':'롱')+first),
          el('p',fmtTime(r.at)+' · 분석가 '+number(r.price)+' · 손절 '+number(r.stop)+' · 목표 '+r.targets.map(number).join(' / ')));
        if(r.threshold)details.append(el('p','첫 기준 도달 관측: '+fmtTime(r.threshold.at)+' · '+number(r.threshold.price)+' · 관측 이전의 움직임은 알 수 없어요.'));
        for(const m of HORIZONS){
          const x=r.observations[m],label=m<60?m+'분':m/60+'시간';
          details.append(el('p',label+': '+(x?.state==='observed'?number(x.price)+' ('+(x.pct>=0?'+':'')+x.pct.toFixed(2)+'%, 비용 전 · '+fmtTime(x.at)+')':x?.state==='missing'?'미관측':'대기')));
        }
        for(const reason of [...(r.reasons??[]),...(r.warnings??[])])details.append(el('p',reason));
        recordList.append(details);
      }
      if(pages>1){
        const prev=el('button','이전'),next=el('button','다음');prev.type=next.type='button';prev.disabled=page===0;next.disabled=page>=pages-1;
        prev.addEventListener('click',()=>{page--;render()});next.addEventListener('click',()=>{page++;render()});
        pager.append(prev,el('span',(page+1)+' / '+pages),next);
      }
    }
    if(settingsRoot){
      noticeList.replaceChildren(...s.alerts.slice(-12).reverse().map(a=>el('li',fmtTime(a.at)+' · '+a.text)));
      const last=s.alerts.at(-1);
      if(last&&last.id!==lastAnnounced){alertList.textContent=last.text;lastAnnounced=last.id}
      if(!last)alertList.textContent='아직 표시할 알림이 없어요.';
    }
  }
  render();
  return {observeAnalysis(e){if(book.observeAnalysis(e))render()},tick(ctx=getContext?.()){if(book.tick(ctx))render();else renderBanner()},getState:book.getState};
}
