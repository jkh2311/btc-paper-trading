/* Device-local candle annotations. Only chart geometry and note records are used. */
(()=>{
'use strict';
const KEY='hanine-chart-notes-v1',MAX=500,LIMIT=500,HOLD_MS=2000;
const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
const SLOT_IDS=[1,2,3,4],LEGACY_SLOT=0;
const slotName=n=>n===4?'순위예측':n===0?'일반 미래 메모 (예측 모두 OFF)':'미래예측 '+n;
const isSlot=n=>Number.isInteger(n)&&SLOT_IDS.includes(n);
function selectedSlots(g){return [...new Set((Array.isArray(g?.forecastNoteSlots)?g.forecastNoteSlots:[]).filter(isSlot))].sort((a,b)=>a-b);}
function noteVisible(n,g){
 if(!n.free)return true;
 const slot=isSlot(n.forecastSlot)||n.forecastSlot===0?n.forecastSlot:LEGACY_SLOT,selected=selectedSlots(g);
 return slot===0?selected.length===0:selected.includes(slot);
}
// Parallel and Fibonacci channels share the annotation timeline, not the
// forecast memo filters. Store exact lower anchor times/prices and a price width.
const historical=k=>k==='historicalTrend';
const channelKind=k=>historical(k)||k==='channel'||k==='fibChannel';
const channelName=k=>historical(k)?'추세선':k==='fibChannel'?'피보나치 채널':'추세선 채널';
const channelColor=k=>historical(k)?'#ffd477':k==='fibChannel'?'#d7a5ff':'#64d9dc';
const channelLevels=k=>historical(k)?[0]:k==='fibChannel'?[0,.236,.382,.5,.618,.786,1]:[0,.5,1];
const validChannel=n=>channelKind(n?.kind)&&Array.isArray(n.points)&&n.points.length===2&&n.points.every(p=>Number.isFinite(p?.t)&&Math.abs(p.t)<8.64e15&&Number.isFinite(p.p)&&p.p>0)&&n.points[0].t<n.points[1].t&&Number.isFinite(n.width)&&(historical(n.kind)?n.width===0:n.width>0);
const clean=raw=>{
 try{
  const list=JSON.parse(raw||'[]');if(!Array.isArray(list))return [];
  const valid=list.filter(n=>n&&typeof n.id==='string'&&Number.isFinite(n.time)&&Math.abs(n.time)<8.64e15);
  const messages=valid.filter(n=>n.kind!=='dateLine'&&typeof n.text==='string'&&n.text.trim()&&['above','below'].includes(n.side)).slice(0,MAX)
   .map(n=>({id:n.id,time:n.time,tf:String(n.tf||''),text:n.text.slice(0,LIMIT),side:n.side,dx:clamp(Number(n.dx)||0,-2000,2000),dy:clamp(Number(n.dy)||32,12,2000),...(n.free===true&&Number.isFinite(n.price)?{free:true,price:n.price,forecastSlot:isSlot(n.forecastSlot)||n.forecastSlot===0?n.forecastSlot:LEGACY_SLOT}:{})}));
  const dates=valid.filter(n=>n.kind==='dateLine').slice(0,MAX).map(n=>({id:n.id,time:n.time,tf:String(n.tf||''),kind:'dateLine'}));
  const channels=valid.filter(validChannel).slice(0,200).map(n=>({id:n.id,time:n.points[0].t,tf:String(n.tf||''),kind:n.kind,points:n.points.map(p=>({t:p.t,p:p.p})),width:n.width}));
  return [...messages,...dates,...channels];
 }catch(_){return []}
};
let notes=[];try{notes=clean(localStorage.getItem(KEY))}catch(_){}
const states=new WeakMap(),canvases=new Set(),windows=new WeakSet(),controllers=new WeakMap();
let active=null,editor=null,drag=null,channelSelection=null,refreshQueued=false;
function redraw(){
 if(refreshQueued)return;refreshQueued=true;
 setTimeout(()=>{refreshQueued=false;const callbacks=new Set();
  for(const cv of canvases){if(!cv.isConnected){canvases.delete(cv);continue}const s=states.get(cv);if(s?.repaint)callbacks.add(s.repaint)}
  for(const repaint of callbacks){try{repaint()}catch(e){console.warn('캔들 메모 다시 그리기:',e)}}
 },0);
}
function commit(next,trendCanvas=null){
 try{localStorage.setItem(KEY,JSON.stringify(next));notes=next;if(trendCanvas)queueChannelPaint(trendCanvas);else redraw();return true}catch(_){return false}
}
window.addEventListener('storage',e=>{if(e.key===KEY){notes=clean(e.newValue);redraw()}});
function state(cv){let s=states.get(cv);if(!s){s={hits:[],g:null,repaint:null,allowed:null};states.set(cv,s)}canvases.add(cv);install(cv.ownerDocument.defaultView);return s}
function bind(cv,repaint,allowed){if(!cv)return;const s=state(cv);if(repaint)s.repaint=repaint;if(allowed)s.allowed=allowed}
function isAllowed(cv,s){return !cv.priceMeasureState&&!cv.priceMeasureChoice&&(!s.allowed||s.allowed())}
function geometry(cv){
 const s=states.get(cv),g=cv.priceMeasureGeometry;
 return s&&g&&s.g===g&&g.bars?.length&&g.pw>0&&g.slots>0&&g.hi>g.lo&&g.bottom>g.top?g:null;
}
function atTime(g,time){
 let target;try{target=candleOpenTime(g.tf,time)}catch(_){target=time}
 const bars=g.bars;
 const find=t=>{let a=0,b=bars.length;while(a<b){const m=(a+b)>>>1;if(bars[m].t<t)a=m+1;else b=m}return a<bars.length&&bars[a].t===t?a:-1};
 const exact=find(time);return exact>=0?exact:find(target);
}
const lastReal=g=>Math.min(g.bars.length-1,Number.isInteger(g.last)?g.last:g.bars.length-1);
const visiblePosition=(g,i)=>Number.isFinite(i)&&i+.5>=g.first&&i+.5<g.first+g.slots;
function shown(g,i){return i>=0&&i<=lastReal(g)&&visiblePosition(g,i)}
function stepTime(tf,t,k=1){
 // Calendar months use real month boundaries, not a 30-day approximation.
 if(tf==='1M'){const d=new Date(t);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+k,1)}
 const m=String(tf).match(/^(\d+)([smhdw])$/),unit={s:1000,m:60000,h:3600000,d:86400000,w:604800000};
 const duration=m?Number(m[1])*unit[m[2]]:60000;
 return t+duration*k;
}
function timeAtSlot(g,i){
 const last=lastReal(g);if(i<0||last<0)return null;
 return i<=last?g.bars[i]?.t:stepTime(g.tf,g.bars[last].t,i-last);
}
function futureIndex(g,time){
 const last=lastReal(g),t=g.bars[last]?.t;if(!Number.isFinite(t))return NaN;
 if(g.tf==='1M'){
  const a=new Date(t),b=new Date(time),m=(b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth(),open=stepTime(g.tf,t,m);
  return last+m+(time-open)/(stepTime(g.tf,open)-open);
 }
 return last+(time-t)/(stepTime(g.tf,t)-t);
}
function positionForTime(g,time){
 const last=lastReal(g);if(last<0)return NaN;
 if(time>=g.bars[last].t)return futureIndex(g,time);
 let lo=0,hi=last+1;while(lo<hi){const mid=(lo+hi)>>>1;if(g.bars[mid].t<=time)lo=mid+1;else hi=mid}
 const i=lo-1;if(i<0||i>last)return NaN;
 const t=g.bars[i].t,next=stepTime(g.tf,t);
 return time>=t&&time<next?i+(time-t)/(next-t):NaN;
}
function timeAtPosition(g,pos){
 const i=Math.floor(pos),t=timeAtSlot(g,i);if(!Number.isFinite(t))return null;
 return Math.round(t+(pos-i)*(stepTime(g.tf,t)-t));
}
const xAt=(g,i)=>g.left+(i-g.first+.5)*g.pw/g.slots;
const priceAt=(g,y)=>g.hi-(y-g.top)/(g.bottom-g.top)*(g.hi-g.lo);
const yAt=(g,p)=>g.top+(g.hi-p)/(g.hi-g.lo)*(g.bottom-g.top);
function anchor(g,i,side,n){
 const p=n?.free?n.price:side==='above'?g.bars[i]?.h:g.bars[i]?.l;
 return {x:xAt(g,i),y:yAt(g,p)};
}
const dateFmt=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function dateText(t){
 const v=Object.fromEntries(dateFmt.formatToParts(t).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
 return v.year+'-'+v.month+'-'+v.day+' '+v.hour+':'+v.minute+(v.second==='00'?'':':'+v.second);
}
function paintDateLines(ctx,g,hits=null){
 if(!g.bars?.length||!(g.pw>0&&g.slots>0&&g.height>g.top))return;
 ctx.save();
 try{
  const h=Math.max(g.top,g.height-(hits?4:0));ctx.beginPath();ctx.rect(g.left,g.top,g.pw,h-g.top);ctx.clip();
  ctx.font='bold 11px sans-serif';ctx.textBaseline='top';ctx.textAlign='left';
  for(const record of notes){
   if(record.kind!=='dateLine')continue;
   const n=drag?.note.id===record.id?drag.note:record,i=positionForTime(g,n.time);
   if(!visiblePosition(g,i))continue;
   const x=xAt(g,i);ctx.globalAlpha=.9;ctx.strokeStyle='#b49aff';ctx.lineWidth=1.5;ctx.setLineDash([6,4]);ctx.beginPath();ctx.moveTo(x,g.top);ctx.lineTo(x,h);ctx.stroke();ctx.setLineDash([]);ctx.globalAlpha=1;
   if(hits){
    const label=dateText(n.time)+' KST',w=Math.min(g.pw-6,ctx.measureText(label).width+14),y=g.top+3,bx=clamp(x-w/2,g.left+3,g.left+g.pw-w-3);
    ctx.fillStyle='#30264b';ctx.fillRect(bx,y,w,18);ctx.strokeStyle='#b49aff';ctx.strokeRect(bx+.5,y+.5,w-1,17);
    ctx.fillStyle='#f4eaff';ctx.fillText(label,bx+7,y+3,Math.max(1,w-14));
    hits.push({note:n,x:bx,y,w,h:18,lineX:x,lineTop:g.top,lineBottom:g.bottom});
   }
  }
 }finally{ctx.restore();ctx.beginPath()}
}
function paintIndicators(ctx,g){if(notes.some(n=>n.kind==='dateLine'))paintDateLines(ctx,g)}

function channelIndex(g,t){
 const i=positionForTime(g,t);if(Number.isFinite(i))return i;
 if(t<g.bars[0].t)return futureIndex({...g,last:0},t);
 // Historical archives can have gaps. Use elapsed time rather than snapping
 // the two saved anchors onto an unrelated loaded candle.
 const k=atTime(g,t);if(k>=0)return k;
 return futureIndex({...g,last:0},t);
}
function channelGeometry(g,n){
 const pts=n.points||[];if(!pts.length)return null;
 const xy=pt=>({x:xAt(g,channelIndex(g,pt.t)),y:yAt(g,pt.p)});
 const a=xy(pts[0]),b=pts[1]?xy(pts[1]):null;
 if(!Number.isFinite(a.x)||!Number.isFinite(a.y))return null;
 if(!b||!Number.isFinite(b.x)||!Number.isFinite(b.y)||b.x<=a.x+.001)return {a,b:null};
 const height=(n.width||0)/(g.hi-g.lo)*(g.bottom-g.top),slope=(b.y-a.y)/(b.x-a.x);
 return {a,b,height,slope,at:x=>a.y+(x-a.x)*slope};
}
function channelSegment(g,c,ratio,x0,x1){
 if(!c.b||x1<x0)return null;
 let l=Math.max(g.left,x0),r=Math.min(g.left+g.pw,x1);if(r<l)return null;
 const y=x=>c.at(x)-ratio*c.height;
 if(Math.abs(c.slope)<1e-12){if(y(l)<g.top||y(l)>g.bottom)return null;}
 else{
  const u=c.a.x+(g.top+ratio*c.height-c.a.y)/c.slope,v=c.a.x+(g.bottom+ratio*c.height-c.a.y)/c.slope;
  l=Math.max(l,Math.min(u,v));r=Math.min(r,Math.max(u,v));if(r<l)return null;
 }
 return [{x:l,y:y(l)},{x:r,y:y(r)}];
}
function segmentDistance(p,a,b){
 const dx=b.x-a.x,dy=b.y-a.y,d=dx*dx+dy*dy;
 const f=d?clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/d,0,1):0;
 return Math.hypot(p.x-a.x-f*dx,p.y-a.y-f*dy);
}
function channelHandles(c){
 if(!c.b)return [{...c.a,mode:'a'}];
 return [{...c.a,mode:'a'},{...c.b,mode:'b'},...(c.height>0?[{x:c.b.x,y:c.b.y-c.height,mode:'width'}]:[])];
}
function channelHit(h,p){
 const {geo:c,g,note:n}=h;if(!c?.b||p.x<g.left||p.x>g.left+g.pw||p.y<g.top||p.y>g.bottom)return null;
 let best=null,d=10;
 for(const q of channelHandles(c)){if(q.x<g.left||q.x>g.left+g.pw||q.y<g.top||q.y>g.bottom)continue;const v=Math.hypot(q.x-p.x,q.y-p.y);if(v<d){best={...h,mode:q.mode,dist:v};d=v}}
 if(best)return best;
 d=7;for(const ratio of channelLevels(n.kind)){const q=channelSegment(g,c,ratio,c.a.x,g.left+g.pw);if(!q)continue;const v=segmentDistance(p,q[0],q[1]);if(v<d){d=v;best={...h,mode:ratio===1?'width':'move',dist:v}}}
 return best;
}
function paintChannel(ctx,g,n,selected,draft=false){
 const c=channelGeometry(g,n);if(!c)return null;
 const ink=channelColor(n.kind);
 ctx.save();try{
  ctx.beginPath();ctx.rect(g.left,g.top,g.pw,g.bottom-g.top);ctx.clip();
  const line=(q,color,width,dash=[])=>{if(!q)return;ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.beginPath();ctx.moveTo(q[0].x,q[0].y);ctx.lineTo(q[1].x,q[1].y);ctx.stroke()};
  if(c.b){
   // A faint fill does not obscure the candles or existing indicators.
   const x0=Math.max(g.left,c.a.x),x1=Math.min(g.left+g.pw,c.b.x);
   if(c.height>0&&x1>x0){
    ctx.fillStyle=ink;ctx.globalAlpha=.045;ctx.beginPath();ctx.moveTo(x0,clamp(c.at(x0),g.top,g.bottom));ctx.lineTo(x1,clamp(c.at(x1),g.top,g.bottom));ctx.lineTo(x1,clamp(c.at(x1)-c.height,g.top,g.bottom));ctx.lineTo(x0,clamp(c.at(x0)-c.height,g.top,g.bottom));ctx.closePath();ctx.fill();ctx.globalAlpha=1;
   }
   const levels=c.height>0?channelLevels(n.kind):[0];
   for(const ratio of levels){
    const edge=ratio===0||ratio===1,stroke=selected?2.4:edge?1.8:1.15;
    ctx.globalAlpha=edge?1:.76;
    line(channelSegment(g,c,ratio,c.a.x,c.b.x),ink,stroke,edge?[]:n.kind==='channel'?[5,5]:[]);
    line(channelSegment(g,c,ratio,c.b.x,g.left+g.pw),ink,edge?1.45:1,[5,5]);
    ctx.globalAlpha=1;
    if(n.kind==='fibChannel'&&c.height>0){
     const q=channelSegment(g,c,ratio,c.a.x,g.left+g.pw);if(q){
      const t=String(ratio),p=q[1],x=clamp(p.x-3-ctx.measureText(t).width,g.left+3,g.left+g.pw-36),y=clamp(p.y-12,g.top+1,g.bottom-13);
      ctx.font='11px sans-serif';ctx.fillStyle=ink;ctx.textBaseline='top';ctx.textAlign='left';ctx.fillText(t,x,y);
     }
    }
   }
  }
  ctx.setLineDash([]);for(const q of channelHandles(c)){
   if(q.x<g.left||q.x>g.left+g.pw||q.y<g.top||q.y>g.bottom)continue;
   ctx.fillStyle='#102b3e';ctx.strokeStyle=ink;ctx.lineWidth=selected||draft?2.3:1.4;ctx.beginPath();ctx.arc(q.x,q.y,selected||draft?5:3,0,Math.PI*2);ctx.fill();ctx.stroke();
  }
 }finally{ctx.restore();ctx.beginPath()}
 return c;
}
// Comparison already uses a reusable SVG layer for legacy drawing tools.
// Keep channels in their own lightweight layer as well, so pointer movement
// never rebuilds the expensive historical/forecast canvas.
function useChannelOverlay(cv){return /^patternCompare(Current|Historical|Past)Canvas$/.test(cv.id||'')&&typeof cv.ownerDocument.createElementNS==='function'&&!!cv.parentElement}
function channelOverlay(cv,s,g){
 let l=s.channelOverlay;const doc=cv.ownerDocument;
 if(l&&l.root.ownerDocument!==doc){l.root.remove();l=null}
 if(!l){const root=doc.createElementNS('http://www.w3.org/2000/svg','svg');root.setAttribute('aria-hidden','true');root.setAttribute('preserveAspectRatio','none');root.style.cssText='position:fixed;pointer-events:none;overflow:hidden;z-index:58;user-select:none';cv.parentElement.appendChild(root);l=s.channelOverlay={root,nodes:[],used:0}}
 const r=cv.getBoundingClientRect(),sx=r.width/g.width,sy=r.height/g.height;
 if(!(sx>0&&sy>0)){l.root.style.display='none';return null}
 l.used=0;l.root.setAttribute('viewBox','0 0 '+g.pw+' '+(g.bottom-g.top));
 Object.assign(l.root.style,{left:(r.left+g.left*sx)+'px',top:(r.top+g.top*sy)+'px',width:g.pw*sx+'px',height:(g.bottom-g.top)*sy+'px',display:'block'});
 return l;
}
function channelSvgNode(l,tag,attrs,text){
 const i=l.used++;let n=l.nodes[i];if(!n||n.localName!==tag){const next=l.root.ownerDocument.createElementNS('http://www.w3.org/2000/svg',tag);if(n)n.replaceWith(next);else l.root.appendChild(next);l.nodes[i]=n=next}
 for(const a of Array.from(n.attributes))if(!(a.name in attrs))n.removeAttribute(a.name);
 for(const k in attrs){const v=String(attrs[k]);if(n.getAttribute(k)!==v)n.setAttribute(k,v)}
 if(text!==undefined&&n.textContent!==text)n.textContent=text;
}
function paintSvgChannel(l,g,n,selected){
 const c=channelGeometry(g,n);if(!c)return null;const ink=channelColor(n.kind);
 const line=(q,w,dash,alpha)=>{if(q)channelSvgNode(l,'line',{x1:q[0].x-g.left,y1:q[0].y-g.top,x2:q[1].x-g.left,y2:q[1].y-g.top,stroke:ink,'stroke-width':w,'stroke-dasharray':dash,opacity:alpha})};
 if(c.b)for(const ratio of c.height>0?channelLevels(n.kind):[0]){
  const edge=ratio===0||ratio===1;
  line(channelSegment(g,c,ratio,c.a.x,c.b.x),selected?2.4:edge?1.8:1.15,edge||n.kind==='fibChannel'?'':'5 5',edge?1:.76);
  line(channelSegment(g,c,ratio,c.b.x,g.left+g.pw),edge?1.45:1,'5 5',edge?1:.76);
  if(n.kind==='fibChannel'&&c.height>0){const q=channelSegment(g,c,ratio,c.a.x,g.left+g.pw);if(q){const p=q[1];channelSvgNode(l,'text',{x:clamp(p.x-g.left-34,3,g.pw-36),y:clamp(p.y-g.top-3,11,g.bottom-g.top-3),fill:ink,'font-size':11,'font-family':'sans-serif'},String(ratio))}}
 }
 for(const q of channelHandles(c))if(q.x>=g.left&&q.x<=g.left+g.pw&&q.y>=g.top&&q.y<=g.bottom)channelSvgNode(l,'circle',{cx:q.x-g.left,cy:q.y-g.top,r:selected?5:3,fill:'#102b3e',stroke:ink,'stroke-width':selected?2.3:1.4});
 return c;
}
function paintChannels(ctx,cv,g,s,fast=false){
 const overlay=useChannelOverlay(cv),l=overlay?channelOverlay(cv,s,g):null;
 if(overlay&&!l)return;
 const paint=(n,selected,draft=false)=>l?paintSvgChannel(l,g,n,selected||draft):paintChannel(ctx,g,n,selected,draft);
 // Keep the saved SVG nodes in place while the last (moving) shape changes.
 const moving=drag?.cv===cv&&historical(drag.note.kind)?drag:null;
 const preview=active?.cv===cv&&historical(active.kind)?active:moving;
 const fixed=s.fixedTrend;
 if(fast&&preview&&fixed?.tool===preview&&fixed.g===g&&fixed.notes===notes&&fixed.layer===l){
  l.used=fixed.count;
 }else{
  if(fast)s.hits=s.hits.filter(h=>!channelKind(h.note.kind));
  for(const record of notes){
   if(!channelKind(record.kind)||historical(record.kind)&&cv.id!=='patternCompareHistoricalCanvas'||moving?.note.id===record.id)continue;
   const n=drag?.cv===cv&&drag.note.id===record.id?drag.note:record,c=paint(n,channelSelection?.id===n.id,false);
   if(c)s.hits.push({note:n,geo:c,g});
  }
  s.fixedTrend=l&&preview?{tool:preview,g,notes,layer:l,count:l.used}:null;
 }
 if(moving)paint(moving.note,true);
 if(active?.cv===cv&&channelKind(active.kind)&&active.points.length){
  const points=active.points.length===1&&active.preview?[active.points[0],active.preview]:active.points;
  if(historical(active.kind)&&points[1]?.t<points[0].t)points.reverse();
  paint({kind:active.kind,points,width:active.width||0},true,true);
 }
 if(l){while(l.nodes.length>l.used)l.nodes.pop().remove();if(!l.used)l.root.style.display='none'}
}
function queueChannelPaint(cv){
 if(cv.id==='patternCompareHistoricalCanvas'&&useChannelOverlay(cv)){
  const s=states.get(cv),win=cv.ownerDocument.defaultView;
  if(!s||s.frameWindow===win)return;
  s.frameWindow=win;
  const flush=()=>{
   if(s.frameWindow!==win)return;
   s.frameWindow=null;
   const g=geometry(cv);if(!g||!cv.isConnected||cv.ownerDocument.defaultView!==win)return;
   const sample=s.pendingTrend;s.pendingTrend=null;
   if(sample&&sample.tool===active&&active){
    const p=coords(cv,g,sample);
    if(p)channelPreview(cv,g,p,false);
   }
   if(sample&&sample.tool===drag&&drag?.channel){
    const p=coords(cv,g,sample);if(p)channelDragMove(drag,g,p);
   }
   paintChannels(null,cv,g,s,true);
  };
  if(win.requestAnimationFrame)win.requestAnimationFrame(flush);else setTimeout(flush,16);
  return;
 }
 const s=states.get(cv);if(!s||s.channelFrame!=null)return;
 s.channelFrame=setTimeout(()=>{s.channelFrame=null;if(cv.isConnected)try{
  const g=geometry(cv);
  if(useChannelOverlay(cv)&&g){s.hits=s.hits.filter(h=>!channelKind(h.note.kind));paintChannels(null,cv,g,s)}
  else s.repaint?.();
 }catch(e){console.warn('채널 다시 그리기:',e)}},32);
}
function channelPoint(g,p){
 if(p.x<g.left||p.x>=g.left+g.pw||p.y<g.top||p.y>g.bottom)return null;
 const i=Math.floor(g.first+(p.x-g.left)*g.slots/g.pw),t=timeAtSlot(g,i),price=priceAt(g,p.y);
 return Number.isFinite(t)&&price>0?{t,p:price}:null;
}
function channelWidthAt(g,p,points){
 const c=channelGeometry(g,{points,width:0});if(!c?.b)return null;
 const value=(c.at(clamp(p.x,g.left,g.left+g.pw))-clamp(p.y,g.top,g.bottom))*(g.hi-g.lo)/(g.bottom-g.top);
 return value>Math.max(1e-8,(g.hi-g.lo)/(g.bottom-g.top)*2)?value:null;
}
function channelPreview(cv,g,p,schedule=true){
 if(active?.cv!==cv||!channelKind(active.kind))return;
 if(active.points.length===1){const pt=channelPoint(g,p);active.preview=pt&&(historical(active.kind)?pt.t!==active.points[0].t:pt.t>active.points[0].t)?pt:null}
 else if(active.points.length===2)active.width=channelWidthAt(g,p,active.points);
 if(schedule)queueChannelPaint(cv);
}
function beginChannel(cv,repaint,kind='channel'){
 if(!cv||!channelKind(kind))return;cancel();bind(cv,repaint);
 const doc=cv.ownerDocument,p=panel(cv,channelName(kind)),msg=el(doc,'div',historical(kind)?'시작점과 끝점을 차례로 선택하세요.':'왼쪽 하단 시작점을 클릭하세요.','color:#bbd4e9;line-height:1.5');
 p.append(msg,btn(doc,'취소',cancel));active={cv,panel:p,msg,kind,points:[],preview:null,width:null};
}
function saveChannel(cv,g,p){
 if(active?.cv!==cv||!channelKind(active.kind)||active.points.length!==2)return false;
 const width=historical(active.kind)?0:channelWidthAt(g,p,active.points);
 if(!width&&!historical(active.kind)){active.msg.textContent='하단 기준선 위쪽으로 이동해서 채널 폭을 지정하세요.';return false}
 if(notes.filter(n=>channelKind(n.kind)).length>=200){active.msg.textContent='채널은 최대 200개까지 저장할 수 있어요.';return false}
 const n={id:'channel-'+Date.now()+'-'+Math.random().toString(36).slice(2,10),time:active.points[0].t,tf:g.tf,kind:active.kind,points:active.points.map(v=>({...v})),width};
 if(!validChannel(n)||!commit([...notes,n],historical(n.kind)?cv:null)){active.msg.textContent='채널을 저장하지 못했어요.';return false}
 cancel();showChannelMenu(cv,n.id);return true;
}
function showChannelMenu(cv,id,editing=false){
 if(channelSelection)channelSelection.panel.remove();channelSelection=null;
 const n=notes.find(o=>o.id===id&&channelKind(o.kind));if(!n)return;
 const doc=cv.ownerDocument,p=panel(cv,channelName(n.kind)+(editing?' 수정 모드':'')),msg=el(doc,'div',historical(n.kind)?(editing?'끝점으로 기울기를 바꾸거나 선을 끌어 이동하세요.':'수정하기를 눌러 선을 이동하거나 기울기를 바꿀 수 있습니다.'):editing?'아래 두 점은 기울기, 위쪽 점/선을 끌면 폭을 수정합니다. 하단이나 중간선을 끌면 전체 채널이 이동합니다.':'선을 선택해 위치·기울기·폭을 수정할 수 있습니다.','color:#bbd4e9;font-size:12px;line-height:1.5');
 p.append(msg,btn(doc,editing?'수정 완료':'✏️ 수정하기',()=>{if(editing){cancel()}else showChannelMenu(cv,id,true)}));
 p.append(btn(doc,'삭제하기',()=>{if(commit(notes.filter(o=>o.id!==id),historical(n.kind)?cv:null))cancel();else msg.textContent='채널 삭제에 실패했습니다.'}),btn(doc,'닫기',cancel));
 channelSelection={cv,id,kind:n.kind,editing,panel:p,msg};queueChannelPaint(cv);
}
function channelDragMove(d,g,p){
 const base=d.original,dx=p.x-d.start.x,dy=p.y-d.start.y,per=(g.hi-g.lo)/(g.bottom-g.top),step=Math.round(dx*g.slots/g.pw);
 const shift=t=>stepTime(g.tf,t,step)-stepTime(g.tf,t,0),minGap=1;
 let pts=base.points.map(q=>({...q})),width=base.width;
 if(d.hit.mode==='width'){
  width=Math.max(per*2,base.width+(d.start.y-p.y)*per);
 }else{
  const indices=d.hit.mode==='a'?[0]:d.hit.mode==='b'?[1]:[0,1],dt=shift(pts[indices[0]].t),dp=Math.max(-Math.min(...indices.map(i=>pts[i].p))+.000001,-dy*per);
  for(const i of indices){pts[i].t+=dt;pts[i].p+=dp}
  if(d.hit.mode==='a')pts[0].t=Math.min(pts[0].t,pts[1].t-minGap);
  if(d.hit.mode==='b')pts[1].t=Math.max(pts[1].t,pts[0].t+minGap);
 }
 const n={...base,points:pts,width,time:pts[0].t};
 if(validChannel(n)){d.note=n;return true}return false;
}

function linesFor(ctx,text,maxWidth,maxLines){
 const out=[];let line='';
 for(const ch of text){if(ch==='\n'){out.push(line);line=''}else if(line&&ctx.measureText(line+ch).width>maxWidth){out.push(line);line=ch}else line+=ch;
  if(out.length>=maxLines)break;
 }
 if(out.length<maxLines)out.push(line);
 if(out.length>=maxLines){let last=out[maxLines-1];while(last&&ctx.measureText(last+'…').width>maxWidth)last=last.slice(0,-1);out[maxLines-1]=last+'…'}
 return out;
}
function paint(ctx,cv,g,repaint,allowed){
 const s=state(cv);if(repaint)s.repaint=repaint;if(allowed)s.allowed=allowed;s.g=g;s.hits=[];
 if((!notes.length&&!(active?.cv===cv&&channelKind(active.kind)))||!geometry(cv)||g.pw<40||g.bottom-g.top<38){if(s.channelOverlay)s.channelOverlay.root.style.display='none';return;}
 paintChannels(ctx,cv,g,s);paintDateLines(ctx,g,s.hits);
 ctx.save();
 try{
  ctx.beginPath();ctx.rect(g.left,g.top,g.pw,g.bottom-g.top);ctx.clip();ctx.font='12px sans-serif';ctx.textBaseline='top';ctx.textAlign='left';ctx.setLineDash([]);ctx.globalAlpha=1;
  for(const record of notes){
   if(record.kind==='dateLine'||channelKind(record.kind)||!noteVisible(record,g))continue;
   const n=drag?.cv===cv&&drag.note.id===record.id?drag.note:record,i=n.free?positionForTime(g,n.time):atTime(g,n.time);
   if(n.free?!visiblePosition(g,i):!shown(g,i))continue;
   let side=n.side,a=anchor(g,i,side,n);if(!Number.isFinite(a.y))continue;
   const above=anchor(g,i,'above',n),below=anchor(g,i,'below',n);
   const available=Math.max(above.y-g.top,g.bottom-below.y);
   const maxW=Math.min(228,g.pw-12),maxLines=Math.max(1,Math.min(8,Math.floor((available-22)/16))),lines=linesFor(ctx,n.text,maxW-18,maxLines);
   const w=Math.min(maxW,Math.max(40,...lines.map(t=>ctx.measureText(t).width+18))),h=lines.length*16+12;
   // Future notes are independent price/time text boxes: no arrow and no
   // candle attachment, even after the future candle becomes real.
   const gap=n.free?4:n.dy;
   const place=()=>clamp(side==='above'?a.y-gap-h:a.y+gap,g.top+3,g.bottom-h-3);
   const fits=y=>Number.isFinite(a.y)&&a.y>=g.top-2&&a.y<=g.bottom+2&&(side==='above'?y+h<=a.y-5:y>=a.y+5);
   let y=place();
   // At a viewport edge, use the other wick if needed; the stored preference
   // returns automatically when enough space is available on the chosen side.
   if(n.free){if(a.y<g.top||a.y>g.bottom)continue}
   else if(!fits(y)){side=side==='above'?'below':'above';a=anchor(g,i,side,n);y=place();if(!fits(y))continue}
   const x=clamp(a.x+n.dx-w/2,g.left+3,g.left+g.pw-w-3);
   if(!n.free){
    const end={x:clamp(a.x,x+5,x+w-5),y:side==='above'?y+h:y};
    ctx.strokeStyle='#b5e2ff';ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(end.x,end.y);ctx.lineTo(a.x,a.y);ctx.stroke();
    const angle=Math.atan2(a.y-end.y,a.x-end.x),size=7;
    ctx.fillStyle='#b5e2ff';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(a.x-size*Math.cos(angle-.55),a.y-size*Math.sin(angle-.55));ctx.lineTo(a.x-size*Math.cos(angle+.55),a.y-size*Math.sin(angle+.55));ctx.closePath();ctx.fill();
   }
   const moving=drag?.cv===cv&&drag.note.id===n.id&&drag.armed;
   ctx.fillStyle='#172d42';ctx.fillRect(x,y,w,h);ctx.strokeStyle=moving?'#ffcf74':'#8bc5ed';ctx.lineWidth=moving?2:1;ctx.strokeRect(x+.5,y+.5,w-1,h-1);
   ctx.fillStyle='#eff7ff';lines.forEach((line,k)=>ctx.fillText(line,x+9,y+6+k*16,w-16));
   s.hits.push({note:n,x,y,w,h,anchor:a,i});
  }
 }finally{ctx.restore();ctx.beginPath()}
}
function stop(e){e.preventDefault();e.stopImmediatePropagation()}
function coords(cv,g,e){const r=cv.getBoundingClientRect();return r.width&&r.height?{x:(e.clientX-r.left)*g.width/r.width,y:(e.clientY-r.top)*g.height/r.height}:null}
function eventCanvas(e){const path=e.composedPath?.()||[e.target];return path.find(el=>states.has(el))||null}
function hit(s,p){
 if(!p)return null;
 if(channelSelection?.editing){const selected=s.hits.find(h=>h.note.id===channelSelection.id&&channelKind(h.note.kind));const h=selected&&channelHit(selected,p);if(h)return h}
 for(const h of [...s.hits].reverse()){
  if(channelKind(h.note.kind)){const found=channelHit(h,p);if(found)return found;continue}
  if((p.x>=h.x&&p.x<=h.x+h.w&&p.y>=h.y&&p.y<=h.y+h.h)||(h.note.kind==='dateLine'&&Math.abs(p.x-h.lineX)<=4&&p.y>=h.lineTop&&p.y<=h.lineBottom))return h;
 }
 return null;
}

function el(doc,tag,text,css){const n=doc.createElement(tag);if(text)n.textContent=text;if(css)n.style.cssText=css;return n}
const buttonCss='background:#25415a;color:#f0f7ff;border:1px solid #5b7894;border-radius:6px;padding:8px;cursor:pointer;font:inherit';
function btn(doc,text,fn){const b=el(doc,'button',text,buttonCss);b.type='button';b.addEventListener('click',fn);return b}
function panel(cv,title){
 const doc=cv.ownerDocument,r=cv.getBoundingClientRect(),win=doc.defaultView;
 const p=el(doc,'div','', 'position:fixed;z-index:2147483647;background:#142538;color:#eef6ff;border:1px solid #739ab9;border-radius:9px;padding:12px;display:grid;gap:8px;box-sizing:border-box;font:13px sans-serif;box-shadow:0 5px 24px #0008;width:min(310px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;');
 p.style.left=clamp(r.left+10,8,Math.max(8,win.innerWidth-320))+'px';p.style.top=clamp(r.top+10,8,Math.max(8,win.innerHeight-270))+'px';
 p.append(el(doc,'strong',title,'font-size:14px'));(doc.fullscreenElement||doc.body).append(p);return p;
}
// Date lines retain direct drag. Text notes require a two-second left
// press; no position or storage change is made while waiting.
function clearDrag(){
 const d=drag;if(!d)return null;drag=null;
 if(d.timer!=null)clearTimeout(d.timer);
 if(d.note.kind!=='dateLine'&&d.cv.style.cursor==='grabbing')d.cv.style.cursor=d.oldCursor||'';
 return d;
}
function armDrag(d){
 if(drag!==d||d.armed||Date.now()-d.started<HOLD_MS)return;
 d.armed=true;d.start=d.last;
 try{states.get(d.cv)?.repaint?.()}catch(_){}
 d.cv.style.cursor='grabbing';
}
function releasePointer(pointer){
 if(!pointer?.capture)return;
 try{if(pointer.cv.hasPointerCapture?.(pointer.id))pointer.cv.releasePointerCapture(pointer.id)}catch(_){}
}
function cancel(){
 const target=active||channelSelection;
 const trend=historical(target?.kind)&&(!active||!channelSelection)?target.cv:null;
 const repaint=!!(active&&channelKind(active.kind)||channelSelection);
 if(active){active.panel.remove();active=null}
 if(editor){editor.panel.remove();editor=null}
 if(channelSelection){channelSelection.panel.remove();channelSelection=null}
 if(clearDrag()||repaint){if(trend)queueChannelPaint(trend);else redraw()}
}
function begin(cv,repaint,kind='note',id=null){
 if(!cv)return;cancel();bind(cv,repaint);
 const date=kind==='dateLine',doc=cv.ownerDocument,p=panel(cv,date?'세로 날짜·시간선':'캔들 메모 작성'),msg=el(doc,'div',date?'표시할 날짜의 위치를 클릭하세요. 선이나 날짜를 드래그하여 이동할 수 있습니다.':'실제 캔들이나 미래 빈 공간의 원하는 위치를 클릭하세요. 미래 메모는 화살표 없이 표시됩니다.','color:#bbd4e9;line-height:1.5');
 p.append(msg,btn(doc,'취소',cancel));active={cv,panel:p,msg,kind,id};
}
function beginLine(cv,repaint){begin(cv,repaint,'dateLine')}
function openLineEditor(cv,n){
 cancel();const doc=cv.ownerDocument,p=panel(cv,'세로 날짜·시간선'),date=el(doc,'div',dateText(n.time)+' KST','color:#ded0ff;font-size:13px'),msg=el(doc,'div','','color:#ffbb8c'),actions=el(doc,'div','','display:flex;gap:6px;flex-wrap:wrap');
 actions.append(btn(doc,'날짜 다시 지정',()=>begin(cv,states.get(cv)?.repaint,'dateLine',n.id)),btn(doc,'삭제',()=>{if(commit(notes.filter(o=>o.id!==n.id)))cancel();else msg.textContent='삭제할 수 없어요.'}),btn(doc,'닫기',cancel));
 p.append(date,actions,msg);editor={cv,panel:p,save:cancel,id:n.id};
}

function openEditor(cv,n,isNew){
 cancel();const doc=cv.ownerDocument,p=panel(cv,isNew?'캔들 메모':'캔들 메모 수정'),date=el(doc,'div',new Date(n.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' · '+n.tf,'color:#a9cbe6;font-size:12px');
 const area=el(doc,'textarea','','width:100%;min-height:100px;box-sizing:border-box;background:#0f1b29;color:#fff;border:1px solid #597b98;border-radius:6px;padding:8px;font:inherit;resize:vertical');area.value=n.text;area.maxLength=LIMIT;area.placeholder='메모 내용을 입력하세요';area.setAttribute('aria-label','캔들 메모 내용');
 const side=el(doc,'select','','background:#213b53;color:#fff;border:1px solid #597b98;border-radius:5px;padding:7px;font:inherit');side.setAttribute('aria-label','메모 위치');
 for(const [value,label] of [['above',n.free?'선택 위치 위':'캔들 위'],['below',n.free?'선택 위치 아래':'캔들 아래']]){const o=el(doc,'option',label);o.value=value;side.append(o)}side.value=n.side;
 // A future note belongs to one explicit forecast slot, not to the
 // global drawing state. Only an ambiguous multi-selection requires a choice.
 let scope=null,scopeIds=[];
 if(n.free){
  const selected=selectedSlots(geometry(cv));
  scopeIds=isNew?(selected.length?selected:[0]):[0,...SLOT_IDS];
  scope=el(doc,'select','','background:#213b53;color:#fff;border:1px solid #597b98;border-radius:5px;padding:7px;font:inherit');
  scope.setAttribute('aria-label','메모 저장 예측');
  if(isNew&&scopeIds.length>1){const option=el(doc,'option','저장할 예측을 선택하세요');option.value='';option.disabled=true;scope.append(option);}
  for(const slot of scopeIds){const option=el(doc,'option',slotName(slot));option.value=String(slot);scope.append(option);}
  const chosen=n.forecastSlot===0||isSlot(n.forecastSlot)?n.forecastSlot:(isNew&&scopeIds.length>1?null:scopeIds[0]);
  scope.value=chosen==null?'':String(chosen);
 }
 const msg=el(doc,'div','','color:#ffbb8c;min-height:15px'),actions=el(doc,'div','','display:flex;gap:6px;flex-wrap:wrap');
 const save=()=>{const text=area.value.trim();if(!text){msg.textContent='메모 내용을 입력하세요.';return}if(isNew&&notes.filter(n=>n.kind!=='dateLine'&&!channelKind(n.kind)).length>=MAX){msg.textContent='메모는 최대 '+MAX+'개까지 저장할 수 있어요.';return}
  if(scope&&(scope.value===''||!scopeIds.includes(Number(scope.value)))){msg.textContent='메모를 저장할 예측을 선택하세요.';return}
  const next={...n,text,side:side.value,...(scope?{forecastSlot:Number(scope.value)}:{})};if(!commit(isNew?[...notes,next]:notes.map(o=>o.id===n.id?next:o))){msg.textContent='저장 공간을 확인해 주세요. 메모를 저장하지 못했어요.';return}cancel()};
 actions.append(btn(doc,'저장',save),btn(doc,'취소',cancel));if(!isNew)actions.append(btn(doc,'삭제',()=>{if(commit(notes.filter(o=>o.id!==n.id)))cancel();else msg.textContent='삭제할 수 없어요. 저장 공간을 확인해 주세요.'}));
 p.append(date,area,side);
 if(scope)p.append(el(doc,'div','메모 표시 예측','color:#a9cbe6;font-size:12px'),scope);
 p.append(msg,actions);
 if(!isNew)p.append(el(doc,'div','이동하려면 메모를 마우스 왼쪽 버튼으로 2초간 누른 후 끌어 주세요.','color:#a9cbe6;font-size:11px;line-height:1.4'));
 editor={cv,panel:p,save,id:isNew?null:n.id};area.focus();
}
function install(win){
 if(!win||windows.has(win))return;windows.add(win);const controller={pointer:null,suppress:null};controllers.set(win,controller);
 win.addEventListener('pointerdown',e=>{
  const cv=eventCanvas(e);if(e.button!==0||e.isPrimary===false)return;
  if(controller.pointer){const previous=controller.pointer;controller.pointer=null;releasePointer(previous);if(clearDrag())redraw()}
  controller.suppress=null;
  if(active&&cv!==active.cv&&!active.panel.contains(e.target))cancel();
  if(!cv)return;
  const g=geometry(cv),s=states.get(cv);if(!g)return;const p=coords(cv,g,e);if(!p)return;
  if(active?.cv===cv){
   stop(e);controller.pointer={cv,id:e.pointerId,pick:true};controller.suppress={cv,until:Date.now()+800};
   const slot=g.first+(p.x-g.left)*g.slots/g.pw,i=Math.floor(slot),onPlot=p.x>=g.left&&p.x<g.left+g.pw&&p.y>=g.top&&p.y<=(active.kind==='dateLine'?g.height:g.bottom);
   const time=timeAtSlot(g,i);
   if(channelKind(active.kind)){
    const ptr=controller.pointer;ptr.channelPlace=true;ptr.start=p;
    try{cv.setPointerCapture?.(e.pointerId);ptr.capture=!!cv.hasPointerCapture?.(e.pointerId)}catch(_){}
    if(!onPlot||!Number.isFinite(time)){active.msg.textContent='가격 차트 안에서 위치를 선택하세요.';return}
    if(active.points.length<2){
     const pt=channelPoint(g,p);if(!pt)return;
     if(historical(active.kind)){
      if(!active.points.length){active.points.push(pt);active.msg.textContent='끝점을 선택하세요.';queueChannelPaint(cv)}
      else if(pt.t===active.points[0].t)active.msg.textContent='다른 시간의 끝점을 선택하세요.';
      else ptr.trendEnd=true;
      return;
     }
     if(active.points.length===1&&pt.t<=active.points[0].t){active.msg.textContent='첫 점보다 오른쪽의 하단 끝점을 선택하세요.';return}
     active.points.push(pt);active.preview=null;
     active.msg.textContent=active.points.length===1?'오른쪽 하단 끝점을 클릭하세요.':'위로 움직이거나 드래그해 폭을 정한 뒤 클릭 또는 버튼을 놓아 저장하세요.';
     ptr.baseline=active.points.length===2;queueChannelPaint(cv);
    }else{ptr.width=true;channelPreview(cv,g,p)}
    return;
   }
   if(!onPlot||!Number.isFinite(time)){active.msg.textContent='차트의 실제 또는 미래 구간을 선택하세요.';return}
   const id=active.id||'note-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
   if(active.kind==='dateLine'){
    if(!active.id&&notes.filter(n=>n.kind==='dateLine').length>=MAX){active.msg.textContent='날짜선은 최대 '+MAX+'개까지 저장할 수 있어요.';return}
    const next={id,time,tf:g.tf,kind:'dateLine'};
    if(commit(active.id?notes.map(n=>n.id===id?next:n):[...notes,next]))cancel();else active.msg.textContent='날짜선을 저장하지 못했어요.';
    return;
   }
   const free=i>lastReal(g);
   if(free){
    const exact=timeAtPosition(g,slot-.5);
    if(!Number.isFinite(exact))return;
    const selected=selectedSlots(g),forecastSlot=selected.length===1?selected[0]:selected.length===0?0:null;
    openEditor(cv,{id,time:exact,tf:g.tf,text:'',side:p.y<(g.top+g.bottom)/2?'above':'below',dx:0,dy:32,free:true,price:priceAt(g,p.y),forecastSlot},true);
   }else{
    const top=anchor(g,i,'above'),bottom=anchor(g,i,'below'),side=p.y<=(top.y+bottom.y)/2?'above':'below';
    openEditor(cv,{id,time,tf:g.tf,text:'',side,dx:0,dy:32},true);
   }
   return;
  }
  if(active||editor||!isAllowed(cv,s))return;const h=hit(s,p);if(!h)return;
  // Preserve the existing real-order hit priority when merely selecting
  // an overlapping channel. Explicit channel edit mode owns its handles.
  if(channelKind(h.note.kind)&&!(channelSelection?.editing&&channelSelection.id===h.note.id&&channelSelection.cv===cv)){
   if(cv.id==='chart'&&window.btcRealProtectionHit?.(e.clientX,e.clientY))return;
   if(cv.id==='patternCompareCurrentCanvas'&&typeof compareDrawingOrderHit==='function'&&compareDrawingOrderHit(cv,e.clientX,e.clientY))return;
  }
  stop(e);controller.pointer={cv,id:e.pointerId};controller.suppress={cv,until:Date.now()+800};
  if(channelKind(h.note.kind)){
   const ptr=controller.pointer;ptr.channelPick=h;ptr.start=p;ptr.originX=e.clientX;ptr.originY=e.clientY;
   try{cv.setPointerCapture?.(e.pointerId);ptr.capture=!!cv.hasPointerCapture?.(e.pointerId)}catch(_){}
   if(channelSelection?.id===h.note.id&&channelSelection.editing&&channelSelection.cv===cv){
    const n={...h.note,points:h.note.points.map(v=>({...v}))};
    drag={cv,note:n,original:n,start:p,last:p,hit:h,moved:false,armed:true,timer:null,oldCursor:cv.style.cursor,channel:true};
   }
   return;
  }
  const immediate=h.note.kind==='dateLine';
  const d=drag={cv,note:{...h.note},start:p,last:p,hit:h,moved:false,preMoved:false,armed:immediate,started:Date.now(),timer:null,oldCursor:cv.style.cursor};
  if(!immediate){
   // Capture the held pointer so releasing outside the chart cannot leave
   // its annotation stuck in drag mode. Date lines keep their old behavior.
   try{cv.setPointerCapture?.(e.pointerId);controller.pointer.capture=!!cv.hasPointerCapture?.(e.pointerId)}catch(_){}
   d.timer=setTimeout(()=>armDrag(d),HOLD_MS);
  }
 },true);
 win.addEventListener('pointermove',e=>{
  if(!controller.pointer||controller.pointer.id!==e.pointerId){
   const cv=eventCanvas(e);
   if(!cv||active?.cv!==cv||!channelKind(active.kind))return;
   if(historical(active.kind)&&useChannelOverlay(cv)){
    stop(e);
    if(active.points.length){
     states.get(cv).pendingTrend={tool:active,clientX:e.clientX,clientY:e.clientY};
     queueChannelPaint(cv);
    }
    return;
   }
   const g=geometry(cv),p=g&&coords(cv,g,e);
   if(active?.cv===cv&&channelKind(active.kind)&&p){stop(e);channelPreview(cv,g,p)}
   return;
  }
  stop(e);
  const ptr=controller.pointer;
  if(ptr.channelPlace){
   if(historical(active?.kind)&&active.cv===ptr.cv&&useChannelOverlay(ptr.cv)){
    states.get(ptr.cv).pendingTrend={tool:active,clientX:e.clientX,clientY:e.clientY};
    queueChannelPaint(ptr.cv);return;
   }
   const g=geometry(ptr.cv),p=g&&coords(ptr.cv,g,e);if(!p)return;
   if(ptr.baseline&&Math.hypot(p.x-ptr.start.x,p.y-ptr.start.y)>6)ptr.width=true;
   channelPreview(ptr.cv,g,p);return;
  }
  if(ptr.channelPick&&!drag){const g=geometry(ptr.cv),p=g&&coords(ptr.cv,g,e);if(p&&Math.hypot(p.x-ptr.start.x,p.y-ptr.start.y)>5)ptr.moved=true;return}
  if(!drag)return;
  if(historical(drag.note.kind)&&useChannelOverlay(drag.cv)){
   if(!drag.moved&&Math.hypot(e.clientX-ptr.originX,e.clientY-ptr.originY)<4)return;
   drag.moved=true;
   states.get(drag.cv).pendingTrend={tool:drag,clientX:e.clientX,clientY:e.clientY};
   drag.cv.style.cursor='grabbing';queueChannelPaint(drag.cv);return;
  }
  const g=geometry(drag.cv),p=g&&coords(drag.cv,g,e);if(!p)return;
  if(!drag.armed){
   // The elapsed-time check also works if a minimized opener delayed its
   // timer while a detached comparison/quad window remained visible.
   armDrag(drag);
   if(!drag.armed){drag.preMoved||=Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>=4;drag.last=p;return}
  }
  if(!drag.moved&&Math.hypot(p.x-drag.start.x,p.y-drag.start.y)<4)return;drag.moved=true;
  if(drag.channel){if(channelDragMove(drag,g,p))queueChannelPaint(drag.cv);drag.cv.style.cursor='grabbing';return}
  const centerX=drag.hit.x+drag.hit.w/2+p.x-drag.start.x,centerY=drag.hit.y+drag.hit.h/2+p.y-drag.start.y;
  if(drag.note.kind==='dateLine'){
   const x=clamp(drag.hit.lineX+p.x-drag.start.x,g.left,g.left+g.pw-.01),i=Math.floor(g.first+(x-g.left)*g.slots/g.pw),time=timeAtSlot(g,i);
   if(!Number.isFinite(time))return;drag.note.time=time;drag.note.tf=g.tf;
  }else if(drag.note.free){
   const x=clamp(centerX,g.left+drag.hit.w/2,g.left+g.pw-drag.hit.w/2),slot=g.first+(x-g.left)*g.slots/g.pw-.5;
   const y=clamp(centerY+(drag.note.side==='above'?drag.hit.h/2+4:-drag.hit.h/2-4),g.top+1,g.bottom-1),time=timeAtPosition(g,slot);
   if(!Number.isFinite(time))return;drag.note.time=time;drag.note.tf=g.tf;drag.note.price=priceAt(g,y);drag.note.dx=0;
  }else{
   const i=atTime(g,drag.note.time);if(!shown(g,i))return;
   const a=anchor(g,i,centerY<drag.hit.anchor.y?'above':'below');drag.note.side=centerY<drag.hit.anchor.y?'above':'below';drag.note.dx=clamp(centerX-a.x,-2000,2000);drag.note.dy=clamp(Math.abs(centerY-a.y)-drag.hit.h/2,12,2000);
  }
  try{states.get(drag.cv)?.repaint?.()}catch(_){}
  if(drag.note.kind!=='dateLine')drag.cv.style.cursor='grabbing';
 },true);
 const finish=(e,aborted=false)=>{
  if(!controller.pointer||controller.pointer.id!==e.pointerId)return;stop(e);const pointer=controller.pointer,{cv}=pointer;controller.pointer=null;controller.suppress={cv,until:Date.now()+400};
  const d=clearDrag();releasePointer(pointer);
  if(pointer.channelPlace){
   if(!aborted&&pointer.trendEnd&&active?.cv===cv&&historical(active.kind)){
    const g=geometry(cv),p=g&&coords(cv,g,e),pt=p&&channelPoint(g,p),first=active.points[0];
    if(pt&&first&&pt.t!==first.t){
     active.points=[first,pt].sort((a,b)=>a.t-b.t);
     if(!saveChannel(cv,g,p))active.points=[first];
    }
   }
   if(!aborted&&pointer.width){const g=geometry(cv),p=g&&coords(cv,g,e);if(p)saveChannel(cv,g,p)}
   if(aborted&&active?.cv===cv){active.width=null;queueChannelPaint(cv)}
   return;
  }
  if(pointer.channelPick){
   if(aborted){redraw();return}
   if(d?.channel&&d.moved){
    const g=geometry(cv),p=g&&coords(cv,g,e);if(p)channelDragMove(d,g,p);
    if(!commit(notes.map(n=>n.id===d.note.id?d.note:n),historical(d.note.kind)?cv:null)){if(channelSelection)channelSelection.msg.textContent='수정 내용을 저장하지 못했어요.';redraw()}
   }else if(!d&&!pointer.moved)showChannelMenu(cv,pointer.channelPick.note.id);
   else if(historical(d?.note.kind))queueChannelPaint(cv);else redraw();
   return;
  }
  if(!d)return;
  if(aborted){redraw();return}
  if(!d.moved){
   if(d.note.kind==='dateLine')openLineEditor(cv,d.note);
   else if(!d.armed&&!d.preMoved&&Date.now()-d.started<HOLD_MS)openEditor(cv,d.note,false);
   else redraw();
   return;
  }
  if(!commit(notes.map(n=>n.id===d.note.id?d.note:n))){if(d.note.kind==='dateLine')openLineEditor(cv,d.note);else openEditor(cv,d.note,false);redraw()}
 };
 win.addEventListener('pointerup',e=>finish(e),true);win.addEventListener('pointercancel',e=>finish(e,true),true);
 win.addEventListener('lostpointercapture',e=>{if(controller.pointer?.capture)finish(e,true)},true);
 for(const type of ['mousedown','mouseup','click','dblclick'])win.addEventListener(type,e=>{
  if(controller.suppress?.until>Date.now()&&eventCanvas(e)===controller.suppress.cv)stop(e);
 },true);
 win.addEventListener('keydown',e=>{
  const target=e.composedPath?.()[0]||e.target;
  if(e.key==='Delete'&&!e.repeat&&!e.defaultPrevented&&!target?.isContentEditable&&!target?.closest?.('input,textarea,select,[contenteditable="true"]')){
   const selected=channelSelection?.cv.ownerDocument.defaultView===win?channelSelection:editor?.cv.ownerDocument.defaultView===win?editor:null;
   if(selected?.id){stop(e);if(commit(notes.filter(n=>n.id!==selected.id),historical(selected.kind)?selected.cv:null))cancel();return;}
  }
  if(e.key==='Escape'&&(editor?.cv.ownerDocument.defaultView===win||active?.cv.ownerDocument.defaultView===win||channelSelection?.cv.ownerDocument.defaultView===win||drag?.cv.ownerDocument.defaultView===win&&drag.note.kind!=='dateLine')){stop(e);cancel()}
  else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&editor?.cv.ownerDocument.defaultView===win){stop(e);editor.save()}
 },true);
 win.addEventListener('blur',()=>{if(controller.pointer){const pointer=controller.pointer;controller.pointer=null;releasePointer(pointer);if(clearDrag())redraw()}});
}
// The local shape menu owns Del only after any prior channel selection closes.
function claimDrawingSelection(){if(active||editor||drag)return false;if(channelSelection)cancel();return true;}
window.hanineChartNotes={paint,paintIndicators,redraw,bind,begin,beginLine,beginChannel,claimDrawingSelection};
install(window);
})();
