/* v283 manual trade supervision: Binance-hosted stop/take-profit without max-hold close.
   No automatic entries. Only trades recorded by this PWA are managed. */
(()=>{
'use strict';
const $=id=>document.getElementById(id),symbol='BTCUSDT',base='https://fapi.binance.com';
const keyName='btc-manual-stage-ledger-v1';
const aiSplitKey='btc-ai-three-tp-plans-v1';
function splitPlan(side,p){
 try{
  const all=JSON.parse(localStorage.getItem(aiSplitKey)||'{}');
  const plan=all[tag()]?.[side],entry=Number(p?.entryPrice);
  // Do not let an old closed-position split plan suppress protection for a
  // new position at a different average entry price.
  if(!plan||!['PREPARING','ACTIVE','CANCELLING','ERROR'].includes(plan.state)||
     !(entry>0)||!(Number(plan.entry)>0)||
     Math.abs(entry-Number(plan.entry))>Math.max(.2,entry*.00005))return null;
  return plan;
 }catch(_){return null}
}

let busy=false,deviceId='',lastRun=0,tpBusy=false,tpReview=false,coverageWarningAccount=null;
window.btcManualProtectionRunning=()=>busy||tpBusy;
window.btcAutoProtectionNeedsReview=()=>coverageWarningAccount===tag();
function tag(){
 const api=getApiCredentials()?.apiKey||'';let h=2166136261;
 for(let i=0;i<api.length;i++)h=Math.imul(h^api.charCodeAt(i),16777619);
 return String(h>>>0);
}
function records(){
 try{const raw=JSON.parse(localStorage.getItem(keyName)||'{}');return raw[tag()]||{LONG:[],SHORT:[]};}
 catch(_){return {LONG:[],SHORT:[]};}
}
function persist(x){
 try{const all=JSON.parse(localStorage.getItem(keyName)||'{}');all[tag()]=x;localStorage.setItem(keyName,JSON.stringify(all));}
 catch(_){}
}
const note=document.createElement('div');
note.className='muted';note.style.cssText='font-size:11px;line-height:1.5;margin-top:9px;white-space:pre-line';
note.textContent='실전 손절/익절 거래소 상태 확인 중';
$('paperPositionCard')?.append(note);
const tpReviewButton=document.createElement('button');tpReviewButton.type='button';tpReviewButton.className='muted';tpReviewButton.textContent='자동 익절 확인 / 기록 해제';tpReviewButton.style.cssText='display:none;margin-top:5px;padding:5px 8px;font-size:11px';
$('paperPositionCard')?.append(tpReviewButton);
async function signed(method,path,values={},beforeSend=null){
 const c=getApiCredentials();if(!c?.apiKey||!c?.apiSecret)throw Error('API 잠금 해제 필요');
 const p=new URLSearchParams({...values,recvWindow:'5000',timestamp:String(Date.now())});
 const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(c.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(p.toString()));
 p.set('signature',Array.from(new Uint8Array(sig),x=>x.toString(16).padStart(2,'0')).join(''));
 const body=method==='POST'||method==='PUT';
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
 try{
  if(beforeSend)beforeSend(c);
  const r=await fetch(base+path+(body?'':'?'+p.toString()),{method,headers:{
   'X-MBX-APIKEY':c.apiKey,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},
   ...(body?{body:p.toString()}:{}),signal:controller.signal,cache:'no-store',credentials:'omit'});
  const data=await r.json().catch(()=>null);
  if(!r.ok)throw Error('Binance '+(data?.code||r.status)+' '+(data?.msg||r.statusText));
  return data;
 }finally{clearTimeout(timeout)}
}
async function positions(){
 const data=await signed('GET','/fapi/v3/positionRisk',{symbol});
 return (Array.isArray(data)?data:[data]).filter(x=>x.symbol===symbol&&Math.abs(Number(x.positionAmt))>0);
}
function tick(n,size,roundUp=false){
 const step=Number(size),digits=String(size).split('.')[1]?.length||0;
 return ((roundUp?Math.ceil((n-1e-10)/step):Math.floor((n+1e-10)/step))*step).toFixed(Math.min(digits,8));
}
function algoList(x){return Array.isArray(x)?x:Array.isArray(x?.orders)?x.orders:null;}
async function algos(){
 const x=algoList(await signed('GET','/fapi/v1/openAlgoOrders',{symbol}));
 if(!x)throw Error('조건부 주문 응답 확인 실패');return x;
}
function isProtection(o,side,positionSide){
 return o.symbol===symbol&&o.positionSide===positionSide&&o.side===(side==='LONG'?'SELL':'BUY')&&
 ['STOP','TAKE_PROFIT','STOP_MARKET','TAKE_PROFIT_MARKET'].includes(o.orderType||o.type)&&
 (o.closePosition===true||o.closePosition==='true'||Number(o.quantity)>0);
}
// Only new Windows automatic-entry protection orders opt in. The exchange
// keeps the original trigger; only its confirmed LIMIT child may be amended.
const autoTpKey='hanine.pc.auto.tp.reprice.v1';
const tpTerminal=new Set(['FILLED','CANCELED','EXPIRED','EXPIRED_IN_MATCH','REJECTED']);
const tpAlgoTerminal=new Set(['CANCELED','EXPIRED','REJECTED','FINISHED']);
function autoTpRecords(){
 const data=JSON.parse(localStorage.getItem(autoTpKey)||'{}');
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('자동 익절 기록 확인 필요');
 const rows=data[tag()]||{};if(!rows||typeof rows!=='object'||Array.isArray(rows))throw Error('자동 익절 계좌 기록 확인 필요');return rows;
}
function saveAutoTp(side,record){
 const data=JSON.parse(localStorage.getItem(autoTpKey)||'{}'),account=tag(),rows=data[account]||{};
 if(record)rows[side]=record;else delete rows[side];
 data[account]=rows;localStorage.setItem(autoTpKey,JSON.stringify(data));
}
function autoTpPolicy(info){
 const p=info?.autoPolicy;
 return info?.autoStage&&p&&['GTC','GTX'].includes(p.tpOrderType)&&Number.isFinite(p.postOffset)&&p.postOffset>=0&&p.postOffset<=1000?
  {kind:p.tpOrderType,offset:p.postOffset}:null;
}
function autoTpPrice(book,side,tickSize,kind,offset,target){
 const bid=Number(book?.bidPrice),ask=Number(book?.askPrice),step=Number(tickSize);
 if(book?.symbol!==symbol||!(bid>0&&ask>=bid&&step>0&&target>0)||!['LONG','SHORT'].includes(side)||
    !['GTC','GTX'].includes(kind)||!Number.isFinite(offset)||offset<0||offset>1000)throw Error('자동 익절 호가 확인 실패');
 const maker=kind==='GTX';
 // Preserve the user's original profit target as the worst allowed price.
 const raw=side==='LONG'?Math.max(target,maker?ask+offset:bid):Math.min(target,maker?bid-offset:ask);
 const price=tick(raw,tickSize,side==='LONG');
 if(!(Number(price)>0)||maker&&(side==='LONG'?Number(price)<=bid:Number(price)>=ask))throw Error('자동 익절 포스트온리 호가 확인 실패');
 return price;
}
function validateTpChild(order,record,orderId){
 const state=String(order?.status||''),qty=Number(order?.origQty),filled=Number(order?.executedQty);
 if(order?.symbol!==symbol||String(order.orderId)!==String(orderId)||order.side!==(record.side==='LONG'?'SELL':'BUY')||
    order.positionSide!==record.positionSide||order.type!=='LIMIT'||order.timeInForce!==record.kind||
    (record.positionSide==='BOTH'&&order.reduceOnly!==true&&order.reduceOnly!=='true')||
    !['NEW','PARTIALLY_FILLED',...tpTerminal].includes(state)||order.origQty==null||order.executedQty==null||!Number.isFinite(qty)||Math.abs(qty-record.quantity)>1e-8||
    !Number.isFinite(filled)||filled<0||filled>qty+1e-8||
    state==='FILLED'&&Math.abs(qty-filled)>1e-8||state==='NEW'&&filled!==0||
    state==='PARTIALLY_FILLED'&&!(filled>0&&filled<qty))throw Error('자동 익절 자식 주문 ID/방향/수량 불일치');
 return {state,qty,filled,remaining:Math.max(0,qty-filled),terminal:tpTerminal.has(state)};
}
function validateTpAlgo(algo,record){
 if(algo?.symbol!==symbol||algo.clientAlgoId!==record.algoId||algo.orderType!=='TAKE_PROFIT'||
    algo.positionSide!==record.positionSide||algo.side!==(record.side==='LONG'?'SELL':'BUY')||
    algo.timeInForce!==record.kind||!Number.isFinite(Number(algo.quantity))||Math.abs(Number(algo.quantity)-record.quantity)>1e-8||
    !Number.isFinite(Number(algo.triggerPrice))||Math.abs(Number(algo.triggerPrice)-record.target)>1e-8)
  throw Error('자동 익절 거래소 조건부 주문 확인 실패');
 return algo;
}
function tpPosition(rows,r){
 return rows.find(p=>p.symbol===symbol&&p.positionSide===r.positionSide&&
  (r.side==='LONG'?Number(p.positionAmt)>0:Number(p.positionAmt)<0));
}
function tpPositionMatches(p,r,remaining){
 return !!p&&Math.abs(Math.abs(Number(p.positionAmt))-remaining)<1e-8&&
  Math.abs(Number(p.entryPrice)-r.entry)<1e-5;
}
function autoTpAccountMatches(a,b=getApiCredentials()){return !!a?.apiKey&&a.apiKey===b?.apiKey&&a.apiSecret===b?.apiSecret;}
window.btcAutoTpExitPending=()=>{
 try{return Object.values(autoTpRecords()).some(r=>r?.phase==='triggered');}
 catch{return true;}
};
window.btcAutoTpNeedsReview=()=>{
 try{return Object.values(autoTpRecords()).some(r=>r?.phase==='review'||r?.phase==='creating');}
 catch{return true;}
};
function autoTpNote(msg,ok=false){
 note.textContent=msg;tpReviewButton.style.display=tpReview?'inline-block':'none';
 document.dispatchEvent(new CustomEvent('btc:manual-protection-status',{detail:{ok,message:msg}}));
}
// Amend the SAME known LIMIT order ID. Its already-executed quantity is
// immutable; Binance accepts total original quantity on amendment, leaving
// only outstanding quantity in the book. No new order on timeout/cancel.
async function autoTpStep(io,record){
 const a=validateTpAlgo(await io.algo(record.algoId),record);
 const actual=String(a.actualOrderId||'');
 if(!/^\d+$/.test(actual)||actual==='0'){
  if(tpAlgoTerminal.has(a.algoStatus)){
   const rows=await io.positions();
   if(!tpPosition(rows,record))return {done:true,message:'자동 익절 조건부 주문 종료 · 보유 없음'};
   throw Error('자동 익절 조건부 주문 종료/거절 · 바이낸스 확인 필요');
  }
  if(!['NEW','TRIGGERING','TRIGGERED'].includes(a.algoStatus))throw Error('자동 익절 조건부 상태 확인 필요');
  if(a.algoStatus==='NEW'&&record.phase==='creating')io.save({...record,phase:'waiting'});
  if(['TRIGGERING','TRIGGERED'].includes(a.algoStatus))io.save({...record,phase:'triggered'});
  return {waiting:true};
 }
 if(record.childId&&record.childId!==actual)throw Error('자동 익절 자식 주문 ID 변경');
 record={...record,childId:actual,phase:'triggered'};
 io.save(record);
 const order=await io.lookup(actual),state=validateTpChild(order,record,actual);
 if(state.terminal){
  const rows=await io.positions(),p=tpPosition(rows,record);
  if(state.state==='FILLED'&&!p)return {done:true,message:'자동 익절 전량 체결 및 포지션 종료 확인'};
  if(!p)return {done:true,message:'자동 익절 주문 종료 · 포지션 없음'};
  throw Error('자동 익절 주문 '+state.state+' · 잔여 포지션 확인 필요 · 자동 신규 주문 없음');
 }
 const now=io.now();
 if(io.canAmend?.()===false)return {record};
 if(now-Math.max(Number(order.updateTime)||0,record.lastAmend||0)<5000)return {record};
 const rows=await io.positions(),p=tpPosition(rows,record);
 if(!tpPositionMatches(p,record,state.remaining))throw Error('자동 익절 도중 보유 수량/평단 변경 · 새 주문 미전송');
 const [book,rules,open]=await Promise.all([io.book(),io.rules(),io.open()]);
 if(!Array.isArray(open)||open.some(o=>String(o.orderId)!==actual&&(o.positionSide===record.positionSide||record.positionSide==='BOTH')))
  throw Error('다른 미체결 주문이 있어 자동 익절 가격 변경 중지');
 const price=autoTpPrice(book,record.side,rules.tickSize,record.kind,record.offset,record.target);
 if((Number(rules.minPrice)>0&&Number(price)<Number(rules.minPrice))||
    (Number(rules.maxPrice)>0&&Number(price)>Number(rules.maxPrice)))throw Error('자동 익절 가격 필터 범위 오류');
 if(Number(price)===Number(order.price))return {record};
 // Re-read exact order and position before amendment. A concurrent fill or
 // user edit means no write this tick; retry the read on a later tick.
 const fresh=await io.lookup(actual),latest=validateTpChild(fresh,record,actual);
 if(latest.terminal||latest.filled!==state.filled||Number(fresh.price)!==Number(order.price))return {record};
 if(!tpPositionMatches(tpPosition(await io.positions(),record),record,latest.remaining))throw Error('자동 익절 주문 직전 포지션 변경');
 if(io.canAmend?.()===false)return {record};
 record={...record,lastAmend:now,phase:'triggered'};io.save(record);
 const fields={symbol,orderId:actual,side:order.side,quantity:String(order.origQty),price,
  ...(record.positionSide==='BOTH'?{reduceOnly:'true'}:{})};
 // Reconcile ambiguous responses by order ID only; never place another.
 let changed;try{changed=await io.amend(fields);}catch(e){if(e?.tpStopped===true)return {record};changed=await io.lookup(actual);if(Number(changed?.price)!==Number(price))throw Error('자동 익절 가격 변경 결과 미확인 · 바이낸스 확인 필요');}
 const checked=validateTpChild(changed,record,actual);
 if(checked.terminal&&checked.state!=='FILLED')throw Error('자동 익절 재호가 중 거래소 주문 종료 · 수동 확인 필요');
 if(!checked.terminal&&Number(changed.price)!==Number(price))throw Error('자동 익절 변경 가격 미확인');
 return {record,message:record.side+' 자동 익절 · 잔량 '+checked.remaining+' BTC · '+price+' USDT'+(record.kind==='GTX'?' · 포스트온리':' · 지정가')};
}
async function monitorAutoTp(){
 if(tpBusy||busy||document.hidden||window.btcProtectionEditBusy||window.btcProtectionReadBackoff?.active()||!navigator.locks||!getApiCredentials()?.apiKey)return;
 let rows;
 try{rows=autoTpRecords();}catch(e){tpReview=true;autoTpNote('⚠ 자동 익절 기록 오류: '+e.message);return;}
 if(!Object.keys(rows).length){tpReview=false;return;}
 if(Object.values(rows).some(r=>r?.phase==='review')){tpReview=true;tpReviewButton.style.display='inline-block';}
 const api=getApiCredentials(),key='hanine.pc.auto.signal.'+tag();
 tpBusy=true;
 try{await navigator.locks.request(key,{ifAvailable:true},async lock=>{
  if(!lock||!autoTpAccountMatches(api))return;
  const guard=()=>{if(!autoTpAccountMatches(api)||document.hidden||window.btcProtectionEditBusy)throw Error('자동 익절 계좌/창 상태 변경');};
  for(const side of ['LONG','SHORT']){
   let r=autoTpRecords()[side];
   if(!r||r.phase==='review')continue;
   try{
    guard();
    const io={now:()=>Date.now(),canAmend:()=>window.btcPcSignalRepriceAllowed?.()===true,algo:clientAlgoId=>signed('GET','/fapi/v1/algoOrder',{clientAlgoId},guard),
     lookup:orderId=>signed('GET','/fapi/v1/order',{symbol,orderId},guard),
     positions,open:()=>signed('GET','/fapi/v1/openOrders',{symbol},guard),
     book:()=>fetch(base+'/fapi/v1/ticker/bookTicker?symbol='+symbol,{cache:'no-store'}).then(x=>{if(!x.ok)throw Error('호가 조회 실패');return x.json();}),
     rules:async()=>{const x=await fetch(base+'/fapi/v1/exchangeInfo?symbol='+symbol,{cache:'no-store'}).then(r=>r.json());return x.symbols?.find(q=>q.symbol===symbol)?.filters?.find(q=>q.filterType==='PRICE_FILTER')||{};},
     amend:fields=>signed('PUT','/fapi/v1/order',fields,()=>{guard();if(window.btcPcSignalRepriceAllowed?.()!==true)throw Object.assign(Error('실전 자동매매 중지'),{tpStopped:true});}),
     save:record=>{guard();saveAutoTp(side,record);}};
    const result=await autoTpStep(io,r);guard();
    if(result.done){saveAutoTp(side,null);autoTpNote(result.message,true);}
    else if(result.message)autoTpNote(result.message,true);
   }catch(e){
    if(autoTpAccountMatches(api)){
     const latest=autoTpRecords()[side];
     if(latest){saveAutoTp(side,{...latest,phase:'review',reason:String(e.message||e)});tpReview=true;}
     autoTpNote('⚠ '+side+' 자동 익절 관리 중지 · '+String(e.message||e)+' · 거래소 주문 확인 필요');
    }
   }
  }
 });}catch(e){if(autoTpAccountMatches(api))autoTpNote('⚠ 자동 익절 확인 실패 · '+String(e.message||e));}
 finally{tpBusy=false;}
}
tpReviewButton.onclick=async()=>{
 if(tpBusy||busy||!getApiCredentials()?.apiKey)return;
 const api=getApiCredentials();
 try{
  const [pos,open,algo]=await Promise.all([positions(),signed('GET','/fapi/v1/openOrders',{symbol}),algos()]);
  if(!autoTpAccountMatches(api)||pos.length||!Array.isArray(open)||open.length||algo.length)throw Error('BTCUSDT 보유 포지션/미체결/조건부 주문이 없어야 기록 해제 가능');
  if(!confirm('바이낸스에서 BTCUSDT 포지션과 주문 내역을 직접 확인했나요? 자동 익절 기록만 해제합니다. 실제 주문은 전송하지 않습니다.'))return;
  if(!autoTpAccountMatches(api))throw Error('계좌 변경');
  const [pos2,open2,algo2]=await Promise.all([positions(),signed('GET','/fapi/v1/openOrders',{symbol}),algos()]);
  if(!autoTpAccountMatches(api)||pos2.length||!Array.isArray(open2)||open2.length||algo2.length)throw Error('계좌 주문 상태 변경');
  for(const side of ['LONG','SHORT'])if(autoTpRecords()[side]?.phase==='review')saveAutoTp(side,null);
  tpReview=false;autoTpNote('자동 익절 확인 기록 해제 · 주문 미전송',true);
 }catch(e){autoTpNote('⚠ '+e.message);}
};
function protectionCovers(order,p){
 if(order.closePosition===true||order.closePosition==='true')return true;
 const q=Number(order.quantity),held=Math.abs(Number(p.positionAmt));
 return Number.isFinite(q)&&q+1e-8>=held;
}
async function protect(side,p,info){
 const protectionApi=getApiCredentials(),protectionGuard=()=>{if(!autoTpAccountMatches(protectionApi)||document.hidden||window.btcProtectionEditBusy)throw Error('보호 주문 계좌/창 상태 변경 · 주문 미전송');};
 // Trust signed Binance active protection first. Historical local stop/rr
 // must not generate a false error when both exchange orders already exist.
 const ps=p.positionSide||'BOTH';
 const existingProtection=(await algos()).filter(x=>isProtection(x,side,ps));
 const stopOrder=existingProtection.find(x=>['STOP','STOP_MARKET'].includes(x.orderType||x.type)&&Number(x.triggerPrice)>0);
 const takeOrder=existingProtection.find(x=>['TAKE_PROFIT','TAKE_PROFIT_MARKET'].includes(x.orderType||x.type)&&Number(x.triggerPrice)>0);
 const trackedTp=autoTpRecords()[side];
 if(stopOrder&&!protectionCovers(stopOrder,p)||takeOrder&&!protectionCovers(takeOrder,p)){
  coverageWarningAccount=tag();throw Error('실제 포지션보다 익절/손절 보호 수량 부족 · 추가 진입 후 거래소 주문 수량 확인 필요');
 }
 if(trackedTp&&trackedTp.phase==='review')throw Error('자동 익절 확인 중지 · '+(trackedTp.reason||'이전 주문 확인 필요'));
 if(stopOrder&&takeOrder){
  note.textContent=side+' 바이낸스 익절·손절 등록 확인 · SL '+stopOrder.triggerPrice+
   ' / TP '+(takeOrder?.triggerPrice??trackedTp.target)+' USDT · '+(trackedTp?.phase==='triggered'?'익절 잔량 관리 중':'기존 주문 유지');
  document.dispatchEvent(new CustomEvent('btc:manual-protection-status',{detail:{side,ok:true,message:note.textContent}}));
  return;
 }
 const entry=Number(p.entryPrice),mark=Number(p.markPrice),stop=Number(info.stop),rr=Number(info.rr);
 const roiMode=info.roiMode===true,lev=Number(info.leverage);
 const custom=Number(info.tpPrice)>0&&Number(info.slPrice)>0;
 if(!(entry>0&&mark>0&&
    (custom?stop>0&&rr>0:roiMode?lev>=1&&lev<=100&&stop>=.1&&stop<=100&&rr>=.1&&rr<=100:
     stop>=.05&&stop<=10&&rr>=1)))
  throw Error('익절·손절 설정 또는 진입 레버리지 확인 필요');
 const ex=await fetch(base+'/fapi/v1/exchangeInfo?symbol='+symbol,{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('거래소 필터 조회 실패');return r.json()});
 const priceFilter=ex.symbols?.[0]?.filters?.find(f=>f.filterType==='PRICE_FILTER');
 if(!priceFilter?.tickSize)throw Error('호가 단위 확인 실패');
 const d=(roiMode?stop/lev:stop)/100;
 // A user-chosen reservation price is an absolute exchange target after fill.
 // Ordinary entries retain the established stop-percent / risk-reward defaults.
 const sl=custom?Number(info.slPrice):entry*(side==='LONG'?1-d:1+d);
 const tp=custom?Number(info.tpPrice):entry*(side==='LONG'?
  1+(roiMode?rr/(100*lev):d*rr):1-(roiMode?rr/(100*lev):d*rr));
 if(custom&&!(side==='LONG'?sl<entry&&tp>entry:sl>entry&&tp<entry))
  throw Error('예약 진입 보호가가 실제 포지션 평균 진입가 기준 올바르지 않습니다. 자동 보호 등록 중단 · 바이낸스 주문 확인 필요');
 const prices={
  STOP_MARKET:tick(sl,priceFilter.tickSize,side==='SHORT'),
  TAKE_PROFIT_MARKET:tick(tp,priceFilter.tickSize,side==='LONG')
 };
 const slFinal=Number(prices.STOP_MARKET),tpFinal=Number(prices.TAKE_PROFIT_MARKET);
 const minPrice=Number(priceFilter.minPrice),maxPrice=Number(priceFilter.maxPrice);
 if(![sl,tp,slFinal,tpFinal].every(v=>Number.isFinite(v)&&v>0)||
    (minPrice>0&&(slFinal<minPrice||tpFinal<minPrice))||
    (maxPrice>0&&(slFinal>maxPrice||tpFinal>maxPrice)))
  throw Error('설정된 익절/손절 가격이 거래소 허용 가격 범위 밖입니다. 손절 거리·손익비 또는 예약 목표가를 수정하세요 (주문 미전송)');
 if(!(side==='LONG'?slFinal<entry&&tpFinal>entry:slFinal>entry&&tpFinal<entry))
  throw Error('실제 진입가 기준 익절/손절 가격 방향이 잘못됐습니다. 목표가격을 수정하세요 (보호주문 미전송)');
 if(custom&&!(side==='LONG'?
  Number(prices.STOP_MARKET)<entry&&Number(prices.TAKE_PROFIT_MARKET)>entry:
  Number(prices.STOP_MARKET)>entry&&Number(prices.TAKE_PROFIT_MARKET)<entry))
  throw Error('바이낸스 호가 단위 반영 후 예약 TP/SL이 진입가를 넘어섰습니다. 보호 주문 미등록');
 if((side==='LONG'&&!(Number(prices.STOP_MARKET)<mark&&Number(prices.TAKE_PROFIT_MARKET)>mark))||
    (side==='SHORT'&&!(Number(prices.STOP_MARKET)>mark&&Number(prices.TAKE_PROFIT_MARKET)<mark)))
  throw Error('현재 마크가가 손절/익절 가격을 통과했습니다. 바이낸스에서 포지션 확인 필요');
 const split=splitPlan(side,p);
 let active=existingProtection;
 const category=t=>t==='STOP_MARKET'||t==='STOP'?'STOP':'TAKE_PROFIT';
 const safeQty=Math.abs(Number(p.positionAmt));
 if(!(Number.isFinite(safeQty)&&safeQty>0))
  throw Error('보호 지정가 청산 수량 확인 실패');
 const symbolRules=ex.symbols?.find(x=>x.symbol===symbol);
 const lot=symbolRules?.filters?.find(f=>f.filterType==='LOT_SIZE');
 const step=Number(lot?.stepSize),minQty=Number(lot?.minQty);
 if(!(step>0&&safeQty>=minQty&&Math.abs(safeQty/step-Math.round(safeQty/step))<1e-6))
  throw Error('현재 포지션 수량이 바이낸스 지정가 청산 단위와 맞지 않습니다. 수동 보호 필요');
 if(custom){
  // Respect existing exchange protective orders. Do not silently override
  // an existing stop or TP when pyramid entries have conflicting targets.
  for(const [kind,wanted] of [['STOP',prices.STOP_MARKET],
   ['TAKE_PROFIT',prices.TAKE_PROFIT_MARKET]]){
   if(split&&kind==='TAKE_PROFIT')continue;
   const existing=active.find(o=>category(o.orderType||o.type)===kind);
   const actual=Number(existing?.triggerPrice);
   if(existing&&Number.isFinite(actual)&&Math.abs(actual-Number(wanted))>
      Math.max(Number(priceFilter.tickSize)*.5,1e-6))
    throw Error('기존 바이낸스 '+kind+' 주문 '+actual+' USDT가 이미 활성화되어 있습니다. 새로운 예약 목표 '+wanted+'로 자동 교체하지 않았습니다. 계좌에서 직접 확인해 주세요.');
  }
 }
 // The user's explicitly approved three-limit TP plan replaces only the
 // original full-size TP. Keep/recreate STOP_MARKET throughout the plan.
 // Never create a competing full-size TP while split order state exists.
 for(const type of (split?['STOP']:['STOP','TAKE_PROFIT'])){
  if(type==='TAKE_PROFIT'&&(window.btcSwitchReplacesTp?.(side)||trackedTp))continue;
  if(active.some(o=>category(o.orderType||o.type)===type))continue;
  const clientAlgoId='btcp'+(type==='STOP'?'s':'t')+side[0]+Date.now().toString(36);
  const trigger=prices[type==='STOP'?'STOP_MARKET':'TAKE_PROFIT_MARKET'];
  // GTC conditional limit: the stop/TP trigger and limit price are user-set.
  // The order may remain unfilled after trigger; never claim guaranteed close.
  const policy=type==='TAKE_PROFIT'?autoTpPolicy(info):null;
  const limitPrice=policy?.kind==='GTX'?tick(Number(trigger)+(side==='LONG'?policy.offset:-policy.offset),priceFilter.tickSize,side==='LONG'):trigger;
  if(!(Number(limitPrice)>0)||(minPrice>0&&Number(limitPrice)<minPrice)||(maxPrice>0&&Number(limitPrice)>maxPrice))throw Error('자동 익절 지정가 범위 오류');
  const payload={algoType:'CONDITIONAL',symbol,side:side==='LONG'?'SELL':'BUY',
   positionSide:ps,type,quantity:String(safeQty),price:limitPrice,
   timeInForce:policy?.kind||'GTC',triggerPrice:trigger,workingType:'MARK_PRICE',clientAlgoId};
  protectionGuard();
  if(policy){
   // Record intent before creating the one exchange-hosted conditional TP.
   // A lost reply never permits creating a second TP automatically.
   saveAutoTp(side,{algoId:clientAlgoId,side,positionSide:ps,kind:policy.kind,offset:policy.offset,
    quantity:safeQty,entry,target:Number(trigger),phase:'creating',createdAt:Date.now(),lastAmend:0});
  }
  if(ps==='BOTH')payload.reduceOnly='true';
  try{await signed('POST','/fapi/v1/algoOrder',payload,protectionGuard);}
  catch(e){
   active=(await algos()).filter(o=>isProtection(o,side,ps));
   if(!active.some(o=>(o.orderType||o.type)===type&&
       Number(o.triggerPrice)===Number(trigger)))throw Error(type+' 지정가 등록 불확실: '+e.message);
  }
  active=(await algos()).filter(o=>isProtection(o,side,ps));
  const confirmed=active.find(o=>(o.orderType||o.type)===type&&
   ['NEW','ACTIVE','PENDING_NEW'].includes(String(o.algoStatus||o.status||'NEW')));
  if(!confirmed||!(Number(confirmed.triggerPrice)>0))
   throw Error(type+' 거래소 활성/가격 확인 실패 · 보호 주문 상태 재확인 필요');
  if(Math.abs(Number(confirmed.triggerPrice)-Number(trigger))>
      Math.max(Number(priceFilter.tickSize)*.5,1e-6)||
     Math.abs(Number(confirmed.price)-Number(limitPrice))>
      Math.max(Number(priceFilter.tickSize)*.5,1e-6))
   throw Error(type+' 거래소 지정가/조건가 불일치 · 직접 확인 필요');
  if(policy){
   const record=autoTpRecords()[side];
   if(!record||record.algoId!==clientAlgoId||confirmed.clientAlgoId!==clientAlgoId||confirmed.timeInForce!==policy.kind)
    throw Error('자동 익절 조건부 주문 ID/방식 확인 실패');
   protectionGuard();saveAutoTp(side,{...record,phase:'waiting'});
  }
 }

 if(!active.some(o=>category(o.orderType||o.type)==='STOP')||
    (!split&&!trackedTp&&!window.btcSwitchReplacesTp?.(side)&&!active.some(o=>category(o.orderType||o.type)==='TAKE_PROFIT')))
  throw Error('손절·익절 활성 상태 확인 실패');
 const hasLegacy=active.some(o=>['STOP_MARKET','TAKE_PROFIT_MARKET'].includes(o.orderType||o.type));
 note.textContent=split?
  side+' 3분할 익절 관리 중 ('+split.state+') · 기존 손절 유지 · SL '+prices.STOP_MARKET+
  '\n분할 익절 계획 중 기존 TP 주문 자동 교체 안 함':
  side+' 거래소 보호 주문 조회 · SL '+prices.STOP_MARKET+' / TP '+(trackedTp?trackedTp.target+' (기존 자동 익절 추적 중)':prices.TAKE_PROFIT_MARKET)+
  (hasLegacy?'\n기존 시장가 보호주문은 임의 변경하지 않았습니다.':
   '\n조건부 지정가 보호주문 · 발동해도 미체결 가능 · 청산 수량 변화 시 재확인 필수');
 document.dispatchEvent(new CustomEvent('btc:manual-protection-status',{detail:{
  side,ok:true,message:note.textContent
 }}));
}
async function run(){
 if(busy||tpBusy||window.btcProtectionEditBusy===true||document.hidden||window.btcProtectionReadBackoff?.active()||!getApiCredentials()?.apiKey)return;
 busy=true;lastRun=Date.now();
 try{
  const data=records();
  if(![...data.LONG||[],...data.SHORT||[]].length){coverageWarningAccount=null;return;}
  const dual=Boolean((await signed('GET','/fapi/v1/positionSide/dual')).dualSidePosition);
  const pos=await positions();
  if(!pos.length)coverageWarningAccount=null;
  for(const side of ['LONG','SHORT']){
   const entries=(data[side]||[]).filter(x=>x&&x.id&&x.stop&&x.rr);
   if(!entries.length)continue;
   const p=pos.find(x=>dual?x.positionSide===side:x.positionSide==='BOTH'&&
    (side==='LONG'?Number(x.positionAmt)>0:Number(x.positionAmt)<0));
   if(!p){note.textContent=side+' 보유 포지션 없음 · 보호 주문 상태는 바이낸스에서 확인하세요.';continue;}
   const fills=[];
   for(const x of entries){
    try{
     const state=await signed('GET','/fapi/v1/order',{symbol,orderId:String(x.id)});
     if(Number(state.executedQty)>0)fills.push({...x,filledAt:Number(state.updateTime)||Number(x.time)});
    }catch(_){} 
   }
   if(!fills.length)continue;
   const first=fills.sort((a,b)=>a.filledAt-b.filledAt)[0];
   // Never change a manual/mixed position's existing protection policy.
   const selected=fills.every(x=>autoTpPolicy(x))?first:{...first,autoPolicy:null};
   await protect(side,p,selected);
  }
  coverageWarningAccount=null;
 }catch(e){
  const limited=window.btcProtectionReadBackoff?.remember(e)===true;
  note.textContent=limited?
   window.btcProtectionReadBackoff.message():
   '⚠ 실전 익절·손절 확인 실패: '+String(e?.message||e)+
   '\n바이낸스에서 손절·익절 주문 상태를 확인하세요.';
  document.dispatchEvent(new CustomEvent('btc:manual-protection-status',{
   detail:{ok:false,message:note.textContent}
  }));
 }
 finally{busy=false;}
}
setInterval(run,30000);
setInterval(monitorAutoTp,5000);
// A filled manual entry deserves prompt real Binance-hosted protection, not
// only the 10-second periodic supervisor. Limit orders are rechecked without
// assuming that NEW / PARTIALLY_FILLED is a complete fill.
document.addEventListener('btc:manual-entry-placed',()=>{
 lastRun=0;
 for(const delay of [0,1400,3700,7500])
  setTimeout(()=>{if(!document.hidden)void run();},delay);
});
document.addEventListener('btc:real-account-updated',()=>{if(Date.now()-lastRun>30000)void run();});
document.addEventListener('btc:credentials-unlocked',()=>setTimeout(run,1000));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void run()});
setTimeout(run,2500);
})();