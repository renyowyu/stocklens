'use strict';
/* Session eligibility is a separate, dated input from market prices. */
const SessionData=(()=>{
 const key='stocklens-sessions-v1';
 const baseURL='https://www.twse.com.tw/rwd/zh/';
 async function report(path){
   const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),15000);
   try{
     const res=await fetch(baseURL+path,{signal:ac.signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
     if(!res.ok)throw Error('無法查詢當沖資格');
     return await res.json();
   } finally{clearTimeout(timer)}
 }
 function valid(s){
   return /^\d{8}$/.test(s?.day)&&/^\d{8}$/.test(s?.base)&&s.base<s.day&&s.eligible?.length>500&&
      [s.eligible,s.blocked,s.ex].every(l=>Array.isArray(l)&&l.every(v=>typeof v==='string'));
 }
 function merge(sessions,extra,snapshot){
   const combined=new Map();
   for(const s of [...sessions,...extra]){
     if(!valid(s))continue;
     const i=snapshot.dates.indexOf(s.base);
     if(i<20||snapshot.dates[i+1]&&snapshot.dates[i+1]!==s.day)continue;
     combined.set(s.day,s);
   }
   return [...combined.values()].sort((a,b)=>a.day.localeCompare(b.day)).slice(-7);
 }
 async function initial(snapshot){
   let seed=[],stored=[];
   try {
     const node=document.querySelector('#sessions-seed');
     seed=node?JSON.parse(node.textContent):await (await fetch('./sessions.json')).json();
   }catch{}
   try {stored=JSON.parse(localStorage.getItem(key))||[]}catch{}
   return merge(Array.isArray(seed)?seed:[],Array.isArray(stored)?stored:[],snapshot);
 }
 async function checkNextSession(base,target,load){
   // A lagging closing report must not be paired with a later session.
   const d=new Date(base.slice(0,4)+'-'+base.slice(4,6)+'-'+base.slice(6)+'T00:00:00Z');
   for(let i=0;i<20;i++){
     d.setUTCDate(d.getUTCDate()+1);
     const next=d.toISOString().slice(0,10).replaceAll('-','');
     if(next===target)return true;
     if([0,6].includes(d.getUTCDay()))continue;
     const intervening=await load('afterTrading/MI_INDEX?date='+next+'&type=ALLBUT0999&response=json');
     if(!String(intervening.stat).includes('沒有符合條件'))return false;
   }
   return false;
 }
 async function refresh(snapshot,sessions,load=report){
   const tpe=new Date(Date.now()+8*3600_000);
   const today=tpe.toISOString().slice(0,10).replaceAll('-','');
   const duringDay=tpe.getUTCHours()>=9&&tpe.getUTCHours()<14;
   let list;
   try{
     list=DayTrade.eligibility(await load('dayTrading/TWTB4U?response=json'));
   }catch(e){
     if(!duringDay||today<=snapshot.day)throw e;
     list=DayTrade.eligibility(await load('dayTrading/TWTB4U?date='+today+'&response=json'));
     if(list.day!==today)throw Error('當日名單尚未公布');
   }
   let prior=snapshot.day,ex;
   if(list.day<=snapshot.day){
     const index=snapshot.dates.indexOf(list.day);
     if(index<21)throw Error('尚未公告新標的');
     prior=snapshot.dates[index-1];
     const source=await load('exRight/TWT49U?startDate='+list.day+'&endDate='+list.day+'&response=json');
     ex=String(source.stat).includes('沒有符合條件')?[]:DayTrade.exCodes(source,list.day);
   }else{
     if(!await checkNextSession(prior,list.day,load))throw Error('請更新收盤資料');
     try{
       ex=DayTrade.exCodes(await load('exRight/TWT48U?response=json'),list.day);
     }catch(e){
       if(list.day!==today||!duringDay)throw e;
       const source=await load('exRight/TWT49U?startDate='+today+'&endDate='+today+'&response=json');
       ex=String(source.stat).includes('沒有符合條件')?[]:DayTrade.exCodes(source,today);
     }
   }
   const combined=merge(sessions,[{...list,base:prior,ex}],snapshot);
   try{localStorage.setItem(key,JSON.stringify(combined))}catch{}
   return {sessions:combined,confirmed:list.day};
 }
 return {initial,refresh,merge,checkNextSession};
})();
