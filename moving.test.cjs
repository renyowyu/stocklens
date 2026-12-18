'use strict';
// Exercise the same pricing and monitoring logic as the page with a deterministic clock.
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm');
const [D,S]=vm.runInNewContext(['daytrade.js','signals.js'].map(name=>fs.readFileSync(__dirname+'/'+name,'utf8')).join('\n')+';[DayTrade,Signals]');
const cfg=D.defaults;
const start=Date.parse('2026-12-18T09:05:00+08:00');
const cutoff=Date.parse('2026-12-18T13:20:00+08:00');

// A tick can change in the middle of a single adjustment.
for(const [a,b,up,down] of [
 [9.99,10,10.05,9.98],[49.95,50,50.1,49.9],[99.9,100,100.5,99.8],
 [499.5,500,501,499],[999,1000,1005,998]
]){
 assert.equal(D.trailing({close:b,atr:.5,side:1},a).entry,up);
 assert.equal(D.trailing({close:b,atr:.5,side:-1},b).entry,down);
}
for(const a of [null,0,-1,'50',50.05,100.1,503.4,1001,9.995,Infinity,NaN])
 assert.equal(D.trailing({close:50,atr:1,side:1},a),null);
for(const trail of [.5,0,11,NaN])
 assert.equal(D.trailing({close:60,atr:1,side:1},60,{...cfg,trail}),null);

for(const side of [1,-1]){
 const price=n=>(600+side*n)/10;
 const x={side,close:60,atr:4,entry:price(10),target:price(30),stop:60,rr:2,risk:1};
 // Both daily extremes predate monitoring and are beyond the future entry and exits.
 const q=(sec,n,extra={})=>({last:price(n),open:60,high:63.5,low:56.5,volume:100+sec,at:start+sec*1000,...extra});
 const run=(s,quote,live=true,now=quote.at,mode='moving',settings=cfg)=>S.follow(x,s,quote,now,live,mode,settings);
 const init=run(null,q(0,0));
 assert.equal(init.state,'near');
 assert.equal(init.event,null);
 assert.equal(init.plan.levels.entry,price(2));
 assert.equal(init.plan.anchor,60);
 const lower=run(init,q(15,-5)), prior=lower.plan;
 assert.equal(prior.anchor,price(-5));
 assert.equal(prior.at,start+15000);
 assert.equal(prior.levels.entry,price(-3));
 assert.equal(prior.levels.target,price(17));
 assert.equal(prior.levels.stop,price(-13));
 const hold=run(lower,q(30,-4));
 assert.equal(hold.plan,prior);
 assert.equal(hold.event,null);
 // Duplicate, reversed, stale, after hours, and contradictory snapshots cannot reprice.
 assert.equal(run(hold,q(30,-10)),hold);
 assert.equal(run(hold,q(25,-7)),hold);
 assert.equal(run(hold,q(31,-6),true,start+121001),hold);
 assert.equal(run(hold,q(32,-8,{at:cutoff-1}),true,cutoff),hold);
 assert.equal(run(hold,q(33,-10,{high:63})),hold);
 assert.equal(run(hold,q(34,-10,{volume:25})),hold);
 // A new high/low alone cannot trigger entry. Compare to the previous threshold first.
 const intrabar=run(hold,q(35,-4,{high:64,low:56}));
 assert.equal(intrabar.plan,prior);
 assert.equal(intrabar.event,null);
 const entry=run(hold,q(45,-3));
 assert.equal(entry.state,'entry');
 assert.equal(entry.event,'entry');
 assert.equal(entry.plan,prior);
 assert.ok(S.locked(entry));
 assert.ok(S.matches(entry,'fixed',{...cfg,trail:5,reward:1.2}));
 const post=run(entry,q(60,-8),true,start+60000,'fixed',{...cfg,trail:6,reward:3});
 assert.equal(post.plan,prior);
 assert.equal(post.state,'entry');
 assert.equal(post.event,null);
 assert.equal(post.changedAt,entry.changedAt);
 for(const [n,out] of [[17,'profit'],[-13,'stop']]){
  const exit=run(post,q(75,n));
  assert.equal(exit.state,out);
  assert.equal(exit.event,out);
  const after=run(exit,q(90,n===17?-14:18));
  assert.equal(after.plan,prior);
  assert.equal(after.state,out);
  assert.equal(after.event,null);
 }
 for(const [extra,state] of [[{high:64},side>0?'profit':'stop'],[{low:56},side>0?'stop':'profit'],[{high:64,low:56},'unknown']]){
  const exit=run(post,q(75,-2,extra));
  assert.equal(exit.state,state);
  assert.equal(exit.event,state==='unknown'?null:state);
 }
 const missed=run(hold,q(45,17));
 assert.equal(missed.state,'missed');
 assert.equal(missed.event,null);
 assert.equal(run(missed,q(60,-3)).state,'missed');
 for(const seen of [run(hold,q(45,-3),false),run(hold,q(125,-3))]){
  assert.equal(seen.state,'seen');
  assert.equal(seen.event,null);
  assert.equal(seen.plan,prior);
  assert.equal(run(seen,q(130,-3)).event,null);
 }
 const room=run(null,q(0,50,{high:65,low:55}));
 assert.equal(room.state,'room');
 assert.equal(room.plan.levels,null);
 const back=run(room,q(15,0,{high:65,low:55}));
 assert.equal(back.plan.levels.entry,price(2));
 assert.equal(back.event,null);
 const gap=run(null,q(0,11,{open:price(11)}));
 assert.equal(gap.state,'gap');
 assert.equal(run(gap,q(15,-4,{open:price(11)})).state,'gap');
 assert.equal(run(null,q(0,10,{open:price(10)})).state,'near');
 // Switching to a pre-market reference with historic touches is reversible.
 const compare=run(hold,hold.quote,false,hold.quote.at,'fixed');
 assert.equal(compare.state,'unknown');
 assert.ok(compare.plan.retrospective);
 assert.equal(compare.event,null);
 assert.equal(S.matches(compare,'moving',cfg),false);
 const reset=run(compare,compare.quote);
 assert.equal(reset.plan.mode,'moving');
 assert.equal(reset.plan.levels.entry,price(-2));
 assert.equal(reset.event,null);
 // A fixed entry actually observed while watching remains fixed.
 const ref=run(null,q(0,0,{high:60,low:60}),false,start,'fixed');
 const hit=run(ref,q(15,10,{high:Math.max(price(10),60),low:Math.min(price(10),60)}),true,start+15000,'fixed');
 assert.equal(hit.event,'entry');
 assert.ok(S.matches(hit,'moving',cfg));
 assert.equal(hit.plan.levels.entry,x.entry);
}
console.log('Verified moving entries in both directions, tick tiers, room, mode changes, locked exits, freshness and missed trades.');
