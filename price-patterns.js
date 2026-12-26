// Read-only price geometry. No account, signal engine or order dependencies.
(()=>{
'use strict';
const key='hanine.price-patterns.v1', frames=['1m','3m','5m','10m','15m','20m','30m','45m','1h','2h','3h','4h','6h','8h','12h','1d','2d','3d','1w','1M'];
const toggle=document.getElementById('pricePatternToggle'),list=document.getElementById('pricePatternList'),rows=document.getElementById('pricePatternRows');
try{toggle.checked=localStorage.getItem(key)!=='off'}catch{}
const longLines=document.getElementById('longChannelLinesToggle'),longLinesKey='hanine.long-channel-lines.v1';
try{longLines.checked=localStorage.getItem(longLinesKey)!=='off'}catch{}
longLines.addEventListener('change',()=>{
 try{localStorage.setItem(longLinesKey,longLines.checked?'on':'off')}catch{}
 window.hanineChartNotes?.redraw();
});
const last=a=>a[a.length-1], cache=new WeakMap();
// Wave degree follows the timeframe. Reversals are measured in smoothed
// true ranges; the number of candles between pivots is unrestricted.
const waveToggle=document.getElementById('elliottToggle'),waveKey='hanine.elliott.v1';
try{waveToggle.checked=localStorage.getItem(waveKey)!=='off'}catch{}
waveToggle.addEventListener('change',()=>{
 try{localStorage.setItem(waveKey,waveToggle.checked?'on':'off')}catch{}
 scan();window.hanineChartNotes?.redraw();
});
const shortWave=tf=>tf.endsWith('m')||tf==='1h';
const waveNames=['0','1','2','3','4','5','A','B','C'];
function waveTurns(bars,from,end,multiple){
 const turns=[];
 let peak,base,side=0,range=0;
 for(let i=from;i<=end;i++){
  const b=bars[i],prev=i===from?b.c:bars[i-1].c;
  const tr=Math.max(b.h,prev)-Math.min(b.l,prev);
  range=range?(range*13+tr)/14:tr;
  const threshold=Math.max(range*multiple,b.c*.00001);
  if(!peak||b.h>peak.v)peak={v:b.h,i,s:1};
  if(!base||b.l<base.v)base={v:b.l,i,s:-1};
  if(side>=0&&peak.i<i&&peak.v-b.c>=threshold){
   turns.push(peak);side=-1;base={v:b.l,i,s:-1};peak=null;
  }else if(side<=0&&base.i<i&&b.c-base.v>=threshold){
   turns.push(base);side=1;peak={v:b.h,i,s:1};base=null;
  }
 }
 return turns;
}
function countWave(ps,close){
 if(ps.length<4||ps.length>9)return false;
 const dir=-ps[0].s,vals=ps.map(p=>(p.v-ps[0].v)*dir),now=(close-ps[0].v)*dir;
 const [,one,two,three,four,five,A,B,C]=vals;
 if(!(one>0&&two>0&&two<one&&three>one))return false;
 if(ps.length>=5&&!(four>one&&four<three))return false;
 if(ps.length>=6&&!(five>three&&three-two>=Math.min(one,five-four)))return false;
 if(ps.length>=7&&!(A<five&&A>0))return false;
 if(ps.length>=8&&!(B>A&&B<five))return false;
 if(ps.length===9&&!(C<A&&C>0))return false;
 if(ps.length===4&&now<=one||ps.length===5&&now<=four||
    ps.length===6&&now<=0||ps.length===7&&now>=five||
    ps.length===8&&now>=B||ps.length===9&&now<C)return false;
 return true;
}
// Use confirmed pivots for the old cycle and closed candles for its successor.
// Mirror price comparisons for a falling impulse after an upward ABC.
function nextImpulse(ps,bars,end,fromC){
 const offset=fromC?8:5;
 for(let j=ps.length-1;j>=Math.max(offset,ps.length-(fromC?9:6));j--){
  const base=ps[j],previous=ps.slice(j-offset,j+1),dir=-base.s;
  if(!fromC&&dir<0||!countWave(previous,base.v))continue;
  const points=ps.slice(j),k=points.length-1,confirmed=points.length;
  const [,one,two,three]=points,anchor=last(points),side=-anchor.s;
  if(k>=1&&(one.v-base.v)*dir<=0||k>=2&&(two.v-base.v)*dir<=0)continue;
  if(k>=3&&!countWave(points,bars[end].c))continue;
  if(end-anchor.i>base.i-previous[0].i)continue;
  let tip=null,invalid=false;
  for(let i=anchor.i+1;i<=end;i++){
   const b=bars[i],v=side>0?b.h:b.l,extreme=dir>0?b.l:b.h;
   if((extreme-base.v)*dir<=0||k===3&&(extreme-one.v)*dir<=0){invalid=true;break}
   if(!tip||(v-tip.v)*side>0)tip={i,v,s:side};
  }
  if(invalid||!tip)continue;
  if((k===2||k===4)&&(tip.v-anchor.v)*dir<=0)continue;
  const waiting=k===2&&(tip.v-one.v)*dir<=0||k===4&&(tip.v-three.v)*dir<=0;
  // Only project the numbered legs. ABC requires confirmed turns.
  if(k<5&&!waiting&&(tip.v-anchor.v)*side>0)points.push(tip);
  if(points.length<2||points.length===6&&!countWave(points,bars[end].c))continue;
  return {previous,down:fromC?null:previous,fromC,dir,points,confirmed,waiting,tip,stage:points.length-1};
 }
}
function reboundTrend(w,start,end,bars){
 const r=w?.rebound;if(!r||r.confirmed<3||r.stage>5)return;
 const make=(i,j)=>{
  const p={...r.points[i],i:r.points[i].i-start},q={...r.points[j],i:r.points[j].i-start};
  if((q.v-p.v)*r.dir<=0)return;
  return {p,q,at:edge(p,q)};
 };
 const primary=r.confirmed>=5?make(2,4):make(0,2);
 if(!primary)return;
 for(let i=primary.q.i+1;i<=end-start;i++)if((bars[start+i].c-primary.at(i))*r.dir<0)return;
 const other=r.confirmed>=6?make(3,5):r.confirmed>=4?make(1,3):null;
 const [l,h]=r.dir>0?[primary,other]:[other,primary];
 if(!other||h.at(end-start)<=l.at(end-start))return {[r.dir>0?'l':'h']:primary,end:Infinity};
 const closing=(l.at(1)-l.at(0))-(h.at(1)-h.at(0));
 return {l,h,end:closing>0?(h.at(0)-l.at(0))/closing:Infinity};
}
function elliott(bars,tf,end){
 const short=shortWave(tf),degree=short?'단기':'중장기';
 let first=end;
 const scales=short?[1.55,2.25,3.1]:[3.6,4.8,2.8];
 let best,reversal;
 for(const scale of scales){
  let ps;
  // Grow the data window until there is enough swing history or a real gap.
  let size=96;
  while(true){
   const target=Math.max(0,end-size+1);
   while(first>target&&validBar(bars[first-1])&&nextCandleTime(tf,bars[first-1].t)===bars[first].t)first--;
   ps=waveTurns(bars,first,end,scale);
   if(ps.length>=17||first===0||first>target)break;
   size*=2;
  }
  const rebound=nextImpulse(ps,bars,end,true)||nextImpulse(ps,bars,end,false);
  if(rebound&&(!reversal||rebound.points[0].i>reversal.points[0].i))reversal=rebound;
  for(let len=Math.min(ps.length,9);len>=4;len--){
   const points=ps.slice(-len);
   if(!countWave(points,bars[end].c))continue;
   const span=last(points).i-points[0].i;
   if(end-last(points).i>span)continue;
   const score=len*3-scales.indexOf(scale)+(short?0:Math.log1p(span));
   if(!best||score>best.score)best={points,degree,dir:-points[0].s,score};
   break;
  }
 }
 if(reversal&&(!best||best.points[0].i<=reversal.points[0].i)){
  const points=reversal.previous;
  return {points,dir:-points[0].s,degree,rebound:reversal};
 }
 return best;
}
function waveText(w){
 if(w.rebound){
  const r=w.rebound;
  const up=r.dir>0;
  const start=r.fromC?(up?'하락 C파':'상승 C파'):'하락 5파';
  const direction=(up?'상승':'하락')+(r.stage>5?' 조정':'');
  const wait=r.waiting?(up?' · 전고점 돌파 대기':' · 전저점 이탈 대기'):'';
  return w.degree+' 엘리어트 · '+start+' → '+direction+' '+waveNames[r.stage]+'파 후보'+wait;
 }
 const k=w.points.length-1;
 return w.degree+' 엘리어트 · '+(w.dir>0?'상승':'하락')+' '+(k>5?'조정 ':'')+waveNames[k]+'파 후보';
}
function paintWave(ctx,g,w,x,y,line,badge,bounds){
 const right=g.left+g.pw,top=g.top,bottom=g.bottom;
 const marks=[],r=w.rebound,pivot=w.points.length-1;
 const turn=j=>r&&(j===pivot||j===pivot+1);
 // Keep retracements in the same color as their parent wave sequence.
 const shade=j=>{
  const next=r&&j>pivot;
  const dir=next?r.dir:w.dir;
  const number=next?j-pivot:j;
  return (number>5?-dir:dir)>0?'#31ed79':'#ff5050';
 };
 const points=r?w.points.concat(r.points.slice(1)):w.points;
 if(r?.waiting)points.push(r.tip);
 ctx.save();
 ctx.lineWidth=1.55;
 for(let j=1;j<points.length;j++){
  const p=points[j-1],q=points[j];
  if(x(q.i)<g.left||x(p.i)>right)continue;
  ctx.lineWidth=turn(j)?2.5:1.55;
  line(x(p.i),y(p.v),x(q.i),y(q.v),shade(j));
 }
 ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
 // Reserve both turning-point labels before placing the smaller wave numbers.
 const tags=[];
 if(r){
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const compact=g.pw<230||bottom-top<100;
  const h=compact?16:20;
  for(const j of [pivot,pivot+1]){
   const low=points[j].s<0,p=points[j],px=x(p.i),py=y(p.v);
   if(px<g.left||px>right||py<top||py>bottom)continue;
   const sign=low?1:-1,ink=shade(j);
   const number=j===pivot?waveNames[pivot]:'1';
   const label=(low?'▼ 하락 ':'▲ 상승 ')+number+'파'+(j!==pivot&&r.stage===1?' 후보':'');
   const text=compact?(low?'▼':'▲')+number+'파':label;
   const width=Math.min(g.pw-4,Math.ceil(ctx.measureText(text).width)+14);
   const leftEdge=g.left+width/2+2,rightEdge=right-width/2-2;
   const ceiling=top+(compact?2:21)+h/2,floor=bottom-h/2-2;
   let best;
   // Test the whole box against candle wicks and sloped lines, not just the pivot.
   const step=g.pw/g.slots;
   for(const dx of [0,-sign*.32,.32*sign,.65,-.65,1,-1,1.6,-1.6,2.4,-2.4]){
    const cx=clamp(px+dx*width,leftEdge,rightEdge);
    const left=cx-width/2-4,right=cx+width/2+4;
    const blocks=[];
    const first=Math.max(0,Math.floor(g.first+(left-g.left)/step));
    const end=Math.min(g.bars.length-1,g.last??Infinity,Math.floor(g.first+(right-g.left)/step));
    for(let i=first;i<=end;i++){
     const b=g.bars[i];if(b)blocks.push([y(b.h),y(b.l)]);
    }
    let lineTop=Infinity;
    for(const [x1,y1,x2,y2] of bounds){
     if(x2<left||x1>right||x2<=x1)continue;
     const at=t=>y1+(y2-y1)*(t-x1)/(x2-x1);
     const a=at(Math.max(left,x1)),b=at(Math.min(right,x2));
     blocks.push([Math.min(a,b),Math.max(a,b)]);
     lineTop=Math.min(lineTop,a,b);
    }
    for(const t of tags)if(Math.abs(t.cx-cx)<(t.width+width)/2+3)blocks.push([t.cy-t.h/2,t.cy+t.h/2]);
    for(const side of [sign,-sign]){
     let cy=clamp(py+side*23,ceiling,floor);
     blocks.sort((a,b)=>side<0?b[1]-a[1]:a[0]-b[0]);
     for(const [a,b] of blocks)if(cy+h/2+4>a&&cy-h/2-4<b)cy=side<0?a-h/2-4:b+h/2+4;
     if(cy<ceiling||cy>floor)continue;
     const cost=Math.abs(cy-py-sign*23)+Math.abs(cx-px)*.8+(!low&&cy+h/2>=lineTop?g.pw:0);
     if(!best||cost<best.cost)best={cost,px,py,cx,cy,text,width,h,ink};
    }
   }
   if(best)tags.push(best);
  }
 }
 for(let j=points.length-1;j>=0;j--){
  if(turn(j))continue;
  const p=points[j],px=x(p.i),py=y(p.v);
  if(px<g.left||px>right||py<top||py>bottom)continue;
  const cx=Math.max(g.left+9,Math.min(right-9,px));
  const cy=Math.max(top+29,Math.min(bottom-10,py-14*p.s));
  if(marks.some(m=>Math.abs(m.cx-cx)<17&&Math.abs(m.cy-cy)<17))continue;
  if(tags.some(t=>Math.abs(t.cx-cx)<t.width/2+10&&Math.abs(t.cy-cy)<t.h/2+10))continue;
  marks.push({cx,cy});
  ctx.fillStyle='#101827f5';ctx.fillRect(cx-8,cy-8,16,16);
  ctx.fillStyle=shade(j);
  ctx.fillText(r?.waiting&&j===points.length-1?'?':waveNames[r&&j>pivot?j-pivot:j],cx,cy);
 }
 ctx.restore();
 if((!r||g.pw>=230&&bottom-top>=100)&&(marks.length||r&&x(last(points).i)>=g.left))badge(waveText(w),g.left+3,top+2,shade(points.length-1));
 if(!tags.length)return;
 return ()=>{
  ctx.save();ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.lineWidth=1;
  for(const t of tags)line(t.px,t.py,t.cx,t.cy,t.ink);
  for(const {px,py,cx,cy,width,h,ink,text} of tags){
   ctx.fillStyle='#07121f';ctx.fillRect(px-4,py-4,8,8);
   ctx.fillStyle=ink;ctx.fillRect(px-3,py-3,6,6);
   ctx.fillRect(cx-width/2,cy-h/2,width,h);
   ctx.fillStyle='#091421';ctx.fillText(text,cx,cy+.5,width-6);
  }
  ctx.restore();
 };
}
function pivots(a,r){
 const out=[];
 for(let i=r;i<a.length-r;i++){
  let h=true,l=true;
  for(let j=i-r;j<=i+r;j++)if(j!==i){
   if(a[j].h>a[i].h||j>i&&a[j].h===a[i].h)h=false;
   if(a[j].l<a[i].l||j>i&&a[j].l===a[i].l)l=false;
  }
  if(h===l)continue;
  const p={i,v:h?a[i].h:a[i].l,s:h?1:-1},prev=last(out);
  if(prev?.s!==p.s)out.push(p);
  else if((p.v-prev.v)*p.s>0)out[out.length-1]=p;
 }
 return out;
}
const edge=(p,q=p)=>i=>p.v+(q.v-p.v)*(i-p.i)/(q.i-p.i||1);
// Wilder RSI on contiguous closed candles only. Never use the chart's RMI series.
function rsi14(a){
 const values=Array(a.length).fill(null);
 let gain=0,loss=0;
 for(let i=1;i<a.length;i++){
  const d=a[i].c-a[i-1].c,up=Math.max(d,0),down=Math.max(-d,0);
  if(i<=14){gain+=up/14;loss+=down/14}
  else{gain=(gain*13+up)/14;loss=(loss*13+down)/14}
  if(i>=14)values[i]=gain+loss?100*gain/(gain+loss):50;
 }
 return values;
}
function rsiTurn(p,rs){
 const s=p.s;
 // Match a nearby RSI turning point even if the wick and close differ by one bar.
 let k=p.i;
 for(const j of [p.i-1,p.i+1])if(Number.isFinite(rs[j])&&(rs[j]-rs[k])*s>0)k=j;
 if(![rs[k-1],rs[k],rs[k+1]].every(Number.isFinite)||
    (rs[k]-rs[k-1])*s<0||(rs[k]-rs[k+1])*s<0)return null;
 return {...p,k,r:rs[k]};
}
// Look beyond adjacent pivots. Require two confirmed touches on each side
// and price/RSI disagreement at the ends of the selected boundary.
function longChannel(bars,tf,end,offset){
 let first=end-offset;
 while(first>0&&end-first<319){
  const b=bars[first-1];
  if(!validBar(b)||nextCandleTime(tf,b.t)!==bars[first].t)break;
  first--;
 }
 const a=bars.slice(first,end+1),n=a.length-1;
 if(n<59)return;
 const rs=rsi14(a);
 let best;
 for(const radius of [5,10,16]){
  const ps=pivots(a,radius);
  for(const s of [-1,1]){
   const j=ps.findLastIndex(p=>p.s===s);
   if(j<2)continue;
   const q=rsiTurn(ps[j],rs);
   if(!q||n-q.i>24||a.slice(q.i+1).some(b=>((s>0?b.h:b.l)-q.v)*s>0))continue;
   for(let k=0;k<j;k++){
    if(ps[k].s!==s)continue;
    const span=q.i-ps[k].i;
    if(span<40||span>240)continue;
    const p=rsiTurn(ps[k],rs);
    if(!p||(q.v-p.v)*(q.r-p.r)>=0||Math.abs(q.r-p.r)<1)continue;
    const other=ps.slice(Math.max(0,k-1),j+2).filter(t=>t.s!==s&&t.i>=p.i-span*.45);
    if(other.length<2||last(other).i-other[0].i<span*.4)continue;
    const main=edge(p,q),opposite=edge(other[0],last(other));
    const upper=s>0?main:opposite,lower=s<0?main:opposite;
    const from=Math.min(p.i,other[0].i),width=upper(p.i)-lower(p.i);
    if(width<=0||upper(from)<=lower(from)||upper(n)<=lower(n))continue;
    const drift=upper(q.i)-upper(p.i),rise=lower(q.i)-lower(p.i);
    if(drift*rise<=0||Math.min(Math.abs(drift),Math.abs(rise))<width*.035)continue;
    let outside=0;
    for(let i=from;i<=q.i;i++){
     const pad=(upper(i)-lower(i))*.13;
     if(a[i].h>upper(i)+pad||a[i].l<lower(i)-pad)outside++;
    }
    if(outside>(q.i-from+1)*.1)continue;
    const dir=-s,hidden=(q.v-p.v)*s<0;
    if(a.slice(q.i+1).some((b,h)=>dir>0?b.c<lower(q.i+h+1):b.c>upper(q.i+h+1)))continue;
    const score=span-2*outside-2*(n-q.i);
    if(best&&score<=best.score)continue;
    const shift=offset-n;
    best={score,dir,span,n:offset,from:from+shift,points:[p,q].map(t=>({...t,i:t.i+shift})),
     upper:i=>upper(i-shift),lower:i=>lower(i-shift),
     name:'긴 채널 '+span+'봉 · '+(hidden?'히든 ':'')+(dir>0?'상승':'하락')};
   }
  }
 }
 return best;
}
function divergence(a,sets){
 if(a.length<20)return;
 const rs=rsi14(a),n=a.length-1,found=[];
 for(const ps of sets)for(const s of [-1,1]){
  const points=ps.filter(p=>p.s===s).slice(-3).map(p=>rsiTurn(p,rs));
  const [b,c]=points.slice(-2);
  if(!b||!c||n-c.i>10||c.i-b.i>65||c.k<=b.k)continue;
  if(a.slice(c.i+1).some(bar=>((s>0?bar.h:bar.l)-c.v)*s>0))continue;
  const regular=(x,y)=>(y.v-x.v)*s>0&&(y.r-x.r)*s<0;
  const hidden=(c.v-b.v)*s<0&&(c.r-b.r)*s>0;
  if(!hidden&&!regular(b,c))continue;
  const triple=!hidden&&points.length===3&&points[0]&&b.i-points[0].i<=65&&regular(points[0],b);
  const name=(triple?'트리플':hidden?'히든':'일반')+(s<0?' 상승':' 하락')+' 다이버전스';
  found.push({name,dir:-s,points:triple?points:[b,c],n,at:c.i});
 }
 return found.sort((x,y)=>y.at-x.at||y.points.length-x.points.length)[0];
}
// The pole must end at the first consolidation pivot and dominate the pullback.
function impulse(a,p,span,height){
 const base=Math.max(0,p.i-Math.min(30,Math.max(6,span)));
 let path=0;
 for(let i=p.i-1;i>=base;i--){
  path+=Math.abs(a[i+1].c-a[i].c);
  const move=(a[p.i].c-a[i].c)*p.s;
  if(move>height*1.25&&move>=path*.65)return p.s;
 }
 return 0;
}
// Additional price structures use confirmed closes, never account data.
function roundBase(a,atr){
 const n=a.length-1;
 for(const span of [20,32,48,72,108,144]){
  if(n<span)continue;
  const left=n-span,right=n-1,rim=a[left].c;
  let bottom=left;
  for(let i=left;i<=right;i++)if(a[i].c<a[bottom].c)bottom=i;
  const depth=rim-a[bottom].c;
  if(depth<atr*3||(bottom-left)/span<.32||(bottom-left)/span>.68||
     a[n].c<rim-depth*.17||a[n].c>rim+depth*.45)continue;
  let err=0;
  for(let i=left;i<=right;i++){
   const f=(i-left)/span;
   err+=Math.abs(a[i].c-(rim-4*depth*f*(1-f)));
  }
  if(err/span>depth*.095)continue;
  const points=Array.from({length:11},(_,j)=>{
   const i=Math.round(left+span*j/10);return {i,v:a[i].c};
  });
  return {name:'원형 바닥',dir:1,n,points,upper:()=>rim,lower:()=>a[bottom].c,broken:a[n].c>rim+atr*.12?1:0,edges:[1]};
 }
}
function risingSupport(a,ps,atr){
 const lows=ps.filter(p=>p.s<0).slice(-3),n=a.length-1;
 if(lows.length<3)return;
 const [p,q,r]=lows,lower=edge(p,r);
 if(!(p.v<q.v&&q.v<r.v)||Math.abs(lower(q.i)-q.v)>atr*.65||
    n-r.i>Math.max(4,(r.i-p.i)*.4)||a[n].c<=lower(n)+atr*.25)return;
 for(let i=p.i;i<=n;i++)if(a[i].c<lower(i)-atr*.25)return;
 return {name:'상승 추세선 지지',points:lows,lower,edges:[-1],dir:1,n,broken:0};
}
function boxBreak(a,ps,atr){
 const n=a.length-1;
 for(const len of [6,5,4]){
  const points=ps.slice(-len);
  if(points.length<len)continue;
  const highs=points.filter(p=>p.s>0).map(p=>p.v),lows=points.filter(p=>p.s<0).map(p=>p.v);
  const high=Math.max(...highs),low=Math.min(...lows),width=high-low;
  if(width<2*atr||Math.max(high-Math.min(...highs),Math.max(...lows)-low)>width*.16)continue;
  const dir=a[n].c>high+atr*.12?1:a[n].c<low-atr*.12?-1:0;
  if(!dir||a.slice(points[0].i,n).some(b=>b.c>high+atr*.12||b.c<low-atr*.12))continue;
  const volumes=a.slice(Math.max(0,n-20),n).map(b=>b.v);
  if(volumes.length<10||!volumes.every(v=>Number.isFinite(v)&&v>=0))continue;
  const avg=volumes.reduce((s,v)=>s+v,0)/volumes.length;
  if(!(avg>0&&Number.isFinite(a[n].v)&&a[n].v>=avg*1.5))continue;
  return {name:'박스권 · 거래량 '+(a[n].v/avg).toFixed(1)+'배',upper:()=>high,lower:()=>low,points,edges:[1,-1],dir,broken:dir,n};
 }
}
function classify(a,points,atr){
 const n=a.length-1,[p,q,u,v,w]=points,span=last(points).i-p.i;
 const max=Math.max(...points.map(b=>b.v)),min=Math.min(...points.map(b=>b.v)),height=max-min;
 if(height<2*atr||n-last(points).i>Math.max(5,span*.55))return;
 const tol=Math.max(atr*.42,height*.105),near=(x,y)=>Math.abs(x-y)<=tol;
 let name,dir=0,upper,lower;
 const highs=points.filter(b=>b.s>0),lows=points.filter(b=>b.s<0);
 upper=edge(highs[0],last(highs));lower=edge(lows[0],last(lows));
 if(w){
  if(!near(p.v,w.v)||Math.abs(v.v-q.v)>height*.3)return;
  const head=(u.v-(p.v+w.v)/2)*p.s;
  if(head>tol*1.5)name=p.s>0?'헤드앤숄더':'역헤드앤숄더';
  else if(near(u.v,p.v)&&near(u.v,w.v))name=p.s>0?'삼중 천장':'삼중 바닥';
  else return;
  dir=-p.s;
 }else if(!v){
  if(!near(p.v,u.v))return;
  name=p.s>0?'쌍봉':'쌍바닥';dir=-p.s;
 }else{
  const top=upper(last(points).i)-upper(p.i),bot=lower(last(points).i)-lower(p.i);
  const flatH=Math.abs(top)<=tol,flatL=Math.abs(bot)<=tol;
  const pole=impulse(a,p,span,height);
  if(upper(p.i)<=lower(p.i)||upper(n)<=lower(n))return;
  if(flatH&&flatL){name='직사각형';dir=pole}
  else if(top>tol&&bot< -tol){name='확장형 탑';dir=-1}
  else if(flatH&&bot>tol){name='상승 삼각형';dir=1}
  else if(flatL&&top< -tol){name='하락 삼각형';dir=-1}
  else if(top< -tol&&bot>tol){name=pole?'페넌트':'대칭 삼각형';dir=pole}
  else if(top*bot>0&&bot-top>tol){name=top>0?'상승 쐐기':'하락 쐐기';dir=-Math.sign(top)}
  else if(top*bot>0&&Math.abs(top-bot)<=tol){
   const flag=pole*top<0;
   name=flag?'깃발':top>0?'상승 채널':'하락 채널';dir=flag?pole:Math.sign(top);
  }else return;
  for(let i=p.i;i<last(points).i;i++)if(a[i].c>upper(i)+tol||a[i].c<lower(i)-tol)return;
 }
 const side=i=>a[i].c>upper(i)+atr*.12?1:a[i].c<lower(i)-atr*.12?-1:0;
 const broken=side(n);
 if((name==='상승 채널'&&broken===-1)||(name==='하락 채널'&&broken===1))name+=' 이탈';
 if(name==='확장형 탑'&&broken===1)return;
 const continuation=name==='깃발'||name==='페넌트'||name==='직사각형'&&!!dir;
 if(continuation&&broken===-dir)return;
 if(points.length!==4){
  if(broken===-dir)return;
  for(let i=q.i+1;i<last(points).i;i++)if(side(i)===dir)return;
 }
 for(let i=last(points).i+1;i<n;i++)if(side(i)&&(i<n-2||side(i)!==broken))return;
 return {name,dir:broken||dir,broken,upper,lower,points,n,continuation};
}
function detect(a,sets=[2,4,7].map(r=>pivots(a,r))){
 if(a.length<12)return;
 const tail=a.slice(-20),atr=tail.reduce((s,b,i)=>s+Math.max(b.h-b.l,Math.abs(b.h-(tail[i-1]?.c??b.c)),Math.abs(b.l-(tail[i-1]?.c??b.c))),0)/tail.length;
 if(!(atr>0))return;

 for(const ps of sets){
  const box=boxBreak(a,ps,atr);if(box)return box;
 }
 const round=roundBase(a,atr);if(round)return round;
 let candidate;
 for(const k of [5,4,3])for(const ps of sets)if(ps.length>=k){
  const match=classify(a,ps.slice(-k),atr);
  if(match?.broken)return match;
  if(!candidate&&match)candidate=match;
 }
 for(const ps of sets){
  const support=risingSupport(a,ps,atr);
  if(!support)continue;
  if(candidate){if(candidate.dir===1)candidate.support=support;break}
  return support;
 }
 return candidate;
}
function validBar(x){
 return x&&[x.t,x.h,x.l,x.c].every(Number.isFinite)&&x.l>0&&x.h>=x.l&&x.c<=x.h&&x.c>=x.l&&!x.forecast&&!x.predicted;
}
// Independent of RSI. Rank pairs of confirmed swing highs and swing lows
// by repeated touches, recency and how well they contain the candles.
const trendKey='hanine.auto-trend.v1',trendToggle=document.getElementById('autoTrendToggle');
const higherFrames=new Set(['12h','1d','1w','1M']);
const trendFrames=new Set(frames);
try{trendToggle.checked=localStorage.getItem(trendKey)!=='off'}catch{}
trendToggle.addEventListener('change',()=>{
 try{localStorage.setItem(trendKey,trendToggle.checked?'on':'off')}catch{}
 window.hanineChartNotes?.redraw();
});
function autoTrend(a,higher=false){
 const n=a.length-1;
 if(n<8)return;
 const recent=a.slice(-32);
 const noise=recent.reduce((sum,b)=>sum+b.h-b.l,0)/recent.length;
 if(!(noise>0))return;
 const upper=[],lower=[];
 for(const r of higher?[2,4,7,1]:[2,4,7]){
  const turns=pivots(a,r);
  for(const side of [1,-1]){
   const points=turns.filter(p=>p.s===side).slice(-9);
   const price=b=>side>0?b.h:b.l;
   for(let j=points.length-1;j>0;j--){
    const q=points[j];if(n-q.i>36)break;
    for(let k=j-1;k>=0;k--){
     const p=points[k],span=q.i-p.i;
     if(span<(higher?3:4)||n-q.i>Math.max(12,span))continue;
     const at=edge(p,q);
     let outside=0,touches=0;
     for(let i=p.i;i<=n;i++){
      const distance=side*(price(a[i])-at(i))/noise;
      if(distance>.35)outside+=Math.min(3,distance);
     }
     if(outside>Math.max(2,(n-p.i)*.12))continue;
     for(const t of points.slice(k))if(Math.abs(t.v-at(t.i))<noise*.45)touches++;
     const score=touches*3+Math.min(span,60)*.12+r*.4-outside*2-(n-q.i)*.42;
     (side>0?upper:lower).push({p,q,at,score});
    }
   }
  }
 }
 const top=lines=>lines.sort((a,b)=>b.score-a.score).slice(0,12);
 const highs=top(upper),lows=top(lower);
 let best;
 for(const h of highs)for(const l of lows){
  const from=Math.max(h.p.i,l.p.i);
  if(h.at(from)<=l.at(from)||h.at(n)<=l.at(n))continue;
  const score=h.score+l.score-Math.abs(h.q.i-l.q.i)*.1;
  if(best&&score<=best.score)continue;
  const closing=(l.at(n+1)-l.at(n))-(h.at(n+1)-h.at(n));
  const end=closing>0?n+(h.at(n)-l.at(n))/closing:Infinity;
  best={h,l,end,score};
 }
 // Sparse higher frames may have only one established boundary.
 if(!best&&higher&&(highs.length||lows.length)){
  const h=highs[0],l=lows[0];
  return !l||h&&h.score>=l.score?{h,end:Infinity}:{l,end:Infinity};
 }
 return best;
}
// Replay a bounded closed-candle prefix for each confirmation candidate.
// A past signal must never contribute to the current direction arrow.
function lastConfirmed(a,sets){
 const candidates=[];
 sets.forEach((ps,k)=>{
  const radius=[2,4,7][k];
  for(const p of ps){
   const end=p.i+radius;
   if(end>=19&&end<a.length-1&&end>=a.length-61)candidates.push({end,radius,p});
  }
 });
 for(const {end,radius,p} of candidates.sort((a,b)=>b.end-a.end)){
  const prefix=a.slice(0,end+1);
  const prior=divergence(prefix,[pivots(prefix,radius)]);
  if(prior?.at===p.i)return prior;
 }
}
function read(bars,tf,end,live=false,onlyTrend=false){
 if(!Array.isArray(bars)||!bars.length)return;
 const now=Date.now();
 let i=Math.min(end,bars.length-1);
 while(i>=0&&nextCandleTime(tf,bars[i].t)>now)i--;
 if(i<0||live&&nextCandleTime(tf,bars[i].t,2)<=now)return;
 const b=bars[i],tag=[onlyTrend,toggle.checked,waveToggle.checked,tf,i,b.t,b.h,b.l,b.c,Math.floor(now/5000)].join('/');
 const hit=cache.get(bars);if(hit?.tag===tag)return hit;
 let start=i;
 while(start>0&&i-start<159&&nextCandleTime(tf,bars[start-1].t)===bars[start].t)start--;
 const a=bars.slice(start,i+1);
 if(!a.every(validBar))return;
 const sets=!onlyTrend&&toggle.checked?[2,4,7].map(r=>pivots(a,r)):null;
 const result={tag,start,a,match:sets?detect(a,sets):null,div:sets?divergence(a,sets):null,channel:sets?longChannel(bars,tf,i,i-start):null};
 if(sets&&frames.includes(tf)&&!result.div)result.prior=lastConfirmed(a,sets);
 if(!onlyTrend&&waveToggle.checked&&frames.includes(tf))result.wave=elliott(bars,tf,i);
 cache.set(bars,result);return result;
}
const trendColor='#ffffff',channelColor='#388bff',innerColor='#b579ff';
const ink=d=>d>0?'#50efbc':d<0?'#ff899a':'#ffd17b';
function description(m){
 const title=(m.continuation?(m.dir>0?'상승 ':'하락 '):'')+m.name;
 const direction=m.dir>0?'상승':'하락';
 const state=m.name.endsWith('채널 이탈')?'':m.broken?(m.dir>0?' 돌파':' 이탈'):' 예상';
 return title+' · '+(m.dir?direction+state:'돌파 대기')+(m.support?' · 추세선 지지':'');
}
const divText=d=>d.name+(d.name.startsWith('긴 채널')?' 예상':'')+' · RSI '+d.points.map(p=>p.r.toFixed(1)).join(' → ');
const mirrors=new Set();
function syncLists(){
 for(const copy of mirrors){
  if(!copy.isConnected||copy.ownerDocument.defaultView?.closed){mirrors.delete(copy);continue}
  copy.hidden=list.hidden;
  copy.querySelector('div').replaceChildren(...Array.from(rows.children,r=>r.cloneNode(true)));
 }
}
function scan(){
 list.hidden=!toggle.checked&&!waveToggle.checked;if(list.hidden){syncLists();return}
 const frag=document.createDocumentFragment();
 for(const tf of frames){
  const a=tf==='2d'||tf==='3d'?buildMultiDayChart(candles['1d']?.slice(-486),tf):candles[tf],data=read(a,tf,Infinity,true),m=data?.match;
  const row=document.createElement('div');
  row.style.cssText='border-top:1px solid #314359;padding:4px 0;color:'+(m?ink(m.dir):'#a6b7cb');
  row.textContent=tf.replace('m','분').replace('h','시간').replace('d','일').replace('w','주').replace('M','개월')+'  '+(m?description(m):data?.div||data?.channel||data?.wave?'':!data||data.a.length<12?'자료 대기':'감지 없음');
  for(const d of [data?.div,data?.channel])if(d){
   const detail=document.createElement('div');detail.style.color=ink(d.dir);
   detail.textContent=divText(d);row.appendChild(detail);
  }
  if(data?.wave){
   const info=document.createElement('div');info.style.color='#ffda78';
   info.textContent=waveText(data.wave);row.appendChild(info);
  }
  if(toggle.checked&&!data?.div&&(!data?.channel||data?.prior)){
   const note=document.createElement('div');note.style.color='#a6b7cb';
   note.textContent=data?.channel?'단기 신호 없음':!data||data.a.length<20?'RSI 자료 대기':'현재 다이버전스 없음';
   if(data?.prior)note.textContent+=' · 과거 '+data.prior.name+' ('+(data.a.length-1-data.prior.n)+'봉 전 확인)';
   row.appendChild(note);
  }
  frag.appendChild(row);
 }
 rows.replaceChildren(frag);syncLists();
}
function levels(a){
 const lines=new Map();
 for(const [size,name] of [[20,'단기'],[60,'중기'],[120,'장기']])if(a.length>=size){
  const recent=a.slice(-size);
  for(const side of ['h','l']){
   const value=(side==='h'?Math.max:Math.min)(...recent.map(b=>b[side]));
   const line=lines.get(value)||{value,side,names:[]};line.names.push(name);lines.set(value,line);
  }
 }
 return [...lines.values()];
}
// Recover non-overlapping, confirmed formations in the visible history.
// No replay of live signals, forecasts or trading logic.
function pastGeometry(g,result,trend,waves){
 const first=Math.max(0,Math.floor(g.first)),end=result.start+result.a.length-1;
 const max=Math.max(1,Math.floor(g.pw/115)),key=[first,end,max,trend,waves].join('/');
 if(result.history?.key===key)return result.history;
 const history=result.history={key,trends:[],waves:[]};
 const bars=g.bars,tf=g.tf;
 const cutoff=trend&&result.trend?result.start+Math.min(...[result.trend.h,result.trend.l].filter(Boolean).map(b=>b.p.i)):end+1;
 const waveEnd=result.wave?.points[0].i??end+1;
 const stride=Math.max(8,Math.ceil((end-first+1)/(max*4)));
 let i=end;
 while(i>=first){
  if(!validBar(bars[i])){i--;continue}
  const lastBar=i;
  while(i>Math.max(0,first-96)&&validBar(bars[i-1])&&nextCandleTime(tf,bars[i-1].t)===bars[i].t)i--;
  const begin=i--;
  if(trend){
   const stop=Math.min(lastBar,cutoff-1);
   for(let j=stop;j>=first+8&&j>=begin+8&&history.trends.length<max;){
    const offset=Math.max(begin,j-159),tr=autoTrend(bars.slice(offset,j+1),higherFrames.has(tf));
    if(!tr){j-=stride;continue}
    const edges=[tr.h,tr.l].filter(Boolean);
    const start=offset+Math.min(...edges.map(e=>e.p.i));
    if(start>=stop||offset+Math.max(...edges.map(e=>e.q.i))<first)break;
    history.trends.push({offset,edges,j});
    j=Math.min(start-1,j-Math.ceil((end-first+1)/max));
   }
  }
  const until=Math.min(lastBar,waveEnd-1);
  if(!waves||until<=first||until-begin<4)continue;
  const candidates=[];
  for(const scale of shortWave(tf)?[1.55,2.25,3.1]:[3.6,4.8,2.8]){
   const ps=waveTurns(bars,begin,until,scale);
   for(let k=ps.length;k>=4&&ps[k-1].i>=first;k--){
    for(let len=Math.min(9,k);len>=4;len--){
     const points=ps.slice(k-len,k),tail=last(points);
     if(!countWave(points,tail.v))continue;
     const span=tail.i-points[0].i;
     candidates.push({points,from:points[0].i,to:tail.i,score:len*Math.sqrt(span)});
     break;
    }
   }
  }
  for(const c of candidates.sort((a,b)=>b.score-a.score)){
   if(history.waves.length>=max)break;
   if(history.waves.every(w=>w.to<=c.from||w.from>=c.to))history.waves.push(c);
  }
 }
 return history;
}
function paint(ctx,g,drawing,onlyTrend=false){
 const higher=higherFrames.has(g.tf),past=frames.includes(g.tf)&&onlyTrend;
 if(past)onlyTrend=false;
 const showTrend=trendToggle.checked&&trendFrames.has(g.tf);
 if((!showTrend&&(onlyTrend||!toggle.checked&&!drawing&&!(waveToggle.checked&&frames.includes(g.tf))))||!(g.hi>g.lo&&g.pw>40&&g.bottom>g.top&&g.slots>0))return;
 const end=Math.min(g.last??Infinity,Math.ceil(g.first+g.slots)-1);
 const result=read(g.bars,g.tf,end,false,onlyTrend);if(!result)return;
 const {a,div:d,channel:ch,start}=result,m=past?null:result.match,L=g.left,R=L+g.pw,T=g.top,B=g.bottom;
 const x=i=>L+(i+start-g.first+.5)*g.pw/g.slots,y=v=>B-(v-g.lo)*(B-T)/(g.hi-g.lo);
 const line=(x1,y1,x2,y2,color,dash=[])=>{
  ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
 };
 function badge(text,left,top,color){
  ctx.fillStyle='#081625ef';ctx.fillRect(left,top,Math.min(g.pw,ctx.measureText(text).width+12),17);
  ctx.fillStyle=color;ctx.fillText(text,left+5,top+9,g.pw-10);
 }
 ctx.save();
 try{
  ctx.beginPath();ctx.rect(L,T,g.pw,B-T);ctx.clip();ctx.font='bold 11px sans-serif';ctx.textBaseline='middle';ctx.textAlign='left';ctx.lineWidth=1.4;
  const bounds=[],ax=i=>x(i-start);
  const trendLine=(a,b,c,d)=>{
   bounds.push([a,b,c,d]);line(a,b,c,d,trendColor);
  };
  if(showTrend||trendToggle.checked&&result.wave?.rebound){
   if(!('trend' in result))result.trend=reboundTrend(result.wave,start,start+a.length-1,g.bars)||(showTrend?autoTrend(a,higher):null);
   const trend=result.trend;
   if(trend){
    const limit=Math.min(trend.end,g.first+g.slots-start-.5);
    const color=trendColor;
    for(const bound of [trend.h,trend.l]){
     if(!bound)continue;
     const {p,q,at}=bound;
     trendLine(x(p.i),y(p.v),x(q.i),y(q.v));
     if(limit>q.i)trendLine(x(q.i),y(q.v),x(limit),y(at(limit)));
     ctx.fillStyle=color;
     for(const t of [p,q])ctx.fillRect(x(t.i)-2,y(t.v)-2,4,4);
    }
   }
  }
  const wantWaves=waveToggle.checked&&!drawing&&frames.includes(g.tf);
  if(!drawing&&(showTrend||wantWaves)&&start+a.length-g.first>=10){
   const history=pastGeometry(g,result,showTrend,wantWaves);
   ctx.save();ctx.globalAlpha=.72;ctx.lineWidth=1.2;
   for(const {offset,edges,j} of history.trends)for(const {p,at} of edges){
    trendLine(ax(offset+p.i),y(p.v),ax(j),y(at(j-offset)));
   }
   ctx.font='bold 11px sans-serif';ctx.textAlign='center';
   for(const {points} of history.waves){
    const dir=-points[0].s;
    let prev=-Infinity;
    for(let k=1;k<points.length;k++){
     const p=points[k-1],q=points[k],px=ax(q.i),py=y(q.v);
     const color=(k>5?-dir:dir)>0?'#31ed79':'#ff5050';
     line(ax(p.i),y(p.v),px,py,color);
     if(px>=L&&px-prev>=16){
      ctx.fillStyle=color;ctx.fillText(waveNames[k],px,py-11*q.s);prev=px;
     }
    }
   }
   ctx.restore();
  }
  if(onlyTrend)return;
  const paintTurn=result.wave&&!drawing?paintWave(ctx,g,result.wave,ax,y,line,badge,bounds):null;
  if(drawing){
   const lines=levels(a).sort((a,b)=>b.value-a.value);
   const step=Math.min(18,(B-T)/Math.max(1,lines.length));
   let next=T;
   for(let j=0;j<lines.length;j++){
    const {value,side,names}=lines[j],py=y(value),color=ink(side==='l'?1:-1);
    if(py>=T&&py<=B)line(L,py,R,py,color,[6,4]);
    const top=Math.max(next,Math.min(py-9,B-step*(lines.length-j)));
    badge((py<T?'▲ ':py>B?'▼ ':'')+names.join('/')+(side==='l'?' 지지 ':' 저항 ')+value.toLocaleString('en-US',{maximumFractionDigits:2}),L+2,top,color);
    next=top+step;
   }
   if(!lines.length)badge('지지·저항 · 확정봉 20개 필요',L+2,T+2,ink(0));
  }else if(m&&x(m.n)>=L&&x(m.n)<=R){
   const color=channelColor,p=m.points;
   for(let i=1;i<p.length;i++)line(x(p[i-1].i),y(p[i-1].v),x(p[i].i),y(p[i].v),innerColor);
   for(const s of m.edges||[1,-1]){
    if(!m.edges&&p.length!==4&&s===p[0].s)continue;
    const bound=s>0?m.upper:m.lower;
    line(x(p[0].i),y(bound(p[0].i)),x(m.n),y(bound(m.n)),color);
   }
   if(m.support){
    const support=m.support;
    line(x(support.points[0].i),y(support.points[0].v),x(m.n),y(support.lower(m.n)),color);
   }
   badge(description(m),L+3,B-20,ink(m.dir));
  }
  // The last candle can be partly visible. Clip the lines themselves,
  // not the entire signal based on the center of that candle.
  if(!toggle.checked){paintTurn?.();return;}
  const prior=!d&&result.prior,shown=d||prior;
  let labelY=B-20-(!drawing&&m?19:0);
  function highlight(x1,y1,x2,y2,color,width){
   ctx.lineWidth=width+2;
   line(x1,y1,x2,y2,'#080f19ce');
   ctx.lineWidth=width;
   line(x1,y1,x2,y2,color);
  }
  function mark(points,color){
   for(const p of points){
    const px=x(p.i),py=y(p.v);
    ctx.fillStyle='#0b1120';ctx.fillRect(px-4,py-4,8,8);
    ctx.fillStyle=color;ctx.fillRect(px-3,py-3,6,6);
   }
  }
  if(longLines.checked&&ch&&x(ch.n)>=L&&x(ch.from)<=R){
   const color=channelColor;
   for(const boundary of [ch.upper,ch.lower]){
    highlight(x(ch.from),y(boundary(ch.from)),x(ch.n),y(boundary(ch.n)),color,1.9);
   }
   mark(ch.points,color);
  }
  const onScreen=shown&&x(shown.at)>=L&&x(shown.points[0].i)<=R;
  if(onScreen){
   const color=innerColor,ps=shown.points;
   for(let i=1;i<ps.length;i++){
    const u=ps[i-1],v=ps[i];
    highlight(x(u.i),y(u.v),x(v.i),y(v.v),color,d?2.7:2.1);
   }
   mark(ps,color);
   const text=d?divText(d):'과거 '+prior.name+' · '+(a.length-1-prior.n)+'봉 전 확인';
   badge(text,L+3,Math.max(T,labelY),d?'#d6b5ff':'#aec1d4');labelY-=19;
  }else if(!drawing&&!d&&!ch&&(higher||result.wave?.rebound||showTrend&&result.trend)){
   badge(a.length<20?'RSI 자료 대기':prior?'과거 다이버전스 · 화면 왼쪽':'현재 다이버전스 없음',L+3,Math.max(T,labelY),'#aec1d4');
  }
  if(ch&&x(ch.n)>=L&&x(ch.from)<=R)badge(divText(ch),L+3,Math.max(T,labelY),ink(ch.dir));
  const signal=m||d||ch;
  if(!past&&!drawing&&signal&&x(signal.n)>=L&&x(signal.n)<=R){
   const conflict=(m?.dir&&d&&m.dir!==d.dir)||(ch&&[m,d].some(v=>v?.dir&&v.dir!==ch.dir));
   const dir=conflict?0:signal.dir;
   const text=conflict?'신호 엇갈림':dir>0?'상승 예상':dir<0?'하락 예상':'돌파 대기';
   ctx.font='bold 13px sans-serif';
   const width=ctx.measureText(text).width+12;
   const room=R-x(signal.n)>width+12;
   const minTop=T+(result.wave?24:3),maxTop=B-22-19*([m,onScreen,ch].filter(Boolean).length);
   if(maxTop>=minTop&&g.pw>=width+6){
    const left=room?x(signal.n)+9:R-width-3;
    const top=room?Math.max(minTop,Math.min(maxTop,y(last(a).c)-9-dir*24)):minTop;
    badge(text,left,top,ink(dir));
   }
   ctx.font='bold 11px sans-serif';
  }
  paintTurn?.();
 }finally{ctx.restore()}
}
toggle.addEventListener('change',()=>{
 try{localStorage.setItem(key,toggle.checked?'on':'off')}catch{}
 scan();window.hanineChartNotes?.redraw();
});
window.addEventListener('DOMContentLoaded',()=>{scan();setInterval(()=>{if((toggle.checked||waveToggle.checked)&&!document.hidden)scan()},5000)});
window.haninePatterns={paint,mirror(copy){if(copy)mirrors.add(copy)}};
})();
