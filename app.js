'use strict';
const $=id=>document.getElementById(id);
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const int=n=>Math.round(n).toLocaleString('en-US');
const signed=(n,places=0)=>n==null?'—':(n>0?'+':'')+n.toLocaleString('en-US',{maximumFractionDigits:places});
const percent=n=>n==null?'—':(n>0?'+':'')+fixed(n)+'%';
const tone=n=>n>0?'up':n<0?'fall':'neutral';
const dateText=d=>d.slice(0,4)+'/'+d.slice(4,6)+'/'+d.slice(6);
const names=['法人同步','投信吃貨','外資大買','軋空潛力'];
function read(k,fallback){try{return JSON.parse(localStorage.getItem(k))??fallback}catch{return fallback}}
function save(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{toast('無法儲存到瀏覽器，變更僅適用本次瀏覽')}}
let data,rows=[],result=[],page=1,perPage=10,active=-1,watch=false,sortKey='score',dir=-1,timer;
let saved=new Set(read('stocklens-saved',[])), settings={...defaults,...read('stocklens-rules',{})};
function toast(msg){
  clearTimeout(timer);$('toast').textContent=msg;$('toast').hidden=false;
  timer=setTimeout(()=>$('toast').hidden=true,3200);
}
function descriptions(){
  return [
    '三大法人合計買超 > '+money(settings.total),
    settings.trust?'投信 > '+int(settings.trust)+' 張、融資減少':'投信買超、融資減少',
    '買超前 '+settings.top+' 名且 > '+money(settings.foreign),
    '券量比 ≥ '+settings.short+'% 且收紅 K'
  ];
}
function money(v){return v>=10000?+(v/10000).toFixed(4)+' 億':int(v)+' 萬'}
function drawCards(){
  const counts=screen(rows,settings);
  $('cards').innerHTML=strategies.map((label,i)=>`<button class="card c${i}" data-strategy="${i}" aria-pressed="${active===i}">
  ${illustration(i)}<strong>${label}</strong>
  <span class="metric">${counts[i]}<small>檔</small></span>
  <span class="caption">${descriptions()[i]}</span></button>`).join('');
}
function syncSaved(){
  $('savedCount').textContent=saved.size||'';
  $('savedCount').hidden=!saved.size;
}
function navigate(isWatch){
  watch=isWatch;
  $('home').classList.toggle('active',!watch);
  $('saved').classList.toggle('active',watch);
  $('title').textContent=watch?'自選清單':'台股選股雷達';
  $('result').textContent=watch?'追蹤股票':'選股結果';
  $('cards').hidden=watch;
  clearFilters();
}
function clearFilters(){
  active=-1;$('query').value='';$('rating').value='';render();
}
function bookmark(x){
 return `<button class="mark ${saved.has(x.code)?'marked':''}" aria-label="${saved.has(x.code)?'移除自選':'加入自選'} ${esc(x.name)}" data-save="${x.code}" aria-pressed="${saved.has(x.code)}">${icon('bookmark',19)}</button>`;
}
function toggle(code){
 const add=!saved.has(code);
 if(add)saved.add(code);else saved.delete(code);
 toast(add?'已加入自選清單':'已從自選清單移除');
 save('stocklens-saved',[...saved]);syncSaved();render(false);
 if(dayMode)renderPlans();
 if($('modal').open&&$('planSave'))$('planSave').innerHTML=bookmark(rows.find(x=>x.code===code));
 if($('modal').open&&$('detailSave'))$('detailSave').innerHTML=bookmark(rows.find(x=>x.code===code));
}
function badge(i){return `<span class="tag c${i}" title="${strategies[i]}">${names[i]}</span>`}
function spark(x){
 const values=x.bars.slice(-20).map(b=>b[4]);
 if(values.length<2)return '—';
 const lo=Math.min(...values),range=Math.max(...values)-lo;
 const color=tone(last(values)-values[0]),id='line'+x.code;
 const pts=values.map((v,i)=>[i*106/(values.length-1),range?31-(v-lo)*28/range:17].map(n=>n.toFixed(1)).join(',')).join(' ');
 return `<svg class="spark ${color}" aria-label="近 ${values.length} 日收盤價走勢" viewBox="-2 0 110 38"><defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".19"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><polygon points="0,38 ${pts} 106,38" fill="url(#${id})"/><polyline points="${pts}" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2" fill="none"/></svg>`;
}
function grade(x){
 if(x.level==null)return '<span class="sub">資料不足</span>';
 const level=x.level;
 const stars=level<2?'<span class="fall">'+symbols[level]+'</span>':Array.from({length:3},(_,i)=>`<span class="${i<level-1?'gold':'dim'}">${icon('star',16)}</span>`).join('');
 return `<div class="grade" title="${x.score} 分"><span class="stars">${stars}</span><span>${labels[level]}</span></div>`;
}
const columns=[['',''],['股票名稱','code'],['收盤價','close'],['漲跌幅','change'],['成交量 (張)','vol'],['近 20 日走勢',''],['命中策略','hits'],['技術評分','score'],['','']];
function rowHTML(x){
 return `<tr data-code="${x.code}"><td>${bookmark(x)}</td>
 <td><button class="stock" data-open="${x.code}">${esc(x.name)}<small>${x.code}</small></button></td>
 <td class="price">${fixed(x.close)}</td><td class="change ${tone(x.change)}">${percent(x.change)}</td>
 <td class="volume" title="${int(x.vol)} 股">${int(x.vol/1000)}</td>
 <td class="chartCell">${spark(x)}</td>
 <td><div class="tags">${x.hits.map(badge).join('')||'—'}</div></td>
 <td>${grade(x)}</td><td class="chev">${icon('right',17)}</td></tr>`;
}
function render(reset=true){
 if(!data)return;
 if(reset)page=1;
 document.querySelectorAll('.card').forEach((el,i)=>el.setAttribute('aria-pressed',String(i===active)));
 const q=$('query').value.trim().toLowerCase(),rating=$('rating').value;
 result=rows.filter(x=>(watch?saved.has(x.code):active>=0?x.hits.includes(active):x.hits.length>0)
   &&(!q||(x.code+x.name.toLowerCase()).includes(q))&&(!rating||(x.level??-1)===+rating));
 const val=x=>sortKey==='hits'?x.hits.length:sortKey==='code'?+x.code:x[sortKey];
 result.sort((a,b)=>{
  const u=val(a),v=val(b);
  if(u==null&&v!=null)return 1;if(v==null&&u!=null)return -1;
  return dir*(u-v)||b.hits.length-a.hits.length||b.vol-a.vol;
 });
 const pages=Math.ceil(result.length/perPage);
 page=Math.max(1,Math.min(page,pages));
 $('count').textContent=result.length+' 檔';
 $('activeFilters').hidden=active<0;
 $('activeFilters').innerHTML=active>=0?`<button class="tag c${active}" id="removeFilter">${strategies[active]} ${icon('close',15)}</button><button id="reset">清除篩選</button>`:'';
 $('thead').innerHTML='<tr>'+columns.map(([title,key])=>{
  const selected=sortKey===key;
  return `<th ${selected?'aria-sort="'+(dir===1?'ascending':'descending')+'"':''}>${key?`<button data-sort="${key}" class="${selected?'chosen':''}">${title}${icon(selected?'down':'sort',15)}</button>`:title}</th>`;
 }).join('')+'</tr>';
 $('list').innerHTML=result.slice((page-1)*perPage,page*perPage).map(rowHTML).join('');
 $('empty').hidden=!!result.length;
 const none=watch&&!saved.size;
 const other=q&&rows.find(x=>x.code===q||x.name.toLowerCase()===q);
 $('empty').innerHTML=icon(none?'bookmark':'search',32)+`<h3>${none?'尚未加入自選股票':'沒有符合條件的股票'}</h3><p>${none?'點選股票旁的書籤，即可在這裡追蹤。':'請調整篩選條件或搜尋其他股票。'}</p><button class="btn" id="recover">${none?'前往選股雷達':'清除篩選'}</button>`;
 if(!result.length&&other){
  $('empty').innerHTML=icon('search',32)+'<h3>'+esc(other.name)+' '+other.code+' 不在目前清單中</h3><p>可直接查看這檔股票的行情與評分。</p><button class="btn" data-code="'+other.code+'">查看個股</button>';
 }
 $('export').disabled=!result.length;
 $('pager').hidden=!pages;
 let links='';
 for(let i=1;i<=pages;i++){
  if(i===1||i===pages||Math.abs(page-i)<=1||page<=3&&i<=4||page>=pages-2&&i>=pages-3)links+=`<button data-page="${i}" class="${page===i?'current':''}">${i}</button>`;
  else if(i===page-2||i===page+2)links+='<span>…</span>';
 }
 $('pager').innerHTML=`<span>顯示 ${(page-1)*perPage+1}–${Math.min(page*perPage,result.length)} 檔，共 ${result.length} 檔</span><div><button aria-label="上一頁" data-page="${page-1}" ${page===1?'disabled':''}>${icon('left',16)}</button>${links}<button aria-label="下一頁" data-page="${page+1}" ${page>=pages?'disabled':''}>${icon('right',16)}</button></div>`;
}
function exportCSV(){
 const header=['股票代號','股票名稱','收盤價','漲跌幅','成交量(股)','命中策略','外資買賣超(張)','投信買賣超(張)','自營商買賣超(張)','融資變化(張)','融券變化(張)','技術評分','分析摘要'];
 const lines=result.map(x=>[x.code,x.name,x.close,percent(x.change),x.vol,x.hits.map(i=>strategies[i]).join('、'),...[0,1,2].map(i=>x.inst?x.inst[i]/1000:''),x.finance,x.shortDiff,x.level==null?'資料不足':symbols[x.level]+' '+labels[x.level],x.details.map(s=>s.name+' '+s.value+' '+s.reason+' ('+signed(s.points)+')').join('；')]);
 const content=[header,...lines].map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob(['\ufeff',content],{type:'text/csv;charset=utf-8'}));
 a.download='tw_stock_screener_'+data.day+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 toast('已匯出 '+result.length+' 檔股票');
}
function show(title,body,kind){
 const modal=$('modal');modal.className=kind;
 $('modalContent').innerHTML=`<div class="modalHead"><h2 id="modalTitle">${title}</h2><button class="close" aria-label="關閉" data-close>${icon('close',22)}</button></div>${body}`;
 if(!modal.open)modal.showModal();modal.scrollTop=0;
}
function configure(){
 const fieldsByKey={total:'三大法人合計買超金額下限',trust:'投信買超張數下限',foreign:'外資買超金額下限',top:'外資買超排名上限',short:'券量比下限'};
 const input=(key,unit,min=0,max=9999999)=>`<label><input aria-label="${fieldsByKey[key]}" name="${key}" type="number" required min="${min}" max="${max}" step="${key==='short'?0.1:1}" value="${settings[key]}">${unit}</label>`;
 const fields=[
  '外資、投信、自營商皆買超，合計金額大於 '+input('total','萬元'),
  '融資餘額減少，投信買超大於 '+input('trust','張'),
  '外資買超金額前 '+input('top','名',1,2000)+'，且大於 '+input('foreign','萬元'),
  '當日收紅 K，融券餘額占成交量至少 '+input('short','%',0.1,100000)
 ];
 show('策略設定',`<form id="rules"><div class="inside"><p class="sub">四套策略同時執行，符合任一條件即入選。</p>
 ${fields.map((f,i)=>`<section><h3 class="c${i}">${strategies[i]}</h3><div class="fields">${f}</div></section>`).join('')}
 <p class="sub">買超金額以淨買超股數 × 收盤價估算。設定僅儲存在此瀏覽器。</p></div>
 <div class="modalFoot"><button type="button" id="defaults">恢復預設值</button><button class="btn" type="button" data-close>取消</button><button class="btn primary">套用設定</button></div></form>`,'config');
 $('defaults').onclick=()=>Object.entries(defaults).forEach(([key,value])=>$('rules').elements[key].value=value);
 $('rules').onsubmit=ev=>{
  ev.preventDefault();
  settings=Object.fromEntries(Array.from(new FormData(ev.target),([key,v])=>[key,+v]));
  save('stocklens-rules',settings);drawCards();render();$('modal').close();toast('已依新條件重新篩選');
 };
}
function guide(){
 show('使用說明',`<div class="inside guide">
 <h3>如何使用選股雷達</h3>
 <p>點擊策略卡片查看該策略命中的股票，再點一次即可取消。股票可能同時符合多套策略，結果清單已去除重複項目。點欄名可排序，點個股可查閱 K 線與評分，書籤可加入自選清單。</p>
 <p>搜尋與匯出 CSV 適用於目前清單的所有頁面。輸入完整代號或股名，即使未入選也能在無結果時查看個股。自選清單和策略參數保存在此瀏覽器。若自選股票當天沒有成交資料，當日暫不顯示。</p>
 <h3>資料來源與更新</h3>
 <p>臺灣證券交易所每日收盤行情（MI_INDEX）、三大法人買賣超（T86）及融資融券彙總（MI_MARGN）。限有成交且具開高低收的四位數上市證券，包含臺灣存託憑證，排除 0 開頭商品。交易量每 1,000 股換算 1 張，清單顯示四捨五入的張數。</p>
 <p>${window.offlineData?'本版資料為離線快照，請在連線版取得新行情。':'開啟網站時會檢查新交易日的報表。台北時間 14:30 後也可點「更新資料」。'}若遇休市、報表未齊或連線失敗，保留可用的完整資料，請以首頁日期為準。缺值以「—」顯示，相關策略不計入。除權息等無一般漲跌符號的資料不估算漲跌幅。</p>
 <h3>四套策略與目前設定</h3>
 <p>法人淨買超金額以股數乘當日收盤價估算，外資採外陸資（不含外資自營商）欄位，自營商取合計。實際成交金額可能不同。</p>
 ${['外資、投信、自營商買賣超皆為正值，且合計買超超過 '+money(settings.total)+' 元。','投信買超超過 '+settings.trust+' 張，融資餘額低於前一日。','外資買超金額排名前 '+settings.top+' 名，且超過 '+money(settings.foreign)+' 元。','收盤價高於開盤價，融券餘額（股）除以當日成交股數至少 '+settings.short+'%。原說明未指定比例，本頁預設 20%。'].map((v,i)=>'<p>'+badge(i)+' '+v+'</p>').join('')}
 <h3>技術評分怎麼算？</h3>
 <p>原說明未列完整配分，本頁採以下公開規則。取最近 68 個交易日內的未還原日 K，至少要有 60 筆才評分。每項未觸發條件計 0 分。</p>
 <ul><li>MA 5、10、20、60 日均線依序遞減 +1，依序遞增 −1。</li><li>RSI 14（Wilder）低於 30 加 1，高於 70 減 1。</li><li>MACD（12、26、9）DIF 上穿 DEA 加 2，下穿減 2。無交叉時高於 DEA 加 1，低於減 1。</li><li>KDJ（9、3、3）依序判斷 K &lt; 20 或上穿 D 加 1，K &gt; 80 或下穿 D 減 1。J 連續兩日高於 100 或低於 0 標記鈍化，僅提示。</li><li>布林通道取 20 日均線上下 2 個標準差。相對帶寬比昨日縮小，且收盤觸及或低於下軌加 1，觸及或高於上軌減 1。</li><li>成交量至少為前 20 日均量的 1.5 倍，且收盤突破前 20 日最高價加 1，跌破最低價減 1。</li></ul>
 <p>3 分以上為強力買進，1 到 2 分為建議買進，0 分為觀望，−1 分為偏空，−2 分以下為建議迴避。預設按分數、命中數、成交量由高至低排序。走勢圖顏色依區間首尾收盤價決定，紅漲綠跌。</p>
 <p class="risk">評分為規則運算結果，僅供研究參考，不構成投資建議或獲利保證。</p></div>`,'help');
}
function candles(x){
 const bars=x.bars,w=600,H=145,step=520/bars.length;
 const low=Math.min(...bars.map(b=>b[3])),high=Math.max(...bars.map(b=>b[2])),vmax=Math.max(...bars.map(b=>b[5]));
 const y=v=>10+H*(high-v)/(high-low||1);
 let svg='';
 for(let i=0;i<=3;i++){
  const yy=10+i*H/3;
  svg+=`<path stroke="#e8edf5" d="M0 ${yy}h520"/><text x="527" y="${yy+4}">${fixed(high-i*(high-low)/3)}</text>`;
 }
 bars.forEach(([index,o,h,l,c,v],i)=>{
  const mid=step*(i+.5),bw=step*.68;
  svg+=`<g class="${tone(c-o)}"><title>${dateText(data.dates[index])} 開 ${o} 高 ${h} 低 ${l} 收 ${c}　成交 ${int(v)} 股</title><path stroke="currentColor" d="M${mid} ${y(h)}V${y(l)}"/><rect x="${mid-bw/2}" y="${y(Math.max(c,o))}" width="${bw}" height="${Math.max(1,Math.abs(y(c)-y(o)))}" fill="currentColor"/><rect x="${mid-bw/2}" y="${205-37*v/vmax}" width="${bw}" height="${37*v/vmax}" fill="currentColor" opacity=".5"/></g>`;
  if(i===0||i===bars.length-1||i%17===0&&bars.length-i>7)svg+=`<text x="${Math.max(0,mid-16)}" y="224">${dateText(data.dates[index]).slice(5)}</text>`;
 });
 return `<svg class="candles" viewBox="0 0 ${w} 230" role="img" aria-label="日 K 線與成交量">${svg}</svg>`;
}
function detail(x){
 const cells=(labels,values)=>`<div class="facts">${labels.map((l,i)=>`<div><span>${l}</span><b>${values[i]}</b></div>`).join('')}</div>`;
 const inst=x.inst?.map(v=>signed(v/1000,3))||['—','—','—'];
 const why=[
  '三方同步買超，合計約 '+int(x.amount/10000)+' 萬元',
  '投信買超 '+inst[1]+' 張，融資減少 '+int(-x.finance)+' 張',
  '外資買超約 '+int(x.foreign/10000)+' 萬元，排名第 '+x.rank,
  '券量比 '+(x.ratio==null?'—':fixed(x.ratio))+'%，收紅 K'
 ];
 show(`${esc(x.name)} <small>${x.code}</small> <span id="detailSave">${bookmark(x)}</span>`,`<div class="inside detail">
 <div class="summary"><strong>${fixed(x.close)}</strong><b class="${tone(x.change)}">${percent(x.change)}</b><span>${dateText(data.day)}</span></div>
 ${cells(['開盤','最高','最低','成交量 (股)'],[fixed(x.open),fixed(x.high),fixed(x.low),int(x.vol)])}
 <h3>日 K 線與成交量 <small>近 ${x.bars.length} 筆</small></h3>${candles(x)}
 <h3>命中策略</h3>${x.hits.map(i=>'<p>'+badge(i)+' '+why[i]+'</p>').join('')||'<p>目前無命中策略</p>'}
 <h3>籌碼變化 <small>單位：張</small></h3>
 ${cells(['外資買賣超','投信買賣超','自營商買賣超','融資增減','融券增減','融券餘額'],[...inst,signed(x.finance),signed(x.shortDiff),x.margin?int(x.margin[3]):'—'])}
 <div class="gradeTitle"><h3>技術評分 ${x.score==null?'':'<small>'+signed(x.score)+' 分</small>'}</h3>${grade(x)}</div>
 ${x.details.map(d=>`<div class="indicator"><div><b>${d.name}</b>　${d.reason}<small>${d.value}</small></div><b class="${tone(d.points)}">${signed(d.points)}</b></div>`).join('')||'<p>最近交易資料少於 60 筆，暫不評分。</p>'}
 <p class="risk">僅供研究參考，不構成投資建議。<button id="seeGuide">查看評分規則</button></p></div>`,'stockDetail');
 $('seeGuide').onclick=guide;
}
$('home').onclick=()=>navigate(false);
$('saved').onclick=()=>navigate(true);
$('help').onclick=guide;
$('settings').onclick=configure;
$('export').onclick=exportCSV;
$('query').oninput=()=>render();
$('rating').onchange=()=>render();
$('cards').onclick=e=>{
 const btn=e.target.closest('[data-strategy]');
 if(btn){const idx=+btn.dataset.strategy;active=idx===active?-1:idx;render()}
};
$('thead').onclick=e=>{
 const key=e.target.closest('[data-sort]')?.dataset.sort;
 if(!key)return;
 dir=key===sortKey?-dir:key==='code'?1:-1;sortKey=key;render();
};
$('activeFilters').onclick=e=>{
 if(e.target.closest('#removeFilter')){active=-1;render()}
 if(e.target.closest('#reset'))clearFilters();
};
$('empty').onclick=e=>{if(e.target.closest('#recover'))watch&&!saved.size?switchSection("home"):clearFilters()};
$('pager').onclick=e=>{
 const btn=e.target.closest('[data-page]');
 if(!btn||btn.disabled)return;
 page=+btn.dataset.page;render(false);$('screenerPanel').scrollIntoView({block:'start'});
};
document.addEventListener('click',e=>{
 const code=e.target.closest('[data-save]')?.dataset.save;
 if(code){toggle(code);return}
 const open=e.target.closest('[data-code]')?.dataset.code;
 if(open)detail(rows.find(x=>x.code===open));
 if(e.target.closest('[data-close]')||e.target===$('modal'))$('modal').close();
});
function showData(snapshot){
 const ready=prepare(snapshot);
 data=snapshot;rows=ready;
 const d=dateText(data.day);
 const weekday='日一二三四五六'[new Date(d.replaceAll('/','-')+'T00:00:00Z').getUTCDay()];
 $('day').textContent=d+'（'+weekday+'）';
 $('scan').textContent='已掃描 '+int(rows.length)+' 檔上市證券';
 $('notice').hidden=true;
 syncSaved();drawCards();render();
 loadPlanDays();
}
function warn(msg){
 $('notice').textContent=msg;$('notice').hidden=false;
}
async function update(manual){
 const btn=$('refresh');
 if(btn.disabled)return;
 btn.disabled=true;btn.classList.add('loading');
 $('notice').hidden=true;
 try{
  const next=await MarketData.latest(data,text=>{
   $('progress').hidden=false;
   $('progress').textContent=text+'…';
  });
  if(next!==data){
   if(!MarketData.valid(next))throw Error('資料格式不完整');
   const openCode=$('detailSave')?.querySelector('button')?.dataset.save;
   showData(next);
   if($('modal').open&&openCode){
    const updated=rows.find(x=>x.code===openCode);
    if(updated)detail(updated);else $('modal').close();
   }
   if(!MarketData.persist(next))warn('瀏覽器未能儲存行情，這次仍可使用更新後的資料。');
   toast('行情已更新至 '+dateText(data.day));
  }else if(manual){
   if(dayMode)await loadPlanDays(true);
   else toast('目前可用的完整資料為 '+dateText(data.day));
  }
 }catch(err){
  warn(data?'暫時無法向證交所取得新行情，仍顯示 '+dateText(data.day)+' 的盤後資料。請稍後再試。':'無法載入行情，請稍後點選「更新資料」重試。');
 }finally{
  $('progress').hidden=true;btn.classList.remove('loading');btn.disabled=false;
 }
}
$('refresh').onclick=()=>update(true);
async function start(){
 $('export').disabled=true;$('refresh').disabled=true;
 if(window.offlineData){
  $('refresh').hidden=true;
  $('status').textContent='離線快照';
  showData(window.offlineData);return;
 }
 try{showData(await MarketData.initial())}catch{warn('正在嘗試向證交所取得行情。')}
 $('refresh').disabled=false;
 await update(false);
}
