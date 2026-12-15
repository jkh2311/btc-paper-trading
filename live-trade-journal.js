/* Hanine real-fill journal: read-only exchange requests, local IndexedDB only.
 * No order creation/cancellation, no changes to existing trading or chart state.
 */
(()=>{
'use strict';
const SYMBOL='BTCUSDT', TFS={'1m':60000,'3m':180000,'5m':300000,'10m':600000,'15m':900000,'30m':1800000,'1h':3600000};
const DB='hanine-real-journal-v1', DAY=86400000, SCALE=100000000;
const dom=id=>document.getElementById(id), root=dom('page-history');
if(!root||dom('hanineJournal'))return;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const button=(label,fn)=>{const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b};
const time=t=>Number.isFinite(t)?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'확인 불가';
const fmt=n=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:8}):'확인 불가';
const JOURNAL_IMAGE_VERSION=3;
const fxRate=()=>{const n=Number(dom('fx')?.value);return Number.isFinite(n)&&n>0?n:null};
const won=(n,rate=fxRate())=>Number.isFinite(n)&&Number.isFinite(rate)&&rate>0?Math.round(n*rate).toLocaleString('ko-KR')+'원':'환산 불가';
const priceInt=n=>Number.isFinite(n)?Math.round(n).toLocaleString('ko-KR'):'—';
const netValue=r=>r.netKnown+(r.fundingStatus==='verified'?(r.funding||0):0);
const tone=n=>n>0?'hj-profit':n<0?'hj-loss':'hj-neutral';
const ink=n=>n>0?'#4ed6a6':n<0?'#ff637d':'#dcecff';
const briefTime=t=>Number.isFinite(t)?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'확인 불가';
const clone=x=>JSON.parse(JSON.stringify(x));
const qty=n=>Math.round(Number(n)*SCALE);
const signedQty=t=>(t.side==='BUY'?1:-1)*qty(t.qty);
const sideName=s=>s==='LONG'?'롱':'숏';
const compare=(a,b)=>a.time-b.time||(a.id.length-b.id.length)||a.id.localeCompare(b.id);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fresh=()=>typeof getApiCredentials==='function'?getApiCredentials():null;
const activeAccount=a=>{const b=fresh();return !!(b&&b.apiKey===a.apiKey&&b.apiSecret===a.apiSecret)};
const fingerprint=async key=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('hanine-journal-v1:'+key))),x=>x.toString(16).padStart(2,'0')).join('');
let dbPromise,accountId=null,sampleKey=null,busy=false,processing=false,lastPoll=0,lastSample=0,epoch=0,backoffUntil=0;
const samples=[],originalImages=[];
const panel=el('details',null,'card');panel.id='hanineJournal';
const heading=el('summary','자동 매매일지');heading.style.cssText='cursor:pointer;font-weight:700;padding:8px 0';
const box=el('div'),note=el('p','실제 BTCUSDT 체결을 읽기 전용으로 추적합니다. 앱 활성 중 자동 저장 · 기기 내부 저장 · 최초 조회 최근 24시간.','muted');
const status=el('p','API 연결 후 자동 기록 시작','muted');status.setAttribute('role','status');
const controls=el('div'),filter=el('select'),list=el('div');
for(const [v,label] of [['all','전체'],['profit-LONG','수익 롱'],['profit-SHORT','수익 숏'],['loss-LONG','손실 롱'],['loss-SHORT','손실 숏'],['zero','본전'],['pending','확인 필요']]){
 const o=el('option',label);o.value=v;filter.append(o);
}
filter.setAttribute('aria-label','매매일지 분류');
const refresh=button('매매일지 새로고침',()=>void tick(true));
const retry=button('누락 이미지 재시도',()=>void retryMissing());
controls.style.cssText='display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:8px 0';
controls.append(filter,refresh,retry);box.append(note,status,controls,list);panel.append(heading,box);root.append(panel);
const style=el('style');style.textContent='#hanineJournal{margin-top:10px}#hanineJournal summary{cursor:pointer}#hanineJournal .hj-row{border:1px solid #31445f;border-radius:8px;margin:6px 0;padding:8px}#hanineJournal .hj-detail{white-space:pre-line;font-size:12px;line-height:1.6}#hanineJournal .hj-actions{display:flex;gap:5px;flex-wrap:wrap;margin:5px 0}#hanineJournal img{max-width:100%;height:auto;display:block}#hanineJournal .hj-preview{overflow:auto;max-height:530px}#hanineJournal button{font-size:11px}';style.textContent+=`
#hanineJournal .hj-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;list-style:none;padding:5px 2px}
#hanineJournal .hj-summary::-webkit-details-marker{display:none}
#hanineJournal .hj-summary-left{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
#hanineJournal .hj-date{font-size:11px;color:#a9bdd7}
#hanineJournal .hj-amount{font-size:16px;font-weight:800;white-space:nowrap}
#hanineJournal .hj-badge{border:1px solid currentColor;border-radius:5px;padding:3px 6px;font-weight:700;font-size:12px;white-space:nowrap}
#hanineJournal .hj-profit{color:#4ed6a6}
#hanineJournal .hj-loss{color:#ff637d}
#hanineJournal .hj-neutral{color:#dcecff}
#hanineJournal .hj-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin:8px 0}
#hanineJournal .hj-cell{border:1px solid #31445f;border-radius:7px;background:#0a1a30;padding:8px;min-width:0;display:flex;flex-direction:column;gap:4px}
#hanineJournal .hj-cell small{color:#a9bdd7;font-size:11px;line-height:1.3}
#hanineJournal .hj-cell strong{font-size:14px;font-weight:750;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
#hanineJournal .hj-total{grid-column:1/-1;display:flex;flex-direction:row;align-items:center;justify-content:space-between}
#hanineJournal .hj-total strong{font-size:20px}
#hanineJournal .hj-extra{margin:6px 0;font-size:11px;color:#a9bdd7}
#hanineJournal .hj-extra>summary{padding:5px 0}
#hanineJournal .hj-warn{color:#ffd780;font-size:11px;line-height:1.5;margin:4px 0}
`;document.head.append(style);
function say(s){status.textContent=s}
function openDb(){
 if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,2);
  req.onupgradeneeded=()=>{
   const d=req.result,tx=req.transaction;
   if(!d.objectStoreNames.contains('state'))d.createObjectStore('state',{keyPath:'account'});
   let r;
   if(!d.objectStoreNames.contains('records')){r=d.createObjectStore('records',{keyPath:'key'});r.createIndex('account','account')}else r=tx.objectStore('records');
   if(!r.indexNames.contains('workAccount')){
    r.createIndex('workAccount','workAccount');const q=r.openCursor();
    q.onsuccess=()=>{const cur=q.result;if(cur){const row=cur.value;markWork(row);cur.update(row);cur.continue()}};
   }
   if(!d.objectStoreNames.contains('images')){const i=d.createObjectStore('images',{keyPath:'key'});i.createIndex('account','account')}
  };
  req.onsuccess=()=>{const d=req.result;d.onversionchange=()=>{d.close();dbPromise=null};resolve(d)};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('매매일지 저장소가 다른 창에서 잠겨 있습니다'));
 }).catch(e=>{dbPromise=null;throw e});
 return dbPromise;
}
async function read(store,key){
 const d=await openDb();return new Promise((resolve,reject)=>{const q=d.transaction(store).objectStore(store).get(key);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
}
function markWork(row){
 const needs=row.complete&&(row.fundingStatus==='pending'||row.fills.some(f=>f.kind==='exit'&&!Object.hasOwn(row.orderTypes,f.orderId))||Object.keys(TFS).some(tf=>row.charts[tf]!=='saved'));
 if(needs)row.workAccount=row.account;else delete row.workAccount;
}
function staleImages(row){for(const tf of Object.keys(TFS))if(row.charts[tf]==='saved')row.charts[tf]='stale'}
async function records(account,pendingOnly=false){
 const d=await openDb();return new Promise((resolve,reject)=>{const q=d.transaction('records').objectStore('records').index(pendingOnly?'workAccount':'account').getAll(account);q.onsuccess=()=>resolve(q.result.sort((a,b)=>b.end-a.end));q.onerror=()=>reject(q.error)});
}
async function commitState(state,expected,rows){
 const d=await openDb();return new Promise((resolve,reject)=>{
  const tx=d.transaction(['state','records'],'readwrite'),s=tx.objectStore('state'),r=tx.objectStore('records');
  let conflict=false;const q=s.get(state.account);
  q.onsuccess=()=>{if((q.result?.rev||0)!==expected){conflict=true;tx.abort();return}state.rev=expected+1;s.put(state);for(const row of rows){markWork(row);r.put(row)}};
  tx.oncomplete=resolve;tx.onabort=()=>reject(conflict?Error('다른 창에서 먼저 저장했습니다 · 다음 조회에서 재시도'):tx.error||Error('저장 실패'));tx.onerror=()=>{};
 });
}
async function updateRecord(key,fn,image){
 const d=await openDb();return new Promise((resolve,reject)=>{
  const tx=d.transaction(['records','images'],'readwrite'),s=tx.objectStore('records'),q=s.get(key);
  q.onsuccess=()=>{if(!q.result){tx.abort();return}const row=q.result;fn(row);markWork(row);s.put(row);if(image)tx.objectStore('images').put(image)};
  tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('이미지 또는 기록 저장 실패'));tx.onerror=()=>{};
 });
}
async function signedGet(a,path,params={}){
 // Explicit whitelist. This module never sends POST, PUT or DELETE.
 if(!['/fapi/v3/positionRisk','/fapi/v1/userTrades','/fapi/v1/income','/fapi/v1/order'].includes(path))throw Error('읽기 전용 조회 경로 오류');
 if(!activeAccount(a))throw Error('계좌 연결이 변경되었습니다');
 const p=new URLSearchParams({...params,recvWindow:'5000',timestamp:String(Date.now())});
 const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(a.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(p.toString()));
 p.set('signature',Array.from(new Uint8Array(sig),b=>b.toString(16).padStart(2,'0')).join(''));
 const res=await fetch('https://fapi.binance.com'+path+'?'+p,{method:'GET',headers:{'X-MBX-APIKEY':a.apiKey},credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!res.ok){if([418,429].includes(res.status))backoffUntil=Date.now()+120000;const e=Error('바이낸스 읽기 조회 HTTP '+res.status);e.httpStatus=res.status;throw e}
 return res.json();
}
function normalize(t){
 if(t?.symbol!==SYMBOL||!['BUY','SELL'].includes(t.side)||!['BOTH','LONG','SHORT'].includes(t.positionSide))throw Error('체결 방향 데이터 누락');
 const f={id:String(t.id??''),orderId:String(t.orderId??''),side:t.side,positionSide:t.positionSide,time:Number(t.time),qty:Number(t.qty),price:Number(t.price),pnl:Number(t.realizedPnl),fee:Number(t.commission),asset:String(t.commissionAsset||'')};
 if(!/^\d+$/.test(f.id)||!/^\d+$/.test(f.orderId)||!Number.isSafeInteger(f.time)||!Number.isSafeInteger(qty(f.qty))||qty(f.qty)<=0||!(f.price>0)||!Number.isFinite(f.pnl)||!Number.isFinite(f.fee)||f.fee<0||(f.fee&&!f.asset))throw Error('체결 필수값 누락');
 return f;
}
async function readFills(a,from,to){
 const seen=new Map();let calls=0;
 async function windowRead(start,end){
  if(start>end)return;
  if(++calls>100)throw Error('체결 조회 상한 · 일부 기록을 저장하지 않았습니다');
  const arr=await signedGet(a,'/fapi/v1/userTrades',{symbol:SYMBOL,startTime:start,endTime:end,limit:1000});
  if(!Array.isArray(arr))throw Error('체결 응답 오류');
  if(arr.length>=1000){if(start===end)throw Error('동일 시각 체결 상한');const m=Math.floor((start+end)/2);await windowRead(start,m);await windowRead(m+1,end);return}
  for(const raw of arr){const t=normalize(raw);if(t.time<start||t.time>end)throw Error('체결 조회 범위 오류');seen.set(t.id,t)}
 }
 for(let start=from;start<=to;start+=7*DAY)await windowRead(start,Math.min(to,start+7*DAY-1));
 return [...seen.values()].sort(compare);
}
async function positions(a){
 const arr=await signedGet(a,'/fapi/v3/positionRisk',{symbol:SYMBOL});
 if(!Array.isArray(arr))throw Error('실제 포지션 조회 실패');
 const amounts={BOTH:0,LONG:0,SHORT:0},stamp={BOTH:null,LONG:null,SHORT:null};
 for(const p of arr){
  if(p.symbol!==SYMBOL)continue;
  if(!Object.hasOwn(amounts,p.positionSide)||!Number.isSafeInteger(qty(p.positionAmt)))throw Error('포지션 데이터 누락');
  amounts[p.positionSide]=qty(p.positionAmt);stamp[p.positionSide]=[amounts[p.positionSide],Number(p.updateTime)||0,String(p.entryPrice??'')];
 }
 return {amounts,stamp};
}
function validBalances(b){return b.LONG>=0&&b.SHORT<=0&&!(b.BOTH&&(b.LONG||b.SHORT))}
function initialState(account,ending,fills,from){
 const amounts={...ending};
 for(const f of fills)amounts[f.positionSide]-=signedQty(f);
 if(!validBalances(amounts))throw Error('최초 포지션 복원 불일치');
 const open={};
 for(const s of Object.keys(amounts))if(amounts[s])open[s]={side:amounts[s]>0?'LONG':'SHORT',positionSide:s,known:false,start:null,firstSeen:from,fills:[],entrySnapshot:null};
 return {account,rev:0,cursor:from-1,amounts,open,seen:[]};
}
function snapshotAt(t){
 // Only genuinely collected snapshots at or BEFORE the fill; never use
 // a forecast recomputed after the trade as the historical prediction.
 const s=samples.filter(x=>x.at<=t&&t-x.at<=30000).at(-1);
 return s?clone(s):null;
}
function observedImageAt(t){
 const s=originalImages.filter(x=>Math.abs(x.at-t)<=45000).sort((a,b)=>Math.abs(a.at-t)-Math.abs(b.at-t))[0];
 return s||null;
}
function newTrade(f,side,known,entrySnapshot){
 return {side,positionSide:f.positionSide,known,start:known?f.time:null,firstSeen:f.time,entryId:known?f.id:null,fills:[],entrySnapshot:entrySnapshot||null};
}
function applyFills(state,fills,snap=snapshotAt,obs=observedImageAt){
 const done=[];
 function add(trade,f,part,kind,pnl){
  const fraction=part/qty(f.qty);
  trade.fills.push({...f,qty:part/SCALE,fee:f.fee*fraction,pnl,kind,feeAllocated:fraction!==1});
 }
 function finish(trade,f){
  const entries=trade.fills.filter(x=>x.kind==='entry'),exits=trade.fills.filter(x=>x.kind==='exit');
  const pnl=exits.reduce((n,x)=>n+x.pnl,0),fees={};
  for(const x of trade.fills)if(x.fee)fees[x.asset]=(fees[x.asset]||0)+x.fee;
  const entryQty=entries.reduce((n,x)=>n+x.qty,0),exitQty=exits.reduce((n,x)=>n+x.qty,0);
  const entryNotional=entries.reduce((n,x)=>n+x.qty*x.price,0),exitNotional=exits.reduce((n,x)=>n+x.qty*x.price,0);
  const complete=trade.known&&Math.abs(entryQty-exitQty)<1/SCALE;
  const id=state.account+':'+trade.positionSide+':'+(trade.entryId||'unknown-'+trade.firstSeen)+':'+f.id;
  const net=pnl-(fees.USDT||0);
  done.push({...trade,key:id,account:state.account,end:f.time,complete,exitId:f.id,entryQty,exitQty,entryNotional,exitNotional,pnl,fees,netKnown:net,funding:null,fundingStatus:'pending',orderTypes:{},charts:{},closeSnapshot:snap(f.time),entryImage:trade.entryImage||null,closeImage:obs(f.time),createdAt:Date.now()});
 }
 for(const f of fills){
  const s=f.positionSide,old=state.amounts[s],delta=signedQty(f),next=old+delta;
  if(s==='LONG'&&next<0||s==='SHORT'&&next>0)throw Error('헤지 포지션 잔량 불일치');
  if(!Number.isSafeInteger(next))throw Error('잔량 정밀도 오류');
  if(old===0||Math.sign(delta)===Math.sign(old)){
   if(Math.abs(f.pnl)>1e-8)throw Error('진입 체결 실현손익 불일치 · 재조회 필요');
   const tr=state.open[s]||(state.open[s]=newTrade(f,delta>0?'LONG':'SHORT',true,snap(f.time)));
   if(!tr.entryImage&&tr.start===f.time)tr.entryImage=obs(f.time);
   add(tr,f,Math.abs(delta),'entry',0);
  }else{
   const tr=state.open[s];if(!tr)throw Error('진입 추적 상태 누락');
   const closing=Math.min(Math.abs(old),Math.abs(delta));
   add(tr,f,closing,'exit',f.pnl);
   if(!next||Math.sign(next)!==Math.sign(old)){
    finish(tr,f);delete state.open[s];
    if(next){
     if(s!=='BOTH')throw Error('헤지 방향 전환 오류');
     const n=newTrade(f,next>0?'LONG':'SHORT',true,snap(f.time));n.entryImage=obs(f.time);
     add(n,f,Math.abs(next),'entry',0);state.open[s]=n;
    }
   }
  }
  state.amounts[s]=next;
  if(!validBalances(state.amounts))throw Error('단방향/헤지 잔량 불일치');
 }
 return done;
}
function captureSample(){
 const now=Date.now();if(document.hidden||!sampleKey||fresh()?.apiKey!==sampleKey||now-lastSample<10000)return;
 lastSample=now;
 try{
  const s={at:now,tf:dom('tf')?.value||null,indicators:typeof chartIndicators==='object'?clone(chartIndicators):null,strategy:typeof rmiSignalStrategy==='undefined'?null:rmiSignalStrategy,bars:{},forecasts:[],comparison:null};
  for(const tf of Object.keys(TFS)){const a=typeof candles==='object'?candles[tf]:null;if(a?.length)s.bars[tf]=a.slice(-270).map(b=>({t:b.t,o:b.o,h:b.h,l:b.l,c:b.c,v:b.v}))}
  if(typeof readForecastSlot==='function')for(const n of [1,2,3]){
   const v=readForecastSlot(n),z=v?.snapshot;
   if(z?.forecast)s.forecasts.push({slot:n,enabled:!!v.enabled,selection:clone(z.selection),forecast:clone(z.forecast)});
  }
  if(typeof patternComparison!=='undefined'&&patternComparison){
   const p=patternComparison,v=p.views?.current;
   s.comparison={rank:p.rank,tf:typeof patternDisplayTf==='function'?patternDisplayTf(p):p.tf,matchTime:p.manualReference?.time??p.matches?.[p.rank-1]?.at??null,hidden:!!p.forecastDisplayHidden,forecast:v?.replayScenario?clone(v.replayScenario):null,signalPoints:v?.forecastSignalPoints?clone(v.forecastSignalPoints):null};
  }
  if(typeof chartPeerCaptured!=='undefined'&&chartPeerCaptured?.forecast&&
     !s.forecasts.some(x=>x.enabled)&&typeof chartForecastsAllowed==='function'&&chartForecastsAllowed())
   s.sharedForecast=clone(chartPeerCaptured.forecast);
  if(s.comparison&&typeof patternDisplayBars==='function'){
   const b=patternDisplayBars(patternComparison),v=patternComparison.views?.current;
   s.comparison.anchorTime=b?.[v?.index]?.t??null;
   s.comparison.visible=!!(v?.futureEnabled&&!s.comparison.hidden);
  }
  samples.push(s);while(samples.length>8)samples.shift();
 }catch(_){/* no synthetic replacement for a failed sample */}
}
async function captureOriginal(){
 const at=Date.now(),items=[],token=epoch,key=sampleKey;
 if(!key||fresh()?.apiKey!==key)return;
 const ids=['chart','rmiChart','patternCompareCurrentCanvas','patternCompareHistoricalCanvas'];
 for(const id of ids){
  let cv=null;try{cv=typeof $==='function'?$(id):dom(id)}catch(_){}
  if(!cv||cv.tagName!=='CANVAS'||!cv.getBoundingClientRect().width||!cv.getBoundingClientRect().height)continue;
  try{const blob=await new Promise(resolve=>cv.toBlob(resolve,'image/png'));if(blob)items.push({id,blob})}catch(_){}
 }
 if(items.length&&token===epoch&&key===sampleKey&&fresh()?.apiKey===key){originalImages.push({at,items});while(originalImages.length>5)originalImages.shift()}
}
let positionSignature=null;
document.addEventListener('btc:real-account-updated',e=>{
 if(document.hidden)return;
 captureSample();
 const sig=JSON.stringify((e.detail?.positions||[]).map(p=>[p.side,p.amount,p.entry]));
 if(positionSignature!==null&&positionSignature!==sig){void captureOriginal();void tick()}
 positionSignature=sig;
});
function reset(){epoch++;accountId=null;sampleKey=null;positionSignature=null;samples.length=0;originalImages.length=0;lastSample=0;lastPoll=0;list.replaceChildren();say('API 잠금 또는 계좌 전환 · 자동 기록 대기')}
document.addEventListener('btc:real-account-cleared',reset);
document.addEventListener('btc:credentials-unlocked',()=>void tick(true));
document.addEventListener('visibilitychange',()=>{if(!document.hidden){captureSample();void tick(true)}});
filter.addEventListener('change',()=>void render());
dom('fx')?.addEventListener('change',()=>{if(panel.open)void render()});
panel.addEventListener('toggle',()=>{if(panel.open){void render();void tick()}else releaseUrls()});
function classification(r){
 if(!r.complete||r.fundingStatus!=='verified'||Object.keys(r.fees).some(x=>x!=='USDT'&&r.fees[x]!==0))return 'pending';
 const n=r.netKnown+(r.funding||0);
 return Math.abs(n)<1e-8?'zero':(n>0?'profit-':'loss-')+r.side;
}
function label(r){
 const k=classification(r);
 if(k==='pending'){if(!r.complete)return '진입 이력 부족';return '잠정 '+(Math.abs(r.netKnown)<1e-8?'본전':r.netKnown>0?'수익':'손실')+' '+sideName(r.side)+' · 순손익 확인 필요'}
 return k==='zero'?'본전 '+sideName(r.side):(k.startsWith('profit')?'수익 ':'손실 ')+sideName(r.side);
}
const urls=new Set();
function releaseUrls(){for(const u of urls)URL.revokeObjectURL(u);urls.clear()}
function download(blob,name){const u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)}
function previewBlob(blob,host,name){
 const u=URL.createObjectURL(blob);urls.add(u);
 const img=el('img');img.src=u;img.alt=name;host.replaceChildren(img,button('PNG 저장',()=>download(blob,name+'.png')));
}
function rowDetails(r){
 const group=el('div',null,'hj-grid');
 const add=(name,value,cls='',total=false)=>{
  const cell=el('div',null,'hj-cell'+(total?' hj-total':''));
  cell.append(el('small',name),el('strong',value,cls));group.append(cell);
 };
 const net=netValue(r),incomplete=classification(r)==='pending',other=Object.entries(r.fees).filter(([asset,v])=>asset!=='USDT'&&v);
 add('진입 시간',briefTime(r.start));add('종료 시간',briefTime(r.end));
 add('평균 진입가',fmt(r.entryQty?r.entryNotional/r.entryQty:NaN));
 add('평균 종료가',fmt(r.exitQty?r.exitNotional/r.exitQty:NaN));
 add('실현손익',won(r.pnl),tone(r.pnl));
 add(other.length?'수수료 (확인분)':'수수료',won(-(r.fees.USDT||0)),tone(-(r.fees.USDT||0)));
 if(r.fundingStatus==='verified')add('펀딩비',won(r.funding||0),tone(r.funding||0));
 else add('펀딩비','확인 필요');
 add('체결 횟수','진입 '+r.fills.filter(f=>f.kind==='entry').length+' / 종료 '+r.fills.filter(f=>f.kind==='exit').length);
 add(incomplete?'확인된 실손익':'실손익',won(net),tone(net),true);
 const wrap=el('div');wrap.append(group);
 if(!fxRate())wrap.append(el('p','원화 환율 설정을 확인해 주세요.','hj-warn'));
 if(incomplete)wrap.append(el('p',!r.complete?'진입 이력 부족 · 손익 미확정':'일부 비용 또는 펀딩비 미확정','hj-warn'));
 if(other.length)wrap.append(el('p','기타 자산 수수료: 원화 환산 제외','hj-warn'));
 if(r.error||Object.keys(r.chartErrors||{}).length)wrap.append(el('p','조회 또는 이미지 저장 오류 · 상세 확인','hj-warn'));
 const extra=el('details',null,'hj-extra');extra.append(el('summary','분석·저장 정보'));
 const details=[
  '원화 환산: 현재 프로그램 설정 환율 (1 USDT ≈ '+(fxRate()?priceInt(fxRate())+'원':'미확인')+')',
  '가격은 BTCUSDT 시세 기준',
  '거래 당시 실제 레버리지·증거금 수익률 미확인',
  '예측·지표 수집: 진입 '+(r.entrySnapshot?time(r.entrySnapshot.at):'없음')+' / 종료 '+(r.closeSnapshot?time(r.closeSnapshot.at):'없음'),
  '캔버스 관측: 진입 '+(r.entryImage?time(r.entryImage.at):'없음')+' / 종료 '+(r.closeImage?time(r.closeImage.at):'없음'),
  ...other.map(([a,v])=>'기타 자산 수수료: '+fmt(v)+' '+a+' (원화 환산 불가)'),
  r.error||'',...Object.entries(r.chartErrors||{}).map(([tf,error])=>tf+' 저장 실패: '+error),
  '익절·손절 주문이 아닌 종료는 실현손익 방향 기준 표시. 실제 주문 유형은 체결 상세 참조.'
 ].filter(Boolean).join('\n');
 extra.append(el('div',details,'hj-detail'));wrap.append(extra);return wrap;
}
let renderSeq=0;
async function render(){
 const seq=++renderSeq,account=accountId;
 if(!panel.open)return;
 if(!account){list.textContent='계좌 연결 후 해당 계좌의 기록을 표시합니다.';return}
 try{
  const rows=await records(account);if(seq!==renderSeq||account!==accountId)return;
  const openRows=new Set([...list.querySelectorAll('details.hj-row[open]')].map(x=>x.dataset.journalKey));
  releaseUrls();list.replaceChildren();
  const filtered=rows.filter(r=>filter.value==='all'||classification(r)===filter.value);
  if(!filtered.length){list.textContent='해당 조건의 저장 기록이 없습니다.';return}
  for(const r of filtered){
   const d=el('details',null,'hj-row'),h=el('summary',null,'hj-summary');
   d.dataset.journalKey=r.key;d.open=openRows.has(r.key);
   const headLeft=el('span',null,'hj-summary-left');
   headLeft.append(el('span',label(r),'hj-badge '+tone(netValue(r))),el('span',briefTime(r.end),'hj-date'));
   h.append(headLeft,el('strong',won(netValue(r)),'hj-amount '+tone(netValue(r))));
   const info=rowDetails(r),actions=el('div',null,'hj-actions'),preview=el('div',null,'hj-preview');
   for(const tf of Object.keys(TFS)){
    const state=r.charts[tf],b=button(tf+' '+(state==='saved'?'✓':state==='stale'?'갱신 대기':state==='failed'?'실패':'대기'),async()=>{
     try{
       let img=await read('images',r.key+':'+tf);
       if(!img?.blob){preview.textContent='이미지 저장 전 또는 실패 · 누락 이미지 재시도';return}
       const latest=await read('records',r.key)||r;
       if(img.data?.bars?.length&&(img.data.presentationVersion!==JOURNAL_IMAGE_VERSION||img.data.fxRate!==fxRate()||img.data.presentationKey!==presentationKey(latest))){
        // Local candle data already saved; no new exchange request or trade required.
        const out=makeChart(latest,tf,img.data.bars),blob=await new Promise(resolve=>out.canvas.toBlob(resolve,'image/png'));
        if(!blob)throw Error('새 차트 이미지 생성 실패');
        img={...img,blob,data:out.data};
        if(accountId!==r.account)return;
        try{await updateRecord(r.key,()=>{},img)}catch(e){say('새 이미지 미리보기 완료 · 저장 실패: '+String(e.message||e))}
       }
       if(accountId===r.account&&preview.isConnected)previewBlob(img.blob,preview,SYMBOL+'-'+tf+'-'+r.end);
      }catch(e){preview.textContent=String(e.message||e)}
    });actions.append(b);
   }
   for(const [name,obs] of [['진입 관측',r.entryImage],['청산 관측',r.closeImage]])if(obs?.items)for(const item of obs.items)actions.append(button(name+' '+item.id,()=>previewBlob(item.blob,preview,SYMBOL+'-'+item.id+'-'+obs.at)));
   actions.append(button('분석 원본 JSON',()=>{
    const {entryImage,closeImage,...data}=r;
    download(new Blob([JSON.stringify({...data,entryImageAt:entryImage?.at,closeImageAt:closeImage?.at},null,2)],{type:'application/json'}),SYMBOL+'-journal-'+r.end+'.json');
   }));
   actions.append(button('시간봉 원본 JSON',async()=>{
    const charts={};for(const tf of Object.keys(TFS)){const img=await read('images',r.key+':'+tf);if(img)charts[tf]=img.data}
    download(new Blob([JSON.stringify(charts,null,2)],{type:'application/json'}),SYMBOL+'-candles-'+r.end+'.json');
   }));
   const fills=el('details');fills.append(el('summary','실제 진입·청산 체결 상세'));
   for(const f of r.fills){
     const line=el('div',null,'hj-detail'),m=fillMarker(r,f);
     line.append(el('span',time(f.time)+' · '+m.label+' '+fmt(f.qty)+' BTC @ '+fmt(f.price)+' / '),el('span','손익 '+won(f.pnl),tone(f.pnl)),el('span',' / '),el('span','수수료 '+(f.asset==='USDT'||!f.fee?won(-f.fee):'환산 불가 ('+f.asset+')'),tone(-f.fee)),el('span',' #'+f.id+(f.kind==='exit'?' · '+orderLabel(r.orderTypes[f.orderId]):'')+(f.feeAllocated?' (수수료 수량비례 배분)':'')));
     fills.append(line);
    }
   d.append(h,info,actions,preview,fills);list.append(d);
  }
 }catch(e){say('저장 목록 조회 실패 · '+String(e.message||e))}
}
function fillMarker(r,f){
 if(f.kind==='entry')return {label:sideName(r.side)+' 진입',color:'#ffd780',kind:'entry'};
 const t=r.orderTypes?.[f.orderId];
 if(['TAKE_PROFIT','TAKE_PROFIT_MARKET'].includes(t))return {label:'익절',color:'#4ed6a6',kind:'tp'};
 if(['STOP','STOP_MARKET','TRAILING_STOP_MARKET'].includes(t))return {label:'손절',color:'#ff637d',kind:'sl'};
 if(f.pnl>1e-8)return {label:'익절',color:'#4ed6a6',kind:'profit'};
 if(f.pnl< -1e-8)return {label:'손절',color:'#ff637d',kind:'loss'};
 return {label:'본전',color:'#b8c8dd',kind:'zero'};
}
function presentationKey(r){return JSON.stringify([r.pnl,r.netKnown,r.fundingStatus,r.funding,r.orderTypes])}
function orderLabel(t){
 if(['TAKE_PROFIT','TAKE_PROFIT_MARKET'].includes(t))return '익절 주문 청산';
 if(['STOP','STOP_MARKET','TRAILING_STOP_MARKET'].includes(t))return '스톱(손절·보호) 주문 청산';
 return '일반 청산 (주문 유형 '+(t||'미확인')+')';
}
async function fundingAndOrders(a,r){
 if(!r.complete)return;
 if(r.fundingStatus==='pending'&&Date.now()-r.end>=60000){
  if(r.start<Date.now()-90*DAY){
   await updateRecord(r.key,x=>{x.fundingStatus='unavailable';staleImages(x);delete x.error;delete x.retryAt});
  }else{
   const seen=new Map();let ambiguous=false;
   for(let from=r.start;from<=r.end;from+=7*DAY){
    for(let page=1;page<=20;page++){
     const rows=await signedGet(a,'/fapi/v1/income',{symbol:SYMBOL,incomeType:'FUNDING_FEE',startTime:from,endTime:Math.min(r.end,from+7*DAY-1),limit:1000,page});
     if(!Array.isArray(rows))throw Error('펀딩비 응답 오류');
     for(const v of rows){
      const amount=Number(v.income),t=Number(v.time);
      if(v.symbol!==SYMBOL||v.incomeType!=='FUNDING_FEE'||!Number.isFinite(amount)||!Number.isFinite(t)||!v.asset||v.tranId==null)throw Error('펀딩비 데이터 누락');
      if(t<r.start||t>r.end)continue;
      if(amount&&(r.positionSide!=='BOTH'||v.asset!=='USDT'||t===r.start||t===r.end))ambiguous=true;
      seen.set(String(v.tranId)+':'+v.asset,{time:t,asset:v.asset,amount});
     }
     if(rows.length<1000)break;if(page===20)throw Error('펀딩비 조회 상한');
    }
   }
   const funding=[...seen.values()];
   await updateRecord(r.key,x=>{x.fundingRecords=funding;x.fundingStatus=ambiguous?'ambiguous':'verified';x.funding=ambiguous?null:funding.reduce((n,v)=>n+v.amount,0);staleImages(x);delete x.error;delete x.retryAt});
  }
 }
 const exits=[...new Set(r.fills.filter(f=>f.kind==='exit').map(f=>f.orderId))];
 let queried=0;
 for(const id of exits){
  if(Object.hasOwn(r.orderTypes,id))continue;
  if(++queried>20)break;
  let type=null;
  try{const o=await signedGet(a,'/fapi/v1/order',{symbol:SYMBOL,orderId:id});if(String(o.orderId)===id&&o.symbol===SYMBOL)type=String(o.origType||o.type||'')||null}catch(e){if(![400,404].includes(e.httpStatus)||backoffUntil>Date.now()||!activeAccount(a))throw e}
  await updateRecord(r.key,x=>{x.orderTypes[id]=type;staleImages(x);delete x.error;delete x.retryAt});
 }
}
async function getBars(tf,start,end){
 const step=TFS[tf],native=tf==='10m'?'5m':tf,unit=TFS[native];
 const first=Math.max(0,Math.floor(start/step)*step-270*step),last=Math.floor(end/step)*step;
 if((last-first)/unit+1>12000)throw Error('긴 거래 · 시간봉 원본 조회 한도 초과');
 const bars=[];
 for(let t=first;t<=last;){
  if(backoffUntil>Date.now())throw Error('API 요청 제한 · 나중에 재시도');
  const params=new URLSearchParams({symbol:SYMBOL,interval:native,startTime:String(t),endTime:String(last+step-1),limit:'1000'});
  const res=await fetch('https://fapi.binance.com/fapi/v1/klines?'+params,{method:'GET',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
  if(!res.ok){if([418,429].includes(res.status))backoffUntil=Date.now()+120000;throw Error('캔들 HTTP '+res.status)}
  const arr=await res.json();if(!Array.isArray(arr)||!arr.length)throw Error('실제 캔들 누락');
  for(const v of arr){
   const b={t:+v[0],o:+v[1],h:+v[2],l:+v[3],c:+v[4],v:+v[5]};
   if(!Object.values(b).every(Number.isFinite)||!(b.o>0&&b.c>0&&b.l>0&&b.h>=Math.max(b.o,b.c,b.l)&&b.l<=Math.min(b.o,b.c)))throw Error('캔들 데이터 오류');
   if(b.t!==first+bars.length*unit)throw Error('캔들 연속성 오류');
   bars.push(b);
  }
  const next=bars.at(-1).t+unit;if(next<=t)throw Error('캔들 조회 범위 오류');t=next;
 }
 const all=tf==='10m'?(typeof buildTenMinuteCandles==='function'?buildTenMinuteCandles(bars,true):[]):bars;
 if(!all.length||all.at(-1).t!==last||all.some((b,i)=>i&&b.t!==all[i-1].t+step))throw Error('완성된 캔들 누락');
 return all;
}
function capturedForecastLines(r,tf,first,last){
 const snap=r.entrySnapshot;if(!snap)return [];
 const lines=[],colors={1:'#ffd780',2:'#65d8ff',3:'#c7a1ff'};
 function add(lock,label,color){
  const unit=TFS[lock?.tf],prices=lock?.scenario?.prices;
  if(!unit||!Number.isFinite(lock.time)||!Array.isArray(prices))return;
  const points=prices.map((price,i)=>({t:lock.time+i*unit,price})).filter(p=>Number.isFinite(p.price)&&p.t>=snap.at&&p.t>=first&&p.t<=last);
  if(points.length>1)lines.push({label,color,points});
 }
 for(const s of snap.forecasts||[])if(s.enabled)add(s.forecast,'당시 미래예측 '+s.slot,colors[s.slot]);
 if(snap.sharedForecast)add(snap.sharedForecast,'당시 공유 예측','#ffd780');
 const p=snap.comparison;
 if(p?.visible&&p.forecast&&Number.isFinite(p.anchorTime))add({tf:p.tf,time:p.anchorTime,scenario:p.forecast},'당시 유사비교 '+(p.rank||'')+'위','#ff9c68');
 return lines;
}
function makeChart(r,tf,all){
 const step=TFS[tf],first=Math.max(0,all.findIndex(b=>b.t<=r.start&&r.start<b.t+step)-30),visible=all.slice(first),n=visible.length;
 if(n<1||!visible.some(b=>b.t<=r.start&&r.start<b.t+step)||!visible.some(b=>b.t<=r.end&&r.end<b.t+step))throw Error('진입·청산 캔들 누락');
 const config=typeof indicatorPatternConfig==='function'?indicatorPatternConfig(tf):null;
 const row=config&&typeof patternCompareRows==='function'?patternCompareRows(all,tf,all.length-1,{...config,window:n}):null;
 const indicators=r.entrySnapshot?.indicators||null;
 const enabled=k=>indicators?indicators[k]!==false:true;
 const cv=el('canvas');cv.width=Math.max(1200,Math.min(6500,n*7+150));cv.height=780;
 const c=cv.getContext('2d');if(!c)throw Error('차트 생성 불가');
 const w=cv.width,h=cv.height,left=64,right=w-95,top=100,bottom=500,dx=(right-left)/n,rate=fxRate();
 c.fillStyle='#080f19';c.fillRect(0,0,w,h);c.fillStyle='#e8efff';c.font='20px sans-serif';
 c.fillText(SYMBOL+' · '+tf+' · '+sideName(r.side)+' · '+label(r)+' · 거래 후 실제 캔들 재구성',left,30);
 c.font='14px sans-serif';c.fillText(time(r.start)+' ~ '+time(r.end)+' KST · 당시 화면 아님 · 마지막 봉은 청산 이후 움직임 포함 가능',left,55);
 c.font='bold 17px sans-serif';
 const amountParts=[['실현손익 '+won(r.pnl,rate),ink(r.pnl)],['수수료 '+won(-(r.fees.USDT||0),rate),'#ff637d'],['펀딩비 '+(r.fundingStatus==='verified'?won(r.funding||0,rate):'확인 필요'),ink(r.funding||0)],[(classification(r)==='pending'?'확인된 실손익 ':'실손익 ')+won(netValue(r),rate),ink(netValue(r))]];
 let headerX=left;
 for(const [s,color] of amountParts){c.fillStyle=color;c.fillText(s,headerX,79);headerX+=c.measureText(s).width+24}
 c.fillStyle='#a9bdd7';c.font='12px sans-serif';c.fillText('가격: BTCUSDT · 익절/손절: 주문 유형 또는 체결 손익 기준 · 현재 설정 환율 환산',left,94);
 let lo=Infinity,hi=-Infinity;
 for(const b of visible){lo=Math.min(lo,b.l);hi=Math.max(hi,b.h)}
 for(const f of r.fills){lo=Math.min(lo,f.price);hi=Math.max(hi,f.price)}
 if(row){
  if(enabled('bb'))for(const b of row.bb)if(b){lo=Math.min(lo,b.lower);hi=Math.max(hi,b.upper)}
  row.ma.forEach((a,i)=>{if(enabled('ma'+row.maPeriods[i]))for(const v of a)if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v)}});
 }
 const forecastLines=capturedForecastLines(r,tf,visible[0].t,visible.at(-1).t+step-1);
 for(const line of forecastLines)for(const p of line.points){lo=Math.min(lo,p.price);hi=Math.max(hi,p.price)}
 const pad=Math.max((hi-lo)*.07,hi*.0001);lo-=pad;hi+=pad;
 const X=i=>left+(i+.5)*dx,Y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
 c.font='12px sans-serif';c.lineWidth=1;
 for(let i=0;i<=5;i++){const v=lo+(hi-lo)*i/5,y=Y(v);c.strokeStyle='#273950';c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();c.fillStyle='#a9bdd7';c.fillText(priceInt(v),right+5,y+4)}
 const trace=(a,color,y)=>{c.strokeStyle=color;c.lineWidth=1.2;c.beginPath();let started=false;a.forEach((v,i)=>{if(!Number.isFinite(v)){started=false;return}if(!started){c.moveTo(X(i),y(v));started=true}else c.lineTo(X(i),y(v))});c.stroke()};
 c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
 if(row){
  const colors=['#ffd36b','#e4b3ff','#b6f266','#ffffff','#2166ff','#69d2ff','#ff4f50','#bf79ff','#ff9d43'];
  row.ma.forEach((a,i)=>{if(enabled('ma'+row.maPeriods[i]))trace(a,colors[i],Y)});
  if(enabled('bb'))for(const k of ['upper','mid','lower'])trace(row.bb.map(b=>b?.[k]??NaN),'#67cbb7',Y);
  if(enabled('fib')&&typeof patternCompareProjectedFibLevels==='function'){
   const levels=visible.map((b,i)=>patternCompareProjectedFibLevels(all.slice(Math.max(0,first+i-264),first+i+1),[b.c])?.[0]||[]);
   for(let k=0;k<7;k++)trace(levels.map(x=>x[k]),'#51677d',Y);
  }
 }
 c.restore();
 const maxVol=Math.max(1,...visible.map(b=>b.v));
 visible.forEach((b,i)=>{
  const x=X(i),color=b.c>=b.o?'#2bc995':'#ef6464';
  c.strokeStyle=color;c.fillStyle=color;c.lineWidth=1;c.beginPath();c.moveTo(x,Y(b.h));c.lineTo(x,Y(b.l));c.stroke();
  c.fillRect(x-Math.max(.5,dx*.32),Math.min(Y(b.o),Y(b.c)),Math.max(1,dx*.64),Math.max(1,Math.abs(Y(b.o)-Y(b.c))));
  c.globalAlpha=.65;c.fillRect(x-Math.max(.5,dx*.32),575-60*b.v/maxVol,Math.max(1,dx*.64),60*b.v/maxVol);c.globalAlpha=1;
 });
 c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
 for(const line of forecastLines){
  c.strokeStyle=line.color;c.fillStyle=line.color;c.lineWidth=2;c.setLineDash([7,5]);c.beginPath();
  line.points.forEach((p,i)=>{const x=X((p.t-visible[0].t)/step),y=Y(p.price);if(i)c.lineTo(x,y);else c.moveTo(x,y)});
  c.stroke();c.setLineDash([]);const p=line.points[0];c.font='12px sans-serif';c.fillText(line.label,Math.min(right-160,X((p.t-visible[0].t)/step)),Math.max(top+14,Y(p.price)-9));
 }
 c.restore();
 // Consolidate fills of the same kind in the same candle, but preserve
 // every distinct execution price as an arrow target and all raw fills.
 const groups=new Map();
 for(const f of r.fills){
  const idx=Math.floor((f.time-visible[0].t)/step);
  if(idx<0||idx>=n)continue;
  const m=fillMarker(r,f),key=idx+':'+m.kind;
  if(!groups.has(key))groups.set(key,{...m,idx,fills:[]});
  groups.get(key).fills.push(f);
 }
 const placed=[];
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 for(const g of groups.values()){
  const x=X(g.idx),totalQty=g.fills.reduce((a,f)=>a+f.qty,0),avg=g.fills.reduce((a,f)=>a+f.price*f.qty,0)/totalQty,y=clamp(Y(avg),top+2,bottom-2);
  const label=g.label+(g.fills.length>1?' ×'+g.fills.length:'')+'  '+fmt(avg);
  c.font='bold 24px sans-serif';
  const bw=Math.ceil(c.measureText(label).width)+24,bh=38;
  const overlap=(a,b)=>a.x<b.x+b.w+5&&a.x+a.w+5>b.x&&a.y<b.y+b.h+5&&a.y+a.h+5>b.y;
  let chosen=null,best=Infinity;
  for(const dy of [-76,40,-126,90,-176,140,-226,190])for(const dx of [-bw/2,18,-bw-18,85,-bw-85]){
   const box={x:clamp(x+dx,left+4,right-bw-4),y:clamp(y+dy,top+4,bottom-bh-4),w:bw,h:bh};
   const score=placed.filter(p=>overlap(box,p)).length*10000+Math.hypot(box.x+bw/2-x,box.y+bh/2-y);
   if(score<best){chosen=box;best=score}
  }
  placed.push(chosen);
  const b=chosen,sx=clamp(x,b.x+10,b.x+b.w-10),sy=y>=b.y+b.h/2?b.y+b.h:b.y;
  // Arrows end at the actual fill prices, not an inferred candle close.
  const targets=[...new Set(g.fills.map(f=>f.price))];
  for(const p of targets){
   const ty=clamp(Y(p),top+2,bottom-2),angle=Math.atan2(ty-sy,x-sx),head=12;
   c.strokeStyle='#080f19';c.lineWidth=6;c.beginPath();c.moveTo(sx,sy);c.lineTo(x,ty);c.stroke();
   c.strokeStyle=g.color;c.fillStyle=g.color;c.lineWidth=3;c.beginPath();c.moveTo(sx,sy);c.lineTo(x,ty);c.stroke();
   c.beginPath();c.moveTo(x,ty);c.lineTo(x-head*Math.cos(angle-.48),ty-head*Math.sin(angle-.48));c.lineTo(x-head*Math.cos(angle+.48),ty-head*Math.sin(angle+.48));c.closePath();c.fill();
  }
  c.fillStyle='#0b1524';c.fillRect(b.x,b.y,b.w,b.h);c.strokeStyle=g.color;c.lineWidth=2.5;c.strokeRect(b.x,b.y,b.w,b.h);
  c.fillStyle=g.color;c.font='bold 24px sans-serif';c.fillText(label,b.x+12,b.y+27);
 }
 c.fillStyle='#a9bdd7';c.fillText('거래량',8,538);
 if(row&&enabled('rmi')){c.fillText('RMI',8,625);trace(row.rmi,'#f2bd61',v=>650-v*.62)}
 if(row&&enabled('disparity')){
  c.fillText('이격도',8,700);const vals=row.disp.flat().filter(Number.isFinite);
  const min=Math.min(99,...vals),max=Math.max(101,...vals);
  row.disp.forEach((a,i)=>trace(a,['#4ed6a6','#69d2ff','#ef6464'][i%3],v=>735-(v-min)/(max-min)*66));
 }
 const marks=Math.min(8,n);for(let k=0;k<marks;k++){const i=Math.floor(k*(n-1)/Math.max(1,marks-1));c.fillStyle='#a9bdd7';c.fillText(new Date(visible[i].t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}),Math.min(right-110,Math.max(left,X(i)-40)),760)}
 return {canvas:cv,data:{tf,bars:all,visibleFrom:visible[0].t,indicators,computed:row?{maPeriods:row.maPeriods,ma:row.ma,bb:row.bb,rmi:row.rmi,disparity:row.disp}:null,reconstructedAt:Date.now(),presentationVersion:JOURNAL_IMAGE_VERSION,fxRate:rate,presentationKey:presentationKey(r),forecastLines,note:'거래 후 재구성 · 점선은 진입 전 실제 수집된 예측의 확인 가능한 구간만 표시'}};
}
async function process(a,account,force=false){
 if(processing||document.hidden||backoffUntil>Date.now())return;
 processing=true;let changed=false;
 try{
  let remaining=2,metadataBudget=2;
  for(const item of (await records(account,true)).reverse()){
   if(!activeAccount(a)||accountId!==account||document.hidden||backoffUntil>Date.now()||remaining<=0)break;
   if(!item.complete)continue;
   const needsMeta=item.fundingStatus==='pending'||item.fills.some(f=>f.kind==='exit'&&!Object.hasOwn(item.orderTypes,f.orderId));
   if(needsMeta&&metadataBudget>0&&Date.now()-item.end>=60000&&(force||!(item.retryAt>Date.now()))){
    metadataBudget--;changed=true;
    try{await fundingAndOrders(a,item)}catch(e){await updateRecord(item.key,x=>{x.error='손익/주문 유형 확인 실패: '+String(e.message||e);x.retryAt=Date.now()+60000});if(backoffUntil>Date.now())break}
   }
   let r=await read('records',item.key);
   if(Date.now()-r.end<60000)continue;
   for(const tf of Object.keys(TFS)){
    if(!activeAccount(a)||accountId!==account||document.hidden||remaining<=0||backoffUntil>Date.now())break;
    if(r.charts[tf]==='saved'||r.charts[tf]==='failed'&&!force&&r.chartRetry?.[tf]>Date.now())continue;
    // Wait until the exit candle is genuinely complete.
    if(Date.now()<Math.floor(r.end/TFS[tf])*TFS[tf]+TFS[tf]+1500)continue;
    remaining--;changed=true;
    try{
     say('매매일지 '+tf+' 차트 저장 중 · '+time(r.end));
     const bars=await getBars(tf,r.start,r.end),out=makeChart(r,tf,bars);
     const blob=await new Promise(resolve=>out.canvas.toBlob(resolve,'image/png'));
     if(!blob)throw Error('PNG 생성 실패');
     await updateRecord(r.key,x=>{x.charts[tf]='saved';if(x.chartRetry)delete x.chartRetry[tf];if(x.chartErrors)delete x.chartErrors[tf]}, {key:r.key+':'+tf,account,blob,data:out.data});
    }catch(e){
     const msg=String(e.message||e);
     try{await updateRecord(r.key,x=>{x.charts[tf]='failed';(x.chartRetry||={})[tf]=Date.now()+300000;(x.chartErrors||={})[tf]=msg})}catch(_){say('저장 공간 또는 IndexedDB 오류 · '+msg);return}
     say(tf+' 저장 실패 · '+msg+' · 재시도 가능');
    }
   }
  }
 }finally{processing=false;if(changed&&panel.open)void render()}
}
async function processLocked(a,account,force=false){
 if(navigator.locks?.request)return navigator.locks.request('hanine-journal-images-'+account,{ifAvailable:true},lock=>lock?process(a,account,force):undefined);
 return process(a,account,force);
}
async function poll(a,account,token){
 const saved=await read('state',account);
 const from=saved?Math.max(0,saved.cursor-120000):Date.now()-DAY;
 if(saved&&saved.cursor<Date.now()-90*DAY)throw Error('장기간 미접속 · 거래소 API 보존 범위 밖이므로 잔량 복원을 중단했습니다');
 const before=await positions(a),end=Date.now(),fills=await readFills(a,from,end),after=await positions(a);
 if(!same(before,after))throw Error('체결 진행 중 · 다음 조회에서 재확인');
 if(!validBalances(after.amounts))throw Error('실제 포지션 모드 확인 실패');
 if(token!==epoch||!activeAccount(a))return;
 let state=saved||initialState(account,after.amounts,fills,from);
 const oldIds=new Set(state.seen.map(x=>x.id));
 const late=fills.filter(f=>f.time<=state.cursor&&!oldIds.has(f.id));
 if(late.length)throw Error('늦게 도착한 과거 체결 발견 · 순서 검증 필요 (기존 기록 보존)');
 const pending=fills.filter(f=>f.time>state.cursor&&!oldIds.has(f.id));
 if(pending.length&&pending.at(-1).time>=Date.now()-45000)await captureOriginal();
 const done=applyFills(state,pending);
 if(!same(state.amounts,after.amounts))throw Error('실제 포지션과 체결 합계 불일치 · 기록하지 않고 재시도');
 if(token!==epoch||!activeAccount(a))return;
 state.cursor=end;state.seen=fills.filter(f=>f.time>=end-120000).map(f=>({id:f.id,time:f.time}));
 await commitState(state,saved?.rev||0,done);
 const active=Object.values(state.open).length;
 say('자동 기록 중 · '+time(end)+' KST · 보유 추적 '+active+'건'+(done.length?' · 신규 저장 '+done.length+'건':''));
 if(panel.open&&done.length)void render();
}
async function tick(force=false){
 if(busy||document.hidden||backoffUntil>Date.now()||(!force&&Date.now()-lastPoll<30000))return;
 const a=fresh();if(!a?.apiKey||!a?.apiSecret){if(accountId)reset();return}
 busy=true;lastPoll=Date.now();
 try{
  const account=await fingerprint(a.apiKey);
  if(!activeAccount(a))return;
  if(accountId!==account){epoch++;samples.length=0;originalImages.length=0;lastSample=0;positionSignature=null;accountId=account;sampleKey=a.apiKey;list.replaceChildren();if(panel.open)void render()}
  const token=epoch;captureSample();
  const run=async()=>{await poll(a,account,token);if(token===epoch&&activeAccount(a))void processLocked(a,account).catch(e=>say('자동 저장 처리 실패 · '+String(e.message||e)))};
  if(navigator.locks?.request)await navigator.locks.request('hanine-journal-'+account,{ifAvailable:true},async lock=>{if(lock)await run()});
  else await run();
 }catch(e){say('자동 기록 확인 필요 · '+String(e.message||e)+' · 기존 기록 유지 / 자동 재시도')}
 finally{busy=false}
}
async function retryMissing(){
 const a=fresh(),account=accountId;
 if(!account||!a?.apiKey||!a?.apiSecret||await fingerprint(a.apiKey)!==account){say('해당 계좌 API 잠금 해제 후 재시도');return}
 try{await processLocked(a,account,true)}catch(e){say('재시도 실패 · '+String(e.message||e))}
}
setInterval(()=>{captureSample();void tick()},10000);
void tick(true);
})();
