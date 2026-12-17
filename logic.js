'use strict';
const defaults={total:5000,trust:0,foreign:10000,top:20,short:20};
const strategies=['法人同步買超','投信吃貨散戶跑','外資大買','軋空潛力股'];
const labels=['建議迴避','偏空','觀望','建議買進','強力買進'];
const symbols=['▼▼','▼','★☆☆','★★☆','★★★'];
const avg=a=>a.reduce((sum,x)=>sum+x,0)/a.length;
const last=a=>a[a.length-1];
const fixed=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format;
function ema(a,n){
  let v=a[0];
  return a.map(x=>v+=(x-v)*2/(n+1));
}
function technical(bars){
  if(bars.length<60)return {score:null,level:null,details:[]};
  const c=bars.map(x=>x[4]),p=last(c), details=[];
  const add=(name,value,reason,points)=>details.push({name,value,reason,points});
  const ma=[5,10,20,60].map(n=>avg(c.slice(-n)));
  const [a,b,d,e]=ma;
  const bull=a>b&&b>d&&d>e,bear=a<b&&b<d&&d<e;
  add('MA 均線',ma.map((v,i)=>[5,10,20,60][i]+'日 '+fixed(v)).join('　'),bull?'多頭排列':bear?'空頭排列':'均線交錯',bull?1:bear?-1:0);
  let up=0,down=0;
  for(let i=1;i<c.length;i++){
    const diff=c[i]-c[i-1];
    up=(i<=14?up:up*13/14)+Math.max(0,diff)/14;
    down=(i<=14?down:down*13/14)+Math.max(0,-diff)/14;
  }
  const rsi=up+down?100*up/(up+down):50;
  add('RSI 相對強弱','RSI 14　'+fixed(rsi),rsi<30?'超賣，留意反彈':rsi>70?'超買，留意回檔':'介於 30 與 70 之間',rsi<30?1:rsi>70?-1:0);
  const slow=ema(c,26),dif=ema(c,12).map((x,i)=>x-slow[i]),dea=ema(dif,9);
  const diff=last(dif)-last(dea),prev=dif.at(-2)-dea.at(-2);
  const cross=diff>0&&prev<=0,death=diff<0&&prev>=0;
  add('MACD 動能','DIF '+fixed(last(dif))+'　DEA '+fixed(last(dea)),cross?'黃金交叉':death?'死亡交叉':diff>0?'DIF 高於 DEA':diff<0?'DIF 低於 DEA':'動能持平',cross?2:death?-2:Math.sign(diff));
  let k=50,s=50,prior=0,priorJ=50;
  for(let i=8;i<c.length;i++){
    const window=bars.slice(i-8,i+1);
    const hi=Math.max(...window.map(x=>x[2])),lo=Math.min(...window.map(x=>x[3]));
    prior=k-s;priorJ=3*k-2*s;
    k=(2*k+(hi===lo?50:100*(c[i]-lo)/(hi-lo)))/3;
    s=(2*s+k)/3;
  }
  const j=3*k-2*s;
  const kd=k<20||k>s&&prior<=0?1:k>80||k<s&&prior>=0?-1:0;
  add('KDJ 隨機指標','K '+fixed(k)+'　D '+fixed(s)+'　J '+fixed(j),
    (k<20?'K 值超賣':k>s&&prior<=0?'K 上穿 D':k>80?'K 值超買':k<s&&prior>=0?'K 下穿 D':'無交叉訊號')+
    (j>100&&priorJ>100||j<0&&priorJ<0?'，J 值鈍化':''),kd);
  function bands(values){
    const m=avg(values),dev=Math.sqrt(avg(values.map(x=>(x-m)**2)));
    return [m-2*dev,m+2*dev,4*dev/m];
  }
  const [low,high,width]=bands(c.slice(-20));
  const narrow=width<bands(c.slice(-21,-1))[2];
  const bb=narrow&&p<=low?1:narrow&&p>=high?-1:0;
  add('布林通道','上軌 '+fixed(high)+'　中軌 '+fixed(d)+'　下軌 '+fixed(low),
    (narrow?'通道收斂':'通道未收斂')+(p<=low?'，觸及下軌':p>=high?'，觸及上軌':'，收在通道內'),bb);
  const base=bars.slice(-21,-1), multiple=last(bars)[5]/avg(base.map(x=>x[5]));
  const v=multiple>=1.5?(p>Math.max(...base.map(x=>x[2]))?1:p<Math.min(...base.map(x=>x[3]))?-1:0):0;
  add('成交量','前 20 日均量的 '+fixed(multiple)+' 倍',v>0?'放量突破前高':v<0?'放量跌破前低':'未出現放量突破或跌破',v);
  const score=details.reduce((sum,x)=>sum+x.points,0);
  return {score,level:score>=3?4:score>=1?3:score===0?2:score===-1?1:0,details};
}
function prepare(data){
  const rows=data.rows.map(row=>{
    const {bars,inst,margin,delta}=row,[,open,high,low,close,vol]=last(bars);
    const change=delta==null||close<=delta?null:delta/(close-delta)*100;
    return {...row,open,high,low,close,vol,change,
      amount:inst?inst.reduce((a,b)=>a+b)*close:null,
      foreign:inst?inst[0]*close:null,rank:null,
      finance:margin?margin[1]-margin[0]:null,shortDiff:margin?margin[3]-margin[2]:null,
      ratio:margin?margin[3]*100000/vol:null,...technical(bars)};
  });
  rows.filter(x=>x.foreign>0).sort((a,b)=>b.foreign-a.foreign||a.code.localeCompare(b.code)).forEach((x,i)=>x.rank=i+1);
  return rows;
}
function screen(rows,settings){
  const counts=[0,0,0,0];
  for(const x of rows){
    const matches=[
      x.inst&&x.inst.every(v=>v>0)&&x.amount>settings.total*10000,
      x.inst&&x.inst[1]>settings.trust*1000&&x.finance<0,
      x.rank&&x.rank<=settings.top&&x.foreign>settings.foreign*10000,
      x.ratio!==null&&x.ratio>=settings.short&&x.close>x.open
    ];
    x.hits=[];
    matches.forEach((ok,i)=>{if(ok){counts[i]++;x.hits.push(i)}});
  }
  return counts;
}
