const MINUTE=60_000;
const SETTLE=2_500;

// Reuse the last completed analysis on every quote tick. The only in-cycle
// retry is for missing history so a newly opened chart needn't wait another minute.
export function shouldRefresh(previous,now,history){
  const slot=Math.floor((now-SETTLE)/MINUTE);
  if(!previous || previous.slot!==slot) return true;
  return !previous.ready && previous.history!==history;
}
export function analysisStamp(now,history,ready){
  return {slot:Math.floor((now-SETTLE)/MINUTE),at:now,history,ready};
}
