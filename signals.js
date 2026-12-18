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
  if(![q.last,q.open,q.high,q.low,q.prev].every(DayTrade.validPrice)||!Number.isFinite(q.volume)||q.volume<=0)return null;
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
 // A live trigger is a standing price, not a forecast of the next quote.
 // Test the existing price before adjusting it and never reprice a locked plan.
 const locked=s=>!!s&&!['near','watch','room'].includes(s.state);
 const parameters=cfg=>({trail:cfg.trail,atr:cfg.atr,reward:cfg.reward});
 function matches(s,mode,cfg){
  const p=s?.plan;
  // A fixed price hit inferred from the first snapshot predates monitoring.
  // Comparing the fixed view must not permanently bind a moving plan to it.
  return !!p && (locked(s) && (!p.retrospective || p.mode===mode) || p.mode===mode && p.atr===cfg.atr && p.reward===cfg.reward &&
    (mode==='fixed'||p.trail===cfg.trail));
 }
 function fixedPlan(x,cfg,at){
  const {entry,stop,target,rr,risk}=x;
  return {mode:'fixed',...parameters(cfg),levels:{entry,stop,target,rr,risk},at};
 }
 function movingPlan(x,q,cfg){
  return {mode:'moving',...parameters(cfg),levels:DayTrade.trailing(x,q.last,cfg),anchor:q.last,at:q.at};
 }
 function follow(x,prev,q,now,continuous,mode,cfg){
  const old=prev?.quote;
  if(!fresh(q,now)||phase(day(q.at),now)!=='open'||!consistent(old,q))return prev;
  if(old && (q.at<old.at||q.at===old.at&&matches(prev,mode,cfg)))return prev;
  if(!matches(prev,mode,cfg))prev=null;
  const d=x.side;
  // The opening gap check always uses the original pre-market threshold.
  if((prev?.plan.mode??mode)==='fixed'||d*(q.open-x.entry)>0){
   const plan=prev?.plan??fixedPlan(x,cfg,q.at);
   const result=advance({...x,...plan.levels},prev,q,now,continuous);
   if(!prev && locked(result) && result.state!=='gap')plan.retrospective=true;
   return {...result,plan};
  }
  const moving=prev?.plan;
  let plan=moving,state=prev?.state;
  const crossed=level=>d*(q.last-level)>=0;
  const observed=!!prev && continuous && fresh(old,now);
  if(state==='entry'||state==='seen'){
   const {target,stop}=plan.levels;
   // The day's range can include trades from before the moving price existed.
   // Only use new extremes, or the latest price, to determine an exit.
   const profit=crossed(target)||(d>0?q.high>old.high&&q.high>=target:q.low<old.low&&q.low<=target);
   const loss=d*(q.last-stop)<=0||(d>0?q.low<old.low&&q.low<=stop:q.high>old.high&&q.high>=stop);
   if(profit&&loss)state='unknown';
   else if(profit)state='profit';
   else if(loss)state='stop';
  }else if(!locked(prev)){
   if(moving?.levels && crossed(moving.levels.entry)){
    // A quote already beyond the target is not a profitable fill.
    state=crossed(moving.levels.target)?'missed':observed?'entry':'seen';
   }else{
    if(!moving?.levels || d*(q.last-moving.anchor)<0)plan=movingPlan(x,q,cfg);
    if(!plan.levels)state='room';
    else state=Math.abs(q.last-plan.levels.entry)/plan.levels.entry<=.005?'near':'watch';
   }
  }
  const changed=prev?.state!==state;
  const event=observed&&changed&&['entry','profit','stop'].includes(state)?state:null;
  return {quote:q,state,plan,event,changedAt:changed?q.at:prev.changedAt};
 }
 return {MAX_AGE,day,time,phase,fresh,quoteUrl,parse,choose,advance,locked,matches,fixedPlan,follow};
})();
