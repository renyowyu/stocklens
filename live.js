'use strict';
/* A foreground-only monitor. It never reads positions or sends orders. */
const Live=(()=>{
 const interval=15_000, timeout=18_000;
 const records=new Map(), events=[];
 const sources=location.origin==='https://renyowyu.github.io'?['TWSE','cnYes']:['cnYes'];
 const retryAt={TWSE:0,cnYes:0};
 const sourceLabel=q=>q.source==='TWSE'?'證交所':'鉅亨網';
 let sessionKey='',generation=0,request=null,nextPoll=0,failures=0;
 let paused=false,mode='',checkedAt=0,clock=null,audio=null,sound=false;
 let entryMode=read('stocklens-entry-mode','moving')==='fixed'?'fixed':'moving';
 // A moving price and an edit to the risk settings must not create a new position.
 const key=x=>[planDate,x.code,x.side,x.close,x.entry].join('/');
 const get=x=>records.get(key(x));
 // A previously checked TWSE list can only be used for that exact trading date.
 const eligible=()=>verifiedDay===planDate || (!verifiedDay && !!syncMessage && findSession()?.day===Signals.day(Date.now()));
 const active=()=>dayMode && !window.offlineData && !!findSession() && !!currentPlans.length;
 const running=()=>active() && !paused && !document.hidden && eligible() && navigator.onLine &&
   Signals.phase(planDate,Date.now())==='open';
 const hasQuotes=()=>mode==='open'||mode==='closed'&&currentPlans.some(x=>get(x)?.quote);
 const log=()=>events.filter(e=>currentPlans.some(x=>key(x)===e.key));
 function putText(node,text){
  if(node.textContent!==String(text))node.textContent=text;
 }
 function putHTML(node,html){
  if(node._rendered!==html){node.innerHTML=html;node._rendered=html}
 }
 const titles={room:'空間不足',missed:'已越過目標',watch:'等待突破',near:'接近進場',gap:'跳空略過',entry:'進場觸發',seen:'曾觸進場價',
   profit:'觸及停利',stop:'觸及停損',uncertain:'順序待確認',unknown:'順序待確認',time:'時間出場'};
 // Store only tab-local observations from this trading date. Rebuild prices
 // from validated inputs on reload instead of trusting persisted targets.
 const cacheKey='stocklens-triggers-v1';
 function remember(){
  if(mode!=='open')return;
  try{
   const saved={};
   for(const [k,r] of records){
    if(!k.startsWith(planDate+'/') || !r.signal)continue;
    const {state,quote,changedAt,plan}=r.signal;
    saved[k]={state,quote,changedAt,plan};
   }
   sessionStorage.setItem(cacheKey,JSON.stringify(saved));
  }catch{}
 }
 function restore(x,value,now){
  const {state,quote,changedAt,plan:p}=value||{};
  if(!p||!quote||!['moving','fixed'].includes(p.mode)||!Object.hasOwn(titles,state)||state==='time')return;
  if(!['TWSE','cnYes'].includes(quote.source)||!Signals.parse({...quote,code:x.code},x,planDate,now,'TWSE'))return;
  if(!Number.isInteger(p.trail)||p.trail<1||p.trail>10||!Number.isFinite(p.atr)||p.atr<.1||p.atr>2||
     !Number.isFinite(p.reward)||p.reward<1||p.reward>5)return;
  if(![changedAt,p.at].every(t=>Number.isSafeInteger(t)&&t>0&&t<=quote.at&&Signals.phase(planDate,t)==='open'))return;
  const fixed=p.mode==='fixed';
  if(!fixed&&(!Number.isFinite(p.anchor)||p.anchor<quote.low||p.anchor>quote.high))return;
  const levels=fixed?DayTrade.levels(x.high,x.low,x.close,x.atr,x.side,p):DayTrade.trailing(x,p.anchor,p);
  if(!levels&&state!=='room'||state==='room'&&levels)return;
  if(levels&&['entry','stop','target'].some(k=>levels[k]!==p.levels?.[k]))return;
  const plan={mode:p.mode,atr:p.atr,reward:p.reward,trail:p.trail,levels,at:p.at,anchor:fixed?undefined:p.anchor};
  if(fixed && p.retrospective===true && state!=='gap')plan.retrospective=true;
  const signal={quote,state,changedAt,plan,event:null};
  records.set(key(x),{quote,signal,generation:-1,issue:''});
 }
 function reconcile(){
  const now=Date.now();
  let saved={},changed=false;
  try{saved=JSON.parse(sessionStorage.getItem(cacheKey))||{}}catch{}
  for(const x of currentPlans){
   if(!get(x))restore(x,saved[key(x)],now);
   const r=get(x);
   if(!r || Signals.matches(r.signal,entryMode,planSettings)||!running()||r.issue||r.generation!==generation||!Signals.fresh(r.quote,now))continue;
   r.signal=Signals.follow(x,null,r.quote,now,false,entryMode,planSettings);
   changed=true;
  }
  if(changed)remember();
 }
 function pricing(x){
  const live=hasQuotes(),r=live?get(x):null;
  // After the cutoff the mode switch only sets the next session's preference.
  const s=mode==='closed'||Signals.matches(r?.signal,entryMode,planSettings)?r?.signal:null;
  const p=s?.plan;
  const base=p||Signals.fixedPlan(x,planSettings,null);
  const waiting=mode==='open' && entryMode==='moving' && !p;
  const gap=s?.state==='gap',locked=!gap&&!p?.retrospective&&Signals.locked(s);
  const inactive=p?.mode==='moving' && (!running()||r.issue||r.generation!==generation||!Signals.fresh(r.quote,Date.now()));
  const label=gap?'跳空略過':p?.retrospective?'先前已觸價':s?.state==='missed'?'已越過目標':locked?'已鎖定':
      live&&mode==='closed'?'監看結束':waiting?'等候報價':inactive?'暫停更新':!base.levels?'空間不足':
      base.mode==='moving'?'移動中':'盤前固定';
  return {...base,mode:waiting?'moving':base.mode,levels:waiting?null:base.levels,locked,gap,label};
 }
 function paintPrices(x,d){
  const p=pricing(x),row=$('entry-'+x.code);
  if(row){
   const info=p.gap?'盤前參考':p.locked?'已鎖定':p.mode==='moving'?'移動進場':'固定進場';
   const inactive=['idle','warn'].includes(d.style)||p.gap||!p.levels;
   row.closest('.planRow').classList.toggle('pricesDimmed',inactive);
   for(const [field,caption] of [['entry',info],['target','停利價'],['stop','停損價']]){
    const node=$(field+'-'+x.code),price=p.levels?fixed(p.levels[field]):'—';
    const hint=p.mode==='moving'?'盤前 '+fixed(x[field]):field==='entry'?p.label:'';
    putHTML(node,'<small>'+caption+'</small><span>'+price+'</span>'+(hint?'<em>'+hint+'</em>':''));
    node.title=(p.mode==='moving'?'盤中移動':'盤前固定')+' · '+p.label+(p.mode==='moving'&&p.at?' · 設價 '+Signals.time(p.at):'');
   }
   row.classList.toggle('locked',p.locked);
  }
  const panel=$('planFigures');
  if($('modal').open && panel?.dataset.key===key(x))putHTML(panel,planFigures(x,p));
 }
 function updateChoice(enabled){
  const visible=enabled && mode!=='history';
  const moving=visible && entryMode==='moving';
  $('entryChoice').hidden=!visible;
  $('movingEntry').setAttribute('aria-pressed',String(moving));
  $('fixedEntry').setAttribute('aria-pressed',String(!moving));
  const steps=planSettings.trail;
  const ended=enabled && mode==='closed';
  $('entryLabel').hidden=visible;
  const rule=moving?'做多等反彈 '+steps+' 檔，做空等回落 '+steps+' 檔':'突破前高才做多，跌破前低才做空';
  putText($('entryRule'),rule);
  putText($('entryTip'),ended?'目前顯示'+(hasQuotes()?'本分頁最後收到的價位':'盤前價')+'。切換模式會在下次盤中監看時生效。':
    moving&&mode==='before'?'目前顯示盤前價。09:00 起收到有效報價後，才會開始調整。':
    moving?'依監看期間的新低或新高調整，觸發後鎖價。最晚 13:20 平倉。':
    '未觸價不進場，跳空越過不追價。已進場者最晚 13:20 平倉。');
 }
 for(const [id,value] of [['movingEntry','moving'],['fixedEntry','fixed']]){
  $(id).onclick=()=>{
   if(entryMode===value)return;
   entryMode=value;save('stocklens-entry-mode',entryMode);
   renderPlans();
   const label=value==='moving'?'盤中移動':'盤前固定';
   toast(mode==='closed'?'下次監看將使用「'+label+'」':'已切換為'+label+'，已觸發的價位不變');
  };
 }
 function title(x,state){
  if(state!=='watch')return titles[state];
  if(entryMode==='moving')return x.side>0?'等待反彈':'等待回落';
  return x.side>0?'等待突破':'等待跌破';
 }
 function cancel(){
  generation++;
  request?.abort();request=null;
  nextPoll=0;failures=0;checkedAt=0;
 }
 function describe(x,now){
  const r=get(x),q=r?.quote,s=r?.signal;
  const none=(label,reason,style='idle')=>({q,label,reason,style,sub:'暫停提示'});
  if(mode==='closed'){
   const open=['entry','seen'].includes(s?.state);
   return {q,label:open?titles.time:'監看結束',style:'idle',sub:'截至 13:20',
    reason:'13:20 已到，請確認當沖部位是否已平倉。畫面保留本頁最後取得的報價。'};
  }
  if(paused||document.hidden)return none('已暫停','恢復監看後，會先重新核對報價。');
  if(!navigator.onLine)return none('連線中斷','請檢查網路連線。','warn');
  if(!eligible())return none(syncMessage?'資格未確認':'核對資格中','待證交所當日名單核對成功才啟用訊號。','warn');
  if(r?.generation!==generation)return none('讀取報價中','正在核對交易日、成交價與報價時間。');
  if(r.issue)return none(r.issue,'本次未取得有效報價。若有顯示價位，為先前收到的資料。','warn');
  if(!Signals.fresh(q,now)||!s)return none('報價逾時','報價已超過 90 秒，等待新報價，暫停發出訊號。','warn');
  if(!Signals.matches(s,entryMode,planSettings))return none('等待新報價','收到有效報價後，才會套用變更的進場條件。');
  let style=s.state,sub='',reason='';
  const action=s.plan.mode==='moving'?(x.side>0?'反彈至':'回落至'):(x.side>0?'突破':'跌破');
  const levels=s.plan.levels;
  if(['watch','near'].includes(s.state)){
   sub='距進場 '+fixed(Math.abs(q.last-levels.entry)/levels.entry*100)+'%';
   reason='尚未'+action+'進場價 '+fixed(levels.entry)+' 元。'+(s.state==='near'?'目前距進場價在 0.5% 以內。':'');
  }else if(s.state==='room'){
   sub='等待新報價';
   reason='依目前報價試算，至少一個價位超出前收 ±10% 的估計價格範圍，暫不建立進場條件。';
  }else if(s.state==='missed'){
   sub='當日不追價';
   reason='首次觀察到突破時價格已達停利目標，略過這次進場，不計為獲利。';
  }else if(s.state==='gap'){
   sub='開盤 '+fixed(q.open);
   reason='開盤價 '+fixed(q.open)+' 元已越過進場價，依本日規則跳過，之後不再提示進場。';
  }else if(s.state==='unknown'||s.state==='uncertain'){
   sub='請核對分時';
   reason=s.state==='unknown'?'報價區間涵蓋停利及停損價，無法確認先後，不推算出場結果。':
    '區間內進場與停損價皆曾觸及，無法確認先後，請查閱券商分時明細。';
  }else if(s.state==='seen'){
   sub='非新進場';
   reason='日內報價曾觸及進場價。可能發生於開始監看前、報價中斷期間，或價格已回落。請勿視為新進場通知。';
  }else{
   sub=Signals.time(s.changedAt)+' 觀察';
   const level=s.state==='profit'?levels.target:s.state==='stop'?levels.stop:levels.entry;
   reason='在 '+Signals.time(s.changedAt)+' 的報價中觀察到'+title(x,s.state)+'（'+fixed(level)+' 元）。報價時間不代表實際觸價時間。';
  }
  let label=title(x,s.state);
  if(s.state==='entry' && (now-s.changedAt>60_000||x.side*(q.last-levels.entry)<0)){
   label='已觸進場價';style='seen';
   reason+=' 本次觸發已記錄，請勿視為再次進場提示。';
  }
  return {q,style,label,sub,reason};
 }
 function badge(d){
  return '<span class="signalTag '+d.style+'">'+d.label+'</span>';
 }
 function paintRow(x,now){
  const d=describe(x,now),q=d.q,price=$('price-'+x.code),signal=$('signal-'+x.code);
  if(price && signal){
   putHTML(price,q?'<b>'+fixed(q.last)+'</b><span class="quoteTime"><small>'+Signals.time(q.at)+'</small><span>'+sourceLabel(q)+'</span></span>':'<b>—</b><small>尚無報價</small>');
   price.classList.toggle('inactive',['idle','warn'].includes(d.style));
   price.title=q?sourceLabel(q)+' · 台北時間 '+Signals.time(q.at)+' · '+Math.max(0,Math.floor((now-q.at)/1000))+' 秒前':'';
   putHTML(signal,badge(d)+'<small>'+d.sub+'</small>');
   signal.title=d.reason;
  }
  paintPrices(x,d);
  const detail=$('liveDetail');
  if($('modal').open && detail?.dataset.key===key(x)){
   const age=q?Math.max(0,Math.floor((now-q.at)/1000)):0;
   putHTML(detail,'<div>'+badge(d)+(q?'<b>'+fixed(q.last)+' 元</b><span>'+Signals.time(q.at)+' · <span id="quoteAge"></span> 秒前</span>':'')+'</div>'+
    '<p>'+d.reason+'</p>'+(q?'<div class="dayPrices">開 '+fixed(q.open)+'　高 '+fixed(q.high)+'　低 '+fixed(q.low)+'</div>':'')+
    (q?'<span class="quoteCredit">報價來源　'+sourceLabel(q)+'</span>':'')+
    '<a href="https://www.cnyes.com/twstock/'+x.code+'" target="_blank" rel="noopener noreferrer">鉅亨網分時報價 ↗</a>');
   if(q)putText($('quoteAge'),age);
  }
  return !['warn','idle'].includes(d.style);
 }
 function paint(){
  const enabled=active();
  updateChoice(enabled);
  $('liveBar').hidden=!enabled;
  $('quoteSource').hidden=!dayMode||!!window.offlineData;
  const header=$('statusText');
  if(!enabled){
   if(header)putText(header,dayMode?'當沖計畫':'盤後資料');
   $('status').removeAttribute('data-color');
   return;
  }
  const now=Date.now(), total=currentPlans.length;
  let count=0;
  if(hasQuotes())for(const x of currentPlans)if(paintRow(x,now))count++;
  let state='',caption='',color='idle';
  if(mode==='history'){state='歷史計畫';caption='僅於當日 09:00–13:20 監看，歷史計畫不重播訊號。'}
  else if(mode==='before'){state='尚未開盤';caption='交易日 09:00–13:20 開啟本頁即可監看，報價可能延遲。'}
  else if(mode==='closed'){state='監看結束';caption='已過 13:20，請確認部位。當日不再提示新進場。'}
  else if(paused||document.hidden){state='已暫停';caption='已停止查詢報價與提示。恢復後，先前觸價不會補發通知。'}
  else if(!navigator.onLine){state='網路中斷';color='warn';caption='請確認網路連線。連線恢復後會自動重試。'}
  else if(!eligible()){state=syncMessage?'資格未確認':'核對資格中';color=syncMessage?'warn':'idle';
    caption=syncMessage?'待當沖資格核對成功才啟用，請按右側更新鍵重試。':'正在向證交所核對本日當沖資格。'}
  else if(failures){state='報價中斷';color='warn';caption='本次未取得有效報價，已暫停提示。將自動重試。'}
  else{
   state=checkedAt?(count?'監看中 '+count+' / '+total:'等待有效報價'):'連接報價中';
   color=count?'on':checkedAt?'warn':'idle';
   caption='每 15 秒查詢'+(sources.length>1?'證交所與鉅亨網':'鉅亨網')+'。報價可能延遲，超過 90 秒暫停提示。'+(checkedAt?' 上次查詢 '+Signals.time(checkedAt):'');
  }
  if(header)putText(header,mode==='open'?(paused?'監看暫停':failures?'報價中斷':'盤中報價'):planStatus(planDate));
  $('status').dataset.color=color;
  const status=$('liveStatus');
  if(status.textContent!==state)status.textContent=state;
  status.dataset.color=color;
  putText($('liveCaption'),caption);
  $('liveControls').hidden=!['open','closed'].includes(mode)||mode==='closed'&&!hasQuotes();
  for(const id of ['pauseLive','refreshLive','soundLive'])$(id).hidden=mode!=='open';
  $('refreshLive').disabled=!!request||paused||!navigator.onLine||!eligible()&&!syncMessage;
  $('refreshLive').classList.toggle('loading',!!request);
  const list=log();
  putText($('eventCount'),list.length);
  $('lastSignal').hidden=!list.length||mode==='history';
  if(list.length)putText($('lastSignal'),'最近紀錄　'+list[0].text);
  if($('modal').open&&$('liveHistory'))paintLog(list);
 }
 function chime(){
  if(!sound||!audio||audio.state!=='running')return;
  try{
   const osc=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime;
   osc.frequency.value=740;osc.frequency.setValueAtTime(988,t+.12);
   gain.gain.setValueAtTime(.001,t);gain.gain.exponentialRampToValueAtTime(.08,t+.015);
   gain.gain.exponentialRampToValueAtTime(.001,t+.38);
   osc.connect(gain);gain.connect(audio.destination);osc.start();osc.stop(t+.4);
  }catch{}
 }
 function notify(items,at){
  if(!items.length)return;
  for(const {x,state,q} of items){
   const price=state==='time'?'':(' · 報價 '+fixed(q.last));
   const levels=pricing(x).levels;
   const threshold=state==='time'||!levels?'':' '+fixed(levels[state==='profit'?'target':state]);
   const text=(state==='time'?'13:20:00':Signals.time(q.at))+'　'+x.name+' '+x.code+' '+sideName(x)+' · '+title(x,state)+threshold+price;
   events.unshift({key:key(x),text,at});
  }
  toast(events[0].text+(items.length>1?'，共 '+items.length+' 筆':''));
  chime();
 }
 function paintLog(list){
  putHTML($('liveHistory'),list.length?list.map(e=>'<li>'+esc(e.text)+'<small>本頁收到時間 '+Signals.time(e.at)+'</small></li>').join(''):
    '<p class="sub">尚無新訊號。已發生的觸價可在當沖清單查看。</p>');
 }
 function receive(plans,feeds,now){
  const items=[];
  let valid=0;
  for(const x of plans){
   const k=key(x), r=records.get(k)||{};
   const q=Signals.choose(x,feeds,planDate,now,r.quote);
   const continuous=r.generation===generation && !r.issue;
   r.generation=generation;
   if(!q){
    r.issue=q===null?'報價未確認':'暫無報價';
   }else{
    valid++;
    if(!r.quote||q.at>r.quote.at||q.at===r.quote.at && !Signals.matches(r.signal,entryMode,planSettings)){
     const next=Signals.follow(x,r.signal,q,now,continuous,entryMode,planSettings);
     if(next && next!==r.signal){
      r.signal=next;r.quote=q;r.issue='';
      if(next.event)items.push({x,state:next.event,q});
     }else if(!Signals.fresh(q,now)){
      r.quote=q;r.issue='';
     }else r.issue='報價未確認';
    }else if(q.at===r.quote.at && q.last===r.quote.last){
     r.issue='';
    }
   }
   records.set(k,r);
  }
  if(valid)remember();
  notify(items,now);
  return valid;
 }
 async function readFeed(source,group,signal,date){
  const url=Signals.quoteUrl(group.map(x=>x.code),source);
  const res=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal});
  if(!res.ok)return [];
  const body=await res.json();
  if(source==='TWSE'){
   return body.source==='TWSE' && body.date===date && Array.isArray(body.quotes)?body.quotes:[];
  }
  return body.statusCode===200 && Array.isArray(body.data)?body.data:[];
 }
 async function poll(){
  if(request||!running())return;
  const ac=request=new AbortController(), batch=currentPlans, date=planDate, now=Date.now();
  const token=generation,timer=setTimeout(()=>ac.abort(),timeout);
  let grace;
  nextPoll=now+interval;
  paint();
  try{
   const groups=[];
   for(let i=0;i<batch.length;i+=30)groups.push(batch.slice(i,i+30));
   const feeds={TWSE:new Map(),cnYes:new Map()};
   const available=sources.filter(s=>retryAt[s]<=now);
   const requested=available.length?available:sources;
   function freshCount(source){
    const received=Date.now();
    return batch.filter(x=>Signals.fresh(Signals.parse(feeds[source].get(x.code),x,date,received,source),received)).length;
   }
   async function collect(source){
    await Promise.allSettled(groups.map(async group=>{
     const raw=await readFeed(source,group,ac.signal,date);
     for(const row of raw){
      const code=source==='TWSE'?row?.code:row?.[200010];
      if(typeof code==='string')feeds[source].set(code,row);
     }
    }));
    // One slow source must not hold back an already usable snapshot.
    if(!grace && !ac.signal.aborted && freshCount(source)>=batch.length/2){
     grace=setTimeout(()=>ac.abort(),3000);
    }
   }
   await Promise.all(requested.map(collect));
   if(token!==generation||!running())return;
   checkedAt=Date.now();
   // If the only available feed fails, immediately retry with the backup.
   if(sources.length>1 && requested.length===1 && !freshCount(requested[0]) && !ac.signal.aborted){
    const backup=sources.find(s=>s!==requested[0]);
    requested.push(backup);
    await collect(backup);
    if(token!==generation||!running())return;
    checkedAt=Date.now();
   }
   for(const source of requested){
    retryAt[source]=feeds[source].size?0:checkedAt+60_000;
   }
   // Settings may change during a request without changing the list of symbols.
   failures=receive(currentPlans,feeds,checkedAt)?0:failures+1;
   if(failures)nextPoll=checkedAt+Math.min(60_000,interval*2**(failures-1));
  }finally{
   clearTimeout(timer);clearTimeout(grace);
   if(token===generation){request=null;paint()}
  }
 }
 function sync(){
  const next=active()?Signals.phase(planDate,Date.now()):'';
  if(mode==='open'&&next==='closed'&&sessionKey&&!paused&&!document.hidden && Signals.time(Date.now()).startsWith('13:20:')){
   notify(currentPlans.filter(x=>['seen','entry'].includes(get(x)?.signal?.state)).map(x=>({x,state:'time'})),Date.now());
  }
  mode=next;
  if(mode==='open'||mode==='closed')reconcile();
  const signature=next?[next,eligible(),paused,document.hidden,navigator.onLine,...currentPlans.map(key)].join('|'):'';
  if(signature!==sessionKey){sessionKey=signature;cancel()}
  if(clock!==null && !next){clearInterval(clock);clock=null}
  if(clock===null && next)clock=setInterval(tick,1000);
  if(running() && !request && Date.now()>=nextPoll)poll();
  return hasQuotes();
 }
 function tick(){
  if(document.hidden||!active())return;
  const now=Date.now(),phase=Signals.phase(planDate,now);
  if(phase!==mode){
   renderPlans();
   if(phase==='open' || phase==='history' && planDate===sessions.at(-1)?.day)update(true);
   return;
  }
  if(mode!=='open'||paused)return;
  if(running() && now>=nextPoll && !request)poll();
  else paint();
 }
 $('soundLive').onclick=async()=>{
  if(!sound){
   try{
    audio??=new (window.AudioContext||window.webkitAudioContext)();
    await audio.resume();
    if(audio.state!=='running')throw Error();
   }catch{toast('瀏覽器無法播放提示音，請檢查音訊權限。');return}
  }
  sound=!sound;
  $('soundLive').setAttribute('aria-pressed',String(sound));
  $('soundLive').innerHTML=icon(sound?'sound':'muted',16)+'提示音';
  chime();toast(sound?'提示音已開啟，請保持本頁在前景':'提示音已關閉');
 };
 $('pauseLive').onclick=()=>{
  paused=!paused;
  $('pauseLive').innerHTML=icon(paused?'play':'pause',16)+(paused?'恢復':'暫停');
  $('pauseLive').title=paused?'恢復監看':'暫停監看';
  sync();paint();
 };
 $('refreshLive').onclick=()=>eligible()?poll():loadPlanDays(true);
 $('historyLive').onclick=()=>{
  show('訊號紀錄','<div class="inside"><p class="sub">僅記錄本頁監看期間新增的訊號，包含目前計畫的全部方向。時間採台北時間，重新載入後清空。價格為報價快照，並非成交紀錄。</p><ol id="liveHistory"></ol></div>','help');
  paintLog(log());
 };
 function visibility(){
  if(!dayMode||window.offlineData)return;
  if(document.hidden){cancel();sessionKey='';return}
  renderPlans();
  if(Date.now()-lastCheck>300_000)update(true);
 }
 document.addEventListener('visibilitychange',visibility);
 addEventListener('online',visibility);
 addEventListener('offline',()=>{if(dayMode){sync();paint()}});
 function csv(x){
  const d=describe(x,Date.now());
  const p=pricing(x);
  return [d.q?.last??'',d.q?Signals.time(d.q.at):'',d.label,d.q?sourceLabel(d.q):'',
    p.mode==='moving'?'盤中移動':'盤前固定',p.label,p.mode==='moving'&&p.at?Signals.time(p.at):'',
    p.anchor??'',p.mode==='moving'?p.trail:'',x.entry,x.target,x.stop];
 }
 return {sync,paint,key,hasQuotes,csv,pricing};
})();
