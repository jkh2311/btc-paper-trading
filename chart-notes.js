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
const clean=raw=>{
 try{
  const list=JSON.parse(raw||'[]');if(!Array.isArray(list))return [];
  const valid=list.filter(n=>n&&typeof n.id==='string'&&Number.isFinite(n.time)&&Math.abs(n.time)<8.64e15);
  const messages=valid.filter(n=>n.kind!=='dateLine'&&typeof n.text==='string'&&n.text.trim()&&['above','below'].includes(n.side)).slice(0,MAX)
   .map(n=>({id:n.id,time:n.time,tf:String(n.tf||''),text:n.text.slice(0,LIMIT),side:n.side,dx:clamp(Number(n.dx)||0,-2000,2000),dy:clamp(Number(n.dy)||32,12,2000),...(n.free===true&&Number.isFinite(n.price)?{free:true,price:n.price,forecastSlot:isSlot(n.forecastSlot)||n.forecastSlot===0?n.forecastSlot:LEGACY_SLOT}:{})}));
  const dates=valid.filter(n=>n.kind==='dateLine').slice(0,MAX).map(n=>({id:n.id,time:n.time,tf:String(n.tf||''),kind:'dateLine'}));
  return [...messages,...dates];
 }catch(_){return []}
};
let notes=[];try{notes=clean(localStorage.getItem(KEY))}catch(_){}
const states=new WeakMap(),canvases=new Set(),windows=new WeakSet(),controllers=new WeakMap();
let active=null,editor=null,drag=null,refreshQueued=false;
function redraw(){
 if(refreshQueued)return;refreshQueued=true;
 setTimeout(()=>{refreshQueued=false;const callbacks=new Set();
  for(const cv of canvases){if(!cv.isConnected){canvases.delete(cv);continue}const s=states.get(cv);if(s?.repaint)callbacks.add(s.repaint)}
  for(const repaint of callbacks){try{repaint()}catch(e){console.warn('캔들 메모 다시 그리기:',e)}}
 },0);
}
function commit(next){
 try{localStorage.setItem(KEY,JSON.stringify(next));notes=next;redraw();return true}catch(_){return false}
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
 if(!notes.length||!geometry(cv)||g.pw<40||g.bottom-g.top<38)return;
 paintDateLines(ctx,g,s.hits);
 ctx.save();
 try{
  ctx.beginPath();ctx.rect(g.left,g.top,g.pw,g.bottom-g.top);ctx.clip();ctx.font='12px sans-serif';ctx.textBaseline='top';ctx.textAlign='left';ctx.setLineDash([]);ctx.globalAlpha=1;
  for(const record of notes){
   if(record.kind==='dateLine'||!noteVisible(record,g))continue;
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
function hit(s,p){return p&&[...s.hits].reverse().find(h=>(p.x>=h.x&&p.x<=h.x+h.w&&p.y>=h.y&&p.y<=h.y+h.h)||(h.note.kind==='dateLine'&&Math.abs(p.x-h.lineX)<=4&&p.y>=h.lineTop&&p.y<=h.lineBottom))}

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
 if(active){active.panel.remove();active=null}
 if(editor){editor.panel.remove();editor=null}
 if(clearDrag())redraw();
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
 p.append(date,actions,msg);editor={cv,panel:p,save:cancel};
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
 const save=()=>{const text=area.value.trim();if(!text){msg.textContent='메모 내용을 입력하세요.';return}if(isNew&&notes.filter(n=>n.kind!=='dateLine').length>=MAX){msg.textContent='메모는 최대 '+MAX+'개까지 저장할 수 있어요.';return}
  if(scope&&(scope.value===''||!scopeIds.includes(Number(scope.value)))){msg.textContent='메모를 저장할 예측을 선택하세요.';return}
  const next={...n,text,side:side.value,...(scope?{forecastSlot:Number(scope.value)}:{})};if(!commit(isNew?[...notes,next]:notes.map(o=>o.id===n.id?next:o))){msg.textContent='저장 공간을 확인해 주세요. 메모를 저장하지 못했어요.';return}cancel()};
 actions.append(btn(doc,'저장',save),btn(doc,'취소',cancel));if(!isNew)actions.append(btn(doc,'삭제',()=>{if(commit(notes.filter(o=>o.id!==n.id)))cancel();else msg.textContent='삭제할 수 없어요. 저장 공간을 확인해 주세요.'}));
 p.append(date,area,side);
 if(scope)p.append(el(doc,'div','메모 표시 예측','color:#a9cbe6;font-size:12px'),scope);
 p.append(msg,actions);
 if(!isNew)p.append(el(doc,'div','이동하려면 메모를 마우스 왼쪽 버튼으로 2초간 누른 후 끌어 주세요.','color:#a9cbe6;font-size:11px;line-height:1.4'));
 editor={cv,panel:p,save};area.focus();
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
  stop(e);controller.pointer={cv,id:e.pointerId};controller.suppress={cv,until:Date.now()+800};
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
  if(!controller.pointer||controller.pointer.id!==e.pointerId)return;stop(e);
  if(!drag)return;const g=geometry(drag.cv),p=g&&coords(drag.cv,g,e);if(!p)return;
  if(!drag.armed){
   // The elapsed-time check also works if a minimized opener delayed its
   // timer while a detached comparison/quad window remained visible.
   armDrag(drag);
   if(!drag.armed){drag.preMoved||=Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>=4;drag.last=p;return}
  }
  if(!drag.moved&&Math.hypot(p.x-drag.start.x,p.y-drag.start.y)<4)return;drag.moved=true;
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
  if(e.key==='Escape'&&(editor?.cv.ownerDocument.defaultView===win||active?.cv.ownerDocument.defaultView===win||drag?.cv.ownerDocument.defaultView===win&&drag.note.kind!=='dateLine')){stop(e);cancel()}
  else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&editor?.cv.ownerDocument.defaultView===win){stop(e);editor.save()}
 },true);
 win.addEventListener('blur',()=>{if(controller.pointer){const pointer=controller.pointer;controller.pointer=null;releasePointer(pointer);if(clearDrag())redraw()}});
}
window.hanineChartNotes={paint,paintIndicators,bind,begin,beginLine};
install(window);
})();
