'use strict';
let verifiedDay='', dayMode=false, sessions=[], planDate='', currentPlans=[], planFilter=0, syncMessage='', sequence=0, lastCheck=0;
let planSettings={...DayTrade.defaults,...read('stocklens-day-settings',{})};
const findSession=()=>sessions.find(x=>x.day===planDate);
const sideName=x=>x.side>0?'做多':'做空';
const sideMarkup=x=>`<span class="planSide ${x.side>0?'buy':'sell'}">${icon(x.side>0?'uptrend':'downtrend',16)} ${sideName(x)}</span>`;
const dateLabel=d=>dateText(d)+'（'+'日一二三四五六'[new Date(dateText(d).replaceAll('/','-')+'T00:00:00Z').getUTCDay()]+'）';
function planStatus(day){
 const t=new Date(Date.now()+8*3600_000);
 const today=t.toISOString().slice(0,10).replaceAll('-','');
 if(day>today)return '盤前計畫';
 if(day<today)return '歷史計畫';
 if(t.getUTCHours()*60+t.getUTCMinutes()>=800)return '計畫結束';
 return '今日計畫';
}
function headerDate(){
 if(!data)return;
 const s=dayMode&&findSession();
 $('day').textContent=s?dateLabel(s.day):dateLabel(data.day);
 $('scan').textContent=s?'依據 '+dateText(s.base)+' 收盤資料':'已掃描 '+int(rows.length)+' 檔上市證券';
}
function switchSection(destination){
 dayMode=destination==='intraday';
 $('intraday').classList.toggle('active',dayMode);
 $('screenerPanel').hidden=dayMode;
 $('dayView').hidden=!dayMode;
 if(dayMode){
  watch=false;
  $('home').classList.remove('active');$('saved').classList.remove('active');
  $('title').textContent='每日當沖';
  $('cards').hidden=true;
  renderPlans();
  if(data && (Date.now()-lastCheck>300000 || !verifiedDay&&!syncMessage))loadPlanDays();
 }else{Live.sync();Live.paint();navigate(destination==='saved')}
 headerDate();
 try{history.replaceState(null,'',destination==='home'?location.pathname+location.search:'#'+(dayMode?'daytrade':'saved'))}catch{}
}
async function loadPlanDays(force=false){
 if(!data)return;
 const snapshot=data, id=++sequence;
 verifiedDay='';
 const base=await SessionData.initial(snapshot);
 if(id!==sequence || snapshot!==data)return;
 const keepDate=planDate && planDate!==sessions.at(-1)?.day;
 sessions=base;
 if(!keepDate||!findSession())planDate=sessions.at(-1)?.day||'';
 syncMessage='';
 if(dayMode)renderPlans();
 if(window.offlineData || !dayMode&&!force)return;
 lastCheck=Date.now();
 try{
  const {sessions:updated,confirmed}=await SessionData.refresh(snapshot,sessions);
  if(id!==sequence||snapshot!==data)return;
  const useLatest=!planDate||planDate===sessions.at(-1)?.day;
  sessions=updated;verifiedDay=confirmed;
  if(useLatest||!findSession())planDate=updated.at(-1)?.day||'';
  if(confirmed!==planDate && planDate===Signals.day(Date.now()))syncMessage='證交所尚未提供這個交易日的當沖資格。';
  if(force&&planDate)toast('當沖名單已核對至 '+dateText(confirmed));
 }catch{
  if(id!==sequence||snapshot!==data)return;
  syncMessage='無法即時核對當沖資格，沿用已儲存的交易日名單。請向券商確認當日限制。';
 }
 if(dayMode)renderPlans();
}
function visiblePlans(){
 return currentPlans.filter(x=>!planFilter||x.side===planFilter);
}
function renderPlans(){
 if(!dayMode)return;
 const s=findSession();
 currentPlans=DayTrade.plans(data,s,planSettings);
 $('datePlan').innerHTML=sessions.length?[...sessions].reverse().map(p=>`<option value="${p.day}" ${p.day===planDate?'selected':''}>${dateText(p.day)}</option>`).join(''):'<option>查詢交易日</option>';
 $('datePlan').disabled=!s;
 $('sidePlan').value=String(planFilter);
 for(const side of [1,-1]){
  const btn=$(side===1?'longPlan':'shortPlan');
  btn.setAttribute('aria-pressed',String(planFilter===side));
  btn.querySelector('strong').innerHTML=currentPlans.filter(x=>x.side===side).length+' <small>檔</small>';
 }
 const display=visiblePlans();
 $('planExport').disabled=!display.length;
 $('planCount').textContent=display.length+' 檔';
 const live=Live.sync();
 $('dayStatus').hidden=!!s && !syncMessage && !!currentPlans.length && !window.offlineData;
 $('dayStatus').textContent=syncMessage||(s?planStatus(s.day)+'　觸發價依前一交易日計算。'+(window.offlineData?'離線快照不提供盤中監看。':''):'');
 $('dayStatus').classList.toggle('stale',!!syncMessage||!!s&&planStatus(s.day)==='歷史計畫');
 headerDate();
 if(!display.length){
  $('dayTable').innerHTML='<div class="noPlan">'+icon('search',30)+'<p>'+(s?'這個日期和條件下沒有符合的標的。':(syncMessage?'暫無可驗證的交易日，請更新資料。':'正在讀取交易日與當沖資格…'))+'</p>'+(s?'<button class="btn" id="editPlan">調整當沖條件</button>':'')+'</div>';
  if($('editPlan'))$('editPlan').onclick=configurePlan;
  Live.paint();
  return;
 }
 $('dayTable').classList.toggle('withQuotes',live);
 $('dayTable').innerHTML=`<div class="planGrid planHeaders"><span></span><span>股票名稱</span><span>方向</span><span>${live?'最新報價':'量比'}</span><span>${live?'盤中訊號':'近 20 日走勢'}</span><span>觸發進場價</span><span>停利出場價</span><span>停損出場價</span><span>${live?'前日量比':'報酬風險比'}</span></div>`+
 display.map(x=>`<div class="planGrid planRow" data-plan="${x.code}">
 ${bookmark(x)}
 <button class="stock">${esc(x.name)}<small>${x.code}</small></button>
 ${sideMarkup(x)}
 ${live?`<span class="liveQuote" id="price-${x.code}"></span><span class="liveSignal" id="signal-${x.code}"></span>`:
 `<span class="planVol"><small>量比 </small>${fixed(x.ratio)} 倍</span>
 <span class="planSpark">${spark(x).replaceAll('line'+x.code,'dayLine'+x.code)}</span>`}
 <span class="pEntry"><small>進場價</small>${fixed(x.entry)}</span>
 <span class="pTarget"><small>停利價</small>${fixed(x.target)}</span>
 <span class="pStop"><small>停損價</small>${fixed(x.stop)}</span>
 <span class="pRisk">${fixed(live?x.ratio:x.rr)} 倍</span>
 ${icon('right',17)}</div>`).join('');
 Live.paint();
}
function displayPlan(x){
 const s=findSession(),long=x.side>0;
 const ref=long?'最高':'最低';
 const action=long?'買進':'先賣出';
 const exit=long?'賣出':'買回';
 const gap=long?'高於':'低於';
 const explanation=long?'紅 K，收盤高於 5 日均線，收在當日區間上方 35%':'黑 K，收盤低於 5 日均線，收在當日區間下方 35%';
 const n=(x.entry-x.stop)*x.side*1000, gain=(x.target-x.entry)*x.side*1000;
 show(`${esc(x.name)} <small>${x.code}</small> <span id="planSave">${bookmark(x)}</span>`,
 `<div class="inside planDetail">
 <div class="planDetailHead">${sideMarkup(x)} <b>${dateLabel(s.day)} ${planStatus(s.day)}</b></div>
 ${Live.hasQuotes()?`<div id="liveDetail" data-key="${esc(Live.key(x))}"></div>`:''}
 <div class="exitCards">
 <div><small>觸發進場價</small><b>${fixed(x.entry)}</b></div>
 <div><small>停利出場價</small><b>${fixed(x.target)}</b></div>
 <div><small>停損出場價</small><b>${fixed(x.stop)}</b></div></div>
 <h3>進出場條件</h3>
 <ol><li>${long?'突破':'跌破'}前日${ref}價 ${fixed(long?x.high:x.low)} 一檔，觸及 ${fixed(x.entry)} 才考慮${action}。開盤已${gap}觸發價時跳過，未觸價則不進場。</li>
 <li>進場後，價格觸及停利或停損任一價位就${exit}。若兩者都沒有觸及，最晚於 13:20 平倉。每檔每日只規劃一次，不留倉。</li>
 <li>${long?'先核對現股當沖資格、資金與券商規定。':'已排除公告暫停先賣後買標的，仍須核對券商可用額度及當日交易限制。'}</li></ol>
 <div class="facts">${[['每張預估獲利',int(gain)+' 元'],['每張預估損失',int(n)+' 元'],['報酬風險比',fixed(x.rr)+' 倍']].map(([l,v])=>'<div><span>'+l+'</span><b>'+v+'</b></div>').join('')}</div>
 <p class="sub">按 1,000 股、恰好在觸發及出場價成交試算，未計稅費及滑價。停損可能無法按指定價格成交，實際損失可能更大。</p>
 <h3>為何入選 <small>截至 ${dateText(s.base)}</small></h3>
 <p>${explanation}。收盤 ${fixed(x.close)} 元，5 日均線 ${fixed(x.ma5)} 元。成交 ${int(x.volume/1000)} 張，為此前 20 日均量的 ${fixed(x.ratio)} 倍。</p>
 <p>14 日平均真實波幅為 ${fixed(x.atr)} 元，占收盤價 ${fixed(x.atr/x.close*100)}%。停損距離為波幅的 ${planSettings.atr} 倍，至少兩個升降單位。停利距離預設為實際停損距離的 ${planSettings.reward} 倍。</p>
 ${candles(x)}
 <p class="risk">報價可能延遲或中斷，訊號不代表已成交。請依券商行情與實際部位判斷風險。</p>
 </div>`,'stockDetail');
 Live.paint();
}
function configurePlan(){
 const specs=[
  ['lots','前日最低成交量','張',1,1000000,1],
  ['ratio','最低量比','倍',0.1,100,0.1],
  ['limit','每個方向最多','檔',1,30,1],
  ['atr','停損距離','倍 ATR',0.1,2,0.05],
  ['reward','目標報酬風險比','倍',1,5,0.1]
 ];
 show('當沖策略設定',`<form id="planForm"><div class="inside"><p class="sub">依前一交易日量價計算。調整後會重算所有當沖計畫。</p>
 ${specs.map(([key,title,unit,min,max,step])=>`<label class="planField"><b>${title}</b><input required name="${key}" type="number" min="${min}" max="${max}" step="${step}" value="${planSettings[key]}"><span>${unit}</span></label>`).join('')}
 <p class="sub">當沖資格、波動區間、前高與前低突破規則固定。若可用報酬空間不足，該股票不列入。</p></div>
 <div class="modalFoot"><button type="button" id="defaults">恢復預設值</button><button class="btn" type="button" data-close>取消</button><button class="btn primary">套用設定</button></div></form>`,'config');
 $('defaults').onclick=()=>Object.entries(DayTrade.defaults).forEach(([key,value])=>$('planForm').elements[key].value=value);
 $('planForm').onsubmit=e=>{
  e.preventDefault();
  planSettings=Object.fromEntries(Array.from(new FormData(e.target),([key,value])=>[key,+value]));
  save('stocklens-day-settings',planSettings);$('modal').close();renderPlans();toast('已重新計算當沖標的');
 };
}
function planGuide(){
 show('當沖規則',`<div class="inside guide">
 <h3>計畫日期與當沖資格</h3>
 <p>選擇交易日，查看做多或做空候選。價格僅使用該日之前的日 K 線，計畫在當天收盤後失效。可查閱最近儲存的 7 個計畫日，歷史名單僅供研究，並非實際交易績效。</p>
 <p>依證交所 TWTB4U 當日沖銷交易標的名單，做空另排除暫停先賣後買的證券。檢查除權息預告 TWT48U 或除權息結果 TWT49U，排除計畫日除權息股票。臨時處置、停牌及券商限制仍以實際公告為準。</p>
 <h3>選股條件</h3>
 <ul><li>限上市股票，排除存託憑證。近期有連續 21 個交易日的行情，前日收盤至少 10 元，成交至少 ${int(planSettings.lots)} 張。前日之前的 20 日均量至少 1,500 張，量比至少 ${planSettings.ratio} 倍。</li>
 <li>真實波幅取最高價與前收價中較高者，減去最低價與前收價中較低者。近 14 日平均真實波幅（ATR）占前日收盤的 2% 至 9%。</li>
 <li>做多須前一日收紅 K、收盤高於 5 日均線且位在當日高低區間上方 35%。做空須收黑 K、收盤低於 5 日均線且位在下方 35%。</li>
 <li>依成交量除以前 20 日均量的量比排序，每個方向最多 ${planSettings.limit} 檔。沒有符合標準的股票時不補足名額。</li></ul>
 <h3>計算價格與退出規則</h3>
 <p>做多取前高再上一檔，做空取前低再下一檔。停損距離設定為 ${planSettings.atr} 倍 ATR，至少兩檔，停利距離為實際停損距離的 ${planSettings.reward} 倍。各價位往外對齊台股升降單位，若超過以前收估算的 ±10% 範圍則排除。</p>
 <p>開盤跳空越過觸發價就跳過。13:20 以後不進場，已進場者觸及任一出場條件或到 13:20 即平倉。若券商截止時間更早，依券商規定辦理。網站無法得知你的實際部位，也不會替你下單。</p>
 <h3>即時訊號怎麼看</h3>
 <p>僅使用計畫日相同的證交所名單。若重新核對失敗，沿用已儲存的當日名單並顯示警示。台北時間 09:00 至 13:20 在前景開啟「每日當沖」，網站每 15 秒向證交所及鉅亨網查詢，逐檔採用時間較新的有效報價。任一來源中斷會降低重試頻率。每檔價格下方可查看報價時間，個股詳情會標示來源。這是可能延遲的行情快照，兩次查詢間可能漏掉觸價。若資料超過 90 秒、缺漏或與前收不符，該檔會暫停提示。請以券商行情為準。</p>
 <ul><li>距離進場價在 0.5% 內會顯示「接近進場」。持續監看期間，首度觸價且最新報價仍達進場門檻，才提示「進場觸發」。若開盤跳空越過進場價，當天直接略過。</li>
 <li>初次載入、恢復監看或價格已退回時，先前觸價顯示「曾觸進場價」，不補發進場提示。觸價後，依報價和新增的日內高低點判斷停利及停損。區間無法判定先後時會標記「順序待確認」，請查閱分時明細。</li>
 <li>「提示音」預設關閉，開啟時會試響一次。後續僅提示新的進場、停利、停損，以及 13:20 尚未觀察到出場的計畫。即使篩選單一方向，仍會監看全部候選。紀錄只保留於本頁，重新載入後清空。</li>
 <li>離開分頁、鎖定螢幕、按下暫停或失去連線會停止監看。瀏覽器休眠、靜音或網路問題可能導致漏訊，請自行設定平倉提醒。</li></ul>
 <p class="risk">當沖涉及高風險，試算未計交易成本，停損不保證成交。請確認日期、交易資格與市場狀況。</p></div>`,'help');
}
function planCSV(){
 const s=findSession();
 if(!s)return;
 const rows=[['計畫交易日','行情基準日','股票代號','股票名稱','方向','觸發進場價','停利出場價','停損出場價','最晚平倉','量比','ATR14','報酬風險比','進場條件'],
 ...visiblePlans().map(x=>[dateText(s.day),dateText(s.base),x.code,x.name,sideName(x),x.entry,x.target,x.stop,'13:20',x.ratio.toFixed(2),x.atr.toFixed(2),x.rr.toFixed(2),x.side>0?'突破前高一檔，跳空越過不追':'跌破前低一檔，跳空越過不追'])];
 if(Live.hasQuotes()){
  rows[0].push('最近報價','報價時間（台北）','盤中訊號','報價來源');
  visiblePlans().forEach((x,i)=>rows[i+1].push(...Live.csv(x)));
 }
 const csv=rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
 a.download='tw_daytrade_'+s.day+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 toast('已匯出 '+(rows.length-1)+' 檔當沖計畫');
}
$('dayRules').onclick=planGuide;
$('datePlan').onchange=e=>{planDate=e.target.value;renderPlans()};
$('sidePlan').onchange=e=>{planFilter=+e.target.value;renderPlans()};
$('planExport').onclick=planCSV;
for(const btn of document.querySelectorAll('[data-filter]'))btn.onclick=()=>{
 planFilter=planFilter===+btn.dataset.filter?0:+btn.dataset.filter;renderPlans();
};
$('dayTable').onclick=e=>{
 if(e.target.closest('[data-save]'))return;
 const code=e.target.closest('[data-plan]')?.dataset.plan;
 if(code)displayPlan(currentPlans.find(p=>p.code===code));
};
$('home').onclick=()=>switchSection('home');
$('saved').onclick=()=>switchSection('saved');
$('intraday').onclick=()=>switchSection('intraday');
$('settings').onclick=()=>dayMode?configurePlan():configure();
$('help').onclick=()=>dayMode?planGuide():guide();
function useHash(){
 switchSection(location.hash==='#daytrade'?'intraday':location.hash==='#saved'?'saved':'home');
}
addEventListener('hashchange',useHash);
useHash();
start();
