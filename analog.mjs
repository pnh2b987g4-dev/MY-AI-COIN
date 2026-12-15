import {M,valid,round} from './engine.mjs';

const horizon=15, minimum=6, maximum=10;
function describe(b,i){
  if(i<20||b[i].t-b[i-20].t>25*M) return null;
  const last=b[i].c;
  const atr=b.slice(i-13,i+1).reduce((s,k,j)=>{
    const prev=b[i-14+j].c;
    return s+Math.max(k.h-k.l,Math.abs(k.h-prev),Math.abs(k.l-prev));
  },0)/14;
  if(!(atr>0)) return null;
  return {last,atr,vector:[
    (last-b[i-3].c)/(3*atr), (last-b[i-12].c)/(5*atr),
    (last-Math.max(...b.slice(i-12,i).map(x=>x.h)))/(2*atr),
    (last-b[i].o)/atr, Math.log(atr/last)
  ]};
}

// The model compares current features with historical neighbors. Its label is
// the high reached before touching the normalized loss line, never a win rate.
export function analogTarget(bars,plan,now){
  if(!(plan?.updated<=now&&now-plan.updated<=5*M&&plan.atr>0&&plan.target>plan.cap&&plan.cap>plan.stop)) return null;
  const b=bars.filter(x=>valid(x)&&x.t+M<=plan.updated).slice(-440);
  const k=b.length-1,q=describe(b,k);
  if(!q||b[k].t+M!==plan.updated) return null;
  const risk=(plan.cap-plan.stop)/plan.atr;
  const offset=(plan.cap-q.last)/plan.atr;
  const candidates=[];
  for(let i=20;i+horizon<k;i++){
    const f=describe(b,i); if(!f) continue;
    const distance=Math.sqrt(f.vector.reduce((s,v,j)=>s+(v-q.vector[j])**2,0));
    if(distance>2.1) continue;
    const entry=f.last+offset*f.atr, stop=entry-risk*f.atr;
    const future=b.slice(i+1,i+1+horizon);
    if(!future.every((bar,j)=>bar.t===b[i].t+(j+1)*M)) continue;
    let touched=false, high=entry;
    for(const bar of future){
      if(!touched){if(bar.h<entry) continue; touched=true;}
      if(bar.l<=stop) break;
      high=Math.max(high,bar.h);
    }
    // Analog paths in which the entry was never reachable are not examples of a fill.
    if(touched)candidates.push({i,distance,move:(high-entry)/f.atr});
  }
  const closest=[];
  for(const c of candidates.sort((a,b)=>a.distance-b.distance)){
    if(closest.every(a=>Math.abs(b[a.i].t-b[c.i].t)>=horizon*M)) closest.push(c);
    if(closest.length===maximum) break;
  }
  if(closest.length<minimum) return {samples:closest.length,target:null};
  const moves=closest.map(x=>x.move).sort((a,b)=>a-b);
  const move=moves[Math.floor((moves.length-1)/2)]*plan.atr;
  const raw=Math.min(plan.target,round(plan.cap+move));
  return {samples:closest.length,target:raw>plan.cap?raw:null};
}
