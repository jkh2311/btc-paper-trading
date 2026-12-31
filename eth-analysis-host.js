/* Public analysis only. Each market has a separate opaque chart, message
 * endpoint and IndexedDB. Private trading state stays in the BTC parent. */
(()=>{
'use strict';
const markets=['ETH','MAGMA'],panels=new Map();
function createPanel(symbol,group){
const id=symbol.toLowerCase(),channel='hanine-'+id+'-analysis';
const source='./'+id+'-analysis.html?v=20261231-1',dbName=channel+'-v1';
const chartKeys=new Set(['hanine-chart-trading-mode-v1','hanine-scalp-market-mode-v1','hanine-chart-notes-v1','btc-chart-drawings-v188','btc-chart-manual-pattern8-visible-v1','btc-chart-indicators-v130','btc-ma-forecast-horizon-v191','btc-price-pattern-ma-basis-v194','btc-pattern-compare-future-bars-v316','btc-pattern-comparison-blend-v355','btc-rmi-axis-value-zoom-v154','btc-disparity-axis-value-zoom-v154','btc-normal-rmi-height-v150','btc-rmi-disparity-ratio-v150','btc-disparity-stage-notes-v300','hanine.chart.rmi.overlays.v1','btc-chart-focus-heights-v1','btc-chart-normal-volume-fraction-v155','hanine-candle-dimension-mode-v252','hanine-shared-pattern-selection-v1','hanine-last-screen-v345','hanine-saved-comparison-v1','hanine-auto-comparison-v1','hanine-previous-comparison-view-v1','hanine-daily-bb-convergence-v251','hanine-ethusdt-oi-cache-v1','hanine-eth-timeframe-v1','btc-local-live-signal-strategies-v1','hanine.quad.layout.v1','hanine.quad.pane.v1.0','hanine.quad.pane.v1.1','hanine.quad.pane.v1.2','hanine.quad.pane.v1.3']);
const allowedKey=k=>typeof k==='string'&&(chartKeys.has(k)||/^hanine-(?:local-forecast-(?:previous-)?v2-|forecast-slot-(?:previous-)?v1-)[1-4]$/.test(k));
const tfs=new Set(['1s','30s','1m','3m','5m','10m','15m','20m','30m','45m','1h','2h','3h','4h','6h','8h','12h','1d','2d','3d','1w','1M']);
const cacheKey=k=>typeof k==='string'&&(tfs.has(k)||k==='futures-30s'||/^futures-30s-\d{4}-\d{2}-\d{2}$/.test(k));
if(symbol==='MAGMA'){
 chartKeys.delete('hanine-ethusdt-oi-cache-v1');chartKeys.delete('hanine-eth-timeframe-v1');
 for(const k of ['hanine-magmausdt-oi-cache-v1','hanine-magma-timeframe-v1','hanine.price-patterns.v1','hanine.long-channel-lines.v1','hanine.elliott.v1','hanine.auto-trend.v1'])chartKeys.add(k);
}
let database=null,frame=null,host=null,selector=null,token='',loading=false,opened=false,storageProblem=false;
function status(message){if(host){const el=host.querySelector('[data-eth-status]');if(el)el.textContent=message||'';}}
function db(){
 if(database)return database;
 database=new Promise((resolve,reject)=>{
  const request=indexedDB.open(dbName,1);
  request.onupgradeneeded=()=>{const d=request.result;for(const name of ['settings','full','jumps','forecast'])if(!d.objectStoreNames.contains(name))d.createObjectStore(name)};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||Error(symbol+' 저장소 사용 불가'));request.onblocked=()=>reject(Error(symbol+' 저장소 사용 중'));
 }).catch(e=>{database=null;throw e});return database;
}
async function transact(store,mode,work){
 const d=await db();return new Promise((resolve,reject)=>{
  const tx=d.transaction(store,mode),req=work(tx.objectStore(store));let value;
  req.onsuccess=()=>{value=req.result};req.onerror=()=>reject(req.error||Error(symbol+' 저장소 오류'));
  tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(tx.error||Error(symbol+' 저장 취소'));tx.onerror=()=>{};
 });
}
const get=(store,key)=>transact(store,'readonly',s=>s.get(key));
const put=(store,key,value)=>transact(store,'readwrite',s=>s.put(value,key));
const del=(store,key)=>transact(store,'readwrite',s=>s.delete(key));
const all=(store)=>transact(store,'readonly',s=>s.getAll());
async function seed(){
 const rows=await all('settings'),result=Object.create(null);
 for(const x of rows)if(x&&allowedKey(x.key)&&typeof x.value==='string')result[x.key]=x.value;
 return result;
}
function newToken(){const bytes=crypto.getRandomValues(new Uint8Array(16));return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')}
function reply(id,ok,value){if(frame?.contentWindow)frame.contentWindow.postMessage({channel,token,id,ok,value},'*')}
async function receive(event){
 const m=event.data;
 if(!frame||event.source!==frame.contentWindow||event.origin!=='null'||!m||m.channel!==channel||m.token!==token||typeof m.id!=='string'||m.id.length>60)return;
 try{
  let value=true;const k=m.key;
  if(m.op==='ready'){status(storageProblem?symbol+' 저장소 사용 불가 · 이번 화면에서만 유지':'');}
  else if(m.op==='set'&&allowedKey(k)&&typeof m.value==='string'&&m.value.length<=8_000_000){await put('settings',k,{key:k,value:m.value});}
  else if(m.op==='remove'&&allowedKey(k)){await del('settings',k);}
  else if(m.op==='cacheRead'&&['full','jumps'].includes(m.store)&&cacheKey(k)){value=await get(m.store,k)||null;}
  else if(m.op==='cacheWrite'&&['full','jumps'].includes(m.store)&&cacheKey(k)&&m.value?.tf===k){await put(m.store,k,m.value);}
  else if(m.op==='forecastAll'){value=await all('forecast');}
  else if(m.op==='forecastPut'&&Number.isInteger(k)&&k>=1&&k<=4&&m.value?.n===k){await put('forecast',k,m.value);}
  else throw Error('허용되지 않는 '+symbol+' 저장 요청');
  reply(m.id,true,value);
 }catch(e){storageProblem=true;status(symbol+' 저장 실패 · BTC 저장에는 영향 없음');reply(m.id,false,String(e?.message||e));}
}
window.addEventListener('message',receive);
const oldInert=new Map();
function setSelected(eth){opened=eth;selector?.setAttribute('aria-pressed',String(eth));if(host){host.hidden=!eth;host.setAttribute('aria-hidden',String(!eth));}
 for(const el of [document.querySelector('header.app-header'),document.querySelector('main'),document.querySelector('.bottom-nav'),document.getElementById('tradeBar')])if(el){if(eth){if(!oldInert.has(el))oldInert.set(el,el.inert);el.inert=true;}else if(oldInert.has(el)){el.inert=oldInert.get(el);oldInert.delete(el);}}
 if(eth)host?.querySelector('[data-eth-return]')?.focus({preventScroll:true});}
function close(){setSelected(false);selector?.focus({preventScroll:true});requestAnimationFrame(()=>window.btcRedrawChart?.());}
async function open(){
 if(opened)return;
 for(const panel of panels.values())panel.hide();
 setSelected(true);
 if(frame||loading)return;loading=true;status(symbol+' 선물 분석 화면 불러오는 중…');
 try{
  let values={};try{values=await seed()}catch(_){storageProblem=true}
  const response=await fetch(source,{cache:'no-store',credentials:'omit'});if(!response.ok)throw Error('HTTP '+response.status);
  const html=await response.text(),marker='<!--'+symbol+'_ANALYSIS_BOOT_SEED-->';
  if(!html.includes(marker)||html.split(marker).length!==2)throw Error(symbol+' 분석 파일 버전 확인 실패');
  token=newToken();
  const safe=JSON.stringify({token,values,desktop:document.documentElement.id==='hanine-windows',ipad:document.documentElement.classList.contains('hanine-ipad-desktop')}).replace(/</g,'\\u003c');
  frame=document.createElement('iframe');frame.title='바이낸스 '+symbol+'USDT 선물 차트';frame.setAttribute('sandbox','allow-scripts allow-downloads');frame.setAttribute('allow','fullscreen');frame.setAttribute('referrerpolicy','no-referrer');
  frame.srcdoc=html.replace(marker,()=>'<script type="application/json" id="ethAnalysisSeed">'+safe+'</script>');
  host.append(frame);
 }catch(e){status(symbol+' 차트 연결 실패 · BTC 버튼으로 돌아간 후 다시 시도 ('+String(e?.message||e)+')')}
 finally{loading=false;}
}
 selector=document.createElement('button');selector.type='button';selector.textContent=symbol;
 selector.setAttribute('aria-label',symbol+'USDT 선물 분석 차트');selector.setAttribute('aria-pressed','false');
 selector.addEventListener('click',open);group.append(selector);
 host=document.createElement('section');host.className='hanine-analysis-host';host.hidden=true;
 host.id=symbol==='ETH'?'hanineEthAnalysisHost':'hanineMagmaAnalysisHost';
 host.setAttribute('aria-label',symbol+' 선물 차트');
 host.innerHTML='<div class="hanine-eth-hostbar"><button type="button" data-eth-return>BTC</button><strong>'+symbol+'USDT 선물 · '+(symbol==='ETH'?'분석 전용':'수동 주문')+'</strong><small>BTC 주문·자동매매는 기존 상태 유지</small><span data-eth-status role="status"></span></div>';
 host.querySelector('[data-eth-return]').addEventListener('click',close);
 for(const target of markets){
  const btn=document.createElement('button');btn.type='button';btn.textContent=target;
  btn.disabled=target===symbol;btn.setAttribute('aria-pressed',String(btn.disabled));
  btn.addEventListener('click',()=>panels.get(target).open());host.querySelector('strong').before(btn);
 }
 if(symbol==='MAGMA'){
  const actions=document.createElement('div');actions.className='magma-actions';
  for(const [side,label] of [['LONG','롱 진입'],['SHORT','숏 진입'],['MANAGE','포지션 · 미체결']]){
   const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.magmaSide=side;
   b.addEventListener('click',e=>{
    if(!e.isTrusted||!opened||host.hidden)return;
    if(!window.openMagmaOrder){status('주문 모듈을 불러오지 못했습니다. 새로고침해 주세요.');return}
    window.openMagmaOrder(host,side);
   });
   actions.append(b);
  }
  host.append(actions);
 }
 document.body.append(host);
 return {open,hide(){if(opened)setSelected(false)}};
}
function init(){
 const pricePanel=document.querySelector('#page-chart .price-panel');if(!pricePanel)return;
 const group=document.createElement('div');group.className='hanine-symbol-selector';group.setAttribute('role','group');group.setAttribute('aria-label','선물 분석 종목 선택');
 const btc=document.createElement('button');btc.type='button';btc.textContent='BTC';btc.setAttribute('aria-pressed','true');
 group.append(btc);pricePanel.prepend(group);
 for(const symbol of markets)panels.set(symbol,createPanel(symbol,group));
 const style=document.createElement('style');style.textContent=`
 .hanine-symbol-selector{display:inline-flex;align-items:center;gap:3px;flex:none;min-width:0}
 .hanine-symbol-selector button,.hanine-eth-hostbar button{padding:4px 9px!important;min-height:28px!important;font-size:12px!important;line-height:1!important;white-space:nowrap;width:auto!important;background:#203950;color:#d5e5f4;border:1px solid #52718b;border-radius:6px;cursor:pointer}
 .hanine-symbol-selector [aria-pressed=true],.hanine-eth-hostbar [aria-pressed=true]{background:#17635f!important;border-color:#76cfc2!important;color:#e5fffa!important;opacity:1!important}
 .hanine-analysis-host[hidden]{display:none!important}
 .hanine-analysis-host{position:fixed;inset:0;z-index:2147483646;display:flex;flex-direction:column;background:#09111f;color:#e7edf8;overflow:hidden}
 .hanine-eth-hostbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 9px;padding:6px 10px;background:#132338;border-bottom:1px solid #3f5e77;flex:none;line-height:1.3}
 .hanine-eth-hostbar strong{font-size:13px}.hanine-eth-hostbar small,.hanine-eth-hostbar [data-eth-status]{font-size:11px;color:#a8c4d9}
 .hanine-eth-hostbar [data-eth-status]:not(:empty){color:#ffbf91}
 .hanine-analysis-host iframe{display:block;width:100%;flex:1 1 auto;min-height:0;border:0;background:#09111f}
 .magma-actions{order:2;display:flex;gap:6px;padding:6px 8px max(6px,env(safe-area-inset-bottom));background:#101b29;flex:none}
 .magma-actions button{flex:1;min-height:36px;color:white;font-weight:700;padding:4px;border:0;border-radius:7px;background:#344763;font-size:13px}
 .magma-actions [data-magma-side=LONG]{background:#087761}
 .magma-actions [data-magma-side=SHORT]{background:#b73550}
 @media(max-width:800px){#page-chart .hanine-symbol-selector{grid-column:1/-1}}
 @media(max-width:540px){.hanine-symbol-selector button,.hanine-eth-hostbar button{padding:4px 5px!important;font-size:11px!important}.price-panel:has(.hanine-symbol-selector){flex-wrap:wrap}.hanine-eth-hostbar small{flex-basis:100%}}
 `;
 document.head.append(style);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
