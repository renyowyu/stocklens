'use strict';
// Deterministic synthetic cases, no provider calls required.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const signals=vm.runInNewContext(fs.readFileSync(__dirname+'/daytrade.js','utf8')+'\n'+fs.readFileSync(__dirname+'/signals.js','utf8')+';Signals');
const date='20261218',base=Date.parse('2026-12-18T09:00:00+08:00');
const limit=base+260*60_000;
assert.equal(signals.day(base),'20261218');
assert.equal(signals.time(base),'09:00:00');
assert.equal(signals.phase(date,base-1),'before');
assert.equal(signals.phase(date,base),'open');
assert.equal(signals.phase(date,limit-1),'open');
assert.equal(signals.phase(date,limit),'closed');
assert.equal(signals.phase('20261217',base),'history');
assert.equal(signals.phase('20261221',base),'before');
assert.throws(()=>signals.quoteUrl(['2330','invalid']));
assert.equal(signals.quoteUrl(['2330','1101']),'https://ws.api.cnyes.com/ws/api/v1/quote/quotes/TWS:2330:STOCK,TWS:1101:STOCK');
const raw={0:'TWS:2330:STOCK',200010:'2330',6:99,12:99.5,13:98.5,19:99,21:98,200007:base/1000,200013:220};
const plan={code:'2330',close:98};
const q=signals.parse(raw,plan,date,base);
assert.equal(q.at,base);
assert.equal(q.last,99);
assert.equal(signals.fresh(q,base+90_000),true);
assert.equal(signals.fresh(q,base+90_001),false);
assert.equal(signals.fresh(q,base-1),false);
for(const patch of [
 {0:'TWS:2331:STOCK'},{200010:'2331'},{6:'99'},{6:0},{6:99.05},{6:99.111},{19:null},{21:98.1},{12:110},{13:99.5},{200013:0},
 {200007:base/1000-1},{200007:base/1000+1},{200007:base/1000-86400},{200007:base},{200007:null}
])assert.equal(signals.parse({...raw,...patch},plan,date,base),null);
assert.equal(signals.parse({...raw,200007:limit/1000},plan,date,limit),null);
const official={code:plan.code,at:base+2000,last:99.5,open:99,high:99.5,low:98.5,prev:98,volume:222};
const feed=(exchange,other)=>({TWSE:new Map([['2330',exchange]]),cnYes:new Map([['2330',other]])});
const select=(a,b,prior)=>signals.choose(plan,feed(a,b),date,base+5000,prior);
assert.equal(select(official,raw).source,'TWSE');
assert.equal(select({...official,at:base},raw).source,'TWSE');
assert.equal(select(official,{...raw,200007:base/1000+3}).source,'cnYes');
assert.equal(select({...official,at:base+6000},raw).source,'cnYes');
assert.equal(select({...official,prev:100},raw).source,'cnYes');
assert.equal(select(official,null).source,'TWSE');
assert.equal(select(undefined,raw).source,'cnYes');
assert.equal(select(undefined,undefined),undefined);
assert.equal(select({...official,code:'0000'},undefined),null);
assert.equal(select({...official,volume:2},raw,q).source,'cnYes');
assert.equal(select({...official,open:99.1},raw,q).source,'cnYes');
assert.throws(()=>signals.quoteUrl(Array(31).fill('1101'),'TWSE'));
assert.ok(signals.quoteUrl(['2330','1101'],'TWSE').endsWith('/v1/quotes?codes=2330,1101'));
for(const side of [1,-1]){
 const x={...plan,side,entry:100,stop:100-side*2,target:100+side*4};
 function price(t,last,high,low,open=-1){
  const direction=n=>100+n*side;
  return {at:base+t*1000,last:direction(last),high:direction(side>0?high:low),
   low:direction(side>0?low:high),open:direction(open),volume:100+t,prev:98};
 }
 const step=(prev,quote,continuous=true,now=quote.at)=>signals.advance(x,prev,quote,now,continuous);
 const pre=step(null,price(0,-1,-1,-1));
 assert.equal(pre.state,'watch');
 assert.equal(pre.event,null);
 const near=step(pre,price(15,-.5,-.5,-1));
 assert.equal(near.state,'near');
 assert.equal(near.event,null);
 const hit=price(30,0,0,-1);
 const entry=step(near,hit);
 assert.equal(entry.state,'entry');
 assert.equal(entry.event,'entry');
 assert.equal(step(entry,hit),entry);
 assert.equal(step(entry,price(20,4,4,-1)),entry);
 assert.equal(step(entry,price(45,4,4,-1,0)),entry);
 assert.equal(step(entry,price(45,-.5,-.5,-1)),entry);
 assert.equal(step(entry,price(45,4,4,-1),true,base+140000),entry);
 assert.equal(step(entry,price(45,4,4,-1),true,limit),entry);
 const flat=step(entry,price(45,1,1,-1));
 assert.equal(flat.state,'entry');
 assert.equal(flat.event,null);
 assert.equal(flat.changedAt,entry.changedAt);
 const gain=step(flat,price(60,3,4,-1));
 assert.equal(gain.state,'profit');assert.equal(gain.event,'profit');
 assert.equal(step(gain,price(75,-3,4,-3)).state,'profit');
 assert.equal(step(gain,price(75,-3,4,-3)).event,null);
 const loss=step(flat,price(60,-1,1,-2));
 assert.equal(loss.state,'stop');assert.equal(loss.event,'stop');
 assert.equal(step(loss,price(75,4,4,-2)).state,'stop');
 const both=step(flat,price(60,0,4,-2));
 assert.equal(both.state,'unknown');assert.equal(both.event,null);
 assert.equal(step(both,price(75,4,4,-2)).state,'unknown');
 // Opening gaps, pre-existing hits, stale and resumed connections never create new entries.
 const gap=step(null,price(0,2,2,1,1));
 assert.equal(gap.state,'gap');
 assert.equal(step(gap,price(15,4,4,-3,1)).state,'gap');
 assert.equal(step(null,price(0,0,0,0,0)).state,'seen');
 for(const existing of [step(null,hit),step(near,hit,false),step(pre,price(120,1,1,-1)),step(pre,price(30,-1,1,-1))]){
  assert.equal(existing.state,'seen');assert.equal(existing.event,null);
  assert.equal(step(existing,price(135,1,1,-1)).event,null);
 }
 const ambiguous=step(null,price(30,1,1,-2));
 assert.equal(ambiguous.state,'uncertain');
 assert.equal(step(ambiguous,price(45,1,1,-2)).state,'uncertain');
 assert.equal(step(ambiguous,price(45,-2,1,-2)).state,'stop');
 assert.equal(step(ambiguous,price(45,4,4,-2)).state,'unknown');
 const earlyLow=step(null,price(0,-1,-1,-3));
 const laterEntry=step(earlyLow,price(15,0,0,-3));
 assert.equal(laterEntry.state,'entry');
 assert.equal(step(laterEntry,price(30,-2,0,-3)).state,'stop');
 assert.equal(step(null,price(15,-2,1,-2)).state,'stop');
 assert.equal(step(null,price(15,4,4,-1)).event,null);
 assert.equal(step(pre,price(15,4,4,-1)).event,'profit');
}
console.log('Verified quote validation, Taiwan hours, freshness, mirrored long/short events, gaps, ordering, stale feeds, and one exit per plan.');
