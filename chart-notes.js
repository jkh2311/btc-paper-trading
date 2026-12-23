/* Device-local candle annotations. Only chart geometry and note records are used. */
(()=>{
'use strict';
const KEY='hanine-chart-notes-v1',MAX=500,LIMIT=500;
const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
const clean=raw=>{
 try{
  const list=JSON.parse(raw||'[]');if(!Array.isArray(list))return [];
  return list.filter(n=>n&&typeof n.id==='string'&&Number.isFinite(n.time)&&typeof n.text==='string'&&n.text.trim()&&['above','below'].includes(n.side))
   .slice(0,MAX).map(n=>({id:n.id,time:n.time,tf:String(n.tf||''),text:n.text.slice(0,LIMIT),side:n.side,dx:clamp(Number(n.dx)||0,-2000,2000),dy:clamp(Number(n.dy)||32,12,2000)}));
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
function shown(g,i){return i>=0&&i<g.bars.length&&(g.last==null||i<=g.last)&&i+.5>=g.first&&i+.5<g.first+g.slots}
function anchor(g,i,side){
 const bar=g.bars[i],p=side==='above'?bar.h:bar.l;
 return {x:g.left+(i-g.first+.5)*g.pw/g.slots,y:g.top+(g.hi-p)/(g.hi-g.lo)*(g.bottom-g.top)};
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
 if(!notes.length||!geometry(cv)||g.pw<40||g.bottom-g.top<38)return;
 ctx.save();
 try{
  ctx.beginPath();ctx.rect(g.left,g.top,g.pw,g.bottom-g.top);ctx.clip();ctx.font='12px sans-serif';ctx.textBaseline='top';ctx.textAlign='left';ctx.setLineDash([]);ctx.globalAlpha=1;
  for(const record of notes){
   const n=drag?.cv===cv&&drag.note.id===record.id?drag.note:record,i=atTime(g,n.time);if(!shown(g,i))continue;
   let side=n.side,a=anchor(g,i,side);if(!Number.isFinite(a.y))continue;
   const above=anchor(g,i,'above'),below=anchor(g,i,'below');
   const available=Math.max(above.y-g.top,g.bottom-below.y);
   const maxW=Math.min(228,g.pw-12),maxLines=Math.max(1,Math.min(8,Math.floor((available-22)/16))),lines=linesFor(ctx,n.text,maxW-18,maxLines);
   const w=Math.min(maxW,Math.max(40,...lines.map(t=>ctx.measureText(t).width+18))),h=lines.length*16+12;
   const place=()=>clamp(side==='above'?a.y-n.dy-h:a.y+n.dy,g.top+3,g.bottom-h-3);
   const fits=y=>Number.isFinite(a.y)&&a.y>=g.top-2&&a.y<=g.bottom+2&&(side==='above'?y+h<=a.y-5:y>=a.y+5);
   let y=place();
   // At a viewport edge, use the other wick if needed; the stored preference
   // returns automatically when enough space is available on the chosen side.
   if(!fits(y)){side=side==='above'?'below':'above';a=anchor(g,i,side);y=place();if(!fits(y))continue}
   const x=clamp(a.x+n.dx-w/2,g.left+3,g.left+g.pw-w-3);
   const end={x:clamp(a.x,x+5,x+w-5),y:side==='above'?y+h:y};
   ctx.strokeStyle='#b5e2ff';ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(end.x,end.y);ctx.lineTo(a.x,a.y);ctx.stroke();
   const angle=Math.atan2(a.y-end.y,a.x-end.x),size=7;
   ctx.fillStyle='#b5e2ff';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(a.x-size*Math.cos(angle-.55),a.y-size*Math.sin(angle-.55));ctx.lineTo(a.x-size*Math.cos(angle+.55),a.y-size*Math.sin(angle+.55));ctx.closePath();ctx.fill();
   ctx.fillStyle='#172d42';ctx.fillRect(x,y,w,h);ctx.strokeStyle='#8bc5ed';ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,w-1,h-1);
   ctx.fillStyle='#eff7ff';lines.forEach((line,k)=>ctx.fillText(line,x+9,y+6+k*16,w-16));
   s.hits.push({note:n,x,y,w,h,anchor:a,i});
  }
 }finally{ctx.restore();ctx.beginPath()}
}
function stop(e){e.preventDefault();e.stopImmediatePropagation()}
function coords(cv,g,e){const r=cv.getBoundingClientRect();return r.width&&r.height?{x:(e.clientX-r.left)*g.width/r.width,y:(e.clientY-r.top)*g.height/r.height}:null}
function eventCanvas(e){const path=e.composedPath?.()||[e.target];return path.find(el=>states.has(el))||null}
function hit(s,p){return p&&[...s.hits].reverse().find(h=>p.x>=h.x&&p.x<=h.x+h.w&&p.y>=h.y&&p.y<=h.y+h.h)}
function el(doc,tag,text,css){const n=doc.createElement(tag);if(text)n.textContent=text;if(css)n.style.cssText=css;return n}
const buttonCss='background:#25415a;color:#f0f7ff;border:1px solid #5b7894;border-radius:6px;padding:8px;cursor:pointer;font:inherit';
function btn(doc,text,fn){const b=el(doc,'button',text,buttonCss);b.type='button';b.addEventListener('click',fn);return b}
function panel(cv,title){
 const doc=cv.ownerDocument,r=cv.getBoundingClientRect(),win=doc.defaultView;
 const p=el(doc,'div','', 'position:fixed;z-index:2147483647;background:#142538;color:#eef6ff;border:1px solid #739ab9;border-radius:9px;padding:12px;display:grid;gap:8px;box-sizing:border-box;font:13px sans-serif;box-shadow:0 5px 24px #0008;width:min(310px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;');
 p.style.left=clamp(r.left+10,8,Math.max(8,win.innerWidth-320))+'px';p.style.top=clamp(r.top+10,8,Math.max(8,win.innerHeight-270))+'px';
 p.append(el(doc,'strong',title,'font-size:14px'));(doc.fullscreenElement||doc.body).append(p);return p;
}
function cancel(){
 if(active){active.panel.remove();active=null}
 if(editor){editor.panel.remove();editor=null}
 if(drag){drag=null;redraw()}
}
function begin(cv,repaint){
 if(!cv)return;cancel();bind(cv,repaint);
 const doc=cv.ownerDocument,p=panel(cv,'캔들 메모 작성'),msg=el(doc,'div','메모할 캔들을 클릭하세요. 위·아래 위치는 저장 후에도 옮길 수 있어요.','color:#bbd4e9;line-height:1.5');
 p.append(msg,btn(doc,'취소',cancel));active={cv,panel:p,msg};
}
function openEditor(cv,n,isNew){
 cancel();const doc=cv.ownerDocument,p=panel(cv,isNew?'캔들 메모':'캔들 메모 수정'),date=el(doc,'div',new Date(n.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' · '+n.tf,'color:#a9cbe6;font-size:12px');
 const area=el(doc,'textarea','','width:100%;min-height:100px;box-sizing:border-box;background:#0f1b29;color:#fff;border:1px solid #597b98;border-radius:6px;padding:8px;font:inherit;resize:vertical');area.value=n.text;area.maxLength=LIMIT;area.placeholder='메모 내용을 입력하세요';area.setAttribute('aria-label','캔들 메모 내용');
 const side=el(doc,'select','','background:#213b53;color:#fff;border:1px solid #597b98;border-radius:5px;padding:7px;font:inherit');side.setAttribute('aria-label','메모 위치');
 for(const [value,label] of [['above','캔들 위'],['below','캔들 아래']]){const o=el(doc,'option',label);o.value=value;side.append(o)}side.value=n.side;
 const msg=el(doc,'div','','color:#ffbb8c;min-height:15px'),actions=el(doc,'div','','display:flex;gap:6px;flex-wrap:wrap');
 const save=()=>{const text=area.value.trim();if(!text){msg.textContent='메모 내용을 입력하세요.';return}if(isNew&&notes.length>=MAX){msg.textContent='메모는 최대 '+MAX+'개까지 저장할 수 있어요.';return}
  const next={...n,text,side:side.value};if(!commit(isNew?[...notes,next]:notes.map(o=>o.id===n.id?next:o))){msg.textContent='저장 공간을 확인해 주세요. 메모를 저장하지 못했어요.';return}cancel()};
 actions.append(btn(doc,'저장',save),btn(doc,'취소',cancel));if(!isNew)actions.append(btn(doc,'삭제',()=>{if(commit(notes.filter(o=>o.id!==n.id)))cancel();else msg.textContent='삭제할 수 없어요. 저장 공간을 확인해 주세요.'}));
 p.append(date,area,side,msg,actions);editor={cv,panel:p,save};area.focus();
}
function install(win){
 if(!win||windows.has(win))return;windows.add(win);const controller={pointer:null,suppress:null};controllers.set(win,controller);
 win.addEventListener('pointerdown',e=>{
  const cv=eventCanvas(e);if(e.button!==0||e.isPrimary===false)return;
  controller.suppress=null;
  if(active&&cv!==active.cv&&!active.panel.contains(e.target))cancel();
  if(!cv)return;
  const g=geometry(cv),s=states.get(cv);if(!g)return;const p=coords(cv,g,e);if(!p)return;
  if(active?.cv===cv){
   stop(e);controller.pointer={cv,id:e.pointerId,pick:true};controller.suppress={cv,until:Date.now()+800};
   const i=Math.floor(g.first+(p.x-g.left)*g.slots/g.pw);
   if(p.x<g.left||p.x>=g.left+g.pw||p.y<g.top||p.y>g.bottom||!shown(g,i)){active.msg.textContent='미래 빈 공간이 아닌 실제 캔들을 선택하세요.';return}
   const bar=g.bars[i],top=anchor(g,i,'above'),bottom=anchor(g,i,'below');const above=p.y<=(top.y+bottom.y)/2;
   const side=above?'above':'below';
   openEditor(cv,{id:'note-'+Date.now()+'-'+Math.random().toString(36).slice(2,10),time:bar.t,tf:g.tf,text:'',side,dx:0,dy:32},true);return;
  }
  if(active||editor||!isAllowed(cv,s))return;const h=hit(s,p);if(!h)return;
  stop(e);controller.pointer={cv,id:e.pointerId};controller.suppress={cv,until:Date.now()+800};
  drag={cv,note:{...h.note},start:p,hit:h,moved:false};
 },true);
 win.addEventListener('pointermove',e=>{
  if(!controller.pointer||controller.pointer.id!==e.pointerId)return;stop(e);
  if(!drag)return;const g=geometry(drag.cv),p=g&&coords(drag.cv,g,e);if(!p)return;
  if(!drag.moved&&Math.hypot(p.x-drag.start.x,p.y-drag.start.y)<4)return;drag.moved=true;
  const centerX=drag.hit.x+drag.hit.w/2+p.x-drag.start.x,centerY=drag.hit.y+drag.hit.h/2+p.y-drag.start.y;
  const i=atTime(g,drag.note.time);if(!shown(g,i))return;
  const a=anchor(g,i,centerY<drag.hit.anchor.y?'above':'below');drag.note.side=centerY<drag.hit.anchor.y?'above':'below';drag.note.dx=clamp(centerX-a.x,-2000,2000);drag.note.dy=clamp(Math.abs(centerY-a.y)-drag.hit.h/2,12,2000);
  try{states.get(drag.cv)?.repaint?.()}catch(_){}
 },true);
 const finish=(e,aborted=false)=>{
  if(!controller.pointer||controller.pointer.id!==e.pointerId)return;stop(e);const {cv}=controller.pointer;controller.pointer=null;controller.suppress={cv,until:Date.now()+400};
  if(!drag)return;const d=drag;drag=null;
  if(aborted){redraw();return}
  if(!d.moved){openEditor(cv,d.note,false);return}
  if(!commit(notes.map(n=>n.id===d.note.id?d.note:n))){openEditor(cv,d.note,false);redraw()}
 };
 win.addEventListener('pointerup',e=>finish(e),true);win.addEventListener('pointercancel',e=>finish(e,true),true);
 for(const type of ['mousedown','mouseup','click','dblclick'])win.addEventListener(type,e=>{
  if(controller.suppress?.until>Date.now()&&eventCanvas(e)===controller.suppress.cv)stop(e);
 },true);
 win.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&(editor?.cv.ownerDocument.defaultView===win||active?.cv.ownerDocument.defaultView===win)){stop(e);cancel()}
  else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&editor?.cv.ownerDocument.defaultView===win){stop(e);editor.save()}
 },true);
 win.addEventListener('blur',()=>{if(controller.pointer){controller.pointer=null;if(drag){drag=null;redraw()}}});
}
window.hanineChartNotes={paint,bind,begin};
install(window);
})();
