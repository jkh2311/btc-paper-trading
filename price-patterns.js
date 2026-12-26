// Read-only price geometry. No account, signal engine or order dependencies.
(()=>{
'use strict';
const key='hanine.price-patterns.v1', frames=['1m','3m','5m','10m','15m','20m','30m','45m','1h','2h','3h','4h','6h','8h','12h','1d','2d','3d','1w','1M'];
const toggle=document.getElementById('pricePatternToggle'),list=document.getElementById('pricePatternList'),rows=document.getElementById('pricePatternRows');
try{toggle.checked=localStorage.getItem(key)!=='off'}catch{}
const last=a=>a[a.length-1], cache=new WeakMap();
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
 const continuation=name==='깃발'||name==='페넌트';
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

 for(const k of [5,4,3])for(const ps of sets)if(ps.length>=k){
  const match=classify(a,ps.slice(-k),atr);
  if(match)return match;
 }
}
function validBar(x){
 return x&&[x.t,x.h,x.l,x.c].every(Number.isFinite)&&x.l>0&&x.h>=x.l&&x.c<=x.h&&x.c>=x.l&&!x.forecast&&!x.predicted;
}
// Independent of RSI. Rank pairs of confirmed swing highs and swing lows
// by repeated touches, recency and how well they contain the candles.
const trendKey='hanine.auto-trend.v1',trendToggle=document.getElementById('autoTrendToggle');
const higherFrames=new Set(['12h','1d','1w','1M']);
const trendFrames=new Set(['1m','3m','5m','10m',...higherFrames]);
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
 const ends=new Set();
 sets.forEach((ps,k)=>{
  const radius=[2,4,7][k];
  for(const p of ps){
   const end=p.i+radius;
   if(end>=19&&end<a.length-1&&end>=a.length-61)ends.add(end);
  }
 });
 for(const end of [...ends].sort((a,b)=>b-a)){
  const prefix=a.slice(0,end+1);
  const prior=divergence(prefix,[2,4,7].map(r=>pivots(prefix,r)));
  if(prior)return prior;
 }
}
function read(bars,tf,end,live=false,onlyTrend=false){
 if(!Array.isArray(bars)||!bars.length)return;
 const now=Date.now();
 let i=Math.min(end,bars.length-1);
 while(i>=0&&nextCandleTime(tf,bars[i].t)>now)i--;
 if(i<0||live&&nextCandleTime(tf,bars[i].t,2)<=now)return;
 const b=bars[i],tag=[onlyTrend,toggle.checked,tf,i,b.t,b.h,b.l,b.c,Math.floor(now/5000)].join('/');
 const hit=cache.get(bars);if(hit?.tag===tag)return hit;
 let start=i;
 while(start>0&&i-start<159&&nextCandleTime(tf,bars[start-1].t)===bars[start].t)start--;
 const a=bars.slice(start,i+1);
 if(!a.every(validBar))return;
 const sets=!onlyTrend&&toggle.checked?[2,4,7].map(r=>pivots(a,r)):null;
 const result={tag,start,a,match:sets?detect(a,sets):null,div:sets?divergence(a,sets):null,channel:sets?longChannel(bars,tf,i,i-start):null};
 if(sets&&higherFrames.has(tf)&&!result.div&&!result.channel)result.prior=lastConfirmed(a,sets);
 cache.set(bars,result);return result;
}
const ink=d=>d>0?'#50efbc':d<0?'#ff899a':'#ffd17b';
const description=m=>(m.continuation?(m.dir>0?'상승 ':'하락 '):'')+m.name+' · '+(m.dir?(m.dir>0?'↑ 상승':'↓ 하락')+(m.broken?' 돌파':' 예상'):'↕ 돌파 대기');
const divText=d=>d.name+' '+(d.dir>0?'↑':'↓')+' · RSI '+d.points.map(p=>p.r.toFixed(1)).join(' → ');
const mirrors=new Set();
function syncLists(){
 for(const copy of mirrors){
  if(!copy.isConnected||copy.ownerDocument.defaultView?.closed){mirrors.delete(copy);continue}
  copy.hidden=list.hidden;
  copy.querySelector('div').replaceChildren(...Array.from(rows.children,r=>r.cloneNode(true)));
 }
}
function scan(){
 list.hidden=!toggle.checked;if(!toggle.checked){syncLists();return}
 const frag=document.createDocumentFragment();
 for(const tf of frames){
  const a=tf==='2d'||tf==='3d'?buildMultiDayChart(candles['1d']?.slice(-486),tf):candles[tf],data=read(a,tf,Infinity,true),m=data?.match;
  const row=document.createElement('div');
  row.style.cssText='border-top:1px solid #314359;padding:4px 0;color:'+(m?ink(m.dir):'#a6b7cb');
  row.textContent=tf.replace('m','분').replace('h','시간').replace('d','일').replace('w','주').replace('M','개월')+'  '+(m?description(m):data?.div||data?.channel?'':!data||data.a.length<12?'자료 대기':'감지 없음');
  for(const d of [data?.div,data?.channel])if(d){
   const detail=document.createElement('div');detail.style.color=ink(d.dir);
   detail.textContent=divText(d);row.appendChild(detail);
  }
  if(higherFrames.has(tf)&&!data?.div&&!data?.channel){
   const note=document.createElement('div');note.style.color='#a6b7cb';
   note.textContent=!data||data.a.length<20?'RSI 자료 대기':'현재 다이버전스 없음';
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
const detailToggle=document.getElementById('patternDetailToggle'),detailKey='hanine.pattern-details.v1';
try{detailToggle.checked=localStorage.getItem(detailKey)==='on'}catch{}
detailToggle.addEventListener('change',()=>{
 try{localStorage.setItem(detailKey,detailToggle.checked?'on':'off')}catch{}
 window.hanineChartNotes?.redraw();
});
function paint(ctx,g,drawing,onlyTrend=false){
 const higher=higherFrames.has(g.tf),past=higher&&onlyTrend;
 if(past)onlyTrend=false;
 const showTrend=trendToggle.checked&&trendFrames.has(g.tf);
 if((!showTrend&&(onlyTrend||!toggle.checked&&!drawing))||!(g.hi>g.lo&&g.pw>40&&g.bottom>g.top&&g.slots>0))return;
 const end=Math.min(g.last??Infinity,Math.ceil(g.first+g.slots)-1);
 const result=read(g.bars,g.tf,end,false,onlyTrend);if(!result)return;
 const {a,div:d,channel:ch,start}=result,m=past?null:result.match,L=g.left,R=L+g.pw,T=g.top,B=g.bottom;
 const x=i=>L+(i+start-g.first+.5)*g.pw/g.slots,y=v=>B-(v-g.lo)*(B-T)/(g.hi-g.lo);
 const detailed=detailToggle.checked,labels=[];
 const line=(x1,y1,x2,y2,color,dash=[])=>{
  ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
 };
 function badge(...args){labels.push(args)}
 function paintBadge(text,left,top,color){
  ctx.fillStyle='#081625ef';ctx.fillRect(left,top,Math.min(g.pw,ctx.measureText(text).width+12),17);
  ctx.fillStyle=color;ctx.fillText(text,left+5,top+9,g.pw-10);
 }
 ctx.save();
 try{
  ctx.beginPath();ctx.rect(L,T,g.pw,B-T);ctx.clip();ctx.font='bold 11px sans-serif';ctx.textBaseline='middle';ctx.textAlign='left';ctx.lineWidth=1.15;
  ctx.save();
  // Mask real candle bodies once for all automated traces. Keep wick tips visible.
  const bw=g.pw/g.slots,body=Math.max(1,Math.min(bw*.66,bw-1));
  if(bw>=3){
   ctx.beginPath();ctx.rect(L,T,g.pw,B-T);
   for(let i=Math.max(0,Math.floor(g.first));i<=Math.min(g.bars.length-1,end);i++){
    const b=g.bars[i];if(!Number.isFinite(b?.o)||!Number.isFinite(b.c))continue;
    ctx.rect(x(i-start)-body/2,Math.min(y(b.o),y(b.c)),body,Math.max(1,Math.abs(y(b.o)-y(b.c))));
   }
   ctx.clip('evenodd');
  }
  const boundaries=[];
  function drawEdge(at,from,to,color,dash){
   const lo=Math.max(from,g.first-start-.5),hi=Math.min(to,g.first+g.slots-start-.5);
   if(hi<=lo)return;
   if(!detailed&&boundaries.some(b=>{
    const u=Math.max(lo,b.lo),v=Math.min(hi,b.hi);
    return v-u>=(hi-lo)*.65&&Math.abs(y(at(u))-y(b.at(u)))<5&&Math.abs(y(at(v))-y(b.at(v)))<5;
   }))return;
   boundaries.push({at,lo,hi});
   line(x(lo),y(at(lo)),x(hi),y(at(hi)),color,dash);
  }
  if(showTrend){
   if(!('trend' in result))result.trend=autoTrend(a,higher);
   const trend=result.trend;
   if(trend){
    const limit=Math.min(trend.end,g.first+g.slots-start-.5);
    for(const [bound,color] of [[trend.h,'#ff996be6'],[trend.l,'#43eaffe6']]){
     if(!bound)continue;
     const {p,q,at}=bound;
     boundaries.push({at,lo:p.i,hi:limit});
     line(x(p.i),y(p.v),x(q.i),y(q.v),color,[7,4]);
     if(limit>q.i)line(x(q.i),y(q.v),x(limit),y(at(limit)),color,[2,5]);
     ctx.fillStyle=color;
     for(const t of [p,q])ctx.fillRect(x(t.i)-1.5,y(t.v)-1.5,3,3);
    }
   }
  }
  if(onlyTrend)return;
  if(higher&&!drawing&&toggle.checked){
   const prior=result.prior;
   if(prior&&x(prior.at)>=L&&x(prior.at)<=R){
    const ps=prior.points;
    for(let i=1;i<ps.length;i++){
     const u=ps[i-1],v=ps[i];
     line(x(u.i),y(u.v),x(v.i),y(v.v),'#ce9bd9',[3,3]);
    }
    badge('과거 '+prior.name+' · '+(a.length-1-prior.n)+'봉 전 확인',L+3,B-(m?39:20),'#e7c1ee');
   }else if(!d&&!ch){
    badge(a.length<20?'RSI 자료 대기':'다이버전스 없음',L+3,B-(m?39:20),'#aec1d4');
   }
  }
  if(!drawing&&ch&&x(ch.n)>=L&&x(ch.n)<=R){
   const color=ink(ch.dir);
   ctx.lineWidth=1.15;
   for(const boundary of [ch.upper,ch.lower]){
    drawEdge(boundary,ch.from,ch.n,'#ec9df1cc',[8,4,2,4]);
   }
   for(const p of ch.points){
    ctx.fillStyle='#ec9df1';ctx.fillRect(x(p.i)-1.5,y(p.v)-1.5,3,3);
   }
   ctx.lineWidth=1.1;
   badge(divText(ch),L+3,Math.max(T,B-20-19*(Number(!!m)+Number(!!d))),color);
  }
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
   const color=ink(m.dir),p=m.points;
   if(detailed)for(let i=1;i<p.length;i++)line(x(p[i-1].i),y(p[i-1].v),x(p[i].i),y(p[i].v),'#c6d3e6ab',[2,4]);
   for(const s of [1,-1]){
    if(p.length!==4&&s===p[0].s)continue;
    const bound=s>0?m.upper:m.lower;
    if(detailed||!ch||p.length!==4)drawEdge(bound,p[0].i,m.n,'#c6d3e6bc',[4,5]);
   }
   badge(description(m),L+3,B-20,color);
  }
  const signal=m||d||ch;
  const conflict=ch&&[m,d].some(v=>v?.dir&&v.dir!==ch.dir);
  if(!past&&!drawing&&!conflict&&signal&&x(signal.n)>=L&&x(signal.n)<=R&&!(m&&d&&m.dir&&m.dir!==d.dir)){
   const color=ink(signal.dir);
   const ax=x(signal.n)+bw*1.5+3,ay=y(last(a).c),bx=Math.min(R-5,ax+Math.min(40,g.pw*.12));
   if(bx-ax>10)for(const d of signal.dir?[signal.dir]:[1,-1]){
    const by=Math.max(T+6,Math.min(B-6,ay-d*Math.min(38,(B-T)*.16)));
    line(ax,ay,bx,by,color,[4,3]);
    const angle=Math.atan2(by-ay,bx-ax);
    for(const offset of [-.55,.55])line(bx,by,bx-7*Math.cos(angle+offset),by-7*Math.sin(angle+offset),color);
   }
  }
  if(!drawing&&d&&x(d.n)>=L&&x(d.n)<=R){
   const color=ink(d.dir),ps=d.points;
   ctx.lineWidth=1.5;
   for(let i=1;i<ps.length;i++){
    const u=ps[i-1],v=ps[i];
    drawEdge(edge(u,v),u.i,v.i,'#ff91dd',[2,3]);
   }
   for(const p of ps){
    const px=x(p.i),py=y(p.v);
    ctx.fillStyle='#ff91dd';ctx.fillRect(px-2,py-2,4,4);
   }
   badge(divText(d),L+3,B-(m?39:20),color);
  }
 }finally{
  ctx.restore();
  for(const args of labels)paintBadge(...args);
  ctx.restore();ctx.beginPath();
 }
}
toggle.addEventListener('change',()=>{
 try{localStorage.setItem(key,toggle.checked?'on':'off')}catch{}
 scan();window.hanineChartNotes?.redraw();
});
window.addEventListener('DOMContentLoaded',()=>{scan();setInterval(()=>{if(toggle.checked&&!document.hidden)scan()},5000)});
window.haninePatterns={paint,mirror(copy){if(copy)mirrors.add(copy)}};
})();
