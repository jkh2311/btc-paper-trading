/* BTC option expiry history, independent from live trading/chart state. */
(function(){
'use strict';
const HOUR=3600000,DAY=24*HOUR,LOOKBACK=5*DAY,PAGE=40;
const LABELS={deribit:'Deribit',binance:'Binance',bybit:'Bybit',okx:'OKX',cme:'CME Group'};
const QUOTES=new Set(['USD','USDT','USDC']);
const $=id=>document.getElementById(id);
const panel=$('pastExpiryPanel');
if(!panel)return;
const fmt=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const shortDate=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
const money=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const qty=new Intl.NumberFormat('en-US',{maximumFractionDigits:8});
function num(value){
 if(typeof value==='string'&&/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value.trim()))value=Number(value);
 return typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
}
function positive(x){return typeof x==='number'&&Number.isFinite(x)&&x>0}
function price(x,quote){return positive(x)?(quote==='USD'?'$'+money.format(x):money.format(x)+' '+quote):'미제공'}
function isoDay(t){return new Date(t).toISOString().slice(0,10)}
function kstDay(t){return isoDay(t+9*HOUR)}
function dateAtEight(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const t=Date.parse(s+'T08:00:00Z');return Number.isFinite(t)&&isoDay(t)===s?t:null;
}
function symbolExpiry(s){
 const m=typeof s==='string'&&/^BTC-USD-(\d{2})(\d{2})(\d{2})-\d+(?:\.\d+)?-[CP]$/.exec(s);
 return m?dateAtEight('20'+m[1]+'-'+m[2]+'-'+m[3]):null;
}
function key(r){return [r.venue,r.market,r.quote,r.expiry].join('|')}
function row(venue,market,quote,expiry,settlement,source,note=''){
 return {venue,market,quote,expiry,settlement:positive(settlement)?settlement:null,source,note};
}
function mergeRecord(map,r){
 if(!r||!LABELS[r.venue]||!QUOTES.has(r.quote)||!positive(r.expiry)||r.expiry>Date.now())return;
 const k=key(r),old=map.get(k);
 if(!old){map.set(k,r);return}
 // Conflicting settlement values cannot be presented as one exact value.
 if(old.conflict||r.conflict||(positive(old.settlement)&&positive(r.settlement)&&Math.abs(old.settlement-r.settlement)>Math.max(1e-6,old.settlement*1e-8))){
  map.set(k,{...old,settlement:null,conflict:true,note:'정산가격 응답 불일치'});
 }else if(!positive(old.settlement)&&positive(r.settlement))map.set(k,r);
}
function derivRecords(data){
 if(!Array.isArray(data))throw Error('Deribit 정산 응답 오류');
 return data.map(x=>row('deribit','BTC (코인 결제)','USD',dateAtEight(x?.date),num(x?.delivery_price),'Deribit BTC/USD 인덱스 정산','선물·옵션 공통 정산 기록')).filter(x=>positive(x.expiry));
}
function binRecords(data){
 if(!Array.isArray(data))throw Error('Binance 행사 응답 오류');
 return data.filter(x=>typeof x?.symbol==='string'&&/^BTC-\d{6}-\d+(?:\.\d+)?-[CP]$/.test(x.symbol)).map(x=>row('binance','BTCUSDT','USDT',num(x.expiryDate),num(x.realStrikePrice),'Binance 옵션 행사 기록')).filter(x=>positive(x.expiry));
}
function byRecords(data,quote){
 if(!Array.isArray(data))throw Error('Bybit 정산 응답 오류');
 return data.map(x=>{
  const t=num(x?.deliveryTime);
  // new-delivery-price timestamp is UTC midnight placeholder; crypto option expiry is 08 UTC.
  return row('bybit','BTC ('+quote+' 결제)',quote,positive(t)?dateAtEight(isoDay(t)):null,num(x?.deliveryPrice),'Bybit 옵션 정산 기록');
 }).filter(x=>positive(x.expiry));
}
function okRecords(data){
 if(!Array.isArray(data))throw Error('OKX 행사 응답 오류');
 const entries=[];
 for(const group of data){
  if(!Array.isArray(group?.details))continue;
  for(const d of group.details){
   const expiry=symbolExpiry(d?.insId);
   if(!positive(expiry))continue;
   // px is option exercise/payout price, not underlying BTC settlement; never reuse it.
   entries.push(row('okx','BTC-USD','USD',expiry,null,'OKX 옵션 행사 기록','BTC 정산가격 미제공 · 현물 그래프 조회'));
  }
 }
 return entries;
}
async function json(base,path,params,signal){
 const res=await fetch(base+path+(params?'?'+new URLSearchParams(params):''),{method:'GET',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal});
 if(!res.ok){const e=Error('HTTP '+res.status);e.status=res.status;throw e}
 return res.json();
}
function rpcSocket(method,params,signal){
 return new Promise((resolve,reject)=>{
  let ws,timer,done=false;
  const abort=()=>finish(Error('조회 중지'));
  function finish(error,data){
   if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);
   if(ws){ws.onopen=ws.onmessage=ws.onerror=ws.onclose=null;try{ws.close()}catch(_){}}
   if(error)reject(error);else resolve(data);
  }
  if(signal.aborted){finish(Error('조회 중지'));return}
  try{
   ws=new WebSocket('wss://www.deribit.com/ws/api/v2');timer=setTimeout(()=>finish(Error('응답 시간 초과')),12000);
   signal.addEventListener('abort',abort,{once:true});
   ws.onopen=()=>{try{ws.send(JSON.stringify({jsonrpc:'2.0',id:19,method,params}))}catch(e){finish(e)}};
   ws.onmessage=e=>{try{const d=JSON.parse(e.data);if(d.id!==19)return;if(d.error||!d.result)throw Error('Deribit 응답 오류');finish(null,d.result)}catch(err){finish(err)}};
   ws.onerror=ws.onclose=()=>finish(Error('Deribit 연결 오류'));
  }catch(e){finish(e)}
 });
}
async function derRpc(method,params,signal){
 const child=new AbortController(),abort=()=>child.abort();
 signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 const timer=setTimeout(abort,12000);
 try{
  const d=await json('https://www.deribit.com','/api/v2/'+method,params,child.signal);
  if(d?.error||!d?.result){const e=Error('Deribit 응답 오류');e.noFallback=true;throw e}
  return d.result;
 }catch(e){if(signal.aborted||e.status||e.noFallback)throw e;return rpcSocket(method,params,signal)}
 finally{clearTimeout(timer);signal.removeEventListener('abort',abort);child.abort()}
}
async function loadDeribit(signal,onRows){
 let offset=0,total=Infinity;
 for(let i=0;i<25&&offset<total;i++){
  const d=await derRpc('public/get_delivery_prices',{index_name:'btc_usd',offset,count:1000},signal);
  if(!Array.isArray(d.data)||!Number.isSafeInteger(d.records_total)||d.records_total<0)throw Error('정산 응답 오류');
  total=d.records_total;onRows(derivRecords(d.data));
  if(!d.data.length)break;
  offset+=d.data.length;
 }
 return offset<total?'일부 기록 조회 (페이지 한도)':'공개 정산 기록 전체';
}
async function loadBybit(signal,onRows){
 const markets=['USDT','USDC'];
 const outcomes=await Promise.allSettled(markets.map(async quote=>{
  const d=await json('https://api.bybit.com','/v5/market/new-delivery-price',{category:'option',baseCoin:'BTC',settleCoin:quote},signal);
  if(d?.retCode!==0)throw Error('Bybit 응답 오류');
  const rows=byRecords(d.result?.list,quote);onRows(rows);
  return rows.length;
 }));
 const good=outcomes.filter(x=>x.status==='fulfilled');
 if(!good.length)throw Error('정산 조회 실패');
 return good.length===2?'통화별 최근 최대 50건':'일부 결제통화 조회 실패';
}
async function loadOkx(signal,onRows){
 let after=null;
 for(let i=0;i<12;i++){
  const d=await json('https://www.okx.com','/api/v5/public/delivery-exercise-history',{instType:'OPTION',instFamily:'BTC-USD',limit:100,...(after?{after}:{})},signal);
  if(d?.code!=='0'||!Array.isArray(d.data))throw Error('OKX 응답 오류');
  onRows(okRecords(d.data));
  if(d.data.length<100)return '거래소 최근 3개월 범위';
  const stamps=d.data.map(x=>num(x.ts)).filter(positive),next=stamps.length?Math.min(...stamps):null;
  if(!positive(next)||(after!==null&&next>=after))return '페이지 진행 불가 · 일부 기록';
  after=next;
 }
 return '페이지 한도 · 일부 기록';
}
// Contract records are not strike OI. Read each date from returned records, and page by
// the oldest expiry (exclusive), with bounded requests per manual load.
async function loadBinance(signal,onRows,endTime,maxPages=10){
 let cursor=endTime,complete=false;
 for(let i=0;i<maxPages;i++){
  const d=await json('https://eapi.binance.com','/eapi/v1/exerciseHistory',{underlying:'BTCUSDT',endTime:cursor,limit:100},signal);
  if(!Array.isArray(d))throw Error('Binance 행사 응답 오류');
  if(!d.length){complete=true;break}
  const rows=binRecords(d).filter(r=>r.expiry<=cursor);
  onRows(rows);if(!rows.length)break;
  const oldest=Math.min(...rows.map(r=>r.expiry));
  if(oldest>cursor||oldest<=0)break;
  cursor=oldest-1;
  if(d.length<100){complete=true;break}
 }
 return {cursor,complete};
}
function candleSeries(raw,source,start,end){
 if(!Array.isArray(raw))throw Error('현물 응답 오류');
 const m=new Map();
 for(const a of raw){
  if(!Array.isArray(a))continue;
  const t=source==='coinbase'?num(a[0])*1000+HOUR:num(a[0])+HOUR;
  const p=num(a[4]);
  if(!positive(t)||!positive(p)||t<start||t>end||t%HOUR!==0)continue;
  if(source==='binance'&&num(a[6])!==t-1)continue;
  if(m.has(t)&&m.get(t)!==p){m.set(t,null);continue}
  m.set(t,p);
 }
 return [...m].filter(x=>positive(x[1])).sort((a,b)=>a[0]-b[0]).map(([t,p])=>({t,p}));
}
async function loadSpot(r,signal){
 const source=r.quote==='USD'?'coinbase':'binance',end=Math.floor(r.expiry/HOUR)*HOUR,start=end-LOOKBACK;
 let raw;
 if(source==='coinbase')raw=await json('https://api.exchange.coinbase.com','/products/BTC-USD/candles',{granularity:3600,start:new Date(start-HOUR).toISOString(),end:new Date(end).toISOString()},signal);
 else raw=await json('https://data-api.binance.vision','/api/v3/klines',{symbol:'BTC'+r.quote,interval:'1h',startTime:start-HOUR,endTime:end-1,limit:123},signal);
 const points=candleSeries(raw,source,start,end);
 if(!points.length)throw Error('해당 구간의 현물 캔들 없음');
 const first=points.find(x=>x.t===start),last=points.find(x=>x.t===end);
 const change=first&&last?(last.p/first.p-1)*100:null;
 return {points,start,end,first:first?.p??null,last:last?.p??null,change,quote:r.quote,source:source==='coinbase'?'Coinbase BTC-USD 현물':'Binance BTC'+r.quote+' 현물'};
}
function archiveCandidate(r,at){
 if(!r||!LABELS[r.venue]||!QUOTES.has(r.quote)||!positive(r.expiry)||!positive(at)||at>=r.expiry||!Array.isArray(r.strikes)||!r.strikes.length)return null;
 const strikes=r.strikes.filter(s=>positive(s.strike)&&num(s.call)!==null&&num(s.put)!==null).map(s=>({strike:s.strike,call:s.call,put:s.put,callListed:!!s.callListed,putListed:!!s.putListed,callMissing:!!s.callMissing,putMissing:!!s.putMissing}));
 if(strikes.length!==r.strikes.length)return null;
 const complete=r.state!=='missing'&&strikes.every(s=>!s.callMissing&&!s.putMissing);
 const pain=complete&&positive(r.pain?.low)&&positive(r.pain?.high)?{low:r.pain.low,high:r.pain.high}:null;
 return {id:key(r),venue:r.venue,market:r.market,quote:r.quote,expiry:r.expiry,observedAt:at,complete,pain,state:r.state,strikes};
}
function betterSnapshot(old,next){
 if(!old)return next;
 if(old.complete&&!next.complete)return old;
 if(!old.complete&&next.complete)return next;
 return next.observedAt>=old.observedAt?next:old;
}
function topOI(snapshot,type){
 if(!snapshot||snapshot.strikes.some(s=>s[type+'Missing']))return null;
 const listed=snapshot.strikes.filter(s=>s[type+'Listed']&&positive(s[type]));
 if(!listed.length)return null;
 const max=Math.max(...listed.map(s=>s[type]));
 return {amount:max,strikes:listed.filter(s=>s[type]===max).map(s=>s.strike)};
}
const history=new Map(),snapshots=new Map(),spotCache=new Map(),sourceStates=new Map();
let dbPromise=null,archiveAvailable=true,archiveReadPromise=null,historyCtl=null,graphCtl=null,binCursor=Date.now()-1,binComplete=false,page=0,selected=null,graphData=null,selectedSnapshot=null,chartGeometry=null,historyLoaded=false,olderBusy=false;
const archiveStatus=$('pastArchiveStatus');
function openDB(){
 if(dbPromise)return dbPromise;
 dbPromise=new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined'){reject(Error('IndexedDB 사용 불가'));return}
  const req=indexedDB.open('hanine-btc-option-expiry-history-v1',1);
  req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('snapshots'))db.createObjectStore('snapshots',{keyPath:'id'})};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||Error('저장소 열기 실패'));req.onblocked=()=>reject(Error('저장소 연결 대기'));
 });
 return dbPromise;
}
function archiveError(){
 archiveAvailable=false;archiveStatus.textContent='이 기기의 과거 OI 저장소에 접근할 수 없습니다. 현재 창에서만 조회 기록을 유지합니다.';
}
function remember(candidate){
 const old=snapshots.get(candidate.id),best=betterSnapshot(old,candidate);snapshots.set(candidate.id,best);return best===candidate;
}
function readArchive(){
 if(archiveReadPromise)return archiveReadPromise;
 archiveReadPromise=(async()=>{
  try{
   const db=await openDB();
   const list=await new Promise((resolve,reject)=>{
    const tx=db.transaction('snapshots','readonly'),req=tx.objectStore('snapshots').getAll();
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
   });
   for(const value of list)if(value&&typeof value.id==='string'&&Array.isArray(value.strikes)&&positive(value.expiry)&&positive(value.observedAt)&&value.observedAt<value.expiry)remember(value);
  }catch(e){archiveError()}
 })();
 return archiveReadPromise;
}
const lastWritten=new Map();
async function archiveRows(rows,at){
 const candidates=[];
 for(const r of rows||[]){
  const c=archiveCandidate(r,at);if(!c)continue;
  const prefer=remember(c);if(!prefer)continue;
  const interval=r.expiry-at<=30*60000?0:10*60000;
  const last=lastWritten.get(c.id);
  if(last&&c.observedAt-last.at<interval&&last.complete===c.complete)continue;
  lastWritten.set(c.id,{at:c.observedAt,complete:c.complete});candidates.push(c);
 }
 if(!candidates.length)return;
 if(!archiveAvailable)return;
 try{
  const db=await openDB();
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('snapshots','readwrite'),store=tx.objectStore('snapshots');
   tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
   for(const candidate of candidates){
    const req=store.get(candidate.id);
    req.onsuccess=()=>{const chosen=betterSnapshot(req.result,candidate);if(chosen===candidate)store.put(candidate)};
   }
  });
 }catch(e){archiveError()}
}
window.hanineArchiveOptionRows=(rows,at)=>{void archiveRows(rows,at)};
void readArchive();
// If the initial public query finished before this script, capture only its actual result.
try{for(const state of states.values())if(state.lastSuccess)window.hanineArchiveOptionRows(state.rows,state.lastSuccess)}catch(_){}
function snapshotFor(r){
 const exact=snapshots.get(key(r));if(exact)return exact;
 // Never compare OI across different quotes; same settlement market can report USD vs stablecoin.
 return null;
}
function allRows(){
 const merged=new Map(history);
 for(const snapshot of snapshots.values()){
  if(snapshot.expiry>Date.now())continue;
  const r=row(snapshot.venue,snapshot.market,snapshot.quote,snapshot.expiry,null,'직접 저장한 만기 전 OI');
  if(!merged.has(key(r)))merged.set(key(r),r);
 }
 return [...merged.values()].sort((a,b)=>b.expiry-a.expiry||a.venue.localeCompare(b.venue)||a.market.localeCompare(b.market));
}
function sourceMessage(id,msg,error=false){sourceStates.set(id,{msg,error});renderSources()}
function renderSources(){
 const f=document.createDocumentFragment();
 for(const id of ['deribit','binance','bybit','okx']){
  const span=document.createElement('span'),state=sourceStates.get(id);
  span.textContent=LABELS[id]+' · '+(state?.msg||'조회 대기');span.dataset.error=String(!!state?.error);f.append(span);
 }
 const cme=document.createElement('span');cme.textContent='CME · 공식 조회 링크';f.append(cme);$('pastSources').replaceChildren(f);
}
function ingest(rows){for(const r of rows)mergeRecord(history,r);renderList()}
async function bounded(signal,fn,ms=45000){
 const c=new AbortController(),abort=()=>c.abort();
 signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 const timer=setTimeout(abort,ms);
 try{return await fn(c.signal)}finally{clearTimeout(timer);signal.removeEventListener('abort',abort);c.abort()}
}
async function loadHistory(){
 if(historyCtl)return;
 const controller=new AbortController();historyCtl=controller;historyLoaded=true;$('pastRefresh').disabled=true;$('pastOlder').disabled=true;
 for(const id of ['deribit','binance','bybit','okx'])sourceMessage(id,'조회 중');
 renderList();
 await readArchive();
 const jobs={deribit:loadDeribit,bybit:loadBybit,okx:loadOkx,binance:async signal=>{
  const r=await loadBinance(signal,ingest,Date.now()-1);binCursor=r.cursor;binComplete=r.complete;
  return r.complete?'API 반환 기록 조회 완료':'이전 기록 더 조회 가능';
 }};
 await Promise.all(Object.entries(jobs).map(async ([id,job])=>{
  try{
   const result=await bounded(controller.signal,signal=>job(signal,ingest));
   if(!controller.signal.aborted)sourceMessage(id,result);
  }catch(e){if(!controller.signal.aborted)sourceMessage(id,'일부/조회 실패 ('+(e?.message||'연결 오류')+')',true)}
 }));
 if(historyCtl!==controller)return;
 historyCtl=null;$('pastRefresh').disabled=false;$('pastOlder').disabled=binComplete;renderList();
}
async function moreBinance(targetDate=null){
 if(historyCtl||olderBusy||(!targetDate&&binComplete))return;
 olderBusy=true;$('pastOlder').disabled=true;const c=new AbortController();historyCtl=c;
 sourceMessage('binance','이전 기록 조회 중');
 try{
  const lookup=!!targetDate;
  if(lookup){
   const date=dateAtEight(targetDate);if(!positive(date))throw Error('날짜 형식 오류');
   const from=date-17*HOUR,to=from+DAY-1;
   const data=await bounded(c.signal,signal=>json('https://eapi.binance.com','/eapi/v1/exerciseHistory',{underlying:'BTCUSDT',startTime:from,endTime:to,limit:100},signal));
   if(!c.signal.aborted)ingest(binRecords(data).filter(r=>kstDay(r.expiry)===targetDate));
  }else{
   const result=await bounded(c.signal,signal=>loadBinance(signal,ingest,binCursor,10));
   binCursor=result.cursor;binComplete=result.complete;
  }
  if(!c.signal.aborted)sourceMessage('binance',lookup?'선택 날짜 기록 조회':binComplete?'API 반환 기록 조회 완료':'이전 기록 더 조회 가능');
 }catch(e){if(!c.signal.aborted)sourceMessage('binance','조회 실패 ('+(e?.message||'연결 오류')+')',true)}
 finally{if(historyCtl===c)historyCtl=null;olderBusy=false;$('pastOlder').disabled=binComplete;renderList()}
}
function el(tag,text,cls){
 const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;
}
function sub(parent,text){parent.append(el('span',text,'hint'))}
function painText(s,quote){
 if(!s)return '과거 자료 없음';
 if(!s.complete)return '일부 OI 누락';
 if(!s.pain)return '미결제약정 없음';
 return s.pain.low===s.pain.high?price(s.pain.low,quote):price(s.pain.low,quote)+' ~ '+price(s.pain.high,quote);
}
function topText(s,type,quote){
 const t=topOI(s,type);if(!t)return s?'없음/누락':'과거 자료 없음';
 return t.strikes.map(x=>price(x,quote)).join(' / ')+' · '+qty.format(t.amount)+' BTC';
}
function changeText(v){return Number.isFinite(v)?(v>=0?'+':'')+v.toFixed(2)+'%':'—'}
function renderList(){
 if(!panel.open)return;
 const venue=$('pastVenue').value||'all',date=$('pastDate').value;
 $('pastCme').hidden=venue!=='cme';
 const rows=allRows().filter(r=>(venue==='all'||r.venue===venue)&&(!date||kstDay(r.expiry)===date));
 const pages=Math.max(1,Math.ceil(rows.length/PAGE));page=Math.min(Math.max(0,page),pages-1);
 $('pastPage').textContent=(page+1)+' / '+pages+' · '+rows.length.toLocaleString()+'건';
 $('pastPrev').disabled=page===0;$('pastNext').disabled=page>=pages-1;
 const body=$('pastRows'),frag=document.createDocumentFragment();
 if(!rows.length){const tr=el('tr'),td=el('td',venue==='cme'?'CME 공식 조회 링크를 확인하세요.':historyCtl?'기록 불러오는 중…':'조회된 기록 없음','empty');td.colSpan=6;tr.append(td);frag.append(tr)}
 for(const r of rows.slice(page*PAGE,(page+1)*PAGE)){
  const id=key(r),s=snapshotFor(r),tr=el('tr');if(selected&&key(selected)===id)tr.className='selected';
  const ex=el('td',LABELS[r.venue],'exchange');sub(ex,r.market);if(r.note)sub(ex,r.note);
  const dt=el('td'),btn=el('button',fmt.format(r.expiry));btn.type='button';btn.dataset.historyKey=id;
  btn.addEventListener('click',()=>void selectRow(r));dt.append(btn);
  const settle=el('td',price(r.settlement,r.quote));if(r.conflict)sub(settle,'응답 불일치');
  const pain=el('td',painText(s,r.quote));if(s)sub(pain,'조회 '+fmt.format(s.observedAt));
  const interest=el('td','콜 '+topText(s,'call',r.quote));sub(interest,'풋 '+topText(s,'put',r.quote));
  const p=spotCache.get(r.quote+'|'+r.expiry),change=el('td',p?changeText(p.change):'날짜 클릭');
  if(p)sub(change,'현물 '+price(p.last,p.quote));
  tr.append(ex,dt,settle,pain,interest,change);frag.append(tr);
 }
 body.replaceChildren(frag);
}
function metric(name,value,cls){
 const box=el('div'),label=el('small',name),v=el('strong',value,cls);box.append(label,v);return box;
}
function snapshotDetails(s,r){
 const note=$('pastSnapshotNote'),d=$('pastStrikePanel'),box=$('pastStrikes');
 if(!s){note.textContent='당시 행사가별 OI 원본을 제공받지 못해 맥스페인과 OI는 미제공입니다. 현재 OI·거래량으로 과거 수치를 대체하지 않습니다.';d.hidden=true;box.replaceChildren();return}
 note.textContent='만기 전 마지막 '+(s.complete?'전체 OI':'부분 OI')+' 조회 · '+fmt.format(s.observedAt)+' · 만기 '+((r.expiry-s.observedAt)/HOUR).toFixed(1)+'시간 전'+(s.venue==='deribit'?' (Deribit OI 자체는 추가 8시간 지연)':'')+' · 당시 기기에서 관측한 값이며 확정 만기 OI가 아닙니다.';
 d.hidden=false;
 const t=el('table',undefined,'strike-table'),h=el('thead'),hr=el('tr'),b=el('tbody');
 for(const text of ['행사가 ('+r.quote+')','콜 OI / 환산액','풋 OI / 환산액']){const th=el('th',text);th.scope='col';hr.append(th)}
 h.append(hr);
 for(const p of s.strikes){
  const tr=el('tr'),cells=[el('td',price(p.strike,r.quote))];
  for(const type of ['call','put']){
   let td;
   if(p[type+'Missing'])td=el('td','조회 누락','unavailable');
   else if(!p[type+'Listed'])td=el('td','미상장','unavailable');
   else{td=el('td',qty.format(p[type])+' BTC','oi-amount');sub(td,positive(p[type]*p.strike)?price(p[type]*p.strike,r.quote):'0 '+r.quote)}
   cells.push(td);
  }
  tr.append(...cells);b.append(tr);
 }
 t.append(h,b);box.replaceChildren(t);
}
const COLORS={spot:'#65d8cf',pain:'#f8ce77',call:'#70abfd',put:'#ef9dbd',settle:'#ad96ef'};
function references(s,r){
 const list=[];
 if(s?.complete&&s.pain){
  list.push({name:'맥스페인',value:s.pain.low,color:COLORS.pain});
  if(s.pain.high!==s.pain.low)list.push({name:'맥스페인 상단',value:s.pain.high,color:COLORS.pain});
 }
 for(const [type,label] of [['call','최대 콜 OI'],['put','최대 풋 OI']]){
  const t=topOI(s,type);if(t)for(const v of t.strikes)list.push({name:label,value:v,color:COLORS[type]});
 }
 if(positive(r.settlement))list.push({name:'실제 정산',value:r.settlement,color:COLORS.settle});
 return list;
}
function updateMetrics(r,s,g){
 const list=[metric('실제 옵션 정산가',price(r.settlement,r.quote)),metric('맥스페인',painText(s,r.quote)),metric('최대 콜 OI',topText(s,'call',r.quote)),metric('최대 풋 OI',topText(s,'put',r.quote)),metric('5일 전 현물',g?price(g.first,g.quote):'조회 중'),metric('만기 직전 현물',g?price(g.last,g.quote):'조회 중'),metric('5일 변동률',g?changeText(g.change):'조회 중',g&&Number.isFinite(g.change)?g.change>=0?'up':'down':'')];
 $('pastMetrics').replaceChildren(...list);
}
async function selectRow(r){
 if(graphCtl)graphCtl.abort();
 const controller=new AbortController();graphCtl=controller;selected=r;selectedSnapshot=snapshotFor(r);graphData=null;
 $('pastGraph').hidden=false;$('pastTitle').textContent=LABELS[r.venue]+' · '+fmt.format(r.expiry)+' 만기';
 $('pastGraphStatus').textContent='현물 가격 조회 중…';$('pastStrikePanel').open=false;
 snapshotDetails(selectedSnapshot,r);updateMetrics(r,selectedSnapshot,null);renderList();draw();
 $('pastGraph').scrollIntoView({block:'nearest',behavior:'instant'});
 try{
  const cacheKey=r.quote+'|'+r.expiry;
  let g=spotCache.get(cacheKey);
  if(!g){g=await bounded(controller.signal,signal=>loadSpot(r,signal),25000);spotCache.set(cacheKey,g);if(spotCache.size>80)spotCache.delete(spotCache.keys().next().value)}
  if(controller.signal.aborted||graphCtl!==controller)return;
  graphData=g;
  $('pastGraphStatus').textContent=g.source+' · 1시간봉 종가 · '+fmt.format(g.start)+' ~ '+fmt.format(g.end)+(g.points.length<121?' · 일부 캔들 누락':'')+(g.change===null?' · 양 끝 시세 누락으로 변동률 미산출':'');
  updateMetrics(r,selectedSnapshot,g);renderList();draw();
 }catch(e){
  if(controller.signal.aborted||graphCtl!==controller)return;
  $('pastGraphStatus').textContent='현물 조회 실패 ('+(e?.message||'연결 오류')+')';updateMetrics(r,selectedSnapshot,{first:null,last:null,change:null,quote:r.quote});draw();
 }finally{if(graphCtl===controller)graphCtl=null}
}
function draw(){
 const canvas=$('pastCanvas'),ctx=canvas.getContext('2d');if(!ctx)return;
 const rect=canvas.getBoundingClientRect(),w=Math.max(1,rect.width),h=Math.max(1,rect.height);
 const dpr=Math.min(2,Math.max(1,window.devicePixelRatio||1));canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);chartGeometry=null;
 const legend=$('pastLegend');legend.replaceChildren();
 if(!graphData||!selected){ctx.fillStyle='#99afc6';ctx.font='12px system-ui';ctx.textAlign='center';ctx.fillText('실제 현물 시세 조회 대기',w/2,h/2);return}
 const g=graphData,ref=references(selectedSnapshot,selected);
 const values=g.points.map(p=>p.p).concat(ref.map(r=>r.value));
 let lo=Math.min(...values),hi=Math.max(...values);const pad=Math.max((hi-lo)*.07,Math.abs(hi)*.001,1);lo-=pad;hi+=pad;
 const left=68,right=Math.max(left+10,w-12),top=12,bottom=Math.max(top+10,h-35),span=hi-lo;
 const X=t=>left+(t-g.start)/(g.end-g.start)*(right-left),Y=p=>top+(hi-p)/span*(bottom-top);
 ctx.font='10px system-ui';ctx.lineWidth=1;ctx.strokeStyle='#294056';ctx.fillStyle='#a6bbce';ctx.textAlign='right';ctx.textBaseline='middle';
 for(let i=0;i<=4;i++){
  const y=top+i*(bottom-top)/4,p=hi-i*span/4;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();ctx.fillText(money.format(Math.round(p)),left-6,y);
 }
 ctx.textAlign='center';ctx.textBaseline='top';
 for(let i=0;i<=5;i++){const t=g.start+i*DAY,x=X(t);ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();ctx.fillText(i===0?'5일 전':i===5?'만기':String(5-i)+'일 전',Math.max(left,Math.min(right-10,x)),bottom+6)}
 function legendEntry(name,color){const span=el('span',name);span.style.setProperty('--legend',color);legend.append(span)}
 legendEntry(g.source,COLORS.spot);
 const refNames=new Set();
 for(const r of ref){
  const y=Y(r.value);ctx.strokeStyle=r.color;ctx.lineWidth=1.2;ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();
  if(!refNames.has(r.name)){legendEntry(r.name,r.color);refNames.add(r.name)}
 }
 ctx.setLineDash([]);ctx.strokeStyle=COLORS.spot;ctx.lineWidth=2;ctx.beginPath();let previous=null;
 for(const p of g.points){const x=X(p.t),y=Y(p.p);if(previous===null||p.t-previous>HOUR)ctx.moveTo(x,y);else ctx.lineTo(x,y);previous=p.t}
 ctx.stroke();
 if(positive(g.last)){ctx.fillStyle=COLORS.spot;ctx.beginPath();ctx.arc(X(g.end),Y(g.last),3.5,0,2*Math.PI);ctx.fill()}
 if(positive(selected.settlement)){ctx.fillStyle=COLORS.settle;ctx.beginPath();ctx.arc(X(g.end),Y(selected.settlement),4,0,2*Math.PI);ctx.fill()}
 chartGeometry={X,Y,left,right,top,bottom,points:g.points};
}
function hover(e){
 const h=$('pastHover'),geo=chartGeometry,canvas=$('pastCanvas');if(!geo||!graphData){h.style.display='none';return}
 const r=canvas.getBoundingClientRect(),x=e.clientX-r.left;
 if(x<geo.left||x>geo.right){h.style.display='none';return}
 let chosen=geo.points[0];for(const p of geo.points)if(Math.abs(geo.X(p.t)-x)<Math.abs(geo.X(chosen.t)-x))chosen=p;
 h.textContent=fmt.format(chosen.t)+' · '+price(chosen.p,graphData.quote);h.style.display='block';h.style.left=Math.max(0,Math.min(r.width-170,x+8))+'px';h.style.top=Math.max(0,geo.Y(chosen.p)-28)+'px';
}
$('pastOpen').addEventListener('click',()=>{panel.open=true;panel.scrollIntoView({block:'start',behavior:'instant'})});
panel.addEventListener('toggle',()=>{$('pastOpen').setAttribute('aria-expanded',String(panel.open));if(panel.open){if(!historyLoaded)void loadHistory();else{renderList();if(graphData)draw()}}});
$('pastRefresh').addEventListener('click',()=>{if($('pastDate').value&&$('pastVenue').value==='binance')void moreBinance($('pastDate').value);else void loadHistory()});
$('pastOlder').addEventListener('click',()=>void moreBinance());
$('pastVenue').addEventListener('change',()=>{page=0;renderList()});
$('pastDate').addEventListener('change',()=>{page=0;renderList()});
$('pastPrev').addEventListener('click',()=>{page--;renderList()});
$('pastNext').addEventListener('click',()=>{page++;renderList()});
$('pastCloseGraph').addEventListener('click',()=>{if(graphCtl)graphCtl.abort();graphCtl=null;selected=null;graphData=null;$('pastGraph').hidden=true;renderList()});
$('pastCanvas').addEventListener('pointermove',hover);$('pastCanvas').addEventListener('pointerleave',()=>$('pastHover').style.display='none');
if(typeof ResizeObserver==='function'){const ro=new ResizeObserver(()=>{if(!$('pastGraph').hidden&&graphData)draw()});ro.observe($('pastCanvas'))}
window.addEventListener('pagehide',()=>{if(historyCtl)historyCtl.abort();if(graphCtl)graphCtl.abort();historyCtl=graphCtl=null;olderBusy=false});
window.addEventListener('pageshow',()=>{if(!historyCtl){$('pastRefresh').disabled=false;$('pastOlder').disabled=binComplete}});
renderSources();
})();
