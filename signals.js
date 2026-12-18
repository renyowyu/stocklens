'use strict';
/* Pure quote and signal rules. Times are epoch milliseconds except at the wire boundary. */
const Signals=(()=>{
 const MAX_AGE=90_000, OPEN=9*60, CUTOFF=13*60+20;
 const local=t=>new Date(t+8*3600_000).toISOString();
 const day=t=>local(t).slice(0,10).replaceAll('-','');
 const time=t=>local(t).slice(11,19);
 function phase(date,now){
  const today=day(now),minutes=Math.floor(now/60_000+480)%1440;
  if(date<today)return 'history';
  if(date>today||minutes<OPEN)return 'before';
  return minutes<CUTOFF?'open':'closed';
 }
 const fresh=(quote,now)=>!!quote && now>=quote.at && now-quote.at<=MAX_AGE;
 const symbol=code=>'TWS:'+code+':STOCK';
 const exchange='https://stocklens-tw-quotes-renyowyu.auralmoat16.chatgpt.site/v1/quotes';
 function quoteUrl(codes,source='cnYes'){
  if(!codes.length||codes.length>30||!codes.every(c=>/^[1-9]\d{3}$/.test(c)))throw Error('股票代號錯誤');
  if(source==='TWSE')return exchange+'?codes='+codes.join(',');
  return 'https://ws.api.cnyes.com/ws/api/v1/quote/quotes/'+codes.map(symbol).join(',');
 }
 function parse(row,x,date,now,source='cnYes'){
  let q;
  if(source==='TWSE'){
   if(row?.code!==x.code)return null;
   const {at,last,open,high,low,prev,volume}=row;
   q={at,last,open,high,low,prev,volume,source};
  }else{
   if(row?.[0]!==symbol(x.code)||row[200010]!==x.code||!Number.isSafeInteger(row[200007]))return null;
   q={at:row[200007]*1000,last:row[6],open:row[19],high:row[12],low:row[13],prev:row[21],volume:row[200013],source};
  }
  if(!Number.isSafeInteger(q.at)||q.at<0||q.at>now||day(q.at)!==date||phase(date,q.at)!=='open')return null;
  if(![q.last,q.open,q.high,q.low,q.prev,q.volume].every(n=>Number.isFinite(n)&&n>0))return null;
  if(q.prev!==x.close || q.low>Math.min(q.last,q.open) || q.high<Math.max(q.last,q.open))return null;
  if(q.high>q.prev*1.1+1e-6 || q.low<q.prev*.9-1e-6)return null;
  return q;
 }
 function consistent(before,q){
  return !before || q.open===before.open && q.high>=before.high && q.low<=before.low && q.volume>=before.volume;
 }
 // Prefer the newest valid trade, with TWSE breaking ties. A provider cannot
 // rewind a plan or wipe out an extreme already observed during the session.
 function choose(x,feeds,date,now,prior){
  const candidates=[];
  let found=false;
  for(const source of ['TWSE','cnYes']){
   const row=feeds[source]?.get(x.code);
   if(!row)continue;
   found=true;
   const q=parse(row,x,date,now,source);
   if(q && (!prior || q.at<prior.at || consistent(prior,q)))candidates.push(q);
  }
  return candidates.sort((a,b)=>b.at-a.at)[0]??(found?null:undefined);
 }
 const terminal=['gap','profit','stop','unknown'];
 // The feed supplies cumulative daily extremes, not a sequence of executions.
 // Use a new extreme after the prior snapshot, or the observed last price.
 function classify(x,q,previous){
  const prior=previous?.quote, state=previous?.state, d=x.side;
  if(terminal.includes(state))return state;
  if(d*(q.open-x.entry)>0)return 'gap';
  const best=d>0?q.high:q.low, worst=d>0?q.low:q.high;
  const through=d*(q.last-x.entry)>=0;
  if(d*(best-x.entry)<0){
   return Math.abs(q.last-x.entry)/x.entry<=.005?'near':'watch';
  }
  const target=d*(best-x.target)>=0, stop=d*(q.last-x.stop)<=0;
  const newLow=!prior||d*(worst-(d>0?prior.low:prior.high))<0;
  const hitStop=stop || (newLow && d*(worst-x.stop)<=0);
  const armed=state==='entry'||state==='seen';
  if(state==='uncertain'){
   if(target)return 'unknown';
   return hitStop?'stop':'uncertain';
  }
  if(target && hitStop)return 'unknown';
  if(target)return 'profit';
  if(hitStop){
   if(armed || stop || q.open===x.entry)return 'stop';
   return 'uncertain';
  }
  if(armed)return state;
  return through?'entry':'seen';
 }
 function advance(x,previous,q,now,continuous){
  if(!q || previous && q.at<=previous.quote.at)return previous;
  const prior=previous?.quote;
  if(!consistent(prior,q))return previous;
  // A stale quote may be displayed with a time stamp, but never advances a signal.
  if(!fresh(q,now) || phase(day(q.at),now)!=='open')return previous;
  const state=classify(x,q,previous);
  const changed=previous?.state!==state;
  const observed=continuous && fresh(prior,now) && changed;
  const event=observed && ['entry','profit','stop'].includes(state)?state:null;
  // Never backfill an actionable entry on load, resume, or reconnection.
  const result=state==='entry'&&!event&&previous?.state!=='entry'?'seen':state;
  return {quote:q,state:result,event,changedAt:previous?.state===result?previous.changedAt:q.at};
 }
 return {MAX_AGE,day,time,phase,fresh,quoteUrl,parse,choose,advance};
})();
