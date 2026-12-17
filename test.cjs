'use strict';
/* node test.cjs, Node.js >=18. The tests use the included snapshot and make no network calls. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const context=vm.createContext({setTimeout,clearTimeout,console});
for(const file of ['logic','daytrade','market','sessions']){
  vm.runInContext(fs.readFileSync(__dirname+'/'+file+'.js','utf8'),context,{filename:file+'.js'});
}
const {DayTrade,MarketData,SessionData,prepare,screen,defaults}=
 vm.runInContext('({DayTrade,MarketData,SessionData,prepare,screen,defaults})',context);
const snapshot=require('./market.json'),sessions=require('./sessions.json');
assert.ok(MarketData.valid(snapshot));
const rows=prepare(snapshot);
const counts=screen(rows,defaults);
if(snapshot.day==='20261217'){
 assert.deepEqual(Array.from(counts),[26,55,20,21]);
 assert.equal(rows.filter(x=>x.hits.length).length,90);
}
for(const x of rows){
 if(x.score!=null){
  assert.equal(x.details.length,6);
  assert.equal(x.details.reduce((s,t)=>s+t.points,0),x.score);
  assert.ok(x.details.every(t=>!/(NaN|Infinity)/.test(t.value)));
 }
}
for(const [price,before,after] of [[1000,999,1005],[5000,4995,5010],[10000,9990,10050],[50000,49950,50100],[100000,99900,100500]]){
 assert.equal(DayTrade.align(price-1,-1),before);
 assert.equal(DayTrade.align(price+1,1),after);
}
function check(snap,session,settings){
 const plans=DayTrade.plans(snap,session,settings);
 const codes=new Set();
 for(const x of plans){
  assert.ok(!codes.has(x.code));codes.add(x.code);
  assert.ok(session.eligible.includes(x.code));
  assert.ok(!session.ex.includes(x.code));
  if(x.side<0)assert.ok(!session.blocked.includes(x.code));
  assert.ok(x.bars.every(b=>snap.dates[b[0]]<session.day));
  assert.equal(snap.dates[x.bars.at(-1)[0]],session.base);
  assert.ok(x.ratio>=settings.ratio && x.volume>=settings.lots*1000);
  assert.ok(x.side*(x.entry-x.stop)>0);
  assert.ok(x.side*(x.target-x.entry)>0);
  assert.ok(x.rr+1e-8>=settings.reward);
  assert.ok(x.side>0?x.entry>x.high:x.entry<x.low);
  for(const price of [x.entry,x.stop,x.target]){
   const cents=Math.round(price*100);
   assert.equal(cents%DayTrade.tick(cents),0);
   assert.ok(price>=x.close*0.9-1e-8 && price<=x.close*1.1+1e-8);
  }
 }
 for(const side of [1,-1])assert.ok(plans.filter(x=>x.side===side).length<=settings.limit);
 return plans;
}
for(const s of sessions){
 const reference=check(snapshot,s,DayTrade.defaults);
 const altered={...snapshot,rows:snapshot.rows.map(r=>({...r,
   bars:r.bars.map(b=>snapshot.dates[b[0]]>=s.day?[b[0],1,4,1,3,999999]:b)}))};
 assert.equal(JSON.stringify(DayTrade.plans(altered,s)),JSON.stringify(reference));
 assert.equal(DayTrade.plans(snapshot,{...s,eligible:[]}).length,0);
 assert.equal(DayTrade.plans(snapshot,{...s,blocked:s.eligible}).filter(x=>x.side===-1).length,0);
 assert.equal(DayTrade.plans(snapshot,{...s,ex:s.eligible}).length,0);
 check(snapshot,s,{lots:1,ratio:0.1,limit:30,atr:0.1,reward:1});
 check(snapshot,s,{lots:2000,ratio:0.7,limit:20,atr:0.45,reward:2.4});
}
if(sessions.at(-1)?.day==='20261218'){
 const list=DayTrade.plans(snapshot,sessions.at(-1));
 assert.equal(list.length,8);
 assert.equal(list.filter(x=>x.side===1).length,5);
 assert.equal(list.filter(x=>x.side===-1).length,3);
}
assert.equal(MarketData.tradingDays(new Date('2026-12-21T05:59:00Z'))[0],'20261218');
assert.equal(MarketData.tradingDays(new Date('2026-12-21T06:00:00Z'))[0],'20261221');
assert.equal(MarketData.tradingDays(new Date('2026-12-20T22:00:00Z'))[0],'20261218');
assert.throws(()=>MarketData.parse('market','20261218',{date:'20261217',stat:'OK'}));
(async()=>{
 const unavailable=async()=>null;
 const old=await MarketData.latest(snapshot,()=>{},new Date('2026-12-18T07:15:00Z'),unavailable);
 assert.equal(old,snapshot);
 const quote=new Map([['1101',{bar:[30,31,29,31,5000000],name:'測試',delta:1}]]);
 const partial=async kind=>kind==='credit'?null:quote;
 assert.equal(await MarketData.latest(snapshot,()=>{},new Date('2026-12-18T07:15:00Z'),partial),snapshot);
 const fake=async(kind,day)=>day==='20261218'?null:kind==='market'?quote:new Map();
 const next=await MarketData.latest(snapshot,()=>{},new Date('2026-12-21T07:15:00Z'),fake,async()=>{});
 assert.equal(next.day,'20261221');assert.equal(next.dates.at(-2),'20261217');
 assert.equal(next.dates.length,68);
 assert.equal(next.rows[0].bars.at(-1)[0],67);
 assert.equal(await SessionData.checkNextSession('20261218','20261221',()=>{throw Error('weekend request')}),true);
 assert.equal(await SessionData.checkNextSession('20261224','20261228',async()=>({stat:'沒有符合條件'})),true);
 assert.equal(await SessionData.checkNextSession('20261217','20261221',async()=>({stat:'OK'})),false);
 console.log('Verified screener, '+sessions.length+' plans, eligibility, price increments, historical cutoffs, Taiwan session dates and incomplete report handling.');
})().catch(e=>{console.error(e);process.exitCode=1});
