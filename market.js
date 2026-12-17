/* Daily TWSE public reports for a static site. Requires no token or server. */
'use strict';
const MarketData = (() => {
  const BASE = 'https://www.twse.com.tw/rwd/zh/';
  const cacheKey = 'stocklens-daily-v1';
  const routes = {
    market: 'afterTrading/MI_INDEX',
    institutional: 'fund/T86',
    credit: 'marginTrading/MI_MARGN',
  };

  // Use Taiwan's calendar even when the viewer is abroad. Dates are YYYYMMDD.
  function tradingDays(now, limit=150) {
    const taipei = new Date(+now + 8*3600_000);
    if (taipei.getUTCHours() < 14) taipei.setUTCDate(taipei.getUTCDate()-1);
    const dates = [];
    for(let i=0; i<limit; i++, taipei.setUTCDate(taipei.getUTCDate()-1)) {
      if (![0,6].includes(taipei.getUTCDay()))
        dates.push(taipei.toISOString().slice(0,10).replaceAll('-',''));
    }
    return dates;
  }
  const number = raw => {
    const str = String(raw).trim().replaceAll(',','');
    return str && Number.isFinite(+str) ? +str : null;
  };

  function parse(kind, day, report) {
    if (String(report.stat).includes('沒有符合條件')) return null;
    if (report.stat !== 'OK' || report.date !== day) throw Error('報表日期不一致');
    const result = new Map();
    if (kind === 'market') {
      const table = report.tables.find(t=>t.fields?.[8] === '收盤價');
      for (const row of table.data) {
        const [code,name] = row;
        if (!/^[1-9]\d{3}$/.test(code)) continue;
        const bar = [5,6,7,8,2].map(i=>number(row[i]));
        if (bar.some(x=>!(x>0)) || bar[1]<bar[2]) continue;
        const sign = row[9].replace(/<[^>]*>/g,'').trim();
        const diff = number(row[10]);
        const delta = diff !== null && ['+','-',''].includes(sign)
          ? (sign==='-'?-1:1)*diff : null;
        result.set(code, {name:name.trim(),bar,delta});
      }
    } else {
      let table, indexes;
      if (kind === 'institutional') {
        table=report;
        indexes = ['外陸資買賣超股數','投信買賣超股數','自營商買賣超股數']
          .map(label=>table.fields.findIndex(s=>s.startsWith(label)));
        if(indexes.includes(-1)) throw Error('法人欄位已變更');
      } else {
        table=report.tables.find(t=>t.fields?.[6]==='今日餘額' && t.fields[12]==='今日餘額');
        indexes=[5,6,11,12];
      }
      for (const row of table.data) {
        const code=row[0].trim();
        if(!/^[1-9]\d{3}$/.test(code)) continue;
        const values = indexes.map(index=>number(row[index]));
        if (values.every(Number.isFinite)) result.set(code,values);
      }
    }
    if (result.size < 500) throw Error('報表筆數不足');
    return result;
  }

  const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
  async function fetchReport(kind, date) {
    const params=new URLSearchParams({
      date,
      [kind==='market'?'type':'selectType']:kind==='credit'?'ALL':'ALLBUT0999',
      response:'json',
    });
    const url=BASE+routes[kind]+'?'+params;
    for(let attempt=0;attempt<3;attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(()=>controller.abort(),18000);
      try {
        const response=await fetch(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
        if(!response.ok) throw Object.assign(Error(String(response.status)),{status:response.status});
        return parse(kind,date,await response.json());
      } catch(e) {
        if(attempt===2 || e.status===429 || e.status===403) throw e;
      } finally { clearTimeout(timeout); }
      await pause(1500*(attempt+1));
    }
  }

  // Keep completed historical downloads if the visitor closes the tab mid-refresh.
  // The cache is optional (e.g. private browsing) and never stores unfinished reports.
  const historyCache = 'stocklens-history-v1';
  async function historical(date, fetchDay, delay) {
    let cache, key;
    if (fetchDay === fetchReport) {
      try {
        cache=await caches.open(historyCache);
        key=new URL('./history/'+date,document.baseURI);
        const stored=await cache.match(key);
        if(stored) {
          const list=await stored.json();
          if(Array.isArray(list) && list.length>=500) return new Map(list);
        }
      } catch { /* browser storage disabled */ }
    }
    await delay(3200);
    const prices=await fetchDay('market',date);
    if (prices && cache && key) {
      try {await cache.put(key,new Response(JSON.stringify([...prices])))} catch {}
    }
    return prices;
  }

  // Keep the prior snapshot intact until all three reports for one date are ready.
  async function latest(current, progress = ()=>{}, now = new Date(), fetchDay=fetchReport, delay=pause) {
    const dates=tradingDays(now);
    let market, institutional, credit, day;
    for (const candidate of dates.slice(0,12)) {
      if (current && candidate<=current.day) return current;
      progress('查詢 '+candidate.slice(4,6)+'/'+candidate.slice(6)+' 行情');
      market=await fetchDay('market',candidate);
      if (!market) continue;
      institutional=await fetchDay('institutional',candidate);
      if (!institutional) continue;
      credit=await fetchDay('credit',candidate);
      if (!credit) continue;
      day=candidate;
      break;
    }
    if(!day) {
      if(!current)throw Error('尚無完整資料');
      return current;
    }
    const newDates=[day];
    const past=new Map();
    const historyCount=68;
    for(const date of dates.slice(dates.indexOf(day)+1)) {
      if (date<=current?.day || newDates.length===historyCount) break;
      progress('補齊 '+date.slice(4,6)+'/'+date.slice(6)+' 日 K');
      const prices=await historical(date,fetchDay,delay);
      if(prices){past.set(date,prices);newDates.push(date)}
    }
    const reuse = Math.min(current?.dates.length||0,historyCount-newDates.length);
    const offset = (current?.dates.length||0)-reuse;
    const allDates=(current?.dates.slice(offset)||[]).concat(newDates.reverse());
    if (allDates.length<60 || allDates.at(-1)!==day) throw Error('日 K 不足');
    const priorRows=new Map((current?.rows||[]).map(x=>[x.code,x]));
    const rows=[];
    for (const [code,{name,delta,bar}] of market) {
      const bars=(priorRows.get(code)?.bars||[]).filter(v=>v[0]>=offset)
        .map(([j,...values])=>[j-offset,...values]);
      newDates.forEach((date,j)=>{
        const values=day===date?bar:past.get(date)?.get(code)?.bar;
        if(values) bars.push([reuse+j,...values]);
      });
      rows.push({code,name,bars,delta,inst:institutional.get(code)||null,margin:credit.get(code)||null});
    }
    return {day,dates:allDates,rows};
  }

  function valid(data) {
    return data && /^\d{8}$/.test(data.day) && Array.isArray(data.dates) &&
      data.dates.length>=60 && data.dates.at(-1)===data.day &&
      Array.isArray(data.rows) && data.rows.length>=500 &&
      data.rows.every(x=>/^[1-9]\d{3}$/.test(x.code) && x.bars?.length>0 && x.bars.at(-1)[0]===data.dates.length-1);
  }
  async function initial() {
    let saved;
    try {saved=JSON.parse(localStorage.getItem(cacheKey))}catch {}
    if(valid(saved) && saved.day>=document.querySelector('meta[name=market-day]').content) return saved;
    const embedded=document.querySelector('#market-seed');
    try {
      if(embedded){
        const seed=JSON.parse(embedded.textContent);
        if(valid(seed)) return seed;
      }
      const res=await fetch('./market.json');
      const seed=await res.json();
      if(!res.ok || !valid(seed)) throw Error('快照無法讀取');
      return seed;
    } catch(e) {
      if(valid(saved))return saved;
      throw e;
    }
  }
  function persist(snapshot){
    try {
      localStorage.setItem(cacheKey,JSON.stringify(snapshot));
      try {caches.delete(historyCache).catch(()=>{})} catch {}
      return true;
    }
    catch {return false}
  }
  return {tradingDays,parse,initial,latest,persist,valid};
})();
