'use strict';
/* Breakout and moving entry plans. Price steps use integer NT cents. */
const DayTrade=(()=>{
  const defaults={lots:3000,ratio:1,limit:5,atr:0.25,reward:2,trail:2};
  const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
  const tick=cents=>cents<1000?1:cents<5000?5:cents<10000?10:cents<50000?50:cents<100000?100:500;
  function validPrice(price){
    const cents=Math.round(price*100);
    return Number.isFinite(price)&&cents>0&&Math.abs(price*100-cents)<1e-6&&cents%tick(cents)===0;
  }
  function align(cents,side){
    const n=side>0?Math.ceil(cents-1e-7):Math.floor(cents+1e-7);
    const step=tick(n);
    return (side>0?Math.ceil(n/step):Math.floor(n/step))*step;
  }
  const next=(cents,side)=>align(cents+side,side);
  function levels(high,low,close,atr,side,settings=defaults){
    return atEntry(next(Math.round((side>0?high:low)*100),side),close,atr,side,settings);
  }
  function trailing(x,anchor,settings=defaults){
    const steps=settings.trail??defaults.trail;
    if(!Number.isInteger(steps)||steps<1||steps>10||!validPrice(anchor))return null;
    let cents=Math.round(anchor*100);
    // Tick sizes change at e.g. NT$50 and NT$100. Step across each boundary.
    for(let i=0;i<steps;i++)cents=next(cents,x.side);
    return atEntry(cents,x.close,x.atr,x.side,settings);
  }
  function atEntry(entry,close,atr,side,settings){
    const risk=Math.max(atr*settings.atr*100,Math.abs(entry-next(next(entry,-side),-side)));
    const stop=align(entry-side*risk,-side);
    const target=align(entry+side*Math.abs(entry-stop)*settings.reward,side);
    // Use the normal +/-10% daily range. Ex-right and ex-dividend dates are skipped.
    const lower=align(close*90,1),upper=align(close*110,-1);
    if(Math.max(target,stop)>upper || Math.min(target,stop)<lower || stop<=0)return null;
    return {entry:entry/100,target:target/100,stop:stop/100,
      rr:Math.abs((target-entry)/(entry-stop)),risk:Math.abs(entry-stop)/100};
  }
  function plans(snapshot,session,settings=defaults) {
    if(!snapshot || !session || !session.day || !session.base)return [];
    const end=snapshot.dates.indexOf(session.base);
    if(end<20 || session.day<=session.base || snapshot.dates[end+1] && snapshot.dates[end+1]!==session.day)return [];
    const eligible=new Set(session.eligible),blocked=new Set(session.blocked),ex=new Set(session.ex);
    const selections=[];
    for(const row of snapshot.rows){
      if(!eligible.has(row.code)||ex.has(row.code)||row.name.includes('-DR'))continue;
      // Historical sessions only look at candles that existed before the trading date.
      const bars=row.bars.filter(bar=>bar[0]<=end).slice(-21);
      if(bars.length!==21||bars[0][0]!==end-20||bars[20][0]!==end)continue;
      const [,open,high,low,close,volume]=bars[20];
      if(high<=low || close<10 || volume<settings.lots*1000)continue;
      const meanVolume=mean(bars.slice(0,20).map(x=>x[5]));
      const ratio=volume/meanVolume;
      if(meanVolume<1500000 || ratio<settings.ratio)continue;
      const ma5=mean(bars.slice(-5).map(x=>x[4]));
      const pos=(close-low)/(high-low);
      const side=close>open && close>ma5 && pos>=0.65?1:
        close<open && close<ma5 && pos<=0.35 && !blocked.has(row.code)?-1:0;
      if(!side)continue;
      const atr=mean(bars.slice(-14).map((b,j)=>{
        const prev=bars[j+6][4];
        return Math.max(b[2],prev)-Math.min(b[3],prev);
      }));
      if(atr/close<0.02 || atr/close>0.09)continue;
      const price=levels(high,low,close,atr,side,settings);
      if(!price)continue;
      selections.push({code:row.code,name:row.name,side,high,low,close,open,volume,meanVolume,
        ratio,ma5,pos,atr,bars,...price});
    }
    selections.sort((a,b)=>b.ratio-a.ratio||b.volume-a.volume||a.code.localeCompare(b.code));
    const count={1:0,'-1':0};
    return selections.filter(x=>++count[x.side]<=settings.limit);
  }

  function eligibility(doc) {
    const table=doc.tables?.find(t=>t.fields?.[2]?.includes('暫停現股賣出後'));
    if(doc.stat!=='OK'||!/^\d{8}$/.test(doc.date)||!table)throw Error('當沖名單格式錯誤');
    const codes=table.data.filter(r=>/^[1-9]\d{3}$/.test(r[0]));
    if(codes.length<500)throw Error('當沖資料未完整');
    return {day:doc.date,eligible:codes.map(r=>r[0]),blocked:codes.filter(r=>r[2]==null||r[2].trim()).map(r=>r[0])};
  }
  function exCodes(report,date){
    if(report.stat!=='OK'||!Array.isArray(report.data)||report.fields?.[1]!=='股票代號')throw Error('除權息資料未完整');
    const roc=(Number(date.slice(0,4))-1911)+date.slice(4);
    return report.data.filter(r=>r[0].replace(/\D/g,'')===roc).map(r=>r[1]);
  }
  return {defaults,plans,tick,validPrice,align,levels,trailing,eligibility,exCodes};
})();
