/* v69: BTCUSDT manual USD-M orders using the existing v61 controls.
   No RMI automatic orders. Credentials stay in the existing in-memory encrypted vault.
   Browser/API connectivity and live fills must be verified by the account owner. */
(()=>{
'use strict';
const entryForm=document.getElementById('entrySheet');
const $=id=>document.getElementById(id)||(entryForm?.id===id?entryForm:entryForm?.querySelector('#'+CSS.escape(id))),symbol='BTCUSDT',base='https://fapi.binance.com';
let account=null,accountApi=null,selected=null,busy=false,lastRequest=null,lastOrderIssue=false,refreshBusy=false;
let confirmedLeverage=null,leverageBusy=false;
const cred=()=>typeof getApiCredentials==='function'?getApiCredentials():null;
const val=id=>Number($(id)?.value),fmt=n=>Number(n).toLocaleString('ko-KR',{maximumFractionDigits:8});
const status=$('realAccountUpdated'),result=document.querySelector('.real-trade-action-result');
const entryResult=document.createElement('div');
entryResult.setAttribute('role','status');entryResult.setAttribute('aria-live','polite');
entryResult.style.cssText='display:none;padding:10px;margin:8px 0;border:1px solid #456280;border-radius:8px;white-space:pre-line;font-size:12px;line-height:1.5';
entryForm.querySelector('.row').before(entryResult);
let entryTracking=null,entryPolling=false,entrySubmitting=false;
function entryFeedback(text,color='#bbd5f1'){
 entryResult.style.display='block';entryResult.style.color=color;entryResult.textContent=text;
}
function entryOrderFeedback(o){
 const status=String(o?.status||'UNKNOWN'),labels={FILLED:'체결 완료',NEW:'주문 접수 · 미체결',PARTIALLY_FILLED:'부분 체결',REJECTED:'주문 거절',CANCELED:'주문 취소',EXPIRED:'주문 만료',EXPIRED_IN_MATCH:'주문 만료'};
 entryFeedback((labels[status]||'주문 상태 확인 필요')+' · #'+o.orderId+'\n체결 '+(o.executedQty||'0')+' BTC'+(Number(o.avgPrice)>0?' · 평균 '+o.avgPrice+' USDT':''),status==='FILLED'?'#55dcac':status==='NEW'||status==='PARTIALLY_FILLED'?'#ffd780':'#ff9aaa');
}
setInterval(async()=>{
 const t=entryTracking;if(!t||entryPolling||busy||entryForm.style.display==='none'||!visible()||!credentialsSafeSilent())return;
 entryPolling=true;
 try{const o=await signed('GET','/fapi/v1/order',{symbol,orderId:t.id});if(entryTracking!==t)return;entryOrderFeedback(o);if(!['NEW','PARTIALLY_FILLED'].includes(o.status))entryTracking=null;}
 catch(e){if(entryTracking===t)entryFeedback('주문 상태 조회 지연 · #'+t.id+' · 바이낸스에서 확인 가능','#ffd780');}
 finally{entryPolling=false;}
},5000);
function message(text){
 const sheet=$('entrySheet'),help=$('orderHelp');
 if(sheet&&sheet.style.display!=='none'&&help){help.textContent=text;help.style.whiteSpace='pre-line';help.style.color=text.includes('실패')||text.includes('오류')||text.includes('필요')?'#ff9aaa':'#bbd5f1';}
 if(entrySubmitting)entryFeedback(text,/거절|실패|오류|미전송|불확실/.test(text)?'#ff9aaa':'#bbd5f1');
 if(result)result.textContent=text;else if(status)status.textContent=text;
}
function credentials(){const a=cred();if(!a?.apiKey||!a?.apiSecret)throw Error('API 키를 먼저 잠금 해제하세요.');return a;}
function visible(){return document.visibilityState==='visible'||quadDialogVisible();}
function sameApi(a,b){return !!(a?.apiKey&&a?.apiSecret&&a.apiKey===b?.apiKey&&a.apiSecret===b?.apiSecret);}
function quadDialogVisible(){return typeof quadHost!=='undefined'&&!!(quadHost&&!quadHost.closed&&quadHost.document.visibilityState==='visible');}
async function signed(method,path,fields={},beforeSend=null){
 const a=credentials(),p=new URLSearchParams({...fields,recvWindow:'5000',timestamp:String(Date.now())});
 const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(a.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(p.toString()));
 p.set('signature',Array.from(new Uint8Array(sig),b=>b.toString(16).padStart(2,'0')).join(''));
 const c=new AbortController(),timeout=setTimeout(()=>c.abort(),12000);
 try{
  const hasBody=method==='POST'||method==='PUT';
  if(beforeSend){try{beforeSend();}catch(e){e.notSent=true;throw e;}}
  const response=await fetch(base+path+(hasBody?'':'?'+p),{
   method,mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',
   headers:{'X-MBX-APIKEY':a.apiKey,...(hasBody?{'Content-Type':'application/x-www-form-urlencoded'}:{})},
   ...(hasBody?{body:p.toString()}:{}),signal:c.signal
  });
  const data=await response.json().catch(()=>null);
  if(!response.ok)throw Error('Binance '+(data?.code??response.status)+' · '+String(data?.msg||response.statusText));
  return data;
 }finally{clearTimeout(timeout);}
}
async function publicJson(path){
 const r=await fetch(base+path,{cache:'no-store'});if(!r.ok)throw Error('시세/필터 HTTP '+r.status);return r.json();
}
async function mode(){const d=await signed('GET','/fapi/v1/positionSide/dual');if(typeof d?.dualSidePosition!=='boolean')throw Error('실제 포지션 모드 확인 실패');return d.dualSidePosition;}
async function filters(){
 const d=await publicJson('/fapi/v1/exchangeInfo?symbol='+symbol);
 const x=d.symbols?.find(s=>s.symbol===symbol),lot=x?.filters?.find(f=>f.filterType==='LOT_SIZE'),market=x?.filters?.find(f=>f.filterType==='MARKET_LOT_SIZE'),price=x?.filters?.find(f=>f.filterType==='PRICE_FILTER'),notional=x?.filters?.find(f=>f.filterType==='MIN_NOTIONAL');
 if(!lot||!price)throw Error('거래소 수량/가격 필터 조회 실패');
 return {lot,market:market&&Number(market.stepSize)>0?market:lot,price,minNotional:Number(notional?.notional||notional?.minNotional||100)};
}
function pcAutoQuotePrice(book,side,step,maker,offset=0){
 const bid=Number(book?.bidPrice),ask=Number(book?.askPrice),tick=Number(step);
 if(book?.symbol!==symbol||!['LONG','SHORT'].includes(side)||!(bid>0&&ask>=bid&&tick>0)||
    !Number.isFinite(offset)||offset<0||offset>1000)throw Error('실시간 바이낸스 호가/간격 확인 실패 · 주문 미전송');
 const raw=maker?(side==='LONG'?bid-offset:ask+offset):(side==='LONG'?ask:bid);
 const units=side==='LONG'?(maker?Math.floor((raw+tick*1e-7)/tick):Math.ceil((raw-tick*1e-7)/tick)):
  (maker?Math.ceil((raw-tick*1e-7)/tick):Math.floor((raw+tick*1e-7)/tick));
 const digits=Math.min(8,(String(step).split('.')[1]||'').length),price=Number((units*tick).toFixed(digits));
 if(!(price>0)||maker&&(side==='LONG'?price>=ask:price<=bid))throw Error('포스트온리 안전 호가 확인 실패 · 주문 미전송');
 return price.toFixed(digits);
}
function roundDown(n,step){const s=String(step),digits=s.includes('.')?s.split('.')[1].length:0;return (Math.floor((n+1e-12)/Number(step))*Number(step)).toFixed(Math.min(digits,8));}
// In margin mode, reconstruct the ORIGINAL side budget from the live available
// balance plus the margin already committed to this side, instead of shrinking
// the budget again at each pyramid step. No orders or permissions are changed.
function marginPyramidAllocation({available,pct,side,dual,live,open,lev,price,lot,minNotional,count,used,direct=null}){
 const step=Number(lot.stepSize),min=Number(lot.minQty),max=Number(lot.maxQty);
 if(!(available>0&&lev>0&&price>0&&step>0&&min>0&&max>=min&&(direct!==null||(pct>0&&pct<=100&&count>0&&used<count))))
  throw Error('증거금 분할 주문 조건 확인 실패');
 const direction=side==='LONG'?'BUY':'SELL',sign=side==='LONG'?1:-1;
 if(!dual&&live.some(p=>Number(p.positionAmt)*sign<0))
  throw Error('반대 방향 실계좌 포지션 존재 · 기존 포지션 확인 전 신규 진입 중단');
 const relevant=live.filter(p=>dual?p.positionSide===side:Number(p.positionAmt)*sign>0);
 let committed=0;
 for(const p of relevant){
  // Binance /fapi/v3/positionRisk intentionally omits 'leverage'.
  // Use its authoritative positionInitialMargin (mark-price based)
  // rather than requiring a field that does not exist in V3.
  const qty=Math.abs(Number(p.positionAmt));
  const positionMargin=Number(p.positionInitialMargin);
  if(!(qty>0&&p.positionInitialMargin!==undefined&&
    p.positionInitialMargin!==null&&p.positionInitialMargin!==''&&
    Number.isFinite(positionMargin)&&positionMargin>0))
   throw Error('바이낸스 V3 기존 포지션 positionInitialMargin 누락/비정상 · 주문 미전송');
  committed+=positionMargin;
 }
 for(const o of open.filter(o=>o.side===direction&&!o.reduceOnly&&!o.closePosition&&
   (dual?o.positionSide===side:o.positionSide==='BOTH'))){
  const remaining=Number(o.origQty)-Number(o.executedQty||0),p=Number(o.price);
  if(!(remaining>=0&&Number.isFinite(remaining)&&(!remaining||p>0)))
   throw Error('미체결 진입 주문 증거금 확인 실패 · 주문 미전송');
  committed+=remaining*p/lev;
 }
 if(direct!==null){
  if(!Number.isFinite(direct)||direct<=0)throw Error('이번 증거금을 입력하세요 · 주문 미전송');
  if(!Number.isFinite(available)||direct>available)throw Error('사용 가능 증거금 '+fmt(available)+' USDT 초과 · 주문 미전송');
  const quantity=roundDown(direct*lev/price,lot.stepSize);
  const notional=Number(quantity)*price,margin=notional/lev;
  if(!(Number(quantity)>=min&&Number(quantity)<=max&&notional>=Number(minNotional)&&margin<=direct+1e-9))
   throw Error('입력 증거금으로 거래소 최소 금액 또는 수량 조건을 충족할 수 없습니다 · 주문 미전송');
  return {quantity,margin};
 }
 const basis=available+committed;
 // Only an explicit 100% setting removes the app-imposed 5% reserve.
 const availableFactor=pct===100?1:.95;
 const target=Math.min(basis*pct/100,basis*availableFactor);
 const remaining=target-committed;
 const minSteps=Math.ceil(Math.max(min,Number(minNotional)*1.005/price)/step-1e-9);
 const minQty=Number((minSteps*step).toFixed(Math.min(8,(String(lot.stepSize).split('.')[1]||'').length)));
 const minMargin=minQty*price/lev;
 const remainingStages=count-used;
 const reservedFuture=(remainingStages-1)*minMargin;
 if(!(remaining>0&&minQty<=max&&remaining+1e-9>=remainingStages*minMargin))
  throw Error('증거금 기준 '+pct+'%의 남은 예산 '+fmt(Math.max(0,remaining))+
   ' USDT로 남은 '+remainingStages+'단계를 각각 최소 '+minQty+' BTC로 나눌 수 없어요. 주문 미전송');
 const weights=Array.from({length:count},(_,i)=>1+i*.2);
 const proposed=remaining*weights[used]/weights.slice(used).reduce((a,b)=>a+b,0);
 const limit=Math.min(remaining-reservedFuture,available*availableFactor);
 if(limit+1e-9<minMargin)throw Error('현재 사용 가능 증거금으로 최소 주문 수량을 충족하지 못해 주문 미전송');
 const margin=Math.min(Math.max(proposed,minMargin),limit);
 let quantity=roundDown(margin*lev/price,lot.stepSize);
 if(Number(quantity)<minQty)quantity=roundDown(minQty,lot.stepSize);
 if(!(Number(quantity)>=minQty&&Number(quantity)<=max&&
  Number(quantity)*price>=Number(minNotional)&&Number(quantity)*price/lev<=limit+1e-8))
  throw Error('증거금 분할 주문 수량 검증 실패 · 주문 미전송');
 return {quantity,margin:Number(quantity)*price/lev,target,committed,remaining,minQty,used,count,basis};
}
async function run(fn){
 if(busy)return;
 busy=true;
 if($('entrySheet')?.style.display!=='none')message('실제 계좌 및 주문 조건 확인 중…');
 for(const id of ['sheetLong','sheetShort','close','cancel'])if($(id))$(id).disabled=true;
 try{await fn();}catch(e){
  const reason=String(e?.message||e);
  if(reason.includes('-5022'))message('주문 거절 · Post Only 즉시 체결 가격 (-5022)\n가격 수정 후 다시 진입하세요.');
  else if(reason.includes('주문 미전송')||reason.includes('단계 한도에 도달'))
   message('실전 주문 전 검사 중단 · 주문 미전송: '+reason);
  else message('실제 거래 요청 실패/확인 필요: '+reason+'\n주문이 불확실하면 바이낸스에서 확인하기 전 같은 주문을 반복하지 마세요.');
 }
 finally{busy=false;for(const id of ['sheetLong','sheetShort','cancel'])if($(id))$(id).disabled=false; if($('close'))$('close').disabled=!selected;}
}
function updateButtons(){for(const id of ['long','short'])if($(id))$(id).disabled=false;}
const leverageButton=$('applyRealLeverage'),leverageStatus=$('realLeverageStatus');
function showLeverageStatus(value){if(leverageStatus)leverageStatus.textContent=value;}
function invalidateLeverage(value='레버리지 적용 확인 필요'){confirmedLeverage=null;showLeverageStatus(value);}
$('lev')?.addEventListener('input',()=>invalidateLeverage('변경됨 · 바이낸스 적용 필요'));
document.addEventListener('btc:real-account-cleared',()=>invalidateLeverage('계좌 재연결 후 레버리지 확인 필요'));
async function verifyLeverage(expected){
 // Position Risk V3 omits symbols without an open position or open orders.
 // Symbol configuration reports the leverage even when BTCUSDT is flat.
 const response=await signed('GET','/fapi/v1/symbolConfig',{symbol});
 const rows=Array.isArray(response)?response:[response];
 const matching=rows.filter(x=>x?.symbol===symbol);
 if(matching.length!==1||!Number.isInteger(Number(matching[0].leverage)))
  throw Error('바이낸스 BTCUSDT 설정 조회 실패 · 레버리지 미확인');
 const actual=Number(matching[0].leverage);
 if(actual!==expected)
  throw Error('설정 '+expected+'배 / 바이낸스 '+actual+'배 · 적용 후 재확인하세요');
 return true;
}
let leverageCheckBusy=false;
async function checkExistingLeverage(){
 if(leverageCheckBusy||leverageBusy||busy)return;
 const a=cred(),expected=val('lev');
 if(!a?.apiKey||!a?.apiSecret||!Number.isInteger(expected)||expected<1||expected>100)return;
 leverageCheckBusy=true;
 try{
  await verifyLeverage(expected);
  confirmedLeverage={value:expected,apiKey:a.apiKey,at:Date.now()};
  showLeverageStatus('✓ 바이낸스 '+expected+'배 확인');
 }catch(e){
  if(confirmedLeverage?.value===expected&&confirmedLeverage.apiKey===a.apiKey){
   showLeverageStatus('이전 '+expected+'배 적용 확인 · 재조회 실패');
  }else showLeverageStatus('바이낸스 적용 확인 필요 · 적용 버튼을 누르세요');
 }finally{leverageCheckBusy=false;}
}
document.addEventListener('btc:credentials-unlocked',()=>setTimeout(checkExistingLeverage,350));
setTimeout(checkExistingLeverage,1500);
if(leverageButton)leverageButton.onclick=async()=>{
 if(leverageBusy||busy)return;
 const lev=val('lev'),saved=cred();
 if(!saved?.apiKey||!saved?.apiSecret){showLeverageStatus('API 잠금 해제 필요');return;}
 if(!Number.isInteger(lev)||lev<1||lev>100){showLeverageStatus('레버리지는 1~100배로 설정하세요');return;}
 if(!confirm('바이낸스 BTCUSDT 실제 레버리지를 '+lev+'배로 미리 적용할까요?'))return;
 leverageBusy=true;leverageButton.disabled=true;invalidateLeverage('바이낸스 레버리지 적용 중…');
 try{
  const applied=await signed('POST','/fapi/v1/leverage',{symbol,leverage:String(lev)});
  if(Number(applied?.leverage)!==lev)throw Error('바이낸스 레버리지 적용 응답 불일치');
  await verifyLeverage(lev);
  confirmedLeverage={value:lev,apiKey:saved.apiKey,at:Date.now()};
  showLeverageStatus('✓ 바이낸스 '+lev+'배 적용·재조회 확인');
 }catch(e){showLeverageStatus('적용 확인 실패: '+String(e?.message||e));}
 finally{leverageBusy=false;leverageButton.disabled=false;}
};
document.addEventListener('btc:real-account-updated',e=>{account=e.detail;accountApi=cred(); if(selected){const p=account?.positions?.find(p=>p.side===selected.positionSide&&Math.abs(Number(p.amount)-Number(selected.amount))<1e-8);if(!p)selected=null;} if($('close'))$('close').disabled=!selected;updateButtons();});
document.addEventListener('btc:real-account-cleared',()=>{account=null;accountApi=null;selected=null;});
document.addEventListener('btc:real-position-selected',e=>{selected=e.detail||null;});
// Count manual stage reservations independently of Binance's merged directional positions.
const stageLedgerKey='btc-manual-stage-ledger-v1';
function stageAccountId(){
 const key=cred()?.apiKey||'';let h=2166136261;
 for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),16777619);
 return String(h>>>0);
}
function stageRecords(){
 try{const all=JSON.parse(localStorage.getItem(stageLedgerKey)||'{}');return all[stageAccountId()]||{LONG:[],SHORT:[]};}
 catch(_){return {LONG:[],SHORT:[]};}
}
function saveStageRecord(side,order,protection=null,autoStage=null,autoPolicy=null){
 const all=stageRecords(),entries=Array.isArray(all[side])?all[side]:[];
 const roi=protection?.protectionMode==='roi';
 entries.push({id:String(order.orderId),time:Date.now(),stop:Number(roi?protection.slRoi:protection?.slPercent||$('stop').value),
  rr:Number(roi?protection.tpRoi:$('rr').value),roiMode:roi||!protection,leverage:Number(roi?protection.leverage:$('lev').value),
  ...(protection?{reservationPrice:Number(order.price),...(roi?{}:{tpPrice:Number(protection.tpPrice),slPrice:Number(protection.slPrice),tpPercent:Number(protection.tpPercent),slPercent:Number(protection.slPercent)})}:{}),...(autoStage?{autoStage}:{}),...(autoPolicy?{autoPolicy}:{})});
 // Keep actual fill IDs but count replacement orders as one logical entry stage.
 const groups=[...new Set(entries.map(x=>x.autoStage||x.id))].slice(-20);
 all[side]=entries.filter(x=>groups.includes(x.autoStage||x.id));
 try{const base=JSON.parse(localStorage.getItem(stageLedgerKey)||'{}');base[stageAccountId()]=all;localStorage.setItem(stageLedgerKey,JSON.stringify(base));}
 catch(e){if(autoStage)throw Error('실제 진입 주문 접수 후 보호 기록 저장 실패 · 바이낸스에서 주문/포지션 확인 필요');}
}
function forgetUnfilledAutoStageOrder(side,orderId,autoStage){
 const data=stageRecords(),entries=data[side]||[];
 data[side]=entries.filter(x=>!(String(x.id)===String(orderId)&&x.autoStage===autoStage));
 try{const all=JSON.parse(localStorage.getItem(stageLedgerKey)||'{}');all[stageAccountId()]=data;localStorage.setItem(stageLedgerKey,JSON.stringify(all));}catch(_){}
}
async function usedManualStages(side,dual,preview=null){
 const live=preview?preview.live:await currentManualPositions(),open=preview?preview.open:await fetchOpenOrders();
 const records=stageRecords(),entries=Array.isArray(records[side])?records[side]:[];
 const position=live.some(p=>dual?p.positionSide===side:
  p.positionSide==='BOTH'&&(side==='LONG'?Number(p.positionAmt)>0:Number(p.positionAmt)<0));
 const sideOrders=open.filter(o=>dual?o.positionSide===side:o.side===(side==='LONG'?'BUY':'SELL'));
 const activeIds=new Set(sideOrders.map(o=>String(o.orderId)));
 const retained=[];
 for(const item of entries){
  if(activeIds.has(String(item.id))){retained.push(item);continue;}
  try{
   if(preview&&!preview.valid())throw Error('계좌 또는 주문창 변경');
   const state=await signed('GET','/fapi/v1/order',{symbol,orderId:String(item.id)});
   if(Number(state.executedQty)>0&&position||['NEW','PARTIALLY_FILLED'].includes(state.status))retained.push(item);
  }catch(e){if(preview)throw e;retained.push(item);}
 }
 const counted=new Set(retained.map(x=>String(x.id)));
 const external=sideOrders.filter(o=>!counted.has(String(o.orderId))).length;
 if(!position&&!sideOrders.length)retained.length=0;
 if(!preview&&retained.length!==entries.length){
  const data=stageRecords();data[side]=retained;
  try{const all=JSON.parse(localStorage.getItem(stageLedgerKey)||'{}');all[stageAccountId()]=data;localStorage.setItem(stageLedgerKey,JSON.stringify(all));}catch(_){}
 }
 return {used:Math.max(position?1:0,new Set(retained.map(x=>x.autoStage||x.id)).size)+external,live,open};
}
async function currentManualPositions(strict=false){
 const data=await signed('GET','/fapi/v3/positionRisk',{symbol});
 const rows=Array.isArray(data)?data:[data];
 if(rows.some(p=>p?.symbol!==symbol))throw Error('포지션 응답 오류');
 if(strict&&(!Array.isArray(data)||rows.some(p=>!['LONG','SHORT','BOTH'].includes(p.positionSide)||
  typeof p.positionAmt!=='string'||!p.positionAmt.trim()||!Number.isFinite(Number(p.positionAmt))||
  (p.positionSide==='LONG'&&Number(p.positionAmt)<0)||(p.positionSide==='SHORT'&&Number(p.positionAmt)>0))))
  throw Error('실보유 포지션 수량 확인 실패');
 return rows.filter(p=>Math.abs(Number(p.positionAmt))>0);
}

// Share the chart's actual Binance futures WebSocket trade stream with this order
// sheet. The displayed live quote is separate from the order's LIMIT price.
// Editing the LIMIT price freezes only that field, not the moving live quote.
let sheetQuoteGeneration=0,sheetPriceEdited=false,sheetQuoteBusy=false,sheetQuoteLastAt=0;
let chartLimitPriceMode=false,chartCurrentLimitMode=false,entrySheetOriginalPosition=null,chartProtectionPlan=null,chartRequestedStageCount=null;
const reservationProtectionLabel=document.createElement('div');
reservationProtectionLabel.id='realReservationProtectionPreview';
reservationProtectionLabel.style.cssText='display:none;margin:7px 0 10px;padding:10px;border:1px solid #3c708b;background:#0b253a;border-radius:9px;font-size:12px;line-height:1.6;color:#b7e9d8';
$('sheetPrice')?.insertAdjacentElement('afterend',reservationProtectionLabel);
function restoreChartLimitSheet(){
 const sh=$('entrySheet');if(!sh)return;
 sh.classList.remove('chart-price-entry-sheet');
 if(entrySheetOriginalPosition){
  const {parent,next}=entrySheetOriginalPosition;
  if(parent?.isConnected)parent.insertBefore(sh,next?.parentNode===parent?next:null);
  entrySheetOriginalPosition=null;
 }
 chartLimitPriceMode=false;chartCurrentLimitMode=false;chartProtectionPlan=null;chartRequestedStageCount=null;reservationProtectionLabel.style.display='none';
 for(const radio of entryForm.querySelectorAll('input[name="orderType"]'))radio.disabled=false;
 if(typeof quoteReset!=='undefined'&&quoteReset)quoteReset.style.display='';
 if(typeof limitInput!=='undefined'&&limitInput)limitInput.readOnly=false;
}
const entryPostOnly=$('entryPostOnly');
const MANUAL_POST_ONLY_OFFSET=2;
function syncEntryPostOnly(){
 const limit=limitOrderSelected();
 $('entryPostOnlyLabel').style.display=limit?'':'none';
 entryPostOnly.disabled=!limit;
 $('orderHelp').textContent=!limit?'실전 시장가 · 체결가 변동 가능':
  entryPostOnly.checked?'Post Only · 자동 현재가 롱 −'+MANUAL_POST_ONLY_OFFSET+' / 숏 +'+MANUAL_POST_ONLY_OFFSET+' USDT · 직접 입력/예약 지정가 유지 · 즉시 체결 가격은 거절':
   '일반 지정가 · 즉시 체결되면 테이커 수수료 적용 가능';
}
entryPostOnly.addEventListener('change',()=>{
 syncEntryPostOnly();
 if(!isSheetOpen()||busy||!limitOrderSelected()||(!chartCurrentLimitMode&&sheetPriceEdited))return;
 sheetQuoteGeneration++;sheetQuoteLastAt=0;
 displayLiveQuote();followQuote();
 if(!chartCurrentLimitMode&&!(liveQuote.price>0&&Date.now()-liveQuote.at<=3500))void updateLimitQuote();
});
document.addEventListener('btc:chart-price-limit-entry',e=>{
 const data=e.detail;
 if(!data||data.symbol!=='BTCUSDT'||!['LONG','SHORT'].includes(data.side)||
    !Number.isFinite(data.price)||!(data.price>0)||busy)return;
 showSheet(data.side,data.price);
 // Comparison modal may request 1–6 manual stages; all signed Binance
 // tick/lot/margin/leverage/stage-ledger safeguards below remain in force.
 if(chartLimitPriceMode){
  chartCurrentLimitMode=data.currentLimit===true;
  if(chartCurrentLimitMode){
   syncEntryPostOnly();
   if(limitInput)limitInput.readOnly=true;
   sheetPriceEdited=true; // Prevent REST quote fallback; WebSocket only in this mode.
   displayLiveQuote();
  }
  const requested=Number(data.stageCount);
  chartRequestedStageCount=Number.isInteger(requested)&&requested>=1&&requested<=6?requested:null;
  paintDirect();
  const pp={tpPrice:Number(data.tpPrice),slPrice:Number(data.slPrice),
   tpPercent:Number(data.tpPercent),slPercent:Number(data.slPercent),side:data.side,protectionMode:data.protectionMode==='roi'?'roi':'price',tpRoi:Number(data.tpRoi),slRoi:Number(data.slRoi),leverage:Number(data.leverage)};
  if([pp.tpPrice,pp.slPrice,pp.tpPercent,pp.slPercent].every(v=>Number.isFinite(v)&&v>0)){
   chartProtectionPlan=pp;
   reservationProtectionLabel.style.display='block';
   paintChartReservationProtection(data.price);
  }
 }
});
$('sheetCancel')?.addEventListener('click',restoreChartLimitSheet);

let liveQuote={price:NaN,at:0},sheetTick=NaN,sheetTickDigits=1,lastQuotePaint=0;
const limitInput=$('limitPrice'),sheetPriceHeader=$('sheetPrice');
const liveQuoteView=document.createElement('div');
liveQuoteView.setAttribute('aria-label','바이낸스 BTCUSDT 실시간 현재가');
liveQuoteView.style.cssText='margin:9px 0 4px;padding:8px 10px;border:1px solid #305d77;border-radius:9px;background:#0a2036;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap';
const liveQuoteLabel=document.createElement('small');
liveQuoteLabel.textContent='실시간 현재가';
liveQuoteLabel.style.cssText='color:#aec8df;font-size:11px';
const liveQuoteValue=document.createElement('strong');
liveQuoteValue.textContent='연결 중…';
liveQuoteValue.style.cssText='color:#6de5bf;font-size:20px;font-variant-numeric:tabular-nums';
liveQuoteView.append(liveQuoteLabel,liveQuoteValue);
sheetPriceHeader?.insertAdjacentElement('afterend',liveQuoteView);
const quoteReset=document.createElement('button');
quoteReset.type='button';quoteReset.textContent='현재가 적용';
quoteReset.style.cssText='font-size:12px;min-height:32px;padding:5px 12px;margin:6px 0 3px';
const quoteState=document.createElement('span');
quoteState.className='muted';quoteState.style.cssText='font-size:11px;margin-left:8px';
quoteState.textContent='';
if(limitInput){
 limitInput.insertAdjacentElement('afterend',quoteReset);
 quoteReset.insertAdjacentElement('afterend',quoteState);
 limitInput.addEventListener('input',()=>{
  sheetPriceEdited=true;
  quoteState.textContent='직접 입력한 지정가 고정 · 현재가는 계속 표시';
  if(chartProtectionPlan?.protectionMode==='roi')paintChartReservationProtection(Number(limitInput.value));
 });
}
const limitOrderSelected=()=>entryForm.querySelector('input[name="orderType"]:checked')?.value!=='market';
const isSheetOpen=()=>{const e=$('entrySheet');return !!e&&e.style.display!=='none'&&e.dataset.realSide;};
function chartReservationTargets(plan,price){
 if(!plan||!Number.isFinite(price)||!(price>0))return null;
 if(plan.protectionMode!=='roi')return {tpPrice:plan.tpPrice,slPrice:plan.slPrice};
 const tp=plan.tpRoi,sl=plan.slRoi,lev=plan.leverage;
 if(!['LONG','SHORT'].includes(plan.side)||!Number.isInteger(lev)||lev<1||lev>100||
    !Number.isFinite(tp)||!Number.isFinite(sl)||!(tp>=.1&&tp<=100&&sl>=.1&&sl<=100))return null;
 const sign=plan.side==='LONG'?1:-1;
 const tpPrice=price*(1+sign*tp/(100*lev)),slPrice=price*(1-sign*sl/(100*lev));
 return tpPrice>0&&slPrice>0?{tpPrice,slPrice}:null;
}
function paintChartReservationProtection(price){
 const plan=chartProtectionPlan;if(!chartLimitPriceMode||!plan)return;
 const targets=chartReservationTargets(plan,price);
 if(!targets){reservationProtectionLabel.textContent='현재가 확인 중 · 익절/손절 예상가격 대기';return;}
 reservationProtectionLabel.textContent='예약 '+plan.side+
  (chartRequestedStageCount?' · 비교창 '+chartRequestedStageCount+'단계 중 1건씩 확정':'')+
  (plan.protectionMode==='roi'?' · '+plan.leverage+'배 · 증거금 ROI (수수료/펀딩 제외, 체결 평균가 기준 재계산)':' · 절대가격 고정')+
  ' · 익절 '+targets.tpPrice.toFixed(1)+' USDT ('+(plan.protectionMode==='roi'?plan.tpRoi:plan.tpPercent).toFixed(2)+'%) / 손절 '+targets.slPrice.toFixed(1)+' USDT ('+(plan.protectionMode==='roi'?plan.slRoi:plan.slPercent).toFixed(2)+'%). 체결 이후 보호 주문 등록은 앱 연결 상태에서 확인이 필요합니다.';
}
function manualEntryPriceFromLast(last,side,tick,digits,postOnly=false){
 if(!(Number.isFinite(last)&&last>0&&Number.isFinite(tick)&&tick>0))return null;
 if(postOnly&&!['LONG','SHORT'].includes(side))return null;
 const raw=last+(postOnly?(side==='LONG'?-MANUAL_POST_ONLY_OFFSET:MANUAL_POST_ONLY_OFFSET):0);
 const units=postOnly?(side==='LONG'?Math.floor((raw+tick*1e-7)/tick):Math.ceil((raw-tick*1e-7)/tick)):Math.round(raw/tick);
 const price=Number((units*tick).toFixed(digits));
 return Number.isFinite(price)&&price>0?price:null;
}
function manualEntryPostOnlyLimitPrice(side,quote,filter){
 const tick=Number(filter?.tickSize),digits=Math.min(8,(String(filter?.tickSize).split('.')[1]||'').length);
 const price=manualEntryPriceFromLast(quote?.last,side,tick,digits,true);
 return manualEntryValidatePostOnlyPrice(side,price,quote,filter);
}
function manualEntryValidatePostOnlyPrice(side,price,quote,filter){
 const bid=Number(quote?.bid),ask=Number(quote?.ask),tick=Number(filter?.tickSize);
 const min=Number(filter?.minPrice),max=Number(filter?.maxPrice);
 if(!['LONG','SHORT'].includes(side)||!Number.isFinite(price)||!(price>0&&tick>0&&Number.isFinite(tick))||
    !(Number.isFinite(bid)&&Number.isFinite(ask)&&bid>0&&ask>=bid)||
    (min>0&&price<min)||(max>0&&price>max))throw Error('Post Only 진입 시세 또는 가격 단위 확인 실패 · 주문 미전송');
 if(side==='LONG'?price>=ask:price<=bid)
  throw Error('Post Only 진입가 '+price+' USDT · 최우선 매수 '+bid+' / 매도 '+ask+' USDT. '+(side==='LONG'?'롱은 최우선 매도가 미만':'숏은 최우선 매수가 초과')+'이어야 합니다. 즉시 체결 호가와 겹쳐 주문 미전송 · 직접 지정가 조정 가능');
 return price;
}
// A fresh public book immediately before signing, for BOTH automatic and
// manually entered GTX prices. Never turn a rejected maker order into a taker.
const MANUAL_ENTRY_BOOK_MAX_AGE=3500;
async function manualEntryReadBook(read=publicJson){
 const started=Date.now();
 let d;
 try{d=await read('/fapi/v1/ticker/bookTicker?symbol='+symbol);}
 catch(_){throw Error('Post Only 최우선 호가 조회 실패 · 주문 미전송');}
 const at=Date.now(),bid=Number(d?.bidPrice),ask=Number(d?.askPrice),exchangeAt=Number(d?.time);
 if(d?.symbol!==symbol||!(Number.isFinite(bid)&&Number.isFinite(ask)&&bid>0&&ask>=bid)||
    at-started<0||at-started>MANUAL_ENTRY_BOOK_MAX_AGE||
    !Number.isFinite(exchangeAt)||exchangeAt<=0||Math.abs(at-exchangeAt)>10000)
  throw Error('Post Only 최신 최우선 호가 확인 실패 · 주문 미전송');
 return {bid,ask,at,exchangeAt};
}
function manualEntryCheckBookAge(book,now=Date.now()){
 if(!book||!Number.isFinite(book.at)||now-book.at<0||now-book.at>MANUAL_ENTRY_BOOK_MAX_AGE||
    !Number.isFinite(book.exchangeAt)||Math.abs(now-book.exchangeAt)>10000)
  throw Error('Post Only 최우선 호가 유효시간 경과 · 주문 미전송');
}
function freshChartCurrentLimit(quote,tick,digits,now){
 if(!Number.isFinite(quote?.price)||!(quote.price>0)||!Number.isFinite(quote?.at)||
    now-quote.at<0||now-quote.at>3500||!(tick>0))return null;
 const value=Number((Math.round(quote.price/tick)*tick).toFixed(digits));
 return Number.isFinite(value)&&value>0?value:null;
}
function followQuote(){
 if(chartCurrentLimitMode&&isSheetOpen()&&limitInput){
  if(busy)return; // The order path alone sets the final validated price.
  const tick=sheetTick>0?sheetTick:.1,digits=sheetTick>0?sheetTickDigits:1;
  const fresh=freshChartCurrentLimit(liveQuote,tick,digits,Date.now());
  const value=fresh===null?null:manualEntryPriceFromLast(liveQuote.price,entryForm.dataset.realSide,tick,digits,entryPostOnly.checked);
  limitInput.value=value===null?'':String(value);
  if(chartProtectionPlan?.protectionMode==='roi')paintChartReservationProtection(value);
  quoteState.textContent=value===null?'실시간 시세 연결 확인 중 · 주문 불가':entryPostOnly.checked?'Post Only 현재가 ±'+MANUAL_POST_ONLY_OFFSET+' 연동 · 최종 호가 검사':'실시간 현재가 자동 연동 · 최종 주문 전 최신 지정가 확정';
  return;
 }
 if(!isSheetOpen()||!limitOrderSelected()||sheetPriceEdited||!limitInput||
    !(sheetTick>0)||!(liveQuote.price>0)||Date.now()-liveQuote.at>3500)return;
 if(busy&&entryPostOnly.checked)return;
 const target=manualEntryPriceFromLast(liveQuote.price,entryForm.dataset.realSide,sheetTick,sheetTickDigits,entryPostOnly.checked);
 limitInput.value=target===null?'':target.toFixed(sheetTickDigits);
 sheetQuoteLastAt=Date.now();
 quoteState.textContent=entryPostOnly.checked?'Post Only 현재가 롱 −'+MANUAL_POST_ONLY_OFFSET+' / 숏 +'+MANUAL_POST_ONLY_OFFSET+' · 직접 수정하면 가격 고정':'실시간 현재가 연동 · 직접 수정하면 지정가 고정';
}
function displayLiveQuote(){
 if(!isSheetOpen())return;
 const fresh=liveQuote.price>0&&Date.now()-liveQuote.at<=3500;
 liveQuoteValue.textContent=fresh?
  liveQuote.price.toLocaleString('ko-KR',{minimumFractionDigits:1,maximumFractionDigits:2})+' USDT':
  (quadRestQuote.price>0&&Date.now()-quadRestQuote.at<10000?quadRestQuote.price.toLocaleString('ko-KR',{maximumFractionDigits:2})+' USDT (최근 조회)':'실시간 연결 확인 중…');
 liveQuoteValue.style.color=fresh?'#6de5bf':'#f5bb75';
 if(fresh||chartCurrentLimitMode)followQuote();
 liqPaint();
 // Adopted comparison windows may have a throttled/hidden opener timer.
 if(!liqState)void liqRead();
}
let activeCloseEditor=null,quadRestQuote={price:0,at:0};
function receiveOrderTradeQuote(e,comparisonOnly=false){
 const d=e.detail,price=Number(d?.price),at=Number(d?.at),now=Date.now();
 if(d?.symbol!==symbol||!Number.isFinite(price)||!(price>0)||!Number.isFinite(at)||
    now-at<0||now-at>3500||at<liveQuote.at)return;
 if(comparisonOnly&&!isSheetOpen())return;
 liveQuote={price,at};
 if(!comparisonOnly)activeCloseEditor?.paint();
 if(!isSheetOpen()||now-lastQuotePaint<90)return;
 // The comparison opener can be hidden and its timer throttled.
 // Paint on receipt without depending on the main window's UI clock.
 lastQuotePaint=now;displayLiveQuote();
}
document.addEventListener('btc:live-trade-price',e=>receiveOrderTradeQuote(e));
document.addEventListener('btc:comparison-order-trade-price',e=>receiveOrderTradeQuote(e,true));
async function ensureSheetTick(){
 if(sheetTick>0)return;
 const f=await filters(),tick=Number(f.price.tickSize);
 if(!(tick>0))throw Error('지정가 호가 단위 조회 실패');
 sheetTick=tick;
 sheetTickDigits=Math.min(8,(String(f.price.tickSize).split('.')[1]||'').length);
}
async function updateLimitQuote(force=false){
 if(sheetQuoteBusy||!isSheetOpen()||!limitOrderSelected()||!limitInput)return;
 if(sheetPriceEdited&&!force)return;
 sheetQuoteBusy=true;
 const generation=sheetQuoteGeneration;
 try{
  await ensureSheetTick();
  if(generation!==sheetQuoteGeneration||!isSheetOpen()||sheetPriceEdited&&!force)return;
  // Prefer sub-second WebSocket trade ticks; REST is for stream interruptions.
  if(liveQuote.price>0&&Date.now()-liveQuote.at<=3500){
   if(force)sheetPriceEdited=false;
   displayLiveQuote();followQuote();return;
  }
  const data=await publicJson('/fapi/v1/ticker/price?symbol='+symbol);
  if(generation!==sheetQuoteGeneration||!isSheetOpen()||sheetPriceEdited&&!force)return;
  const price=Number(data?.price),stamp=Number(data?.time);
  if(data?.symbol!==symbol||!(price>0)||!Number.isFinite(price)||
    (stamp>0&&Math.abs(Date.now()-stamp)>30000))
   throw Error('최신 BTCUSDT 시세를 확인할 수 없습니다');
  if(force)sheetPriceEdited=false;
  // A trade may have arrived while the REST request was in flight.
  if(liveQuote.price>0&&Date.now()-liveQuote.at<=3500){
   displayLiveQuote();followQuote();return;
  }
  // REST fallback shows a reference price, not a live WebSocket tick.
  const target=manualEntryPriceFromLast(price,entryForm.dataset.realSide,sheetTick,sheetTickDigits,entryPostOnly.checked);
  limitInput.value=target===null?'':target.toFixed(sheetTickDigits);
  sheetQuoteLastAt=Date.now();quadRestQuote={price,at:sheetQuoteLastAt};
  quoteState.textContent=entryPostOnly.checked?'최근 현재가 ±'+MANUAL_POST_ONLY_OFFSET+' 반영 · 최종 호가 검사':'최근 조회가 반영 · 실시간 스트림 재연결 중';
  displayLiveQuote();
 }catch(e){
  if(generation===sheetQuoteGeneration&&!sheetPriceEdited){
   if(Date.now()-sheetQuoteLastAt>10000)limitInput.value='';
   quoteState.textContent='시세 조회 실패 · 가격을 직접 입력하세요';
  }
 }finally{sheetQuoteBusy=false;}
}

// Read-only stage liquidation estimate shared by main, expanded and comparison
// order reviews. This never submits orders, changes margin or writes the ledger.
const liqPreview=document.createElement('div');
liqPreview.id='entryLiquidationPreview';
liqPreview.style.cssText='margin:7px 0;padding:9px 10px;border:1px solid #755b45;border-radius:9px;background:#172333;color:#d6e1f0;font-size:11px;line-height:1.5;font-variant-numeric:tabular-nums';
liqPreview.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><b style="color:#ffcc80;font-size:12px">예상 강제청산가</b><span data-liq-stage style="color:#b8c8dd"></span></div><div data-liq-current style="display:none;color:#c0cddd;margin-top:5px"></div><strong data-liq-value style="display:block;color:#ffad9c;font-size:19px;margin:3px 0">계좌 확인 중…</strong><div data-liq-meta style="color:#b8c8dd;white-space:pre-line"></div><small style="display:block;color:#9fb3c9;margin-top:3px">마크가격 기준 추정 · 다른 미체결 주문의 향후 체결·수수료·펀딩비 제외. 실제 청산가는 거래소 기준.</small>';
$('orderHelp')?.before(liqPreview);
const liqNodes=Object.fromEntries(['stage','current','value','meta'].map(k=>[k,liqPreview.querySelector('[data-liq-'+k+']')]));
let liqSession=0,liqState=null,liqTask=null,liqConfig=null,liqNextRead=0,liqLastPaint=0,liqPaintKey='';
const liqNum=v=>v===null||v===undefined||v===''?NaN:Number(v);
const liqMoney=v=>Number(v).toLocaleString('ko-KR',{minimumFractionDigits:1,maximumFractionDigits:1})+' USDT';
function liqSet(stage,current,value,meta){
 const key=JSON.stringify([stage,current,value,meta]);
 if(key===liqPaintKey)return;
 liqPaintKey=key;
 liqNodes.stage.textContent=stage;
 liqNodes.current.textContent=current;
 liqNodes.current.style.display=current?'block':'none';
 liqNodes.value.textContent=value;
 liqNodes.value.style.fontSize=value.length>22?'13px':'19px';
 liqNodes.meta.textContent=meta;
}
function liqBrackets(data,contract=symbol){
 const row=Array.isArray(data)?data.find(x=>x.symbol===contract):data;
 if(row?.symbol!==contract||!Array.isArray(row.brackets)||!row.brackets.length||row.brackets.length>30)throw Error('유지증거금 구간 확인 불가');
 const tiers=row.brackets.map(b=>({lo:liqNum(b.notionalFloor),hi:liqNum(b.notionalCap),rate:liqNum(b.maintMarginRatio),deduct:liqNum(b.cum)})).sort((a,b)=>a.lo-b.lo);
 if(tiers[0].lo!==0||tiers.some((b,i)=>!Number.isFinite(b.lo)||!Number.isFinite(b.hi)||!Number.isFinite(b.rate)||!Number.isFinite(b.deduct)||b.lo<0||b.hi<=b.lo||b.rate<0||b.rate>=1||b.deduct<0||(i&&Math.abs(tiers[i-1].hi-b.lo)>1e-6)))
  throw Error('유지증거금 구간 응답 오류');
 return tiers;
}
function liqTier(tiers,n){return tiers.find(b=>n>=b.lo-1e-7&&n<=b.hi+1e-7)||null;}
function liqSolve(legs,wallet,tiers,reference){
 // Equity = wallet + sum(sign * qty * (mark - entry)); maintenance
 // = sum(qty * mark * rate - deduction). Solve each valid tier combination.
 if(!legs.length||legs.length>2||!Number.isFinite(wallet)||!(reference>0)||legs.some(p=>![1,-1].includes(p.sign)||!(p.qty>0&&p.entry>0)||!Number.isFinite(p.qty)||!Number.isFinite(p.entry)))throw Error('포지션 증거금 계산 조건 확인 불가');
 const signedQty=legs.reduce((a,p)=>a+p.sign*p.qty,0),cost=legs.reduce((a,p)=>a+p.sign*p.qty*p.entry,0);
 const refTiers=legs.map(p=>liqTier(tiers,p.qty*reference));
 if(refTiers.some(b=>!b))throw Error('예상 포지션이 유지증거금 구간 범위 초과');
 const equity=wallet+signedQty*reference-cost;
 const maintenance=legs.reduce((a,p,i)=>a+p.qty*reference*refTiers[i].rate-refTiers[i].deduct,0);
 if(equity<=maintenance)return {unsafe:true,roots:[]};
 const roots=[];
 function visit(chosen){
  if(chosen.length<legs.length){for(const b of tiers)visit([...chosen,b]);return;}
  const slope=signedQty-legs.reduce((a,p,i)=>a+p.qty*chosen[i].rate,0);
  if(Math.abs(slope)<1e-14)return;
  const p=(cost-wallet-chosen.reduce((a,b)=>a+b.deduct,0))/slope;
  if(Number.isFinite(p)&&p>0&&legs.every((l,i)=>l.qty*p>=chosen[i].lo-1e-6&&l.qty*p<=chosen[i].hi+1e-6)&&!roots.some(r=>Math.abs(r-p)<1e-7))roots.push(p);
 }
 visit([]);
 return {unsafe:false,roots:roots.sort((a,b)=>Math.abs(a-reference)-Math.abs(b-reference))};
}
function liqLeg(p){
 return {sign:Math.sign(liqNum(p.positionAmt)),qty:Math.abs(liqNum(p.positionAmt)),entry:liqNum(p.entryPrice)};
}
function liqProjected({side,live,price,qty,lev,marginType,crossWallet,otherPositions,tiers,dual}){
 const sign=side==='LONG'?1:-1;
 const same=live.filter(p=>dual?p.positionSide===side:Math.sign(Number(p.positionAmt))===sign);
 if(same.length>1||!dual&&live.some(p=>Math.sign(Number(p.positionAmt))!==sign))throw Error('반대 방향 보유/포지션 구성 확인 필요');
 const old=same[0],prior=old?liqLeg(old):{qty:0,entry:0};
 if(old&&(!(prior.qty>0&&prior.entry>0)||prior.sign!==sign))throw Error('기존 체결 수량·평단가 확인 불가');
 const combinedQty=prior.qty+qty,entry=(prior.qty*prior.entry+qty*price)/combinedQty;
 let legs=[{sign,qty:combinedQty,entry}],wallet;
 if(marginType==='ISOLATED'){
  const oldWallet=old?liqNum(old.isolatedWallet):0;
  if(!Number.isFinite(oldWallet)||oldWallet<0)throw Error('기존 격리 증거금 확인 불가');
  wallet=oldWallet+qty*price/lev;
 }else if(marginType==='CROSSED'){
  if(otherPositions)throw Error('다른 종목 보유 중 · 교차 청산가 추정 제한');
  wallet=crossWallet;
  // In hedge mode, both cross BTC legs' PnL and maintenance move with BTC mark.
  legs.push(...live.filter(p=>p!==old).map(liqLeg));
 }else throw Error('증거금 방식 확인 불가');
 return {entry,qty:combinedQty,...liqSolve(legs,wallet,tiers,price)};
}
function liqActive(){return !!isSheetOpen()&&entryForm.isConnected&&entryForm.ownerDocument.visibilityState==='visible'&&credentialsSafeSilent();}
function liqValid(session,api,side){return session===liqSession&&liqActive()&&sameApi(api,cred())&&entryForm.dataset.realSide===side;}
async function liqRead(){
 if(!liqActive()||busy||entrySubmitting||liqTask||Date.now()<liqNextRead)return;
 const session=liqSession,api=cred(),side=entryForm.dataset.realSide;
 const valid=()=>liqValid(session,api,side);
 liqNextRead=Date.now()+15000;
 const task=(async()=>{
  try{
   let cfg=liqConfig;
   if(!cfg||!sameApi(cfg.api,api)||Date.now()-cfg.at>60000||cfg.lev!==val('lev')){
    const [ac,configs,bracket,f]=await Promise.all([
     signed('GET','/fapi/v1/accountConfig'),signed('GET','/fapi/v1/symbolConfig',{symbol}),
     signed('GET','/fapi/v1/leverageBracket',{symbol}),filters()
    ]);
    if(!valid())return;
    const sym=(Array.isArray(configs)?configs:[configs]).find(x=>x?.symbol===symbol);
    if(typeof ac?.dualSidePosition!=='boolean'||typeof ac?.multiAssetsMargin!=='boolean'||!sym||!['CROSSED','ISOLATED'].includes(sym.marginType)||!(liqNum(sym.leverage)>0))throw Error('계좌 증거금 방식/레버리지 확인 불가');
    cfg={api,at:Date.now(),lev:val('lev'),leverage:liqNum(sym.leverage),dual:ac.dualSidePosition,multi:ac.multiAssetsMargin,marginType:sym.marginType,tiers:liqBrackets(bracket),f};
    liqConfig=cfg;
   }
   if(!valid())return;
   const snapshotAt=Date.now();
   const [raw,live,open]=await Promise.all([signed('GET','/fapi/v3/account'),currentManualPositions(true),fetchOpenOrders()]);
   if(!valid())return;
   const asset=raw?.assets?.find(x=>x.asset==='USDT');
   const available=liqNum(asset?.availableBalance),crossWallet=liqNum(asset?.crossWalletBalance);
   if(!asset||!Number.isFinite(available)||!Array.isArray(raw?.positions)||raw.positions.some(p=>typeof p?.symbol!=='string'||!Number.isFinite(liqNum(p.positionAmt))))throw Error('실제 USDT 잔고/포지션 확인 불가');
   // Account and risk calls can straddle a fill: never display a mixed snapshot.
   const accountBtc=raw.positions.filter(p=>p.symbol===symbol&&Math.abs(liqNum(p.positionAmt))>0);
   if(accountBtc.length!==live.length||live.some(p=>!accountBtc.some(a=>a.positionSide===p.positionSide&&Math.abs(liqNum(a.positionAmt)-liqNum(p.positionAmt))<1e-9)))throw Error('체결 반영 중 · 다음 조회에서 재계산');
   const stage=useDirect()?{live,open,used:0,direct:true}:await usedManualStages(side,cfg.dual,{live,open,valid});
   if(!valid())return;
   if(Date.now()-snapshotAt>20000)throw Error('실계좌 조회 지연');
   liqState={api,side,at:snapshotAt,cfg,available,crossWallet,stage,otherPositions:raw.positions.some(p=>p.symbol!==symbol&&Math.abs(liqNum(p.positionAmt))>0)};
   liqNextRead=Date.now()+15000;
   liqPaint(true);
  }catch(e){
   if(valid()){
    liqState=null;liqNextRead=Date.now()+(/429|418|-1003/.test(String(e?.message||e))?60000:20000);
    liqSet('','','조회 지연 · 추정 불가','계좌·거래소 조건 확인 후 자동 재시도');
   }
  }
 })();
 liqTask=task;
 try{await task;}finally{if(liqTask===task)liqTask=null;}
}
// Explicit comparison stage requests keep their own sizing.
function useDirect(){return $('manualDirect')?.checked===true&&!(chartLimitPriceMode&&chartRequestedStageCount!==null)}
const directBox=document.createElement('div');
directBox.hidden=true;
directBox.innerHTML='<label>이번 증거금 (USDT) <input type="number" min="0.01" step="0.01" inputmode="decimal" autocomplete="off" placeholder="추가할 금액만 입력"></label><small></small>';
sheetPriceHeader.insertAdjacentElement('afterend',directBox);
const directField=directBox.querySelector('input');
function paintDirect(){
 directBox.hidden=!useDirect();
 if(directField.value!==$('manualMarginUSDT').value)directField.value=$('manualMarginUSDT').value;
 const amount=Number(account?.available);
 const note=account&&sameApi(accountApi,cred())&&Date.now()-account.at<=30000&&account.available!=null&&Number.isFinite(amount)?
  '실전 사용 가능 '+fmt(amount)+' USDT':'실전 사용 가능액 조회 필요';
 $('manualAvailable').textContent=note;
 directBox.querySelector('small').textContent=note+' · 수량 단위와 체결가에 따라 실제 증거금이 달라질 수 있습니다.';
}
directField.addEventListener('input',()=>{
 const field=$('manualMarginUSDT');
 field.value=directField.value;
 field.dispatchEvent(new Event('input'));
});
$('manualMarginUSDT').addEventListener('input',()=>{paintDirect();if(liqActive())liqPaint(true)});
for(const event of ['btc:real-account-updated','btc:real-account-cleared'])document.addEventListener(event,paintDirect);
function liqPaint(force=false){
 if(!liqActive())return;
 const now=Date.now();
 if(!force&&now-liqLastPaint<250)return;
 liqLastPaint=now;
 const st=liqState,side=entryForm.dataset.realSide;
 if(!st||!sameApi(st.api,cred())||st.side!==side||now-st.at>30000){
  if(st){liqState=null;liqSet('','','계좌 재확인 중…','최신 체결 상태 조회 필요');}
  return;
 }
 const {cfg,stage}=st,lev=val('lev');
 const count=chartLimitPriceMode&&chartRequestedStageCount!==null?chartRequestedStageCount:Number($('pyramidEntryCount')?.value);
 const direct=useDirect()?manualAmount():null;
 if(stage.direct&&direct===null){liqState=null;liqNextRead=0;liqSet('','','단계 확인 중…','');return;}
 const stageLabel=direct!==null?'직접 입력':Number.isInteger(count)&&count>0?(Math.min(stage.used+1,count)+' / '+count+'단계'+(stage.used>=count?' · 한도 도달':'')):'단계 확인 필요';
 const old=stage.live.find(p=>cfg.dual?p.positionSide===side:Math.sign(Number(p.positionAmt))===(side==='LONG'?1:-1));
 const actual=liqNum(old?.liquidationPrice);
 const current=old?'기존 포지션 거래소 청산가: '+(actual>0?liqMoney(actual):'—'):'';
 try{
  if(cfg.multi)throw Error('멀티자산 모드 · 청산가 추정 제한');
  if(direct===null&&(!Number.isInteger(count)||count<1||count>7||stage.used>=count))throw Error('설정된 진입 단계 한도 확인');
  if(lev!==cfg.leverage||!Number.isInteger(lev)||lev<1)throw Error('설정 레버리지와 바이낸스 레버리지 확인');
  if($('sizeMode')?.value!=='margin')throw Error('증거금 비율 방식 선택 필요');
  const market=!limitOrderSelected();
  const rawPrice=market?(now-liveQuote.at<=3500?liveQuote.price:NaN):liqNum(limitInput?.value);
  if(!(rawPrice>0&&Number.isFinite(rawPrice)))throw Error('유효한 진입가격 확인 중');
  const price=market?rawPrice:Number(roundDown(rawPrice,cfg.f.price.tickSize));
  if(!(price>0))throw Error('진입가격 호가 단위 확인');
  // Exactly the same risk budget, pending reservations, stage weights and
  // exchange quantity rounding as enter(); estimate only, order path unchanged.
  const allocation=marginPyramidAllocation({direct,available:st.available,pct:val('marginPct'),side,dual:cfg.dual,live:stage.live,open:stage.open,lev,price:rawPrice,lot:market?cfg.f.market:cfg.f.lot,minNotional:cfg.f.minNotional,count,used:stage.used});
  const next=liqProjected({side,live:stage.live,price,qty:Number(allocation.quantity),lev,marginType:cfg.marginType,crossWallet:st.crossWallet,otherPositions:st.otherPositions,tiers:cfg.tiers,dual:cfg.dual});
  const modeText=cfg.marginType==='ISOLATED'?'격리':'교차';
  const value=next.unsafe?'진입 가정 시 유지증거금 부족':next.roots.length?next.roots.map(p=>liqMoney(p)).join(' / '):'구간 내 양의 청산가 미산정';
  const label=(old?'합산':'진입 후')+' · '+modeText+' '+lev+'x';
  const meta=label+' · '+(market||chartCurrentLimitMode?'예상 체결가 ':'진입가 ')+liqMoney(price)+'\n예상 평단 '+liqMoney(next.entry)+' · 이번 증거금 '+liqMoney(allocation.margin);
  liqSet(stageLabel,current,value,meta);
 }catch(e){liqSet(stageLabel,current,'예상 청산가 계산 대기',String(e?.message||e).replace(/ · 주문 미전송/g,''));}
}
function liqOpen(){
 liqSession++;liqState=null;liqConfig=null;liqNextRead=0;liqPaintKey='';
 liqSet('','','계좌 확인 중…','실계좌 주문 조건 조회');
 void liqRead();
}
function liqClose(){
 liqSession++;liqState=null;liqNextRead=0;liqPaintKey='';
 liqSet('','','계좌 확인 중…','');
}
$('sheetCancel')?.addEventListener('click',liqClose);
document.addEventListener('btc:real-account-cleared',()=>{liqConfig=null;liqClose();});
limitInput?.addEventListener('input',()=>liqPaint(true));
entryForm.addEventListener('change',()=>liqPaint(true));
for(const id of ['lev','pyramidEntryCount','marginPct','sizeMode'])$(id)?.addEventListener('change',()=>{
 if(liqActive()){if(id==='lev'){liqConfig=null;liqNextRead=0;}liqPaint(true);void liqRead();}
});
setInterval(()=>{
 if(!liqActive())return;
 if(liqState&&!sameApi(liqState.api,cred())){liqConfig=null;liqOpen();}
 liqPaint();void liqRead();
},1000);

function showSheet(side,chartPrice=null){
 if(busy||!credentialsSafe())return;
 entryTracking=null;entryResult.style.display='none';
 restoreChartLimitSheet();
 const sh=$('entrySheet');if(!sh)return;
 const chartSelected=Number.isFinite(chartPrice)&&chartPrice>0;
 if(chartSelected){
  // Expanded charts live in a separate fullscreen layer. Move the existing
  // REAL order sheet to document.body so it remains visible in either mode.
  entrySheetOriginalPosition={parent:sh.parentNode,next:sh.nextSibling};
  document.body.appendChild(sh);
  sh.classList.add('chart-price-entry-sheet');
  chartLimitPriceMode=true;
  const limit=entryForm.querySelector('input[name="orderType"][value="limit"]');
  if(limit)limit.checked=true;
  const market=entryForm.querySelector('input[name="orderType"][value="market"]');
  if(market)market.disabled=true;
  quoteReset.style.display='none';
 }
 sh.style.display='block';
 sh.style.boxShadow='0 9px 35px #0009';
 $('sheetLong').style.display=side==='LONG'?'':'none';
 $('sheetShort').style.display=side==='SHORT'?'':'none';
 $('sheetPrice').textContent='BTCUSDT 실제 '+(side==='LONG'?'롱':'숏')+' 주문';
 syncEntryPostOnly();
 sh.dataset.realSide=side;
 paintDirect();
 sheetQuoteGeneration++;sheetPriceEdited=chartSelected;sheetQuoteLastAt=0;
 if(limitInput)limitInput.value=chartSelected?chartPrice.toFixed(1):'';
 quoteState.textContent=chartSelected?'차트에서 선택한 지정가 · 직접 변경 가능 · 시장가 전환 불가':
   '최신 지정가 불러오는 중…';
 liqOpen();
 displayLiveQuote();
 if(!chartSelected)void updateLimitQuote();
}
quoteReset.onclick=()=>{
 if(!isSheetOpen()||chartLimitPriceMode)return;
 sheetPriceEdited=false;sheetQuoteGeneration++;sheetQuoteLastAt=0;
 if(limitInput)limitInput.value='';
 quoteState.textContent='실시간 현재가 다시 적용 중…';
 displayLiveQuote();
 void updateLimitQuote(true);
};
for(const radio of entryForm.querySelectorAll('input[name="orderType"]')){
 radio.addEventListener('change',()=>{
  if(!isSheetOpen())return;
  syncEntryPostOnly();
  if(chartLimitPriceMode){entryForm.querySelector('input[name="orderType"][value="limit"]').checked=true;return;}
  displayLiveQuote();
  if(!limitOrderSelected())return;
  sheetQuoteGeneration++;sheetPriceEdited=false;sheetQuoteLastAt=0;
  if(limitInput)limitInput.value='';
  void updateLimitQuote();
 });
}
setInterval(()=>{
 if(!isSheetOpen())return;
 displayLiveQuote();
 if(limitOrderSelected()&&!sheetPriceEdited&&
  Date.now()-sheetQuoteLastAt>=3000)void updateLimitQuote();
},1000);

function credentialsSafe(){if(!cred()?.apiKey||!cred()?.apiSecret){message('설정에서 API 키를 잠금 해제한 뒤 실전 주문을 이용하세요.');return false;}return true;}
async function enter(side){
 if(busy)return;
 const direct=useDirect()?manualAmount():null;
 const directApi=direct!==null?cred():null,initialLev=val('lev');
 const initialLimit=limitOrderSelected();
 const requestedQuadHost=quadDialogVisible()?quadHost:null;
 const comparisonEntry=!!requestedQuadHost||(typeof comparisonOrderSheetVisible==='function'&&comparisonOrderSheetVisible());
 const initialGeneration=sheetQuoteGeneration,initialSide=entryForm.dataset.realSide;
 const initialCredentials=comparisonEntry?cred():null;
 const sameComparisonEntry=()=>comparisonEntry&&(requestedQuadHost?quadDialogVisible()&&quadHost===requestedQuadHost:typeof comparisonOrderSheetVisible==='function'&&comparisonOrderSheetVisible())&&isSheetOpen()&&
  initialGeneration===sheetQuoteGeneration&&initialSide===side&&entryForm.dataset.realSide===side&&
  !!initialCredentials?.apiKey&&cred()?.apiKey===initialCredentials.apiKey&&cred()?.apiSecret===initialCredentials.apiSecret;
 entrySubmitting=true;entryTracking=null;
 try{await run(async()=>{
  if(direct===0)throw Error('이번 증거금을 0.01 USDT 이상, 소수 둘째 자리까지 입력하세요 · 주문 미전송');
  if(comparisonEntry||direct!==null){
   if(comparisonEntry&&!sameComparisonEntry())throw Error('주문 확인창 또는 계좌 변경 · 주문 미전송');
   message('실제 잔고 최신 조회 중…');
   if(typeof refreshRealBinanceAccount!=='function'||await refreshRealBinanceAccount()!==true)
    throw Error('실제 잔고 최신 조회 실패 · 주문 미전송');
   if(comparisonEntry&&!sameComparisonEntry())throw Error('주문 확인창 또는 계좌 변경 · 주문 미전송');
  }
  if(!account||Date.now()-account.at>30000)throw Error('실제 잔고 조회 후 주문하세요.');
  const currentFollow=chartCurrentLimitMode,entryGeneration=sheetQuoteGeneration;
  const postOnly=entryPostOnly.checked;
  if(currentFollow&&freshChartCurrentLimit(liveQuote,.1,1,Date.now())===null)throw Error('실시간 현재가 연결 확인 필요 · 주문 미전송');
  const dual=await mode(),f=await filters();
  const type=entryForm.querySelector('input[name="orderType"]:checked')?.value==='market'?'MARKET':'LIMIT';
  const postOnlyFollow=type==='LIMIT'&&postOnly&&(currentFollow||(!chartLimitPriceMode&&!sheetPriceEdited));
  const quote=comparisonEntry&&type==='MARKET'?freshChartCurrentLimit(liveQuote,.1,1,Date.now()):Number(String($('price')?.textContent||'').replace(/[^0-9.]/g,''));
  if(comparisonEntry&&type==='MARKET'&&quote===null)throw Error('실시간 현재가 연결 확인 필요 · 주문 미전송');
  const currentTick=Number(f.price.tickSize),currentDigits=Math.min(8,(String(f.price.tickSize).split('.')[1]||'').length);
  if(currentFollow&&(!chartCurrentLimitMode||entryGeneration!==sheetQuoteGeneration||!isSheetOpen()))throw Error('주문 확인창 변경 · 주문 미전송');
  let price=currentFollow?freshChartCurrentLimit(liveQuote,currentTick,currentDigits,Date.now()):type==='LIMIT'?Number($('limitPrice').value):quote;
  if(postOnlyFollow&&currentFollow&&price!==null)price=manualEntryPriceFromLast(liveQuote.price,side,currentTick,currentDigits,true);
  if(postOnlyFollow&&!currentFollow&&!(price>0)){
   const reference=await quickCloseReadQuote('POST_ONLY');
   price=manualEntryPostOnlyLimitPrice(side,reference,f.price);
  }
  if(currentFollow&&price===null)throw Error('실시간 현재가 연결 확인 필요 · 주문 미전송');

  if(chartLimitPriceMode&&type!=='LIMIT')throw Error('차트 예약진입은 지정가만 가능합니다.');
  if(!(price>0))throw Error('유효한 현재가/지정가가 필요합니다');
  const plan=chartLimitPriceMode?chartProtectionPlan:null;
  if(chartLimitPriceMode&&!plan)throw Error('예약진입 익절·손절 목표가가 누락됐습니다. 주문 미전송');
  if(plan&&plan.side!==side)throw Error('예약진입 방향이 바뀌었습니다. 주문 미전송');
  const lev=val('lev'),count=chartLimitPriceMode&&chartRequestedStageCount!==null?
   chartRequestedStageCount:Number($('pyramidEntryCount')?.value),
   stop=plan?(plan.protectionMode==='roi'?plan.slRoi/plan.leverage:Math.abs(price-Number(plan.slPrice))/price*100):val('stop')/lev;
  if(plan?.protectionMode==='roi'&&plan.leverage!==lev)throw Error('레버리지 변경 · 예약창에서 ROI 다시 확인 필요 · 주문 미전송');
  if(direct===null&&(!Number.isInteger(count)||count<1||count>7))
   throw Error('진입 단계는 설정에서 1~7단계 중 선택해 주세요. 주문 미전송');
  if(!confirmedLeverage||confirmedLeverage.value!==lev||confirmedLeverage.apiKey!==cred()?.apiKey)
   throw Error('설정에서 바이낸스 레버리지 적용을 먼저 눌러 확인해 주세요.');
  if(!Number.isInteger(lev)||lev<1||lev>100||!(stop>0&&(plan?stop<=10:val('stop')<=100)))throw Error('레버리지/진입 단계/손절 ROI 설정 확인');
  // Fail before entry if a normal SHORT take-profit could be zero/negative.
  // Reserved absolute TP/SL targets are validated below independently.
  const rr=val('rr');
  if(!(Number.isFinite(rr)&&rr>=.1&&rr<=100&&val('stop')>=.1&&val('stop')<=100))
   throw Error('익절/손절 ROI는 각각 0.1~100%로 설정하세요. 주문 미전송');
  if(!plan){
   const slTarget=price*(side==='LONG'?1-stop/100:1+stop/100);
   const tpTarget=price*(side==='LONG'?1+rr/(100*lev):1-rr/(100*lev));
   const minPrice=Number(f.price.minPrice),maxPrice=Number(f.price.maxPrice);
   if(!(slTarget>0&&tpTarget>0&&Number.isFinite(tpTarget))||
      (minPrice>0&&(slTarget<minPrice||tpTarget<minPrice))||
      (maxPrice>0&&(slTarget>maxPrice||tpTarget>maxPrice)))
    throw Error('익절/손절 ROI로 계산한 실제 TP/SL 가격이 거래소 허용 범위를 벗어납니다. 주문 미전송');
  }
  const wallet=Number(account.wallet),available=Number(account.available);
  if(!(wallet>0&&available>0))throw Error('주문 가능 증거금 없음');
  const modeSize=$('sizeMode')?.value;
  if(modeSize!=='margin')throw Error('증거금 설정 확인 · 주문 미전송');
  if(direct===null&&!(val('marginPct')>0&&val('marginPct')<=100))throw Error('증거금 사용 비율 확인 · 주문 미전송');
  const stageState=direct===null?await usedManualStages(side,dual):
   {live:await currentManualPositions(true),open:await fetchOpenOrders(),used:0};
  const used=stageState.used;
  if(direct===null&&used>=count)throw Error('실계좌 보유/미체결 기준 '+count+'단계 한도에 도달했습니다. 주문 미전송');
  if(currentFollow||postOnlyFollow){
   const sameFollow=()=>entryGeneration===sheetQuoteGeneration&&isSheetOpen()&&entryForm.dataset.realSide===side&&limitOrderSelected()&&
    entryPostOnly.checked===postOnly&&(currentFollow?chartCurrentLimitMode:!chartLimitPriceMode&&!sheetPriceEdited);
   if(!sameFollow())throw Error('주문 확인창 변경 · 주문 미전송');
   if(postOnlyFollow){
    // Fetch the latest trade AND book. The exchange remains GTX maker-only,
    // so a crossing offset is blocked rather than changed to GTC/MARKET.
    const reference=await quickCloseReadQuote('POST_ONLY');
    if(!sameFollow())throw Error('주문 확인창 변경 · 주문 미전송');
    price=manualEntryPostOnlyLimitPrice(side,reference,f.price);
    if(!plan){
     const slTarget=price*(side==='LONG'?1-stop/100:1+stop/100),tpTarget=price*(side==='LONG'?1+rr/(100*lev):1-rr/(100*lev));
     const minPrice=Number(f.price.minPrice),maxPrice=Number(f.price.maxPrice);
     if(!(slTarget>0&&tpTarget>0&&Number.isFinite(tpTarget))||(minPrice>0&&(slTarget<minPrice||tpTarget<minPrice))||(maxPrice>0&&(slTarget>maxPrice||tpTarget>maxPrice)))
      throw Error('최종 진입가의 실제 TP/SL 가격이 거래소 허용 범위를 벗어납니다. 주문 미전송');
    }
   }else{
    price=freshChartCurrentLimit(liveQuote,currentTick,currentDigits,Date.now());
    if(price===null)throw Error('실시간 현재가 연결 확인 필요 · 주문 미전송');
   }
   if(!sameFollow())throw Error('주문 확인창 변경 · 주문 미전송');
   limitInput.value=price.toFixed(currentDigits);
   quoteState.textContent=postOnlyFollow?'최신 현재가 ±'+MANUAL_POST_ONLY_OFFSET+' 확정 · Post Only 주문 조건 검사 중':'최신 지정가 확정 · 주문 조건 검사 중';
  }
  const lot=type==='MARKET'?f.market:f.lot;
  const allocation=marginPyramidAllocation({direct,available,pct:val('marginPct'),side,dual,
   live:stageState.live,open:stageState.open,lev,price,lot,minNotional:f.minNotional,count,used});
  const qty=String(allocation.quantity);
  if(!(Number(qty)>=Number(lot.minQty)&&Number(qty)<=Number(lot.maxQty)))throw Error('바이낸스 최소/최대 주문 수량 불충족: '+qty+' BTC');
  if(Number(qty)*price<f.minNotional)throw Error('최소 주문금액 미달: '+fmt(Number(qty)*price)+' USDT');
  const existing=account.positions.find(p=>p.side===(dual?side:'BOTH')&&Math.abs(Number(p.amount))>0);
  if(existing&&Number(existing.leverage)!==lev)throw Error('실제 기존 포지션 레버리지와 설정값 불일치. 바이낸스 레버리지를 확인하세요.');
  const order={symbol,side:side==='LONG'?'BUY':'SELL',positionSide:dual?side:'BOTH',type,quantity:qty,newOrderRespType:'RESULT',
    newClientOrderId:'btcPwa'+Date.now()+Math.floor(Math.random()*10000)};
  if(type==='LIMIT'){
   // Keep the existing tick-down policy for fixed prices, but avoid losing a tick
   // on an already-aligned GTX price because of binary floating-point division.
   const p=currentFollow||postOnlyFollow?price.toFixed(currentDigits):
    postOnly?Number((Math.floor((price+currentTick*1e-7)/currentTick)*currentTick).toFixed(currentDigits)).toFixed(currentDigits):roundDown(price,f.price.tickSize);
   if(!(Number(p)>0))throw Error('지정가 호가 단위 오류');
   order.price=p;order.timeInForce=postOnly?'GTX':'GTC';
  }
  let protection=null;
  if(plan){
   const basePrice=Number(order.price);
   const tick=Number(f.price.tickSize);
   if(!(tick>0))throw Error('보호주문 가격 단위 조회 실패. 주문 미전송');
   const up=side==='LONG';
   // Absolute user-entered protection prices stay fixed even when the
   // limit-entry price is edited in the final order sheet.
   const snapped=v=>Number((Math.round(v/tick)*tick).toFixed(8));
   const targets=chartReservationTargets(plan,basePrice);
   if(!targets)throw Error('익절·손절 변동률 오류 · 주문 미전송');
   const tpPrice=snapped(targets.tpPrice),slPrice=snapped(targets.slPrice);
   const tpPercent=Math.abs(tpPrice/basePrice-1)*100;
   const slPercent=Math.abs(slPrice/basePrice-1)*100;
   const roi=plan.protectionMode==='roi';
   if(!(tpPrice>0&&slPrice>0&&tpPercent>0&&slPercent>0&&
    (roi?plan.tpRoi>=.1&&plan.tpRoi<=100&&plan.slRoi>=.1&&plan.slRoi<=100:tpPercent<=99&&slPercent>=.05&&slPercent<=10)&&
    (up?tpPrice>basePrice&&slPrice<basePrice:tpPrice<basePrice&&slPrice>basePrice)))
    throw Error('수정한 예약 진입가 기준 TP/SL 방향 또는 손절 비율(0.05~10%)이 잘못됐습니다. 주문 미전송');
   protection={...plan,tpPrice,slPrice,tpPercent,slPercent};
   if(plan.protectionMode==='roi')paintChartReservationProtection(basePrice);
  }
  // The second, explicitly labeled REAL LONG/SHORT entry button submits
  // immediately after exchange/account/size checks, without a native confirm.
  // run() already locks both buttons until this request finishes to prevent
  // accidental double submissions from rapid taps.
  message('실제 '+(side==='LONG'?'롱':'숏')+' '+type+' 주문 전송 중… · '+qty+' BTC'+
    (direct!==null?' · 이번 예상 증거금 '+fmt(allocation.margin)+' USDT':' · 증거금 '+(used+1)+'/'+count+'단계 · 전체 허용 '+fmt(allocation.target)+' USDT')+
    (order.price?' @ '+order.price+' USDT':''));
  // Leverage was explicitly applied and verified in Settings. Do not change it during entry.
  if(type==='LIMIT'&&postOnly!==entryPostOnly.checked)throw Error('Post Only 선택이 변경됐어요. 확인 후 다시 눌러 주세요.');
  if(postOnlyFollow&&(entryGeneration!==sheetQuoteGeneration||!isSheetOpen()||entryForm.dataset.realSide!==side||!limitOrderSelected()||(!currentFollow&&(chartLimitPriceMode||sheetPriceEdited))))throw Error('진입 가격 설정 변경 · 주문 미전송');
  if(comparisonEntry&&(!sameComparisonEntry()||!account||Date.now()-account.at>30000))throw Error('주문 확인창 또는 계좌 정보 변경 · 주문 미전송');
  let entryBook=null,entryBeforeSend=null;
  if(order.timeInForce==='GTX'){
   const accountKey=cred()?.apiKey,accountSecret=cred()?.apiSecret;
   const checkEntryForm=()=>{
    if(entryGeneration!==sheetQuoteGeneration||!isSheetOpen()||entryForm.dataset.realSide!==side||
       !limitOrderSelected()||!entryPostOnly.checked||chartCurrentLimitMode!==currentFollow||
       (postOnlyFollow&&!currentFollow&&(chartLimitPriceMode||sheetPriceEdited))||
       Number(limitInput.value)!==price||cred()?.apiKey!==accountKey||cred()?.apiSecret!==accountSecret||
       !account||Date.now()-account.at>30000||
       !confirmedLeverage||confirmedLeverage.value!==lev||confirmedLeverage.apiKey!==accountKey||val('lev')!==lev||
       (comparisonEntry&&!sameComparisonEntry()))
     throw Error('Post Only 진입 가격 또는 주문 확인창/계좌 변경 · 주문 미전송');
   };
   checkEntryForm();
   entryBook=await manualEntryReadBook();
   entryBeforeSend=()=>{
    checkEntryForm();
    manualEntryCheckBookAge(entryBook);
    manualEntryValidatePostOnlyPrice(side,Number(order.price),entryBook,f.price);
   };
   entryBeforeSend();
  }
  const checkBook=entryBeforeSend;
  entryBeforeSend=()=>{
   checkBook?.();
   if(useDirect()!==(direct!==null))throw Error('진입 방식 변경 · 주문 미전송');
   if(direct!==null&&(!isSheetOpen()||initialGeneration!==sheetQuoteGeneration||entryForm.dataset.realSide!==side||
     !sameApi(directApi,cred())||!sameApi(directApi,accountApi)||!account||Date.now()-account.at>30000||
     !(Number(account.available)>=direct)||manualAmount()!==direct||Number(directField.value)!==direct||
     val('lev')!==initialLev||!confirmedLeverage||confirmedLeverage.value!==initialLev||
     initialLimit!==limitOrderSelected()||(type==='LIMIT')!==limitOrderSelected()||(type==='LIMIT'&&Number(limitInput.value)!==price)))
    throw Error('증거금, 계좌 또는 주문 설정 변경 · 주문 미전송');
  };
  entryBeforeSend();
  lastOrderIssue=true;lastRequest=order.newClientOrderId;
  let response;
  try{response=await signed('POST','/fapi/v1/order',order,entryBeforeSend);}
  catch(e){
   if(e?.notSent===true){lastOrderIssue=false;throw e;}
   // Binance -5022 is a definitive Post Only rejection (would trade
   // immediately). Do not mask it as uncertain or retry as market order.
   if(order.timeInForce==='GTX'&&String(e?.message||'').includes('-5022')){
    lastOrderIssue=false;
    throw Error('Post Only 주문이 즉시 체결될 가격이라 바이낸스가 거절했습니다(-5022). 다른 가격을 선택하세요.');
   }
   let known=null;try{known=await signed('GET','/fapi/v1/order',{symbol,origClientOrderId:lastRequest});}catch(_){}
   if(!known)throw Error('주문 전송 결과 불확실 · ID '+lastRequest+' · 바이낸스 주문내역에서 먼저 확인하세요. '+e.message);
   response=known;
  }
  lastOrderIssue=false;
  if(response?.orderId&& !['REJECTED','CANCELED','EXPIRED'].includes(response.status)){
   saveStageRecord(side,response,protection);
   if(direct!==null&&manualAmount()===direct)clearManualAmount();
   // Request exchange-side STOP/TP verification as soon as a fill exists.
   // Pending LIMIT entries are monitored by the existing supervisor.
   document.dispatchEvent(new CustomEvent('btc:manual-entry-placed',{
    detail:{side,orderId:String(response.orderId),status:String(response.status||''),
     filled:Number(response.executedQty||0),limitPrice:order.price??null}
   }));
  }
  message('실제 주문 확인 · #'+response.orderId+' · '+response.status+
   ' · 체결 '+(response.executedQty||'0')+' BTC\n'+
   (protection?'예약 익절 '+protection.tpPrice+' / 손절 '+protection.slPrice+
    ' USDT · 체결 후 앱이 보호주문 등록을 확인해야 합니다. 미체결 중에는 보호주문 없음.':
    '보호 주문은 자동 등록되지 않습니다.'));
  entryOrderFeedback(response);
  if(response?.orderId&&['NEW','PARTIALLY_FILLED'].includes(response.status))entryTracking={id:String(response.orderId)};
  if($('realAccountRefresh'))$('realAccountRefresh').click();
  quickCloseRiskRequestedAt=0;void updateOpenOrders();
  if($('paperStatsReset')){/* no paper statistics mutation */}
 });}finally{entrySubmitting=false;}
}
// The selected-position action places a user-priced LIMIT close. The individual
// card button also opens the Post Only close editor. Both recheck the live exchange position.
function chooseLiveClosePrice(side,qty,initialPrice,tick,digits){
 // Display the same trade stream as the chart; editable LIMIT only freezes on input.
 return new Promise(resolve=>{
  if(activeCloseEditor){resolve(null);return;}
  const overlay=document.createElement('div');
  overlay.style.cssText='position:fixed;inset:0;z-index:99999;background:rgba(3,9,19,.82);display:flex;align-items:center;justify-content:center;padding:16px;padding-bottom:calc(16px + env(safe-area-inset-bottom))';
  const dialog=document.createElement('div');
  dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
  dialog.setAttribute('aria-label',side+' 지정가 청산 가격 선택');
  dialog.style.cssText='background:#14243e;color:#e7edf8;border:1px solid #456280;border-radius:18px;padding:18px;width:min(100%,440px);max-height:90dvh;overflow-y:auto;box-shadow:0 15px 70px #0009;font-family:-apple-system,BlinkMacSystemFont,sans-serif';
  const title=document.createElement('strong');title.textContent='BTCUSDT '+side+' Post Only 청산';
  title.style.cssText='font-size:19px;display:block;margin-bottom:7px';
  const quantity=document.createElement('p');quantity.textContent='선택 포지션 '+qty+' BTC · 100% 지정가 청산';
  quantity.style.cssText='font-size:13px;color:#aac0d9;margin:0 0 10px';
  const percentLabel=document.createElement('label');
  percentLabel.textContent='지정가 청산 비중 (보유 포지션 기준)';
  percentLabel.style.cssText='display:block;font-size:13px;color:#b7cce4;margin-bottom:7px';
  const percentSelect=document.createElement('select');
  percentSelect.setAttribute('aria-label','지정가 청산 포지션 비중');
  percentSelect.style.cssText='width:100%;min-height:45px;border-radius:11px;background:#294364;color:#fff;border:1px solid #6281a4;padding:9px 12px;font-size:16px;margin-bottom:5px';
  for(const pct of [100,10,20,30,40,50,60,70,80,90]){
   const opt=document.createElement('option');opt.value=String(pct);
   opt.textContent=pct===100?'100% · 전량 청산':pct+'% · 부분 청산';
   percentSelect.append(opt);
  }
  percentSelect.value='100';
  const percentHint=document.createElement('div');
  percentHint.style.cssText='font-size:12px;color:#a8dacf;line-height:1.5;margin-bottom:14px';
  const updatePercent=()=>{
   const pct=Number(percentSelect.value);
   quantity.textContent='선택 포지션 '+qty+' BTC · '+pct+'% 지정가 청산';
   const rough=Number(qty)*pct/100;
   percentHint.textContent='선택 비중 '+pct+'% · 약 '+rough.toLocaleString('ko-KR',{maximumFractionDigits:8})+
    ' BTC 청산 (바이낸스 수량 단위에 맞춰 내림, 잔여 포지션 유지)';
  };
  percentSelect.addEventListener('change',updatePercent);
  updatePercent();
  const priceBox=document.createElement('div');
  priceBox.style.cssText='background:#0b1b30;border:1px solid #36506d;border-radius:12px;padding:13px 15px;margin-bottom:12px';
  const caption=document.createElement('div');caption.textContent='실시간 현재가 · 바이낸스 체결가';
  caption.style.cssText='font-size:12px;color:#aabed6;margin-bottom:6px';
  const live=document.createElement('strong');live.textContent='실시간 시세 연결 중…';
  live.style.cssText='font-size:24px;font-variant-numeric:tabular-nums;color:#55dcac;display:block';
  priceBox.append(caption,live);
  const label=document.createElement('label');label.textContent='청산 주문 지정가 (USDT)';
  label.style.cssText='display:block;font-size:13px;color:#b7cce4;margin-bottom:7px';
  const input=document.createElement('input');input.type='text';input.inputMode='decimal';input.autocomplete='off';
  input.style.cssText='font-size:22px;color:#fff;background:#294364;border:1px solid #567598;border-radius:12px;padding:12px 13px;width:100%;box-sizing:border-box;font-variant-numeric:tabular-nums';
  const info=document.createElement('div');info.textContent='현재가 자동 연동 · 가격을 수정하면 지정가 고정';
  info.style.cssText='font-size:11px;color:#afc6de;margin-top:7px;min-height:16px';
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin-top:16px';
  const now=document.createElement('button');now.type='button';now.textContent='현재가 적용';
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='취소';
  const accept=document.createElement('button');accept.type='button';accept.textContent='지정가 청산 확인';
  const switchAction=document.createElement('button');switchAction.type='button';
  switchAction.textContent=side==='SHORT'?'청산 및 롱 스위칭 전환':'청산 및 숏 스위칭 전환';
  for(const button of [now,cancel,accept,switchAction])button.style.cssText='flex:1 1 auto;padding:12px 8px;min-height:43px;color:#fff;background:#294363;border:1px solid #4b6b89;border-radius:10px;font-size:13px';
  accept.style.background='#146753';accept.style.borderColor='#40ad8d';
  switchAction.style.cssText='flex:1 1 100%;margin-top:24px;padding:14px 8px;min-height:52px;background:#234d72;border:1px solid #5886b2;border-radius:10px;color:#fff;font-size:13px;font-weight:700';
  actions.append(now,cancel,accept,switchAction);
  dialog.append(title,quantity,percentLabel,percentSelect,percentHint,priceBox,label,input,info,actions);
  overlay.append(dialog);document.body.append(overlay);
  let edited=false,closed=false;
  const snap=price=>(Math.round(price/tick)*tick).toFixed(digits);
 const makerSnap=price=>quickCloseLimitPrice(side,'POST_ONLY',{last:price},{tickSize:tick,minPrice:0,maxPrice:0},true);
  function paint(){
   const fresh=liveQuote.price>0&&Date.now()-liveQuote.at<=3500;
   live.textContent=fresh?liveQuote.price.toLocaleString('ko-KR',{minimumFractionDigits:1,maximumFractionDigits:2})+' USDT':'실시간 연결 확인 중…';
   live.style.color=fresh?'#55dcac':'#f5ba75';
   if(!edited&&fresh){input.value=makerSnap(liveQuote.price);info.textContent='Post Only 현재가 롱 +'+QUICK_CLOSE_OFFSET+' / 숏 −'+QUICK_CLOSE_OFFSET+' · 직접 수정하면 지정가 고정';}
  }
  function finish(value){
   if(closed)return;closed=true;
   document.removeEventListener('keydown',keyHandler,true);
   if(activeCloseEditor?.paint===paint)activeCloseEditor=null;
   overlay.remove();resolve(value);
  }
  const keyHandler=e=>{if(e.key==='Escape'){e.preventDefault();finish(null);}};
  document.addEventListener('keydown',keyHandler,true);
  input.addEventListener('input',()=>{edited=true;info.textContent='입력한 지정가 고정 · 실시간 현재가는 계속 표시';});
  now.onclick=()=>{if(!(liveQuote.price>0&&Date.now()-liveQuote.at<=3500)){info.textContent='실시간 연결 확인 후 다시 눌러 주세요';return;}edited=false;paint();};
  cancel.onclick=()=>finish(null);
  accept.onclick=()=>{const value=input.value.trim();if(!value){info.textContent='지정가를 입력하세요';return;}
   finish({price:value,percent:Number(percentSelect.value)});};
  switchAction.onclick=()=>{const value=input.value.trim();if(!value){info.textContent='전환 목표 가격을 입력하세요';return;}finish({switchPrice:!edited&&liveQuote.price>0&&Date.now()-liveQuote.at<=3500?snap(liveQuote.price):value});};
  activeCloseEditor={paint};
  if(initialPrice>0)input.value=makerSnap(initialPrice);
  paint();
 });
}
async function closeSelected(orderKind='LIMIT'){
 await run(async()=>{
  const selection=selected;
  if(!selection||!['LONG','SHORT'].includes(selection.side))
   throw Error('실제 LONG/SHORT 카드를 먼저 선택하세요');
  if(!['LIMIT','MARKET'].includes(orderKind))throw Error('지원하지 않는 청산 방식');
  const dual=await mode();
  const d=await signed('GET','/fapi/v3/positionRisk',{symbol});
  const positions=Array.isArray(d)?d:[d];
  const p=positions.find(p=>p.symbol===symbol&&p.positionSide===(dual?selection.side:'BOTH')&&Math.abs(Number(p.positionAmt))>0);
  if(!p)throw Error('실제 청산 대상 포지션 없음');
  const amount=Number(p.positionAmt),isLong=dual?selection.side==='LONG':amount>0;
  if((selection.side==='LONG')!==isLong)throw Error('선택 포지션 방향이 달라졌습니다.');
  const f=await filters(),lot=orderKind==='LIMIT'?f.lot:f.market;
  const qty=roundDown(Math.abs(amount),lot.stepSize);
  let closeQuantity=qty,closePercent=100;
  if(!(Number(qty)>0&&Math.abs(Number(qty)-Math.abs(amount))<1e-8))
   throw Error('청산 수량 필터 불일치 · 바이낸스에서 수량 확인');

  const exitSide=isLong?'SELL':'BUY',positionSide=dual?selection.side:'BOTH';
  // An already-open reduce-only close must not be duplicated (hedge can reject
  // or fill a second close independently). Ask user to cancel it first.
  const open=await signed('GET','/fapi/v1/openOrders',{symbol});
  if(!Array.isArray(open))throw Error('미체결 청산 주문 조회 실패');
  const otherClose=open.find(o=>o.symbol===symbol&&o.side===exitSide&&
   o.positionSide===positionSide&&(
    dual||o.reduceOnly===true||o.reduceOnly==='true'||o.closePosition===true));
  if(otherClose)throw Error('동일 방향 미체결 청산 주문 #'+otherClose.orderId+
   '이 있습니다. 거래내역에서 기존 청산 주문을 확인/취소하세요.');

  let price=null;
  if(orderKind==='LIMIT'){
   const tick=Number(f.price.tickSize);
   const digits=Math.min(8,(String(f.price.tickSize).split('.')[1]||'').length);
   if(!(tick>0))throw Error('지정가 호가 단위 조회 실패');
   const proposed=Number(p.markPrice)>0?Number(p.markPrice):Number(selection.mark);
   const defaultPrice=proposed>0?(Math.round(proposed/tick)*tick).toFixed(digits):'';
   const typed=await chooseLiveClosePrice(selection.side,qty,Number(defaultPrice),tick,digits);
   if(typed===null)return;
   const switchRequested=typeof typed==='object'&&typeof typed.switchPrice==='string';
   const chosenPrice=switchRequested?typed.switchPrice:
    typeof typed==='object'&&typeof typed.price==='string'?typed.price:typed;
   if(!switchRequested){
    const percentage=typeof typed==='object'?Number(typed.percent):100;
    if(!Number.isInteger(percentage)||percentage<10||percentage>100||percentage%10!==0)
     throw Error('청산 비중은 10% 단위로 10~100% 중에서 선택하세요');
    closePercent=percentage;
    if(closePercent<100){
     closeQuantity=roundDown(Math.abs(amount)*closePercent/100,lot.stepSize);
     if(!(Number(closeQuantity)>0&&Number(closeQuantity)>=Number(lot.minQty)&&
       Number(closeQuantity)<=Number(lot.maxQty)))
      throw Error('선택한 '+closePercent+'%는 바이낸스 최소 청산 수량 '+
       lot.minQty+' BTC보다 작거나 허용 수량을 초과합니다. 비중을 높여 주세요.');
    }
   }
   // iOS prompts can include grouping commas and surrounding whitespace.
   // Validate a numeric USDT price, never silently interpret extra text or currency units.
   const cleanPrice=chosenPrice.trim().replace(/,/g,'').replace(/\s+/g,'');
   if(!/^\d+(?:\.\d+)?$/.test(cleanPrice))
    throw Error('지정가는 숫자로 입력하세요. 예: 79650.5 USDT');
   const n=Number(cleanPrice),steps=Math.round(n/tick);
   if(!Number.isFinite(n)||n<=0||steps<1||Math.abs(n-steps*tick)>Math.max(1e-8,tick*1e-6))
    throw Error('바이낸스 지정가 호가 단위 '+f.price.tickSize+' USDT에 맞게 입력하세요');
   price=(steps*tick).toFixed(digits);
   if(Number(f.price.minPrice)>0&&Number(price)<Number(f.price.minPrice)||
      Number(f.price.maxPrice)>0&&Number(price)>Number(f.price.maxPrice))
    throw Error('거래소 지정가 허용 범위를 벗어났습니다');
   if(switchRequested){
    if(typeof window.btcOpenSwitch!=='function')
     throw Error('스위칭 설정 모듈을 확인하지 못했습니다. 주문은 실행되지 않았습니다');
    // Open the existing live switch setup; do not place a LIMIT close order.
    window.btcOpenSwitch(selection,Number(price));
    return;
   }
  }
  // The explicit LIMIT editor's "지정가 청산" action is the final user
  // approval. No additional browser confirm; keep exchange revalidation,
  // duplicate-order guard, and the existing run() submission lock.
  // Preserve an explicit confirm for MARKET close requests.
  if(orderKind==='MARKET'&&!confirm(
   'BTCUSDT '+selection.side+' 포지션 '+qty+' BTC 시장가 전량 청산 요청을 전송할까요?\n체결가는 현재 가격과 다를 수 있습니다.'
  ))return;

  // The price dialog may have remained open while the exchange position changed.
  // Check the exact position amount again before submitting a closing order.
  const finalData=await signed('GET','/fapi/v3/positionRisk',{symbol});
  const finalRows=Array.isArray(finalData)?finalData:[finalData];
  const finalPosition=finalRows.find(x=>x.symbol===symbol&&x.positionSide===positionSide&&Math.abs(Number(x.positionAmt))>0);
  if(!finalPosition||Math.abs(Math.abs(Number(finalPosition.positionAmt))-Number(qty))>1e-8)
   throw Error('청산창을 여는 동안 보유 수량이 바뀌었습니다. 다시 조회 후 시도하세요.');
  if(!(Number(closeQuantity)>0&&Number(closeQuantity)<=Math.abs(Number(finalPosition.positionAmt))+1e-8))
   throw Error('청산 비중 수량이 현재 포지션을 초과합니다. 주문을 보내지 않았습니다.');
  if(orderKind==='LIMIT'&&closePercent<100&&Number(closeQuantity)*Number(price)<f.minNotional)
   throw Error('부분 청산 주문금액이 거래소 최소 주문금액 '+fmt(f.minNotional)+
    ' USDT 미만입니다. 비중을 높여 주세요.');
  const id='btcClose'+Date.now()+Math.floor(Math.random()*10000);
  const order={symbol,side:exitSide,positionSide,type:orderKind,quantity:closeQuantity,
   newClientOrderId:id,newOrderRespType:'RESULT'};
  if(!dual)order.reduceOnly='true';
  if(orderKind==='LIMIT'){order.price=price;order.timeInForce='GTX';}
 const closeApi=cred();
 const closeBook=order.timeInForce==='GTX'?await manualEntryReadBook():null;
 const beforeClose=closeBook?()=>{if(!visible()||!sameApi(closeApi,cred()))throw Error('청산 계좌 또는 창 변경 · 주문 미전송');manualEntryCheckBookAge(closeBook);quickCloseValidateMaker(selection.side,Number(order.price),closeBook);}:null;
 if(beforeClose)beforeClose();
  let res;
  try{res=await signed('POST','/fapi/v1/order',order,beforeClose);}
  catch(e){
 if(e?.notSent===true)throw e;
   if(order.timeInForce==='GTX'&&String(e?.message||'').includes('-5022'))
    throw Error('호가가 바뀌어 Post Only 청산 주문이 거절됐어요. 가격을 다시 확인해 주세요.');
   try{res=await signed('GET','/fapi/v1/order',{symbol,origClientOrderId:id});}
   catch(_){throw Error('청산 주문 응답 미확정 · 바이낸스에서 ID '+id+'를 확인하세요. '+e.message);}
  }
  const status=String(res?.status||'UNKNOWN'),filled=Number(res?.executedQty||0);
  message((orderKind==='LIMIT'?'지정가 '+closePercent+'%':'시장가 전량')+' 청산 주문 #'+res.orderId+' · '+status+
    ' · 체결 '+(Number.isFinite(filled)?filled:0)+' / '+closeQuantity+' BTC\n'+
    (status==='FILLED'?'체결 보고됨 · 잔여 포지션 재조회':
     orderKind==='LIMIT'?'미체결/부분체결 시 거래내역에서 대기 주문을 확인하거나 개별 취소하세요.':
     '체결 상태 및 잔여 포지션을 다시 확인하세요.'));
  $('realAccountRefresh')?.click();
  void updateOpenOrders();
 });
}
document.addEventListener('btc:real-close-requested',e=>{
 const requested=e.detail;
 if(!requested||!['LONG','SHORT'].includes(requested.side)||busy)return;
 selected=requested;
 void closeSelected('LIMIT');
});
async function cancelOrders(){
 await run(async()=>{
  const normal=await signed('GET','/fapi/v1/openOrders',{symbol});
  const algo=await signed('GET','/fapi/v1/openAlgoOrders',{symbol}).catch(()=>null);
  if(!Array.isArray(normal))throw Error('일반 미체결 주문 응답 오류');
  if(algo!==null&&!Array.isArray(algo?.orders)&&!Array.isArray(algo))throw Error('조건부 주문 응답 오류');
  const algoOrders=Array.isArray(algo)?algo:algo?.orders||[];
  if(!normal.length&&!algoOrders.length){message('실제 미체결 주문 0건 · 일반/조건부 주문 확인'+(algo===null?' (조건부 조회 실패)':''));return;}
  if(!confirm('BTCUSDT 실제 미체결 일반 '+normal.length+'건'+(algo===null?' · 조건부 주문은 조회 불가':', 조건부 '+algoOrders.length+'건')+'을 모두 취소할까요?\n손절/익절 주문도 취소될 수 있습니다.'))return;
  let normalResult='없음',algoResult=algo===null?'조회 불가':'없음';
  if(normal.length){try{await signed('DELETE','/fapi/v1/allOpenOrders',{symbol});normalResult='취소 요청 수락';}catch(e){normalResult='취소 실패/확인 필요: '+e.message;}}
  if(algoOrders.length){try{await signed('DELETE','/fapi/v1/algoOpenOrders',{symbol});algoResult='취소 요청 수락';}catch(e){algoResult='취소 실패/확인 필요: '+e.message;}}
  message('BTCUSDT 실전 주문 취소 · 일반: '+normalResult+' · 조건부: '+algoResult+'\n잔여 주문은 바이낸스에서 다시 확인하세요.');
  $('realAccountRefresh')?.click();
 });
}
// Reuse the v61 expandable trade-history area; no extra trading dashboard.
const historyContent=$('page-history')?.querySelector('.paper-history-content');
const orderList=document.createElement('div');
orderList.id='realOpenOrdersList';
orderList.setAttribute('aria-live','polite');
orderList.style.cssText='margin:10px 0 14px';
if(historyContent){
 const oldPending=$('manualPendingHistory');
 if(oldPending)oldPending.insertAdjacentElement('beforebegin',orderList);
 else historyContent.prepend(orderList);
}
// App-only foreground switch watch: show next to the exchange pending orders
// but NEVER mislabel it as an order accepted by Binance.
const switchWatchList=document.createElement('div');
switchWatchList.id='realSwitchWatchPending';
switchWatchList.style.cssText='margin:8px 0 12px';
if(historyContent)historyContent.insertBefore(switchWatchList,orderList);
function renderSwitchWatch(){
 const p=window.btcLiveSwitchSnapshot?.();
 switchWatchList.replaceChildren();
 if(!p)return;
 const card=document.createElement('div');
 card.style.cssText='padding:10px 12px;border:1px solid '+(p.state==='ARMED'?'#c4a65e':'#67778f')+';background:#172a3d;border-radius:10px;line-height:1.6';
 const title=document.createElement('div');
 title.style.cssText='font-size:13px;font-weight:750;color:'+(p.state==='ARMED'?'#ffd166':'#b5c3d5');
 title.textContent='↔ 스위칭 감시 '+(p.state==='ARMED'?'적용 중':p.state==='PAUSED'?'중지': '확인 필요')+' · '+p.side+' → '+p.opposite;
 const details=document.createElement('div');
 details.style.cssText='font-size:12px;color:#dce6f2;overflow-wrap:anywhere';
 details.textContent='목표 '+fmt(p.price)+' USDT · 반대방향 신규 '+
  (p.qtyMode==='balance'?'청산 후 확정 손익 포함 사용 가능 잔고 '+p.balancePct+'%로 수량 계산':
   fmt(p.newQty)+' BTC');
 const note=document.createElement('div');
 note.style.cssText='font-size:11px;color:#c6ad7a';
 note.textContent=p.state==='ARMED'?
  '앱 내부 가격 감시 · 바이낸스 미체결 주문 아님 · 앱 활성 중에만 작동':
  '이전 스위칭 상태 확인 중 · 바이낸스 포지션/미체결 주문 조회 후 자동 정리';
 card.append(title,details,note);
 if(['ARMED','PAUSED'].includes(p.state)){const cancel=document.createElement('button');cancel.type='button';cancel.textContent='스위칭 예약 취소';cancel.style.cssText='margin-top:8px;padding:8px 12px;font-size:12px';cancel.onclick=()=>{if(!confirm('스위칭 예약 감시를 취소할까요? 기존 거래소 주문은 유지됩니다.'))return;const result=window.btcCancelChartSwitchWatch?.();if(!result?.ok)alert(result?.reason||'예약 취소 상태 확인 필요');};card.append(cancel);}
 if(p.state!=='ARMED'&&p.message){
  const status=document.createElement('div');status.style.cssText='font-size:11px;color:#efc9ba';
  status.textContent=p.message;card.append(status);
 }
 switchWatchList.append(card);
}
document.addEventListener('btc:live-switch-state',renderSwitchWatch);
renderSwitchWatch();
let listedOrders=null,orderListError='',orderCancelBusy=false,orderReadGeneration=0;
let orderListAt=0,orderListApi=null,orderReadTask=null,orderReadRequestedAt=0,orderReadRetryAt=0,orderReadQueued=false;
document.addEventListener('btc:real-account-cleared',()=>{
 orderReadGeneration++;orderListAt=0;orderListApi=null;listedOrders=null;orderListError='';orderReadRequestedAt=0;orderReadRetryAt=0;orderReadQueued=false;
});
let reservationLevels=[],reservationAt=0;
function reservationLevelsFromOrders(orders,records){
 const result=[];
 if(!Array.isArray(orders))return result;
 for(const side of ['LONG','SHORT']){
  const entries=Array.isArray(records?.[side])?records[side]:[];
  for(const order of orders){
   if(!reservationEditEligible(order)||order.side!==(side==='LONG'?'BUY':'SELL'))continue;
   const id=String(order.orderId),index=entries.findIndex(e=>String(e?.id)===id);
   const price=Number(order.price),quantity=Number(order.origQty),filled=Number(order.executedQty||0);
   if(!(Number(order.orderId)>0)||!Number.isFinite(price)||!Number.isFinite(quantity)||!Number.isFinite(filled)||filled<0)continue;
   const clientId=String(order.clientOrderId||'');
   // The live exchange order is authoritative for price/status, even when
   // local reservationPrice/protection metadata was not saved or restored.
   const manualEntry=/^btcPwa\d+$/.test(clientId),autoEntry=clientId.startsWith('hnAutoE');
   const knownEntry=index>=0||manualEntry||autoEntry;
   // A hedge-mode opening direction is unambiguous. Unknown one-way
   // orders can instead be closing/reversing, so do not label them entry.
   if(!knownEntry&&order.positionSide!==side)continue;
   // Keep chart editing for the existing app-owned reservation flow only.
   // Other verified opening orders may be displayed without gaining controls.
   const originalEditable=index>=0&&Number(entries[index]?.reservationPrice)>0;
   const editable=originalEditable||manualEntry||index>=0&&!autoEntry&&!entries[index]?.autoStage;
   result.push({id,side,price,stage:index>=0?index+1:0,...(editable?{}:{readOnly:true})});
  }
 }
 return result;
}
function publishReservationLevels(orders){
 const next=reservationLevelsFromOrders(orders,stageRecords()),changed=JSON.stringify(next)!==JSON.stringify(reservationLevels);
 reservationLevels=next;reservationAt=Date.now();
 if(changed)document.dispatchEvent(new Event('btc:real-reservation-levels'));
}
function clearReservationLevels(){const changed=reservationLevels.length>0;reservationLevels=[];reservationAt=0;if(changed)document.dispatchEvent(new Event('btc:real-reservation-levels'));}
window.btcRealReservationLevels=()=>credentialsSafeSilent()&&Date.now()-reservationAt<=15000?reservationLevels:[];
document.addEventListener('btc:real-account-cleared',clearReservationLevels);
setInterval(()=>{if(reservationLevels.length&&Date.now()-reservationAt>15000)clearReservationLevels();},1000);
function formatOpenOrder(o){
 const side=o.positionSide==='LONG'?'롱 LONG':o.positionSide==='SHORT'?'숏 SHORT':o.side==='BUY'?'롱 BUY':'숏 SELL';
 const remaining=Math.max(0,Number(o.origQty)-Number(o.executedQty));
 return {side,remaining,price:Number(o.price),qty:Number(o.origQty)};
}
function showOpenOrders(orders,error=''){
 if(error){
  orderListError=error;orderListAt=0;
  clearReservationLevels();
  orderList.textContent='실제 미체결 주문 조회 실패 · 마지막 목록은 최신 정보가 아닙니다. '+error;
  return;
 }
 orderListError='';
 listedOrders=orders;orderListAt=Date.now();orderListApi=cred();
 publishReservationLevels(orders);
 orderList.replaceChildren();
 const title=document.createElement('div');
 title.style.cssText='font-size:13px;font-weight:750;color:#dbe7f8;margin:5px 0 9px';
 title.textContent='실제 BTCUSDT 미체결 주문 · '+orders.length+'건';
 orderList.append(title);
 if(!orders.length){
  const empty=document.createElement('p');empty.className='muted';
  empty.textContent='현재 일반 미체결 주문이 없습니다. (조건부·Algo 주문은 별도)';
  orderList.append(empty);return;
 }
 for(const o of orders){
  if(o.symbol!==symbol||!Number.isSafeInteger(Number(o.orderId)))continue;
  const details=formatOpenOrder(o);
  const row=document.createElement('div');
  row.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 5px;border-bottom:1px solid #314665';
  const info=document.createElement('div');
  info.style.cssText='font-size:12px;min-width:0;line-height:1.6;overflow-wrap:anywhere';
  const heading=document.createElement('b');
  heading.textContent=details.side+' · '+o.type+' · '+String(o.status||'미체결');
  heading.style.color=o.side==='BUY'?'#4ed6a6':'#ff869b';
  const description=document.createElement('div');
  description.textContent='주문 #'+o.orderId+' · '+fmt(details.remaining)+' / '+fmt(details.qty)+' BTC 남음 · '+fmt(details.price)+' USDT';
  info.append(heading,description);
  const cancel=document.createElement('button');
  cancel.type='button';cancel.textContent='개별 취소';
  cancel.disabled=orderCancelBusy||!!orderListError;
  cancel.style.cssText='flex-shrink:0;padding:8px 10px;font-size:12px';
  cancel.onclick=()=>void cancelSingleOrder(o.orderId);
  const actions=document.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px;flex-shrink:0;max-width:42%';
  if(reservationEditEligible(o)){
   const edit=document.createElement('button');edit.type='button';edit.textContent='수정';
   edit.style.cssText='padding:8px 10px;font-size:12px';edit.disabled=orderCancelBusy||busy;
   edit.onclick=()=>void openReservationPriceEditor([String(o.orderId)]);actions.append(edit);
  }
  actions.append(cancel);row.append(info,actions);orderList.append(row);
 }
}
async function fetchOpenOrders(){
 const data=await signed('GET','/fapi/v1/openOrders',{symbol});
 if(!Array.isArray(data)||data.some(o=>o?.symbol!==symbol||!Number.isSafeInteger(Number(o.orderId))))
  throw Error('바이낸스 미체결 주문 데이터 확인 실패');
 return data;
}
// One signed GET at a time. A confirmed order action invalidates an older
// in-flight read and schedules a fresh one, rather than showing false "none".
function updateOpenOrders(force=true){
 const api=cred(),now=Date.now();
 if(!api?.apiKey||!api?.apiSecret||orderCancelBusy)return Promise.resolve(false);
 if(orderReadTask){if(force){orderReadQueued=true;orderReadGeneration++;orderListAt=0;}return orderReadTask;}
 if(now<orderReadRetryAt||(!force&&now-orderReadRequestedAt<(quadMonitorVisible()?2000:5000)))return Promise.resolve(false);
 if(force)orderListAt=0;
 const generation=++orderReadGeneration;orderReadRequestedAt=now;
 const task=(async()=>{
  try{
   const data=await fetchOpenOrders();
   if(generation===orderReadGeneration&&!orderCancelBusy&&sameApi(api,cred())){showOpenOrders(data);orderReadRetryAt=0;return true;}
  }catch(e){
   if(generation===orderReadGeneration&&!orderCancelBusy&&sameApi(api,cred())){
    const reason=String(e?.message||e);showOpenOrders([],reason);
    orderReadRetryAt=Date.now()+(/429|418|-1003/.test(reason)?60000:5000);
   }
  }
  return false;
 })();
 orderReadTask=task;
 void task.finally(()=>{if(orderReadTask===task){orderReadTask=null;if(orderReadQueued){orderReadQueued=false;void updateOpenOrders(true);}}});
 return task;
}
// Only opening LIMIT orders, never reduce-only/closing/conditional orders.
function reservationEditEligible(o){
 return !!o&&o.symbol===symbol&&o.type==='LIMIT'&&['NEW','PARTIALLY_FILLED'].includes(o.status)&&
 ['BUY','SELL'].includes(o.side)&&
 (o.positionSide==='BOTH'||o.positionSide===(o.side==='BUY'?'LONG':'SHORT'))&&
 o.reduceOnly!==true&&o.reduceOnly!=='true'&&o.closePosition!==true&&o.closePosition!=='true'&&
 Number.isSafeInteger(Number(o.orderId))&&Number(o.price)>0&&Number(o.origQty)>Number(o.executedQty||0);
}
let reservationEditorOpen=false;
window.btcReservationEditorOpen=()=>reservationEditorOpen;
function reservationRecord(order,records=stageRecords()){
 const side=order.side==='BUY'?'LONG':'SHORT';
 return (records[side]||[]).find(x=>String(x.id)===String(order.orderId))||null;
}
function reservationProtectionTargets(order,record){
 if(!record)return null;
 const entry=Number(order.price),sign=order.side==='BUY'?1:-1;
 if(Number(record.tpPrice)>0&&Number(record.slPrice)>0)return {tpPrice:Number(record.tpPrice),slPrice:Number(record.slPrice)};
 const stop=Number(record.stop),rr=Number(record.rr),lev=Number(record.leverage);
 const sl=record.roiMode===true?stop/lev:stop;
 const tp=record.roiMode===true?rr/lev:stop*rr;
 if(![entry,sl,tp].every(x=>Number.isFinite(x)&&x>0))return null;
 const tpPrice=entry*(1+sign*tp/100),slPrice=entry*(1-sign*sl/100);
 return tpPrice>0&&slPrice>0?{tpPrice,slPrice}:null;
}
function reservationProtectionEditAllowed(order,record){
 // Only the app's own not-yet-filled entry has a local protection plan.
 // An existing position's exchange protection must be edited separately.
 return !!record&&order.status==='NEW'&&Number(order.executedQty||0)===0;
}
function reservationEditDialog(orders,records,preview,tick){
 return new Promise(resolve=>{
  const overlay=document.createElement('div');overlay.style.cssText='position:fixed;inset:0;z-index:101000;background:rgba(3,9,19,.86);display:flex;align-items:center;justify-content:center;padding:14px';
  const panel=document.createElement('div');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.style.cssText='width:min(100%,440px);max-height:90dvh;overflow:auto;background:#14263e;border:1px solid #6486aa;border-radius:14px;padding:16px;color:#e7f3ff';
  const title=document.createElement('h3');title.textContent='예약진입 · 익절/손절 수정';
  const select=document.createElement('select');select.style.cssText='width:100%;font-size:16px;margin:8px 0;padding:8px';
  for(const o of orders){const opt=document.createElement('option');opt.value=String(o.orderId);opt.textContent=(o.side==='BUY'?'LONG':'SHORT')+' · '+fmt(o.price)+' USDT · #'+o.orderId;select.append(opt);}
  const detail=document.createElement('p');
  const field=(name)=>{
   const label=document.createElement('label');label.style.cssText='display:block;font-size:12px;margin:8px 0;color:#c5d7e9';label.textContent=name;
   const input=document.createElement('input');input.type='number';input.inputMode='decimal';input.step='any';input.min='0';input.style.cssText='display:block;width:100%;font-size:16px;padding:9px;box-sizing:border-box';input.setAttribute('aria-label',name);
   label.append(input);return {label,input};
  };
  const entry=field('예약 진입 가격 (USDT)'),tp=field('익절 목표 가격 (USDT)'),sl=field('손절 목표 가격 (USDT)');
  const protectionNote=document.createElement('p');protectionNote.style.cssText='font-size:12px;color:#9adac8';
  const note=document.createElement('p');note.style.cssText='font-size:12px;color:#f5cd91';note.textContent='주문 방향과 총수량 유지. 지정가 변경 시 주문 우선순위가 바뀌거나 Post Only 주문이 취소될 수 있습니다.';
  const error=document.createElement('p');error.style.color='#ff819b';
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:8px';
  const yes=document.createElement('button'),no=document.createElement('button');yes.type=no.type='button';yes.textContent='수정 확인';no.textContent='닫기';yes.style.cssText='flex:1;background:#126c58;color:white;padding:10px';
  let finished=false,initialTp='',initialSl='',initialRecord=null;
  const finish=v=>{if(finished)return;finished=true;overlay.remove();document.removeEventListener('keydown',onKey,true);resolve(v);};
  const onKey=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(null);}};
  const snap=v=>String(Number((Math.round(v/tick)*tick).toFixed(8)));
  const sync=()=>{
   const o=orders.find(v=>String(v.orderId)===select.value);if(!o)return;
   entry.input.value=preview&&orders.length===1&&Number(o.price)===preview.original?snap(preview.price):String(o.price);
   detail.textContent='기존 '+fmt(o.price)+' USDT · 총 '+fmt(o.origQty)+' BTC · 미체결 '+fmt(Number(o.origQty)-Number(o.executedQty||0))+' BTC';
   initialRecord=reservationRecord(o,records);
   const targets=reservationProtectionTargets(o,initialRecord),allowed=reservationProtectionEditAllowed(o,initialRecord);
   initialTp=tp.input.value=targets?snap(targets.tpPrice):'';
   initialSl=sl.input.value=targets?snap(targets.slPrice):'';
   tp.input.disabled=sl.input.disabled=!allowed;
   protectionNote.textContent=allowed?'익절·손절을 수정하면 절대가격으로 저장합니다. 체결 전에는 거래소 보호주문이 없으며, 체결 후 앱의 기존 보호 관리가 적용됩니다.':initialRecord?'부분 체결된 예약입니다. 체결된 포지션의 익절·손절은 포지션 보호주문에서 변경하세요.':'이 앱의 예약 보호 기록이 없는 주문입니다. 지정가만 수정할 수 있습니다.';
   error.textContent='';
  };
  select.onchange=sync;no.onclick=()=>finish(null);yes.onclick=()=>{
   const o=orders.find(v=>String(v.orderId)===select.value),price=Number(entry.input.value);
   if(!o||!Number.isFinite(price)||price<=0){error.textContent='유효한 지정가를 입력하세요.';return;}
   const changed=!tp.input.disabled&&(tp.input.value!==initialTp||sl.input.value!==initialSl);
   const protection=changed?{tpPrice:Number(tp.input.value),slPrice:Number(sl.input.value)}:null;
   if(protection&&!(protection.tpPrice>0&&protection.slPrice>0)){error.textContent='익절·손절 가격을 모두 입력하세요.';return;}
   if(price===Number(o.price)&&!changed){error.textContent='변경할 진입가 또는 익절·손절 가격을 입력하세요.';return;}
   finish({order:o,price,protection,record:initialRecord});
  };
  actions.append(yes,no);panel.append(title,select,detail,entry.label,tp.label,sl.label,protectionNote,note,error,actions);overlay.append(panel);document.body.append(overlay);document.addEventListener('keydown',onKey,true);sync();
 });
}
function validatedReservationPrices(chosen,target,record,f){
 const tick=Number(f.price.tickSize),digits=Math.min(8,(String(f.price.tickSize).split('.')[1]||'').length);
 if(!(tick>0))throw Error('호가 단위 확인 실패 · 수정 미전송');
 const checked=(value,label)=>{
  const rounded=Number((Math.round(value/tick)*tick).toFixed(digits));
  if(!(rounded>0)||Math.abs(rounded-value)>tick*1e-6||
   (Number(f.price.minPrice)>0&&rounded<Number(f.price.minPrice))||(Number(f.price.maxPrice)>0&&rounded>Number(f.price.maxPrice)))
   throw Error(label+' · 거래소 호가 단위 '+tick+' 및 허용 가격 확인 필요 · 수정 미전송');
  return rounded;
 };
 const price=checked(chosen.price,'진입가'),side=target.side==='BUY'?'LONG':'SHORT';
 let protection=null;
 if(chosen.protection){
  if(!reservationProtectionEditAllowed(target,record))throw Error('이미 체결되었거나 예약 보호 기록 없음 · 수정 미전송');
  const tpPrice=checked(chosen.protection.tpPrice,'익절'),slPrice=checked(chosen.protection.slPrice,'손절');
  const sign=side==='LONG'?1:-1,tpPercent=sign*(tpPrice/price-1)*100,slPercent=sign*(1-slPrice/price)*100;
  if(!(tpPercent>0&&tpPercent<=99&&slPercent>=.05-1e-9&&slPercent<=10+1e-9))
   throw Error('익절·손절 방향 또는 손절 변동률(0.05~10%) 확인 필요 · 수정 미전송');
  protection={tpPrice,slPrice,tpPercent,slPercent,stop:slPercent,rr:tpPercent/slPercent,roiMode:false};
 }else if(record&&Number(record.tpPrice)>0&&Number(record.slPrice)>0&&
 !(side==='LONG'?Number(record.slPrice)<price&&price<Number(record.tpPrice):Number(record.tpPrice)<price&&price<Number(record.slPrice)))
  throw Error('기존 익절·손절 가격 범위를 벗어났습니다. 보호가격도 함께 수정하세요.');
 return {price,side,digits,protection,priceChanged:price!==Number(target.price)};
}
function saveReservationEdit(accountId,order,plan,expectedRecord){
 const all=JSON.parse(localStorage.getItem(stageLedgerKey)||'{}');
 const item=all[accountId]?.[plan.side]?.find(x=>String(x.id)===String(order.orderId));
 if(!item||JSON.stringify(item)!==JSON.stringify(expectedRecord))throw Error('예약 보호 기록 변경 또는 저장 실패 · 바이낸스 주문 상태 확인 필요');
 if(Number(item.reservationPrice)>0||plan.protection)item.reservationPrice=plan.price;
 if(plan.protection)Object.assign(item,plan.protection);
 localStorage.setItem(stageLedgerKey,JSON.stringify(all));
}
async function openReservationPriceEditor(ids,preview=null){
 if(reservationEditorOpen||orderCancelBusy||busy||!credentialsSafeSilent())return;
 reservationEditorOpen=true;orderCancelBusy=true;
 const accountId=stageAccountId();
 let sent=false,ownProtectionLock=false;
 try{
  const before=await fetchOpenOrders(),orders=before.filter(o=>ids.includes(String(o.orderId))&&reservationEditEligible(o));
  if(!orders.length){showOpenOrders(before);alert('수정 가능한 미체결 진입 주문이 없습니다.');return;}
  if(preview&&(orders.length!==1||Number(orders[0].price)!==preview.original))throw Error('예약 가격이 변경되었습니다. 다시 선택하세요.');
  const f=await filters(),tick=Number(f.price.tickSize);
  if(!(tick>0))throw Error('호가 단위 확인 실패');
  const chosen=await reservationEditDialog(orders,stageRecords(),preview,tick);if(!chosen)return;
  if(accountId!==stageAccountId()||!credentialsSafeSilent()||busy)throw Error('계좌 또는 주문 상태 변경 · 수정 미전송');
  const latest=await fetchOpenOrders(),target=latest.find(o=>String(o.orderId)===String(chosen.order.orderId));
  if(!reservationEditEligible(target)||['price','origQty','executedQty','side','positionSide','timeInForce','status'].some(k=>String(target[k])!==String(chosen.order[k])))throw Error('주문 상태가 변경되었습니다. 최신 목록에서 다시 확인하세요. 수정 미전송');
  const record=reservationRecord(target);
  if(JSON.stringify(record)!==JSON.stringify(chosen.record))throw Error('예약 보호 설정이 변경되었습니다. 다시 확인하세요.');
  const plan=validatedReservationPrices(chosen,target,record,f);
  if(accountId!==stageAccountId()||!credentialsSafeSilent()||busy)throw Error('계좌 상태 변경 · 수정 미전송');
  // Never pause the existing protection manager while the user types.
  // Lock only the short commit phase and defer if a protection read/write is already running.
  if(plan.protection){
   if(window.btcProtectionEditBusy===true||window.btcManualProtectionRunning?.())throw Error('보호주문 확인 중 · 잠시 후 다시 시도하세요.');
   window.btcProtectionEditBusy=true;ownProtectionLock=true;
  }
  if(plan.priceChanged){
   sent=true;
   const response=await signed('PUT','/fapi/v1/order',{symbol,orderId:String(target.orderId),side:target.side,quantity:String(target.origQty),price:plan.price.toFixed(plan.digits)});
   if(String(response?.orderId)!==String(target.orderId)||Number(response.price)!==plan.price||!['NEW','PARTIALLY_FILLED','FILLED'].includes(response.status))throw Error('거래소 수정 결과 확인 필요');
  }
  if(record&&(plan.protection||plan.priceChanged&&Number(record.reservationPrice)>0)){
   if(accountId!==stageAccountId())throw Error('계좌 변경 · 보호 기록 미수정');
   saveReservationEdit(accountId,target,plan,record);
  }
  if(ownProtectionLock){window.btcProtectionEditBusy=false;ownProtectionLock=false;}
  const after=await fetchOpenOrders();showOpenOrders(after);
  const active=after.find(x=>String(x.orderId)===String(target.orderId));
  if(plan.protection)document.dispatchEvent(new CustomEvent('btc:manual-entry-placed',{detail:{side:plan.side,orderId:String(target.orderId)}}));
  alert(active&&Number(active.price)===plan.price&&Number(active.executedQty||0)===0?
   '예약진입 수정 확인 · '+fmt(plan.price)+' USDT'+(plan.protection?' · 예약 익절 '+fmt(plan.protection.tpPrice)+' / 손절 '+fmt(plan.protection.slPrice):''):
   '수정 처리 후 주문 체결 또는 상태 변경 · 바이낸스에서 현재 포지션과 보호주문을 확인하세요.');
 }catch(e){
  if(sent){try{showOpenOrders(await fetchOpenOrders());}catch(_){clearReservationLevels();}}
  alert((sent?'수정 요청 결과 확인 필요 · 바이낸스에서 확인 후 재시도하세요. ':'')+String(e?.message||e));
 }finally{if(ownProtectionLock)window.btcProtectionEditBusy=false;reservationEditorOpen=false;orderCancelBusy=false;void updateOpenOrders();}
}
window.btcOpenReservationPriceEditor=(ids,preview)=>void openReservationPriceEditor(ids,preview);
// Quad window uses the existing confirmed single-order cancellation path.
function quadEntryOrders(){return (listedOrders||[]).filter(reservationEditEligible);}
window.btcQuadOrderView=()=>{
 const locked=!credentialsSafeSilent(),valid=sameApi(orderListApi,cred())&&Array.isArray(listedOrders)&&orderListAt>0;
 const status=locked?'locked':orderCancelBusy?'loading':orderListError?'error':!valid?'loading':Date.now()-orderListAt>7000?'stale':'ready';
 return {entry:entryResult.textContent,message:result?.textContent||'',status,at:valid?orderListAt:0,error:status==='error'?orderListError:'',count:status==='ready'?listedOrders.length:null,
  orders:status==='ready'?quadEntryOrders().map(o=>({id:String(o.orderId),side:o.positionSide==='BOTH'?(o.side==='BUY'?'LONG':'SHORT'):o.positionSide,price:o.price,remaining:Math.max(0,Number(o.origQty)-Number(o.executedQty||0))})):[]};
};
window.btcQuadCancelEntry=(id,host)=>{if(window.btcQuadOrderView().status==='ready'&&quadEntryOrders().some(o=>String(o.orderId)===String(id)))void cancelSingleOrder(id,host);};
async function cancelSingleOrder(orderId,host=null){
 if(orderCancelBusy||busy||orderListError)return;
 const cancelApi=cred();
 // Recheck the order directly before asking for permission to cancel it.
 orderCancelBusy=true;
 const generation=++orderReadGeneration;
 try{
  const before=await fetchOpenOrders();
  if(!sameApi(cancelApi,cred())||host?.closed)return;
  const target=before.find(o=>String(o.orderId)===String(orderId));
  if(!target){showOpenOrders(before);return;}
  const details=formatOpenOrder(target);
  if(host?.closed||!(host||window).confirm('바이낸스 실제 주문 #'+orderId+'만 취소할까요?\n'+details.side+' · '+fmt(details.remaining)+' BTC · '+target.type+' @ '+fmt(details.price)+' USDT\n다른 주문은 유지됩니다.')){showOpenOrders(before);return;}
  if(!sameApi(cancelApi,cred())||host?.closed)return;
  orderList.textContent='바이낸스 주문 #'+orderId+' 개별 취소 요청 중…';
  let response=null,requestError=null;
  try{response=await signed('DELETE','/fapi/v1/order',{symbol,orderId:String(orderId)});}
  catch(e){requestError=e;}
  // A timeout or CORS error does not tell us whether Binance canceled the order.
  let after=null;
  try{after=await fetchOpenOrders();}catch(e){
   orderList.textContent='취소 결과 미확정 · 주문 #'+orderId+' · 바이낸스 앱에서 주문 상태를 확인하세요. '+String(e?.message||e);
   return;
  }
  if(generation!==orderReadGeneration||!sameApi(cancelApi,cred()))return;
  showOpenOrders(after);
  const stillOpen=after.some(o=>String(o.orderId)===String(orderId));
  const text=stillOpen?'취소 미완료 또는 응답 지연 · 주문 #'+orderId+'가 아직 미체결 목록에 있습니다.':
   requestError?'주문 #'+orderId+'가 미체결 목록에서 사라졌습니다. 취소 여부와 체결 여부는 바이낸스 거래내역에서 확인하세요.':
   response?.status==='CANCELED'?'주문 #'+orderId+' 실제 취소 확인 (CANCELED)':
   '주문 #'+orderId+'가 미체결 목록에서 사라졌습니다. 최종 상태는 바이낸스에서 확인하세요.';
  const note=document.createElement('p');note.className='muted';note.style.cssText='font-size:11px;line-height:1.6';
  note.textContent=text;orderList.append(note);
 }catch(e){
  orderList.textContent='개별 취소를 진행할 수 없습니다 · '+String(e?.message||e);
 }finally{
  orderCancelBusy=false;
  // Restore per-order state immediately after the confirmed action.
  void updateOpenOrders(true);
 }
}
if(historyContent){
 orderList.textContent='실제 미체결 주문 조회 전 · API 잠금 해제 후 자동 갱신';
}

let lastOrdersStatus=0;
async function refreshLoop(){
 if(!visible()||refreshBusy||busy||!credentialsSafeSilent())return;
 refreshBusy=true;
 try{
  $('realAccountRefresh')?.click();
  // Keep calls sequential and skip overlapping requests; app suspension stops timers.
  // Ask the history module to refresh at its own safe interval.
  // Do not click the manual full-history button every five seconds.
  document.dispatchEvent(new Event('btc:history-auto-refresh'));
  if(Date.now()-lastOrdersStatus>5000){
   await updateOpenOrders(false);
   lastOrdersStatus=Date.now();
   const note=$('realAccountUpdated');
   if(note&&Array.isArray(listedOrders)&&!orderListError)note.title='BTCUSDT 일반 미체결 '+listedOrders.length+'건 · '+new Date().toLocaleTimeString('ko-KR');
  }
 }catch(e){console.warn('실계좌 자동 조회 실패:',e.message)}
 finally{refreshBusy=false;}
}
function credentialsSafeSilent(){const a=cred();return !!(a?.apiKey&&a?.apiSecret);}

// v267 fast close: direct tap is the final user action. No confirm/prompt.
// Never call an opening-side order: LIMIT/MARKET orders always target the
// existing confirmed position and One-way mode always sets reduceOnly.
const quickCloseLong=$('quickCloseLong'),quickCloseShort=$('quickCloseShort');
const quickCloseMethod=$('quickCloseMethod'),quickClosePercent=$('quickClosePercent'),quickCloseQuote=$('quickCloseQuote');
const quickCloseStatus=$('quickCloseStatus');
let quickCloseBusy=false,quickCloseUncertain=false,quickCloseQuoteBusy=false,quickCloseErrorAt=0;
let quickCloseBook={method:null,bid:NaN,ask:NaN,last:NaN,at:0},quickCloseTrack=null,quickCloseTrackBusy=false;
let quickCloseRiskSnapshot=null,quickCloseRiskBusy=false,quickCloseRiskRequestedAt=0,quickCloseRiskRetryAt=0,quadRiskError='';
function quickClosePositions(){
 // Prefer a fresh signed positionRisk snapshot to avoid stale UI/account events.
 if(quickCloseRiskSnapshot&&sameApi(quickCloseRiskSnapshot.api,cred())&&Date.now()-quickCloseRiskSnapshot.at<=12000)
  return quickCloseRiskSnapshot.positions;
 if(!account||Date.now()-Number(account.at)>60000)return [];
 return (account.positions||[]).map(p=>{
  const quantity=Number(p.amount),ps=String(p.side||'BOTH');
  if(!Number.isFinite(quantity)||Math.abs(quantity)<=1e-8)return null;
  const side=ps==='LONG'||ps==='SHORT'?ps:quantity>0?'LONG':'SHORT';
  return {side,positionSide:ps,amount:Math.abs(quantity)};
 }).filter(Boolean);
}
async function quickCloseRefreshPositions(){
 const api=cred(),now=Date.now();
 if(quickCloseRiskBusy||(!visible()&&!quadMonitorVisible())||!api?.apiKey||!api?.apiSecret||
  now<quickCloseRiskRetryAt||now-quickCloseRiskRequestedAt<(quadMonitorVisible()?3000:6500))return;
 quickCloseRiskBusy=true;quickCloseRiskRequestedAt=now;
 try{
  const rows=await signed('GET','/fapi/v3/positionRisk',{symbol});
  if(!sameApi(api,cred()))return;
  if(!Array.isArray(rows)||rows.some(p=>p?.symbol!==symbol||p.positionAmt==null||!Number.isFinite(Number(p.positionAmt))))throw Error('바이낸스 포지션 데이터 형식 오류');
  const positions=rows.filter(p=>p?.symbol===symbol&&
    Number.isFinite(Number(p.positionAmt))&&Math.abs(Number(p.positionAmt))>1e-8)
   .map(p=>({
    side:p.positionSide==='LONG'||p.positionSide==='SHORT'?p.positionSide:
     Number(p.positionAmt)>0?'LONG':'SHORT',
    positionSide:p.positionSide||'BOTH',
    amount:Math.abs(Number(p.positionAmt))
   }));
  quickCloseRiskSnapshot={at:Date.now(),positions,rows,api};quadRiskError='';quickCloseRiskRetryAt=0;
  quickCloseRender();
 }catch(e){
  if(!sameApi(api,cred()))return;
  quadRiskError=String(e?.message||e);quickCloseRiskRetryAt=Date.now()+(/429|418|-1003/.test(quadRiskError)?60000:5000);
  if(!account||Date.now()-Number(account.at)>60000)
   quickCloseSetStatus('실전 포지션 조회 실패 · API 연결 확인: '+String(e?.message||e),true);
 }finally{quickCloseRiskBusy=false;}
}
function quickCloseSwitchInProgress(){
 // ARMED/PAUSED is a foreground-only watcher, not a Binance order.
 // A direct manual close may safely disarm that watcher just before submit.
 const x=window.btcLiveSwitchSnapshot?.();
 return !!x&&['EXECUTING','REVIEW','CLOSE_PENDING','OPEN_PENDING'].includes(x.state);
}
function quickCloseHasSwitchWatcher(){
 const x=window.btcLiveSwitchSnapshot?.();
 return !!x&&['ARMED','PAUSED'].includes(x.state);
}
const QUICK_CLOSE_OFFSET=MANUAL_POST_ONLY_OFFSET;
const quickCloseMethods=['MARKET','LIMIT','POST_ONLY'];
function quickCloseMethodName(method){return method==='MARKET'?'시장가':method==='POST_ONLY'?'Post Only':'지정가';}
function quickCloseRefPrice(side,method,q){
 if(!['LONG','SHORT'].includes(side)||!quickCloseMethods.includes(method))throw Error('청산 방향/방식 확인 실패');
 const raw=method==='POST_ONLY'?q.last+(side==='LONG'?QUICK_CLOSE_OFFSET:-QUICK_CLOSE_OFFSET):method==='LIMIT'?q.last:(side==='LONG'?q.bid:q.ask);
 if(!Number.isFinite(raw)||raw<=0)throw Error('유효한 실시간 청산 가격 확인 실패');
 return raw;
}
async function quickCloseReadQuote(method,read=publicJson){
 let lastQuote=null;
 if(method!=='MARKET'){
  const d=await read('/fapi/v2/ticker/price?symbol='+symbol),last=Number(d?.price),at=Number(d?.time);
  if(d?.symbol!==symbol||!Number.isFinite(last)||last<=0||(at>0&&Math.abs(Date.now()-at)>30000))throw Error('최신 BTCUSDT 현재가 조회 실패');
  lastQuote={method,last,at:Date.now()};if(method==='LIMIT')return lastQuote;
 }
 const d=await read('/fapi/v1/ticker/bookTicker?symbol='+symbol),bid=Number(d?.bidPrice),ask=Number(d?.askPrice);
 if(d?.symbol!==symbol||!Number.isFinite(bid)||!Number.isFinite(ask)||!(bid>0&&ask>=bid))throw Error('실시간 바이낸스 호가 조회 실패');
 return {...lastQuote,method,bid,ask,at:Date.now()};
}
function quickCloseLimitPrice(side,method,quote,filter,previewOnly=false){
 const raw=quickCloseRefPrice(side,method,quote),tick=Number(filter?.tickSize);
 if(!(tick>0&&Number.isFinite(tick)))throw Error('가격 단위 조회 실패');
 // Round sell UP / buy DOWN so the requested minimum sell or maximum buy
 // price is never made worse by exchange tick rounding.
 const steps=method==='LIMIT'?Math.round(raw/tick):side==='LONG'?Math.ceil((raw-tick*1e-7)/tick):Math.floor((raw+tick*1e-7)/tick);
 const digits=Math.min(8,(String(filter.tickSize).split('.')[1]||'').length),price=Number((steps*tick).toFixed(digits));
 if(!(price>0&&(Number(filter.minPrice)<=0||price>=Number(filter.minPrice))&&(Number(filter.maxPrice)<=0||price<=Number(filter.maxPrice))))throw Error('지정가 가격 단위 또는 허용 범위 확인 실패');
 if(method==='POST_ONLY'&&!previewOnly)quickCloseValidateMaker(side,price,quote);
 return String(price);
}
function quickCloseValidateMaker(side,price,quote){
 if(!['LONG','SHORT'].includes(side)||!Number.isFinite(price)||price<=0||!Number.isFinite(quote?.bid)||!Number.isFinite(quote?.ask)||quote.bid<=0||quote.ask<quote.bid)throw Error('Post Only 청산 호가 확인 실패 · 주문 미전송');
 if(side==='LONG'?price<=quote.bid:price>=quote.ask)throw Error('Post Only 청산가 '+price+' · 최우선 매수 '+quote.bid+' / 매도 '+quote.ask+' USDT · 즉시 체결 호가와 겹쳐 주문 미전송');
}
function quickCloseSetStatus(text,isError=false){
 if(!quickCloseStatus)return;
 quickCloseStatus.textContent=text;
 quickCloseStatus.title=text;
 quickCloseStatus.style.display=text?'':'none';
 quickCloseStatus.style.color=isError?'#ffadb8':'#b0d7ed';
}
function quickCloseRender(){
 if(!quickCloseLong||!quickCloseShort)return;
 const method=quickCloseMethod.value;
 const pct=Number(quickClosePercent?.value);
 const validPct=Number.isInteger(pct)&&pct>=1&&pct<=100;
 const positions=quickClosePositions();
 const switchBusy=quickCloseSwitchInProgress();
 for(const [side,button] of [['LONG',quickCloseLong],['SHORT',quickCloseShort]]){
  const count=positions.filter(p=>p.side===side).length;
  // Live Binance best bid/ask is fetched again when the button is pressed.
  // Do not disable an otherwise valid position just because quote polling lags.
  // Keep the manual close action tappable; never silently gray it out when
  // account snapshots, API unlock or watcher states are missing/stale.
  // All safety conditions are checked on tap and before the exchange POST.
  button.disabled=false;
  button.title=side+' '+pct+'% '+quickCloseMethodName(method)+
   ' 청산 · 누르면 실계좌 검증'+(count?'':' (화면 포지션 갱신 대기)');
 }
 if(!quickCloseBusy&&!quickCloseUncertain&&!quickCloseTrack&&
    Date.now()-quickCloseErrorAt>15000){
  if(switchBusy)quickCloseSetStatus(''); // hide watcher text; tapping a close gives a specific safety error
  else if(!positions.length)quickCloseSetStatus('실제 BTCUSDT 포지션 조회 또는 API 잠금 해제 필요');
  else if(!cred()?.apiKey||!cred()?.apiSecret)quickCloseSetStatus('바이낸스 API 잠금 해제 필요');
  else if(!validPct)quickCloseSetStatus('청산 비율 1~100%를 확인하세요',true);
  else if(quickCloseHasSwitchWatcher())
   quickCloseSetStatus('청산 시 실행 전 스위칭 감시를 해제하고 청산 주문을 전송합니다');
  else quickCloseSetStatus('보유 포지션 확인됨 · 청산 버튼을 누르면 확인창 표시');
 }
 if(method==='MARKET'){
  quickCloseQuote.textContent='시장가 · 체결가 변동 가능';
 }else if(quickCloseBook.method===method&&Date.now()-quickCloseBook.at<=6000){
  try{quickCloseQuote.textContent='롱 '+fmt(quickCloseRefPrice('LONG',method,quickCloseBook))+' / 숏 '+fmt(quickCloseRefPrice('SHORT',method,quickCloseBook))+' USDT · '+(method==='LIMIT'?'현재가':'롱 +'+QUICK_CLOSE_OFFSET+' / 숏 −'+QUICK_CLOSE_OFFSET+' · Post Only');}
  catch(_){quickCloseQuote.textContent='청산 호가 갱신 중…';}
 }else{
  quickCloseQuote.textContent='청산 호가 갱신 중…';
 }
}
async function quickCloseRefreshQuote(){
 const method=quickCloseMethod?.value;
 if(quickCloseQuoteBusy||!visible()||!['LIMIT','POST_ONLY'].includes(method)||
    !quickClosePositions().length)return;
 quickCloseQuoteBusy=true;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),4800);
 try{
  const q=await quickCloseReadQuote(method,async path=>{
   const res=await fetch(base+path,{cache:'no-store',signal:controller.signal});
   if(!res.ok)throw Error('HTTP '+res.status);return res.json();
  });
  if(quickCloseMethod?.value===method)quickCloseBook=q;
 }catch(_){
  if(Date.now()-quickCloseBook.at>6000)
   quickCloseBook={method:null,bid:NaN,ask:NaN,last:NaN,at:0};
 }finally{clearTimeout(timeout);quickCloseQuoteBusy=false;quickCloseRender();}
}
async function quickCloseFollowOrder(){
 if(!quickCloseTrack||quickCloseTrackBusy||!visible()||!cred()?.apiKey||
    !cred()?.apiSecret||quickCloseBusy)return;
 quickCloseTrackBusy=true;
 try{
  const o=await signed('GET','/fapi/v1/order',{
   symbol,origClientOrderId:quickCloseTrack.id
  });
  const state=String(o?.status||'UNKNOWN');
  const done=Number(o?.executedQty||0),requested=Number(o?.origQty||quickCloseTrack.qty);
  quickCloseSetStatus(quickCloseTrack.side+' '+quickCloseTrack.pct+'% '+quickCloseTrack.kind+' 청산 #'+o.orderId+
   ' · '+state+' · 체결 '+fmt(done)+'/'+fmt(requested)+' BTC',
   state==='REJECTED'||state==='EXPIRED');
  if(state==='FILLED'||state==='CANCELED'||state==='EXPIRED'||state==='REJECTED'){
   quickCloseTrack=null;quickCloseRiskRequestedAt=0;
   $('realAccountRefresh')?.click();
   void updateOpenOrders();
  }
 }catch(e){
  quickCloseSetStatus('⚠ 청산 주문 최종 상태 조회 실패 · 바이낸스 확인 필요: '+
   String(e?.message||e),true);
 }finally{quickCloseTrackBusy=false;quickCloseRender();}
}
async function quickCloseSubmit(side,selection){
 if(!selection?.confirmed)return;
 if(!['LONG','SHORT'].includes(side))return;
 if(quickCloseBusy||busy){
  quickCloseSetStatus('⚠ 다른 실전 주문/조회가 처리 중입니다. 중복 주문 없이 완료 후 다시 확인하세요.',true);return;
 }
 if(quickCloseUncertain||quickCloseTrack){
  quickCloseSetStatus('⚠ 기존 청산 주문 결과/미체결 확인 필요 · 바이낸스에서 확인 후 진행하세요.',true);return;
 }
 const method=selection.method;
 if(!quickCloseMethods.includes(method)){
  quickCloseSetStatus('⚠ 청산 방식을 시장가, 지정가 또는 Post Only로 선택하세요.',true);return;
 }
 const pct=Number(selection.pct);
 if(!Number.isInteger(pct)||pct<1||pct>100){
  quickCloseSetStatus('⚠ 청산 비율은 1~100%의 정수여야 합니다.',true);return;
 }
 quickCloseBusy=true;quickCloseRender();
 quickCloseSetStatus(side+' '+quickCloseMethodName(method)+' '+pct+'% 청산 · 실계좌 검증 중…');
 try{
  if(!visible())throw Error('앱이 화면에 표시된 상태에서만 청산할 수 있습니다.');
  const closeApi=credentials(),closeHost=quadHost;
  if(quickCloseSwitchInProgress()&&window.btcLiveSwitchSnapshot?.()?.state==='REVIEW'){
   const resolution=await window.btcResolveStaleSwitchForManualClose?.(side);
   if(!resolution?.ok)throw Error(resolution?.reason||'이전 스위칭 거래소 확인 실패');
  }
  if(quickCloseSwitchInProgress())
   throw Error('스위칭 거래소 주문 처리/확인 중입니다. 바이낸스 미체결 주문 및 스위칭 상태를 먼저 확인하세요.');
  if(quickCloseTrack)throw Error('이전 청산 주문 상태 확인 중 · 미체결 주문 확인 필요');
  // Do not rely on a stale display snapshot to permit a close.
  // Only the signed exchange positionRisk below authorizes the actual order.
  const listed=quickClosePositions().filter(p=>p.side===side);
  const [dual,details,f,openOrders]=await Promise.all([
   mode(),signed('GET','/fapi/v3/positionRisk',{symbol}),filters(),
   signed('GET','/fapi/v1/openOrders',{symbol})
  ]);
  if(!Array.isArray(openOrders))throw Error('바이낸스 미체결 주문 조회 실패');
  if(openOrders.some(o=>o.symbol===symbol))
   throw Error('기존 미체결 일반 주문이 있습니다. 중복 청산 방지를 위해 주문을 보내지 않았습니다.');
  const rows=Array.isArray(details)?details:[details];
  const ps=dual?side:'BOTH';
  const matches=rows.filter(p=>p.symbol===symbol&&p.positionSide===ps&&
   (side==='LONG'?Number(p.positionAmt)>0:Number(p.positionAmt)<0));
  if(matches.length!==1)throw Error('거래소 실제 포지션 방향/수량 확인 실패');
  const p=matches[0],quantity=Math.abs(Number(p.positionAmt));
  // A missing/stale display snapshot is allowed; Binance itself is source of truth.
  // A fresh matching snapshot is checked to catch a concurrent change.
  if(listed.length===1&&quickCloseRiskSnapshot&&
     Date.now()-quickCloseRiskSnapshot.at<3000&&
     Math.abs(quantity-listed[0].amount)>1e-8)
   throw Error('포지션이 조회 중 변경되었습니다. 계좌 새로고침 후 다시 청산하세요.');
  const lot=method==='MARKET'?f.market:f.lot;
  // All quantities are exchange-rounded DOWN. Only 100% may send the
  // full original position; partial percentages must never round up to full.
  const rawQty=quantity*pct/100;
  const qty=roundDown(rawQty,lot.stepSize);
  if(!(Number(qty)>0&&Number(qty)>=Number(lot.minQty)&&
       Number(qty)<=Number(lot.maxQty)&&Number(qty)<=quantity+1e-8))
   throw Error('선택한 '+pct+'% 청산 수량이 거래소 최소/최대 수량을 벗어났습니다.');
  if(pct===100&&Math.abs(Number(qty)-quantity)>1e-8)
   throw Error('전량 청산 수량이 바이낸스 주문 단위와 맞지 않습니다.');
  if(pct<100&&Number(qty)>=quantity-1e-8)
   throw Error('선택 비율이 거래소 최소 수량 단위 때문에 전량 청산이 됩니다. 비율을 낮춰 주세요.');
  const exitSide=side==='LONG'?'SELL':'BUY';
  const order={symbol,side:exitSide,positionSide:ps,type:method==='MARKET'?'MARKET':'LIMIT',
   quantity:qty,newOrderRespType:'RESULT',
   newClientOrderId:'btcQClose'+Date.now().toString(36)+
    Math.floor(Math.random()*65535).toString(36)};
  if(!dual)order.reduceOnly='true';
  if(!visible()||quickCloseSwitchInProgress()||!sameApi(closeApi,cred())||(closeHost&&(!quadDialogVisible()||quadHost!==closeHost)))
   throw Error('주문 전 앱 또는 계좌 상태가 변경되었습니다. 청산 요청 중단');
  // A final signed snapshot prevents sending the reverse of a closed position.
  const [latest,quote]=await Promise.all([
   signed('GET','/fapi/v3/positionRisk',{symbol}),
   method==='MARKET'?Promise.resolve(null):quickCloseReadQuote(method)
  ]);
  const final=(Array.isArray(latest)?latest:[latest]).find(x=>
   x.symbol===symbol&&x.positionSide===ps&&
   (side==='LONG'?Number(x.positionAmt)>0:Number(x.positionAmt)<0));
  if(!final||Math.abs(Math.abs(Number(final.positionAmt))-quantity)>1e-8)
   throw Error('주문 직전 포지션 수량이 변경되었습니다. 미전송');
  if(method!=='MARKET'){
   if(!quote||Date.now()-quote.at>3500)throw Error('청산 기준 시세가 지연되었습니다. 다시 확인해 주세요.');
   order.price=quickCloseLimitPrice(side,method,quote,f.price);
   order.timeInForce=method==='POST_ONLY'?'GTX':'GTC';
   quickCloseBook=quote;
  }
  if(!visible()||!sameApi(closeApi,cred())||(closeHost&&(!quadDialogVisible()||quadHost!==closeHost)))throw Error('주문 직전 창 또는 계좌 변경 · 미전송');
  // Before the final POST, retire only an untriggered app-only reversal
  // watcher. If a switch order is being sent or monitored, do not compete.
  if(typeof window.btcDisarmSwitchForManualClose!=='function')
   throw Error('스위칭 안전 상태 확인 기능이 로드되지 않았습니다. 주문 미전송');
  const watch=window.btcDisarmSwitchForManualClose(side);
  if(!watch?.ok)throw Error(watch?.reason||'스위칭 해제 상태 미확정 · 주문 미전송');
  quickCloseSetStatus(side+' '+quickCloseMethodName(method)+' '+pct+'% 청산 주문 전송 중…'+(order.price?' · '+order.price+' USDT':'')+
   (watch.disarmed?' · 스위칭 감시 해제됨':''));
  const closeBook=method==='POST_ONLY'?await manualEntryReadBook():null;
 const beforeClose=closeBook?()=>{if(!visible()||!sameApi(closeApi,cred())||(closeHost&&(!quadDialogVisible()||quadHost!==closeHost)))throw Error('주문 직전 창 또는 계좌 변경 · 미전송');manualEntryCheckBookAge(closeBook);quickCloseValidateMaker(side,Number(order.price),closeBook);}:null;
 if(beforeClose)beforeClose();
 let response;
  try{response=await signed('POST','/fapi/v1/order',order,beforeClose);}
  catch(e){
 if(e?.notSent===true)throw e;
   if(order.timeInForce==='GTX'&&String(e?.message||'').includes('-5022'))
    throw Error('호가가 바뀌어 Post Only 청산 주문이 거절됐어요. 가격을 다시 확인해 주세요.');
   // Network failure may follow exchange acceptance. Never resubmit.
   try{response=await signed('GET','/fapi/v1/order',{
    symbol,origClientOrderId:order.newClientOrderId});}
   catch(_){
    quickCloseUncertain=true;
    throw Error('주문 결과 불확실 (ID '+order.newClientOrderId+'). '+
     '같은 주문을 재전송하지 않았습니다. 바이낸스에서 반드시 확인하세요. '+e.message);
   }
  }
  if(!response?.orderId||!['NEW','PARTIALLY_FILLED','FILLED'].includes(String(response.status))){
   quickCloseUncertain=true;
   throw Error('바이낸스 주문 상태 확인 필요 · 주문번호 '+String(response?.orderId||order.newClientOrderId)+
    ' · 자동 재주문 차단');
  }
  quickCloseTrack={id:order.newClientOrderId,side,kind:quickCloseMethodName(method),qty,pct};
  quickCloseSetStatus(side+' '+pct+'% '+quickCloseMethodName(method)+
   ' 청산 #'+response.orderId+' · '+response.status+
   ' · '+fmt(Number(response.executedQty||0))+'/'+qty+' BTC');
  message('빠른 '+side+' '+pct+'% '+quickCloseMethodName(method)+' 청산 주문 #'+response.orderId+
   ' · '+response.status+' · '+fmt(Number(response.executedQty||0))+'/'+qty+
   ' BTC (기존 손절/익절 보호주문은 거래소에서 별도 확인)');
  $('realAccountRefresh')?.click();
  void updateOpenOrders();
  quickCloseRiskRequestedAt=0;
  if(response.status==='FILLED')void quickCloseFollowOrder();
 }catch(e){
  quickCloseErrorAt=Date.now();
  quickCloseSetStatus('⚠ 청산 미실행 또는 확인 필요: '+String(e?.message||e),true);
  if(quickCloseUncertain)message('빠른 청산 주문 결과 불확실 · 바이낸스 확인 필수');
 }finally{quickCloseBusy=false;quickCloseRender();}
}
// Review-only entry point: tapping a close button NEVER submits to Binance.
const quickCloseReview=document.createElement('div');
quickCloseReview.id='quickCloseReview';
quickCloseReview.hidden=true;
quickCloseReview.style.cssText='position:fixed;inset:0;z-index:100100;background:rgba(3,10,21,.88);display:none;align-items:center;justify-content:center;padding:16px';
quickCloseReview.innerHTML='<section role="dialog" aria-modal="true" aria-label="실전 청산 최종 확인" style="width:min(440px,100%);max-height:90dvh;overflow:auto;background:#14243b;color:#edf5ff;border:1px solid #6183a2;border-radius:17px;padding:18px;box-shadow:0 12px 36px #0009">'+
 '<h3 id="qcrTitle" style="margin:0 0 12px;font-size:19px">실전 청산 확인</h3>'+
 '<label style="display:block;margin:9px 0 4px">청산 방식</label><select id="qcrMethod" style="width:100%"><option value="MARKET">시장가 청산</option><option value="LIMIT">지정가 청산 (현재가)</option><option value="POST_ONLY">Post Only 청산 (롱 +'+QUICK_CLOSE_OFFSET+' / 숏 −'+QUICK_CLOSE_OFFSET+' USDT)</option></select>'+
 '<label style="display:block;margin:9px 0 4px">청산 비율 (%)</label><input id="qcrPercent" type="number" min="1" max="100" step="1" inputmode="numeric" style="width:100%">'+
 '<div id="qcrPreview" aria-live="polite" style="line-height:1.75;font-size:13px;margin:13px 0;color:#cce3f4">바이낸스 포지션 조회 중…</div>'+
 '<div style="font-size:11px;color:#f6c18a;line-height:1.6">표시 금액과 수익률은 예상치입니다. 최종 체결 결과에 따라 달라지며 지정가는 미체결될 수 있습니다.</div>'+
 '<div style="display:flex;gap:8px;margin-top:15px"><button type="button" id="qcrCancel" style="flex:1;background:#304660">취소</button><button type="button" id="qcrSubmit" disabled style="flex:1;background:#aa4255;color:white">실제 청산 확인</button></div></section>';
document.body.append(quickCloseReview);
let quadHost=null,quadOriginal=null,quadMonitorHost=null,quadAccountRequestedAt=0;
function quadMonitorVisible(){return typeof quadMonitorHost!=='undefined'&&!!(quadMonitorHost&&!quadMonitorHost.closed&&quadMonitorHost.document.visibilityState==='visible');}
window.btcQuadMonitorTick=host=>{
 if(!host||host.closed||host.document.visibilityState!=='visible')return;
 if(quadMonitorHost!==host){
  quadMonitorHost=host;quadAccountRequestedAt=0;
  host.addEventListener('pagehide',()=>{if(quadMonitorHost===host)quadMonitorHost=null;},{once:true});
 }
 if(!credentialsSafeSilent()||busy||entrySubmitting||quickCloseBusy||qcrBusy||orderCancelBusy)return;
 const now=Date.now();
 // Only existing read endpoints; never trigger automatic/order execution.
 void updateOpenOrders(false);void quickCloseRefreshPositions();
 if(now-quadAccountRequestedAt>=5000&&(!account||now-Number(account.at)>=4500)){
  quadAccountRequestedAt=now;
  if(typeof refreshRealBinanceAccount==='function')void refreshRealBinanceAccount();
 }
};
window.btcQuadPositionView=()=>{
 if(!credentialsSafeSilent())return {status:'locked'};
 const snap=quickCloseRiskSnapshot,now=Date.now(),api=cred();
 const riskFresh=!!(snap&&sameApi(snap.api,api)&&Array.isArray(snap.rows)&&!quadRiskError&&now-snap.at<=9000);
 const accountFresh=!!(account&&sameApi(accountApi,api)&&Array.isArray(account.positions)&&now-Number(account.at)<=9000);
 let positions,at;
 if(riskFresh&&(!accountFresh||snap.at>=Number(account.at))){
  positions=snap.rows.filter(p=>Number(p.positionAmt)!==0).map(p=>({
   amount:Number(p.positionAmt),entry:Number(p.entryPrice),mark:Number(p.markPrice),
   unrealized:Number(p.unRealizedProfit??p.unrealizedProfit),margin:Number(p.positionInitialMargin??p.initialMargin)
  }));at=snap.at;
 }else if(accountFresh){
  // Existing authenticated account WebSocket is the read-only fallback.
  positions=account.positions.filter(p=>Number(p.amount)!==0).map(p=>({
   amount:Number(p.amount),entry:Number(p.entry),mark:Number(p.mark),unrealized:Number(p.unrealized),
   margin:Number(p.margin)>0?Number(p.margin):Number(p.leverage)>0?Math.abs(Number(p.amount))*Number(p.entry)/Number(p.leverage):NaN
  }));at=Number(account.at);
 }else return {status:snap||account?'stale':quadRiskError?'error':'loading'};
 if(positions.some(p=>!Number.isFinite(p.amount)||!(p.entry>0)||!Number.isFinite(p.unrealized)))return {status:'error'};
 return {status:'ready',at,positions};
};
window.btcQuadReceiveQuote=quote=>{if(!quadHost||quadHost.closed)return;receiveOrderTradeQuote({detail:quote},true);};
window.btcQuadPaintQuote=()=>{if(!quadHost||quadHost.closed||!isSheetOpen())return;displayLiveQuote();if(limitOrderSelected()&&!sheetPriceEdited&&Date.now()-sheetQuoteLastAt>=3000)void updateLimitQuote();};

function restoreQuadDialogs(){
 if(!quadOriginal)return;
 const {parent,next}=quadOriginal;
 if(parent?.isConnected)parent.insertBefore(entryForm,next?.parentNode===parent?next:null);
 document.body.append(quickCloseReview);
 quadOriginal=null;quadHost=null;
}
window.btcQuadShowOrder=(host,id)=>{
 if(!host||host.closed||host.document.visibilityState!=='visible')return {ok:false,message:'4분할 창 활성화 필요'};
 if(!['long','short','quickCloseLong','quickCloseShort'].includes(id))return {ok:false,message:'지원하지 않는 주문'};
 if(!credentialsSafeSilent())return {ok:false,message:'실계좌 API 잠금 해제 필요'};
 if(busy||entrySubmitting||qcrBusy||quickCloseBusy||orderCancelBusy)return {ok:false,message:'이전 주문 처리 중 · 완료 후 다시 시도'};
 if(quadOriginal&&quadHost!==host)return {ok:false,message:'다른 창에서 주문 확인 중'};
 if(!quadOriginal){
  if(isSheetOpen()||!quickCloseReview.hidden)return {ok:false,message:'기존 주문 확인창을 먼저 닫아 주세요'};
  quadOriginal={parent:entryForm.parentNode,next:entryForm.nextSibling};quadHost=host;
  host.document.body.append(entryForm,quickCloseReview);
  host.addEventListener('pagehide',()=>{if(quadHost!==host)return;entryForm.style.display='none';qcrSide=null;quickCloseReview.hidden=true;quickCloseReview.style.display='none';qcrPreviewSeq++;restoreQuadDialogs();},{once:true});
 }
 host.focus();
 // Open only the existing real-order REVIEW. Never click a paper or submit button here.
 if(id==='long'||id==='short')showSheet(id==='long'?'LONG':'SHORT');else qcrShow(id==='quickCloseLong'?'LONG':'SHORT');
 return {ok:true};
};
setInterval(()=>{if(quadOriginal&&(quadHost?.closed||(!isSheetOpen()&&quickCloseReview.hidden&&!busy&&!entrySubmitting&&!qcrBusy)))restoreQuadDialogs();},250);

const qcr=id=>quickCloseReview.querySelector('#'+id);
let qcrSide=null,qcrBusy=false,qcrPreviewSeq=0;
function qcrHide(){
 if(qcrBusy)return;
 qcrSide=null;quickCloseReview.hidden=true;quickCloseReview.style.display='none';
 qcrPreviewSeq++;
}
async function qcrRefresh(){
 const side=qcrSide,seq=++qcrPreviewSeq;
 if(!side)return;
 qcr('qcrSubmit').disabled=true;
 qcr('qcrPreview').textContent='바이낸스 실시간 포지션·호가 확인 중…';
 const method=qcr('qcrMethod').value,pct=Number(qcr('qcrPercent').value);
 if(!quickCloseMethods.includes(method)||!Number.isInteger(pct)||pct<1||pct>100){
  qcr('qcrPreview').textContent='청산 비율은 1~100% 정수여야 합니다.';return;
 }
 try{
  credentials();
  const [details,quote,dual]=await Promise.all([
   signed('GET','/fapi/v3/positionRisk',{symbol}),
   quickCloseReadQuote(method),mode()
  ]);
  if(seq!==qcrPreviewSeq||qcrSide!==side)return;
  const list=Array.isArray(details)?details:[details];
  const ps=dual?side:'BOTH';
  const position=list.find(x=>x.symbol===symbol&&x.positionSide===ps&&
    (side==='LONG'?Number(x.positionAmt)>0:Number(x.positionAmt)<0));
  if(!position)throw Error('바이낸스에서 '+side+' 보유 포지션을 찾지 못했습니다');
  const entry=Number(position.entryPrice),exitPrice=quickCloseRefPrice(side,method,quote);
  if(!(entry>0))throw Error('실시간 호가/진입가 확인 실패');
  const qty=Math.abs(Number(position.positionAmt))*pct/100;
  const gross=(side==='LONG'?exitPrice-entry:entry-exitPrice)*qty;
  // Estimates only: maker exit 0.02%, taker exit 0.05%, entry 0.05%.
  const exitFeeRate=method==='POST_ONLY'?0.0002:0.0005,entryFeeRate=0.0005;
  const fee=qty*entry*entryFeeRate+qty*exitPrice*exitFeeRate;
  const leverage=Number((account?.positions||[]).find(x=>x.side===side||x.side===ps)?.leverage);
  const margin=Number(position.positionInitialMargin)>0?
   Number(position.positionInitialMargin)*pct/100:
   (leverage>0?entry*qty/leverage:NaN);
  const netRoi=margin>0?(gross-fee)/margin*100:NaN;
  // Only the confirmation display is localized: Binance signed order fields
  // remain BTC quantity and USDT prices so that execution is unchanged.
  const fx=Number($('fx')?.value);
  if(!(Number.isFinite(fx)&&fx>0))throw Error('설정에서 유효한 원화 환율을 입력해 주세요');
  const wonAmount=amount=>Math.round(amount*fx).toLocaleString('ko-KR')+'원';
  const preview=qcr('qcrPreview');
  preview.replaceChildren();
  const line=(label,value,color='#e1eef9',emphasize=false)=>{
   const row=document.createElement('div');
   row.style.cssText='display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:4px 0;border-bottom:1px solid rgba(133,172,207,.14)';
   const title=document.createElement('span');
   title.style.cssText='color:#b5c9dc;flex:1;min-width:0';
   title.textContent=label;
   const number=document.createElement('strong');
   number.style.cssText='text-align:right;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;'+
    'color:'+color+';font-size:'+(emphasize?'20px':'14px')+';font-weight:'+(emphasize?'850':'720');
   number.textContent=value;
   row.append(title,number);
   preview.append(row);
  };
  const profitColor=netRoi>=0?'#65edab':'#ff8a9d';
  const pnlColor=gross-fee>=0?'#65edab':'#ff8a9d';
  if(method!=='MARKET'){
   line('실시간 현재가',fmt(quote.last)+' USDT');
   line(method==='POST_ONLY'?'Post Only ('+(side==='LONG'?'+':'−')+QUICK_CLOSE_OFFSET+')':'청산 지정가 (현재가)',fmt(exitPrice)+' USDT');
  }else line(method==='POST_ONLY'?'Post Only 청산 호가':'실시간 '+(side==='LONG'?'매도가':'매수가'),fmt(exitPrice)+' USDT');
  line('청산 가격 원화 환산',wonAmount(exitPrice));
  line('현재 보유 평가금액',wonAmount(Math.abs(Number(position.positionAmt))*(method!=='MARKET'?quote.last:exitPrice)));
  line('청산 예정 평가금액',wonAmount(qty*exitPrice)+' ('+pct+'%)');
  line('예상 총손익',wonAmount(gross),gross>=0?'#65edab':'#ff8a9d');
  line('예상 수수료',wonAmount(fee),'#f4c58d');
  line('수수료 차감 예상 손익',wonAmount(gross-fee),pnlColor,true);
  line('수수료 차감 예상 수익률',Number.isFinite(netRoi)?
   (netRoi>=0?'+':'')+netRoi.toFixed(2)+'%':'산출 불가',Number.isFinite(netRoi)?profitColor:'#f4c58d',true);
  const foot=document.createElement('div');
  foot.style.cssText='padding-top:9px;color:#abc0d4;font-size:11px';
  foot.textContent='적용 환율 '+Math.round(fx).toLocaleString('ko-KR')+'원 · '+
   (method==='LIMIT'?'최종 확인 시 최신 현재가 지정가(GTC) 제출 · 실제 체결가는 주문가와 다를 수 있고 미체결 가능':
    method==='POST_ONLY'?'최종 확인 시 최신 현재가 '+(side==='LONG'?'+':'−')+QUICK_CLOSE_OFFSET+' USDT로 Post Only(GTX) 제출 · 즉시 체결 호가와 겹치면 전송하지 않음 · 미체결 가능':
    '최종 확인 시 시장가 주문 · 체결가격 변동 가능');
  preview.append(foot);
  qcr('qcrSubmit').disabled=false;
 }catch(e){
  if(seq===qcrPreviewSeq&&side===qcrSide)qcr('qcrPreview').textContent=
   '⚠ 확인 실패: '+String(e?.message||e)+'\n실제 청산 주문은 아직 전송되지 않았습니다.';
 }
}
function qcrShow(side){
 if(qcrBusy||quickCloseBusy||busy)return;
 qcrSide=side;
 qcr('qcrTitle').textContent=(side==='SHORT'?'숏':'롱')+' 청산 최종 확인';
 qcr('qcrMethod').value=quickCloseMethod.value;
 qcr('qcrPercent').value=quickClosePercent.value;
 quickCloseReview.hidden=false;quickCloseReview.style.display='flex';
 void qcrRefresh();
}
qcr('qcrCancel').addEventListener('click',qcrHide);
quickCloseReview.addEventListener('click',e=>{if(e.target===quickCloseReview)qcrHide()});
qcr('qcrMethod').addEventListener('change',()=>void qcrRefresh());
qcr('qcrPercent').addEventListener('change',()=>void qcrRefresh());
qcr('qcrSubmit').addEventListener('click',async()=>{
 if(qcrBusy||qcr('qcrSubmit').disabled||!qcrSide)return;
 const side=qcrSide,selection={confirmed:true,method:qcr('qcrMethod').value,pct:Number(qcr('qcrPercent').value)};
 if(!Number.isInteger(selection.pct)||selection.pct<1||selection.pct>100)return;
 qcrBusy=true;qcr('qcrSubmit').disabled=true;qcr('qcrCancel').disabled=true;
 quickCloseReview.hidden=true;quickCloseReview.style.display='none';
 try{
  quickCloseMethod.value=selection.method;quickClosePercent.value=String(selection.pct);
  await quickCloseSubmit(side,selection);
 }finally{
  qcrBusy=false;qcr('qcrCancel').disabled=false;qcrSide=null;qcrPreviewSeq++;
 }
});
setInterval(()=>{if(!quickCloseReview.hidden&&!qcrBusy&&visible())void qcrRefresh()},3500);
for(const [side,button] of [['LONG',quickCloseLong],['SHORT',quickCloseShort]])
 if(button)button.addEventListener('click',()=>qcrShow(side));
quickCloseMethod?.addEventListener('change',()=>{
 quickCloseRender();if(quickCloseMethod.value!=='MARKET')void quickCloseRefreshQuote();
});
quickClosePercent?.addEventListener('input',quickCloseRender);
quickClosePercent?.addEventListener('change',quickCloseRender);
document.addEventListener('btc:real-account-updated',()=>{
 quickCloseRender();
 void quickCloseRefreshPositions();
 if(quickCloseMethod?.value!=='MARKET')void quickCloseRefreshQuote();
});
document.addEventListener('btc:real-account-cleared',()=>{
 quickCloseBook={method:null,bid:NaN,ask:NaN,last:NaN,at:0};
 quickCloseRiskSnapshot=null;quickCloseRiskRequestedAt=0;quickCloseRiskRetryAt=0;quadRiskError='';
 quickCloseRender();quickCloseSetStatus('실전 계좌 연결 필요');
});
document.addEventListener('btc:live-switch-state',quickCloseRender);
setInterval(()=>{
 if(!visible())return;
 quickCloseRender();
 void quickCloseRefreshPositions();
 if(quickCloseMethod?.value!=='MARKET'&&(quickCloseBook.method!==quickCloseMethod?.value||Date.now()-quickCloseBook.at>2000))
  void quickCloseRefreshQuote();
 if(quickCloseTrack)void quickCloseFollowOrder();
},2300);
document.addEventListener('btc:credentials-unlocked',()=>void quickCloseRefreshPositions());
quickCloseRender();
void quickCloseRefreshPositions();

for(const [id,side] of [['long','LONG'],['short','SHORT']]){
 const b=$(id);if(!b)continue;b.disabled=false;b.onclick=()=>showSheet(side);
}
for(const [id,side] of [['sheetLong','LONG'],['sheetShort','SHORT']])if($(id))$(id).onclick=()=>enter(side);
if($('close')){$('close').textContent='선택 포지션 Post Only 청산';$('close').onclick=()=>void closeSelected('LIMIT');}
if($('cancel')){$('cancel').textContent='대기 주문 취소';$('cancel').onclick=cancelOrders;}
$('sheetPrice').textContent='실제 BTCUSDT 주문';
$('orderHelp').textContent='실전 주문 · Post Only / 시장가';
const note=document.querySelector('.real-account-note');
if(note)note.textContent='앱 활성 중 5초 갱신';
const auto=setInterval(refreshLoop,5000);
document.addEventListener('btc:credentials-unlocked',()=>void refreshLoop());
document.addEventListener('visibilitychange',()=>{if(visible())void refreshLoop();});
// Receives a qualified BTCUSDT signal from the PC strategy. All exchange I/O
// is supplied by the existing signed-order client.
function createPcSignalExecutor(io){
 const terminal=new Set(['FILLED','CANCELED','EXPIRED','EXPIRED_IN_MATCH','REJECTED']);
 // If the operator stops or changes strategy during the five-second wait,
 // cancel only this engine's known live order, never an unrelated order.
 async function interrupted(order,check,isCurrentStrategy){
  try{check();if(!isCurrentStrategy())throw Error('자동매매 전략 변경');return false;}
  catch(e){if(io.canCleanup?.()!==true)throw e;await cancelConfirmed(order);throw Error(e.message+' · 기존 자동 주문 취소/종료 확인');}
 }
 async function cancelConfirmed(order){
  let result;
  try{result=await io.cancel(order.orderId);}catch{result=await io.lookup(order.orderId);}
  if(String(result?.orderId)!==String(order.orderId)||!terminal.has(result.status))
   throw Error('취소 또는 체결 확인 필요 · 후속 주문 중단');
  return result;
 }
 async function execute(side,signalId,options,check,isCurrentStrategy){
  const dual=await io.mode(),opposite=side==='LONG'?'SHORT':'LONG';
  const direction=side==='LONG'?'BUY':'SELL';
  const orders=await io.open();
  if(!isCurrentStrategy())return;
  if(options.closeOnly){
   if(options.opposite!=='close'||options.direction!==opposite)return;
   const rows=await io.positions();
   if(!rows.some(p=>dual?p.positionSide===opposite&&Math.abs(Number(p.positionAmt))>0:
    p.positionSide==='BOTH'&&(side==='LONG'?Number(p.positionAmt)<0:Number(p.positionAmt)>0)))return;
   check();
   if(!isCurrentStrategy())return;
  }
  for(const o of orders){
   if(o.clientOrderId?.startsWith('hnAutoC')||o.clientOrderId?.startsWith('hnStage1C'))throw Error('이전 자동 청산 주문 확인 필요');
  }
  const pending=orders.filter(o=>o.clientOrderId?.startsWith('hnAutoE')&&
   o.side!==direction&&o.positionSide===(dual?opposite:'BOTH'));
  // Hold mode never cancels opposite entry reservations or closes a held position.
  const hold=options.opposite==='hold';
  const oppositeOpening=list=>list.some(o=>o.side!==direction&&o.positionSide===(dual?opposite:'BOTH')&&
   o.reduceOnly!==true&&o.reduceOnly!=='true'&&o.closePosition!==true&&o.closePosition!=='true');
  const oppositeHeld=list=>list.some(p=>dual?p.positionSide===opposite&&Math.abs(Number(p.positionAmt))>0:
   p.positionSide==='BOTH'&&(side==='LONG'?Number(p.positionAmt)<0:Number(p.positionAmt)>0));
  if(hold&&(options.closeOnly||pending.length||oppositeOpening(orders)))return;
  if(options.entryOnly&&pending.length)return;
  for(const o of pending){check();await cancelConfirmed(o);}
  const rules=await io.filters();
  let closed=false,attempt=0,remaining=Infinity;
  const closeKind=options.closeOrderType??'GTC',offset=options.postOffset??0;
  if(!['GTC','GTX'].includes(closeKind)||!Number.isFinite(offset)||offset<0||offset>1000)throw Error('자동 청산 방식/호가 간격 확인 필요');
  const deadline=Number(options.retryUntil),expired=()=>Number.isFinite(deadline)&&io.now()>=deadline;
  const waitForRetry=()=>io.wait(Number.isFinite(deadline)?Math.max(0,Math.min(5000,deadline-io.now())):5000);
  const canSend=()=>{check();if(!isCurrentStrategy()||expired())throw Error('전략 또는 신호 유효시간 변경 · 주문 미전송');};
  const closePrice=()=>io.bookPrice(side,rules.price.tickSize,closeKind==='GTX',closeKind==='GTX'?offset:0);
  while(true){
   check();
   const rows=await io.positions(hold);
   const pos=rows.find(p=>dual?p.positionSide===opposite:
    p.positionSide==='BOTH'&&(side==='LONG'?Number(p.positionAmt)<0:Number(p.positionAmt)>0));
   if(!pos)break;
   if(options.entryOnly||options.opposite==='hold')return;
   const quantity=Math.abs(Number(pos.positionAmt));
   if(!(quantity>0)||quantity>remaining+1e-10)throw Error('청산 후 실보유 수량 재확인 필요');
   if(expired()||!isCurrentStrategy())return {entryMessage:'자동 청산 · 신호 유효시간 종료 · 실제 잔여 포지션 확인'};
   closed=true;
   const price=await closePrice();
   canSend();
   let order;
   try{order=await io.place({symbol:'BTCUSDT',type:'LIMIT',timeInForce:closeKind,price,
    side:direction,positionSide:dual?opposite:'BOTH',...(!dual?{reduceOnly:'true'}:{}),
    quantity:String(pos.positionAmt).replace(/^-/,''),
    newClientOrderId:'hnAutoC'+signalId+'-'+(++attempt),newOrderRespType:'RESULT'},canSend);}
   catch(e){if(closeKind!=='GTX'||e?.postOnlyRejected!==true)throw e;await waitForRetry();check();continue;}
   let final=order;
   if(order.status!=='FILLED'){
    await waitForRetry();
    await interrupted(order,check,isCurrentStrategy);
    const latest=await io.lookup(order.orderId);
    final=terminal.has(latest.status)?latest:await cancelConfirmed(order);
   }
   const filled=Number(final.executedQty);
   if(final.executedQty==null||!(filled>=0&&filled<=quantity+1e-10)||final.status==='FILLED'&&Math.abs(filled-quantity)>1e-10)throw Error('청산 체결 수량 확인 필요');
   remaining=Math.max(0,quantity-filled);
   // A fresh position read determines the residual even if cancellation
   // raced the final fill. Never size a replacement from the original order.
  }
  if(options.closeOnly||!(options.strong||options.allowNormal===true)||!isCurrentStrategy())return;
  if(((closed||pending.length)&&options.opposite!=='switch')||
     (options.direction!=='BOTH'&&options.direction!==side))return;
  if(io.canEnter?.()===false)throw Error('실제 익절·손절 주문 수량 확인 필요 · 신규 자동 진입 중지');
  const orderType=options.orderType??'GTC';
  if(!['GTX','GTC','MARKET'].includes(orderType))throw Error('자동 진입 주문 방식 확인 필요');
  const marketEntry=orderType==='MARKET',postOnly=orderType==='GTX';
  const entryLot=marketEntry?rules.market:rules.lot;
  if(!entryLot||!(Number(entryLot.stepSize)>0))throw Error('진입 수량 필터 확인 필요');
  const entryPrice=()=>io.bookPrice(marketEntry?'LONG':side,rules.price.tickSize,postOnly,postOnly?offset:0);
  const stages=await io.stages(side,dual);
  const count=io.value('pyramidEntryCount'),lev=io.value('lev');
  if(!Number.isInteger(count)||count<1||count>7)throw Error('진입 단계 설정 확인 필요');
  if(stages.used>=count)return;
  if(!io.marginMode())throw Error('기존 주문의 증거금 비율 설정 확인 필요');
  await io.verifyLeverage(lev);
  const available=await io.available();
  const price=await entryPrice();
  const allocation=io.allocate({available,pct:io.value('marginPct'),side,dual,
   live:stages.live,open:stages.open,lev,price:Number(price),lot:entryLot,minNotional:rules.minNotional,count,used:stages.used});
  check();
  if(!isCurrentStrategy())return;
  if(hold){
   // The account can change during sizing. Recheck immediately before entry;
   // never intentionally turn an entry into a one-way position reduction.
   const [latestOrders,latestPositions]=await Promise.all([io.open(),io.positions(true)]);
   if(oppositeOpening(latestOrders)||oppositeHeld(latestPositions)||
      latestOrders.some(o=>o.clientOrderId?.startsWith('hnAutoC')))return;
   check();if(!isCurrentStrategy())return;
  }
  // Reprice only the unfilled portion of one logical entry, never another stage.
  const step=Number(entryLot.stepSize);
  const units=q=>{
   const n=Number(q)/step,u=Math.round(n);
   if(q==null||q===''||!Number.isSafeInteger(u)||u<0||Math.abs(n-u)>1e-7)
    throw Error('진입 체결 수량 확인 필요 · 재주문 중단');
   return u;
  };
  let left=units(allocation.quantity),attemptNo=0,filledUnits=0,filledMargin=0,nextPrice=price;
  if(!left)throw Error('진입 수량 확인 필요');
  const stageKey='hnAutoE'+signalId;
  const qtyAt=rows=>rows.filter(p=>dual?p.positionSide===side:
   p.positionSide==='BOTH'&&(side==='LONG'?Number(p.positionAmt)>0:Number(p.positionAmt)<0))
   .reduce((sum,p)=>sum+units(String(p.positionAmt).replace(/^-/ ,'')),0);
  const startQty=qtyAt(stages.live),pct=io.value('marginPct');
  const incomplete=msg=>({entryMessage:'자동 진입 · '+msg+' · 추가 재주문 없음'});
  while(left>0){
   check();if(!isCurrentStrategy())return;
   if(expired())return incomplete('신호 유효시간 종료');
   const quantity=roundDown(left*step,entryLot.stepSize);
   if(units(quantity)!==left)throw Error('진입 잔량 정밀도 확인 필요');
   const clientId=stageKey+(attemptNo?'-'+attemptNo:'');
   let order,definitePostReject=false;
   try{
    order=await io.place({symbol:'BTCUSDT',side:direction,positionSide:dual?side:'BOTH',
     ...(marketEntry?{type:'MARKET'}:{type:'LIMIT',timeInForce:orderType,price:nextPrice}),
     quantity,newClientOrderId:clientId,newOrderRespType:'RESULT'},canSend);
   }catch(e){
    if(!postOnly||e?.postOnlyRejected!==true)throw e;
    definitePostReject=true;
   }
   let filled=0;
   if(!definitePostReject){
   // Keep the original order ID for protection and uncertain-fill reconciliation.
   if(!terminal.has(order.status)||Number(order.executedQty)>0)io.record(side,order,stageKey,{tpOrderType:options.tpOrderType??'GTC',postOffset:offset});
   const confirmed=state=>{
    if(String(state?.orderId)!==String(order.orderId)||state.clientOrderId!==clientId||
       !['NEW','PARTIALLY_FILLED',...terminal].includes(state.status)||units(state.origQty)!==left)
     throw Error('진입 주문 상태 확인 필요 · 재주문 중단');
    const filled=units(state.executedQty);
    if(filled>left||(state.status==='FILLED'&&filled!==left)||
       (state.status==='NEW'&&filled!==0)||(state.status==='PARTIALLY_FILLED'&&!(filled>0&&filled<left)))
     throw Error('진입 체결 수량 불일치 · 재주문 중단');
    return filled;
   };
   if(confirmed(order)===left)return;
   if(terminal.has(order.status))return incomplete(marketEntry?'시장가 주문 종료 · 실제 체결 수량 확인':'거래소 주문 종료');
   if(marketEntry){
    // A market order is never blindly repeated. Resolve the same ID only.
    await io.wait(5000);check();
    const state=await io.lookup(order.orderId);
    if(confirmed(state)===left)return;
    if(terminal.has(state.status))return incomplete('시장가 주문 종료 · 실제 체결 수량 확인');
    throw Error('시장가 주문 체결 확인 필요 · 동일 신호 재주문 금지');
   }
   // A stale signal must not block or interfere with the next candle.
   const waitMs=Number.isFinite(deadline)?Math.max(0,Math.min(5000,deadline-io.now())):5000;
   await io.wait(waitMs);
   await interrupted(order,check,isCurrentStrategy);
   const latest=await io.lookup(order.orderId);
   const observed=confirmed(latest);
   if(observed===left)return;
   if(terminal.has(latest.status))return incomplete('주문 취소 또는 종료 확인');
   await interrupted(order,check,isCurrentStrategy);
   const final=await cancelConfirmed(order);
   filled=confirmed(final);
   if(filled<observed)throw Error('진입 체결 누적량 불일치 · 재주문 중단');
   if(filled===left)return;
   if(final.status!=='CANCELED')return incomplete('거래소 주문 종료');
   check();
   if(!filled)io.forget(side,order.orderId,stageKey);
   if(filled){
    const avg=Number(final.avgPrice),quote=Number(final.cumQuote);
    const cost=quote>0?quote:avg>0?avg*filled*step:NaN;
    if(!Number.isFinite(cost))throw Error('부분 체결 금액 확인 필요 · 재주문 중단');
    filledMargin+=cost/lev;
   }
   }else{
    // -5022 is a definitive maker-only rejection; no order exists to cancel.
    await io.wait(Number.isFinite(deadline)?Math.max(0,Math.min(5000,deadline-io.now())):5000);
    check();if(!isCurrentStrategy())return;
   }
   left-=filled;filledUnits+=filled;
   if(!isCurrentStrategy())return;
   if(expired())return incomplete('다음 확정봉 도달 · 미체결 잔량 취소');
   if(!io.marginMode()||io.value('lev')!==lev||io.value('marginPct')!==pct||io.value('pyramidEntryCount')!==count)
    return incomplete('진입 설정 변경');
   const [latestOrders,latestPositions,latestMode,newPrice,newAvailable]=await Promise.all([
    io.open(),io.positions(true),io.mode(),entryPrice(),io.available(),io.verifyLeverage(lev)
   ]);
   check();if(!isCurrentStrategy())return;
   if(expired())return incomplete('다음 확정봉 도달');
   if(latestMode!==dual||oppositeOpening(latestOrders)||oppositeHeld(latestPositions)||
      latestOrders.some(o=>o.clientOrderId?.startsWith('hnAutoC')||o.clientOrderId?.startsWith('hnStage1C')||o.clientOrderId?.startsWith(stageKey))||
      qtyAt(latestPositions)!==startQty+filledUnits)
    return incomplete('계좌 포지션 또는 주문 변경 감지');
   if(!io.marginMode()||io.value('lev')!==lev||io.value('marginPct')!==pct||io.value('pyramidEntryCount')!==count)
    return incomplete('진입 설정 변경');
   const residual=left*step,p=Number(newPrice);
   if(!(residual>=Number(entryLot.minQty)&&residual<=Number(entryLot.maxQty)&&
        p>0&&residual*p>=Number(rules.minNotional)))
    return incomplete('잔량이 거래소 최소 주문 조건 미달');
   const futureReserve=(count-stages.used-1)*Number(allocation.minQty)*p/lev;
   if(!(Number.isFinite(newAvailable)&&residual*p/lev<=newAvailable*(pct===100?1:.95)+1e-8&&
        filledMargin+residual*p/lev+futureReserve<=allocation.remaining+1e-8))
    return incomplete('기존 증거금 한도 또는 사용 가능 잔고 부족');
   nextPrice=newPrice;attemptNo++;
   io.progress?.(side,attemptNo);
  }
 }
 return execute;
}
const pcEntryFrames=['1m','3m','5m','10m','15m','30m','1h'];
// Evaluate at the selected candle's close. A lower-timeframe signal may
// precede that close. A still-forming candle cannot confirm an entry.
async function readPcEntrySignal(base,closeTime,readBars,alignment='aligned'){
 if(!pcEntryFrames.includes(base)||!['aligned','base'].includes(alignment))return null;
 const frames=alignment==='base'?[base]:pcEntryFrames.slice(0,pcEntryFrames.indexOf(base)+1);
 if(!frames.length)return null;
 const latest=await Promise.all(frames.map(async tf=>{
  const duration=candleDuration[tf],end=Math.floor(closeTime/duration)*duration;
  const bars=await readBars(tf,end);
  if(!bars.length||bars.at(-1).t+duration!==end)return null;
  const arrows=chartRmiZoneMarkers(bars,0,bars.length,end,tf);
  return arrows.filter(a=>!a.aggressive&&(a.side==='LONG'||a.side==='SHORT')).at(-1);
 }));
 const trigger=latest.at(-1);
 if(!trigger||trigger.barTime+candleDuration[base]!==closeTime||
   !latest.every(a=>a?.side===trigger.side))return null;
 return {symbol:'BTCUSDT',side:trigger.side,strong:trigger.strong===true,barTime:trigger.barTime,closeTime};
}
// A single permitted side in close-only mode can manage a real position
// opened before arming (manual or automated). Only a fresh base candle
// triggers this exit; entry alignment/strength must not block that exit.
async function readPcExistingCloseSignal(base,closeTime,readBars,direction,opposite,readPositions){
 if(opposite!=='close'||!['LONG','SHORT'].includes(direction)||!pcEntryFrames.includes(base))return null;
 const duration=candleDuration[base],bars=await readBars(base,closeTime);
 if(!bars.length||bars.at(-1).t+duration!==closeTime)return null;
 const trigger=chartRmiZoneMarkers(bars,0,bars.length,closeTime,base)
  .filter(a=>!a.aggressive&&(a.side==='LONG'||a.side==='SHORT')).at(-1);
 if(!trigger||trigger.barTime+duration!==closeTime||trigger.side===direction)return null;
 const rows=await readPositions();
 const held=rows.some(p=>p.positionSide===direction&&Math.abs(Number(p.positionAmt))>0||
  p.positionSide==='BOTH'&&(direction==='LONG'?Number(p.positionAmt)>0:Number(p.positionAmt)<0));
 if(!held)return null;
 return {symbol:'BTCUSDT',side:trigger.side,strong:false,closeOnly:true,barTime:trigger.barTime,closeTime};
}
function readPcBullMinuteSignal(bars,end){
 const last=bars.length-1;
 if(last<201||bars[last].t+60000!==end)return null;
 const series=[20,50,200].map(period=>disparitySeries(bars,period));
 const events=disparityTransitionEvents(...series,last);
 if(!events.some(e=>e.label==='상승 전환 2단계'&&Math.ceil(e.index)===last))return null;
 return {symbol:'BTCUSDT',side:'LONG',entryOnly:true,minuteStage:true,barTime:bars[last].t,closeTime:end};
}
async function pcConfirmedKlines(tf,end){
 const native=tf==='10m'?'5m':tf,limit=tf==='10m'?1000:500;
 const path='/fapi/v1/klines?symbol=BTCUSDT&interval='+native+'&limit='+limit+'&endTime='+(end-1);
 const response=await fetch(base+path,{cache:'no-store',signal:AbortSignal.timeout(9000)});
 if(!response.ok)throw Error('확정봉 조회 HTTP '+response.status);
 const raw=await response.json(),step=candleDuration[native];
 if(!Array.isArray(raw)||raw.length<23)throw Error('확정봉 부족');
 const bars=raw.map((v,i)=>{
  const bar={t:Number(v[0]),o:Number(v[1]),h:Number(v[2]),l:Number(v[3]),c:Number(v[4]),v:Number(v[5])};
  if(bar.t!==end-(raw.length-i)*step||Number(v[6])!==bar.t+step-1||
     !Object.values(bar).every(Number.isFinite)||!(bar.l>0&&bar.v>0)||
     bar.l>Math.min(bar.o,bar.c)||bar.h<Math.max(bar.o,bar.c))throw Error('확정봉 누락 또는 가격 오류');
  return bar;
 });
 return tf==='10m'?buildTenMinuteCandles(bars,true):bars;
}

// Latch at arming for an existing position OR an opening LIMIT reservation.
// Never unlock entries just because a reservation disappears or a position closes.
function pcHeldStartMode(rows,orders,direction,opposite){
 if(opposite!=='close'||!['LONG','SHORT'].includes(direction))return false;
 if(rows.length){
  if(!rows.some(p=>p.positionSide===direction&&Math.abs(Number(p.positionAmt))>0||
   p.positionSide==='BOTH'&&(direction==='LONG'?Number(p.positionAmt)>0:Number(p.positionAmt)<0)))
   throw Error('보유 포지션과 진입 허용 방향이 다릅니다. 방향 설정을 확인하세요.');
  return true;
 }
 const reservations=orders.filter(reservationEditEligible);
 if(!reservations.length)return false;
 if(!reservations.some(o=>o.side===(direction==='LONG'?'BUY':'SELL')))
  throw Error('예약진입 주문과 진입 허용 방향이 다릅니다. 방향 설정을 확인하세요.');
 return true;
}
// One-shot, same-browsing-context handoff; never a persistent auto-start preference.
const pcAutoReloadKey='hanine.pc.auto.reload-handoff.v1';
function takePcAutoReload(){
 let row;
 try{row=JSON.parse(sessionStorage.getItem(pcAutoReloadKey));sessionStorage.removeItem(pcAutoReloadKey);}catch{return null;}
 const nav=performance.getEntriesByType('navigation')[0];
 if(!row||row.v!==1||typeof row.at!=='number'||!Number.isFinite(row.at)||
    typeof row.account!=='string'||! /^[a-f0-9]{64}$/.test(row.account)||
    typeof row.prefs!=='string'||typeof row.heldOnly!=='boolean'||
    typeof row.interrupted!=='boolean'||typeof row.uncertain!=='boolean')return null;
 const age=performance.timeOrigin-row.at;
 if(!nav||!Number.isFinite(age)||age< -10000||age>60000)return null;
 const marker=new URL(location.href).searchParams.get('app_refresh');
 if(nav.type!=='reload'&&!(nav.type==='navigate'&&typeof row.update==='string'&&row.update&&marker===row.update))return null;
 return row;
}
async function pcAutoAccountFingerprint(credentials){
 if(!credentials?.apiKey||!credentials?.apiSecret)throw Error('API 자동 연결 필요');
 const bytes=new TextEncoder().encode(JSON.stringify([credentials.apiKey,credentials.apiSecret]));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
function initPcSignalExecution(){
 // Presentation alone never grants the Windows live automatic engine.
 if(typeof hanineWindowsHost!=='function'||!hanineWindowsHost()||document.documentElement.id!=='hanine-windows')return;
 const toggle=$('pcSignalArm'),info=$('pcSignalExecutionStatus');
 if(!toggle||!info)return;
 let armedAt=0,lastEvaluated=0,scanning=false,clock=null;
 const configured=()=>pcEntryFrames.includes($('pcSignalTimeframe').value)&&
  ['LONG','SHORT','BOTH'].includes($('pcSignalDirection').value)&&['close','switch','hold'].includes($('pcSignalOpposite').value)&&
  ['aligned','base'].includes($('pcSignalAlignmentMode').value)&&['strong','all'].includes($('pcSignalStrength').value)&&
  ['off','on'].includes($('pcSignalMinuteException').value)&&['GTX','GTC','MARKET'].includes($('pcSignalOrderType').value)&&
  ['FOLLOW','GTX','GTC'].includes($('pcSignalCloseOrderType')?.value)&&['FOLLOW','GTX','GTC'].includes($('pcSignalTpOrderType')?.value)&&
  $('pcSignalPostOffset')?.value.trim()!==''&&Number.isFinite(val('pcSignalPostOffset'))&&val('pcSignalPostOffset')>=0&&val('pcSignalPostOffset')<=1000;
 let armed=false,starting=false,heldOnly=false,armedApi=null,epoch=0,active=false;
 let accountFingerprint=null,updateMarker=null,mutationPending=0,mutationUncertain=false,departing=false,executingCredentials=null;
 window.btcPcSignalAutomationActive=()=>armed||starting||active||scanning||mutationPending>0;
 window.btcPcSignalRepriceAllowed=()=>armed&&!departing&&!mutationUncertain;
 const policyIds=['pcSignalTimeframe','pcSignalDirection','pcSignalOpposite','pcSignalAlignmentMode','pcSignalStrength','pcSignalMinuteException','pcSignalOrderType','pcSignalCloseOrderType','pcSignalTpOrderType','pcSignalPostOffset'];
 const prefsSnapshot=()=>JSON.stringify([...policyIds,'rmiSignalStrategy','sizeMode','lev','marginPct','pyramidEntryCount','stop','rr'].map(id=>$(id)?.value??null));
 const clearHandoff=()=>{try{sessionStorage.removeItem(pcAutoReloadKey);}catch{}};
 const stop=(preserveHandoff=false)=>{
  if(preserveHandoff!==true)clearHandoff();
  clearInterval(clock);clock=null;armed=false;starting=false;heldOnly=false;armedApi=null;accountFingerprint=null;updateMarker=null;epoch++;
  toggle.dataset.armed='false';info.textContent='실전 자동매매 꺼짐';toggle.textContent='실전 자동매매 시작';
 };
 // Do not navigate during an active signal, an exchange write, or restoration.
 window.btcPcAutoPrepareUpdate=marker=>{
  if(departing||starting||active||scanning||mutationPending||window.btcStage1ExitMutationBusy?.())return false;
  updateMarker=armed?String(marker):null;return true;
 };
 const exchangeMutation=async fn=>{
  mutationPending++;try{return await fn();}
  catch(e){if(e?.postOnlyRejected!==true)mutationUncertain=true;throw e;}
  finally{mutationPending--;}
 };
 const updateButton=()=>{toggle.disabled=!armed&&!starting&&!configured();};
 const strategy=$('rmiSignalStrategy');
 let strategyRevision=0,selectedStrategy=strategy.value;
 const waiting=()=>strategy.selectedOptions[0].textContent+(heldOnly?
  ' · 기존 보유/예약 '+($('pcSignalDirection').value==='SHORT'?'숏':'롱')+' 청산 전용 · 신규/추가 진입 금지 · 체결 후 새 반대 확정 신호 대기':
  ($('pcSignalOpposite').value==='hold'?' · 유지 (반대 신호 청산 없음)':'')+' · 새 확정 신호 대기');
 strategy.addEventListener('change',()=>{
  if(strategy.value===selectedStrategy)return;
  selectedStrategy=strategy.value;
  strategyRevision++;
  if(armed){armedAt=Date.now();info.textContent=waiting();}
 });
 for(const id of policyIds){
  const changed=()=>{if(armed||starting){stop();info.textContent='설정 변경 · 실전 자동매매 꺼짐';}updateButton();};
  $(id).addEventListener('change',changed);if(id==='pcSignalPostOffset')$(id).addEventListener('input',changed);
 }
 updateButton();
 const arm=(api,fingerprint,closeOnly)=>{
  armedApi=api;accountFingerprint=fingerprint;heldOnly=closeOnly;starting=false;mutationUncertain=false;
  armedAt=Date.now();lastEvaluated=0;clock=setInterval(evaluateClose,500);
  armed=true;toggle.dataset.armed='true';toggle.textContent='실전 자동매매 중지';info.textContent=waiting();updateButton();
 };
 toggle.onclick=async()=>{
  if(armed||starting){stop();updateButton();info.textContent='자동 주문 중지';return;}
  if(departing||active||mutationPending)return;
  if(window.btcStage1ExitActive?.()){info.textContent='반대 1단계 자동청산을 OFF로 전환하고 주문 상태를 확인하세요.';return;}
  clearHandoff();
  if(!configured()||!credentialsSafe())return;
  const credentials=cred(),api=credentials?.apiKey,direction=$('pcSignalDirection').value,opposite=$('pcSignalOpposite').value;
  if(!api)return;
  const stamp=++epoch;
  starting=true;toggle.textContent='시작 확인 취소';info.textContent='실보유 포지션 및 예약진입 주문 확인 중 · 아직 주문 감시 시작 전';
  try{
   const closeOnlyMode=opposite==='close'&&['LONG','SHORT'].includes(direction);
   // Read the open order book before positions: a reservation that fills
   // between these reads still locks the session through one of the snapshots.
   const orders=closeOnlyMode?await fetchOpenOrders():[];
   if(epoch!==stamp||!starting)return;
   if(cred()?.apiKey!==api||!configured())throw Error('계좌 또는 설정 변경');
   const rows=closeOnlyMode?await currentManualPositions(true):[];
   if(epoch!==stamp||!starting)return;
   if(cred()?.apiKey!==api||!configured())throw Error('계좌 또는 설정 변경');
   const closeOnly=pcHeldStartMode(rows,orders,direction,opposite);
   const fingerprint=await pcAutoAccountFingerprint(credentials);
   if(epoch!==stamp||!starting)return;
   if(cred()?.apiKey!==api||cred()?.apiSecret!==credentials.apiSecret||!configured())throw Error('계좌 또는 설정 변경');
   arm(api,fingerprint,closeOnly);
  }catch(e){
   if(epoch===stamp){stop();updateButton();info.textContent='자동매매 시작 실패 · '+e.message;}
  }
 };
 document.addEventListener('btc:real-account-cleared',()=>{stop();updateButton();});
 window.addEventListener('pagehide',event=>{
  departing=true;clearHandoff();
  if(armed&&accountFingerprint&&!event.persisted){
   try{sessionStorage.setItem(pcAutoReloadKey,JSON.stringify({v:1,at:Date.now(),account:accountFingerprint,
    prefs:prefsSnapshot(),heldOnly,update:updateMarker,interrupted:active,uncertain:mutationPending>0||mutationUncertain}));}catch{}
  }
  stop(true);
 });
 window.addEventListener('pageshow',event=>{
  if(event.persisted){departing=false;stop();updateButton();}
 });
 async function restoreAfterReload(){
  const handoff=takePcAutoReload();
  if(!handoff)return;
  const fail=reason=>{stop();updateButton();info.textContent='자동매매 복구 중지 · '+reason;};
  if(window.btcStage1ExitActive?.()){fail('반대 1단계 자동청산 작동 중');return;}
  if(handoff.uncertain){fail('새로고침 중 주문 접수/취소 결과 미확인 · 바이낸스 주문 확인 후 직접 시작');return;}
  if(!configured()||prefsSnapshot()!==handoff.prefs){fail('이전 설정과 달라짐 · 직접 시작 필요');return;}
  const stamp=++epoch;
  starting=true;toggle.textContent='자동매매 복구 취소';info.textContent='자동매매 ON 복구 중 · API 및 기존 주문 확인';
  updateButton();
  try{
   const until=Date.now()+20000;
   while(!credentialsSafeSilent()&&Date.now()<until){
    await new Promise(r=>setTimeout(r,200));
    if(epoch!==stamp||!starting||departing)return;
   }
   if(!credentialsSafeSilent())throw Error('API 자동 연결 실패 · 직접 시작 필요');
   const credentials=cred(),fingerprint=await pcAutoAccountFingerprint(credentials);
   if(epoch!==stamp||!starting||departing)return;
   if(fingerprint!==handoff.account)throw Error('API 계좌 변경 · 직접 시작 필요');
   const orders=await fetchOpenOrders();
   if(epoch!==stamp||!starting||departing)return;
   await currentManualPositions(true);
   if(epoch!==stamp||!starting||departing)return;
   if(!Array.isArray(orders)||orders.some(o=>o.clientOrderId?.startsWith('hnAutoC')||o.clientOrderId?.startsWith('hnStage1C')))
    throw Error('이전 자동 청산 주문 확인 필요 · 직접 시작 필요');
   if(cred()?.apiKey!==credentials.apiKey||cred()?.apiSecret!==credentials.apiSecret||
      !configured()||prefsSnapshot()!==handoff.prefs)
    throw Error('계좌 또는 설정 변경 · 직접 시작 필요');
   if(handoff.heldOnly&&($('pcSignalOpposite').value!=='close'||!['LONG','SHORT'].includes($('pcSignalDirection').value)))
    throw Error('기존 청산 전용 설정 확인 필요');
   // Retain the original close-only latch, not a fresh arming classification.
   arm(credentials.apiKey,fingerprint,handoff.heldOnly);
   info.textContent='새로고침 후 자동매매 ON 복구 · '+waiting()+
    (handoff.interrupted?' · 이전 주문은 유지, 이전 신호 재주문 없음':'');
  }catch(e){if(epoch===stamp&&!departing)fail(e.message);}
 }
 const accountGuard=()=>{if(departing||!sameApi(executingCredentials,cred()))throw Error('자동 주문 계좌/창 상태 변경');};
 const execute=createPcSignalExecutor({
  mode,open:fetchOpenOrders,positions:currentManualPositions,filters,
  canCleanup:()=>!departing&&sameApi(executingCredentials,cred()),canEnter:()=>!window.btcAutoProtectionNeedsReview?.(),
  lookup:orderId=>{accountGuard();return signed('GET','/fapi/v1/order',{symbol,orderId});},
  cancel:orderId=>exchangeMutation(()=>{accountGuard();return signed('DELETE','/fapi/v1/order',{symbol,orderId},accountGuard);}),
  place:(params,guard)=>exchangeMutation(async()=>{
   let result;
   try{result=await signed('POST','/fapi/v1/order',params,()=>{accountGuard();guard?.();});}
   catch(e){
    if(e?.notSent===true)throw e;
    if(params.timeInForce==='GTX'&&/^Binance -5022(?:\s|$)/.test(String(e?.message||''))){
     const rejected=Error('Post Only 즉시 체결 가격 거절');rejected.postOnlyRejected=true;throw rejected;
    }
    // Other errors (timeouts, network errors, unknown responses) are not
    // definite rejections: reconcile by the exact original client ID.
    accountGuard();result=await signed('GET','/fapi/v1/order',{symbol,origClientOrderId:params.newClientOrderId});
   }
   const statuses=params.type==='MARKET'||params.timeInForce==='GTX'?['NEW','PARTIALLY_FILLED','FILLED','CANCELED','EXPIRED','EXPIRED_IN_MATCH','REJECTED']:['NEW','PARTIALLY_FILLED','FILLED'];
   if(!result?.orderId||result.clientOrderId!==params.newClientOrderId||!statuses.includes(result.status))
    throw Error('실제 주문 접수 확인 필요');
   return result;
  }),
  async price(step){
   const quote=await publicJson('/fapi/v2/ticker/price?symbol='+symbol);
   if(quote?.symbol!==symbol||!(Number(quote.price)>0))throw Error('현재가 조회 실패');
   return roundDown(Number(quote.price),step);
  },
  async bookPrice(side,step,maker,offset=0){
   const book=await publicJson('/fapi/v1/ticker/bookTicker?symbol='+symbol);
   return pcAutoQuotePrice(book,side,step,maker,offset);
  },
  async available(){
   const rows=await signed('GET','/fapi/v3/balance');
   return Number(rows.find(x=>x.asset==='USDT')?.availableBalance);
  },
  wait:ms=>new Promise(r=>setTimeout(r,ms)),now:()=>Date.now(),stages:usedManualStages,value:val,
  marginMode:()=>$('sizeMode').value==='margin',verifyLeverage,allocate:marginPyramidAllocation,
  forget:forgetUnfilledAutoStageOrder,
  progress(side,attempt){info.textContent='자동 '+(side==='LONG'?'롱':'숏')+' 진입 · 미체결 잔량 재주문 '+attempt+'회';},
  record(side,order,stageKey,autoPolicy){
   saveStageRecord(side,order,null,stageKey,autoPolicy);
   document.dispatchEvent(new CustomEvent('btc:manual-entry-placed',{detail:{side,orderId:String(order.orderId),
    status:order.status,filled:Number(order.executedQty||0),limitPrice:order.price}}));
  }
 });
 async function evaluateClose(){
  if(!armed||scanning||active||demo)return;
  if(window.btcStage1ExitActive?.()){stop();updateButton();info.textContent='반대 1단계 자동청산 작동 중 · 기존 자동매매 중지';return;}
  if(!armedApi||cred()?.apiKey!==armedApi){stop();updateButton();info.textContent='계좌 변경 · 자동매매 중지';return;}
  const tf=$('pcSignalTimeframe').value,step=candleDuration[tf],now=Date.now();
  const alignment=$('pcSignalAlignmentMode').value;
  const minuteRule=!heldOnly&&alignment==='aligned'&&$('pcSignalMinuteException').value==='on'&&selectedStrategy==='bull'&&$('pcSignalDirection').value!=='SHORT';
  const interval=minuteRule?60000:step;
  const end=Math.floor((now-1800)/interval)*interval;
  if(end<=armedAt||end<=lastEvaluated||now-end>15000)return;
  const version=epoch,revision=strategyRevision;
  scanning=true;
  try{
   const cachedBars=new Map();
   const readBars=(frame,time)=>{
    const key=frame+':'+time;
    if(!cachedBars.has(key))cachedBars.set(key,pcConfirmedKlines(frame,time));
    return cachedBars.get(key);
   };
   const heldClose=end%step===0?await readPcExistingCloseSignal(tf,end,readBars,
    $('pcSignalDirection').value,$('pcSignalOpposite').value,currentManualPositions):null;
   const regular=heldClose||(!heldOnly&&end%step===0?await readPcEntrySignal(tf,end,readBars,alignment):null);
   let signal=regular;
   if(!heldClose&&minuteRule&&(!regular||(regular.side==='LONG'&&!regular.strong))){
    const stage=readPcBullMinuteSignal(await readBars('1m',end),end);
    if(stage)signal=regular?{...regular,minuteStage:true}:stage;
   }
   if(!armed||epoch!==version||strategyRevision!==revision)return;
   lastEvaluated=end;
   if(signal&&Date.now()-end<=15000)await executeSignal(signal,revision,interval);
  }catch(e){if(armed&&epoch===version&&strategyRevision===revision){lastEvaluated=end;info.textContent='이번 기준봉 조회 실패 · '+e.message;}}
  finally{scanning=false;}
 }
 async function executeSignal(d,revision,interval){
  const isCurrentStrategy=()=>strategyRevision===revision;
  const stamp=epoch,api=armedApi;
  const check=()=>{if(!armed||epoch!==stamp||!api||cred()?.apiKey!==api||!sameApi(executingCredentials,cred()))throw Error('자동 주문 중지 또는 계좌 변경');};
  const key='hanine.pc.auto.signal.'+stageAccountId(),id=d.closeTime.toString(36)+(d.side==='LONG'?'L':'S');
  const entryKind=$('pcSignalOrderType').value,follow=id=>$(id).value==='FOLLOW'?(entryKind==='GTX'?'GTX':'GTC'):$(id).value;
  const options={orderType:entryKind,closeOrderType:follow('pcSignalCloseOrderType'),tpOrderType:follow('pcSignalTpOrderType'),postOffset:val('pcSignalPostOffset'),retryUntil:d.closeTime+interval,strong:d.strong||d.minuteStage,allowNormal:$('pcSignalStrength').value==='all',entryOnly:d.entryOnly===true,closeOnly:heldOnly||d.closeOnly===true,direction:$('pcSignalDirection').value,opposite:$('pcSignalOpposite').value};
  active=true;executingCredentials=cred();mutationUncertain=false;
  try{
   await navigator.locks.request(key,{ifAvailable:true},async lock=>{
    if(!lock||!isCurrentStrategy()||Number(localStorage.getItem(key))>=d.closeTime)return;
    if(window.btcAutoTpNeedsReview?.())throw Error('자동 익절 주문 확인 필요 · 자동 주문 중지');
    if(window.btcAutoTpExitPending?.()){info.textContent='자동 익절 잔량 관리 중 · 새 신호 주문 보류';return;}
    if(heldOnly&&!d.closeOnly)return;
    if(!configured()||!['SHORT','LONG','BOTH'].includes(options.direction)||!['close','switch','hold'].includes(options.opposite))throw Error('자동 주문 진입 설정 확인 필요');
    if(!options.closeOnly&&![val('stop'),val('rr')].every(x=>x>=.1&&x<=100))throw Error('익절·손절 설정 확인 필요');
    check();localStorage.setItem(key,String(d.closeTime));
    const result=await execute(d.side,id,options,check,isCurrentStrategy);
    mutationUncertain=false;
    if(!isCurrentStrategy()||!armed||epoch!==stamp)return;
    info.textContent=result?.entryMessage||(heldOnly?'기준봉 반대 신호 청산 처리 · 청산 전용 유지 · 신규/추가 진입 금지 (일반 자동매매는 중지 후 재시작)':d.closeOnly?'기준봉 반대 신호 청산 처리 · '+(d.side==='LONG'?'숏':'롱')+' · 반대 신규 진입 없음':options.opposite==='hold'?'유지 모드 · '+rmiMarkerLabel(d)+' 신호 확인 · 반대 신호 청산 없음':d.minuteStage?'1분봉 모의 롱 2단계 처리 완료':d.strong?'신호 처리 완료 · '+rmiMarkerLabel(d):'일반 신호 처리 · '+d.side+ (options.allowNormal?' · 일반 신호 진입 허용':' · 신규 진입 제외'));
   });
  }catch(err){if(epoch===stamp){stop();info.textContent='자동매매 중지 · '+err.message;}else if(!armed&&!starting){info.textContent='자동매매 중지 · '+err.message;}}
  finally{active=false;executingCredentials=null;}
 }
 void restoreAfterReload();
}

/* Opposite disparity stage 1: independently armed, CLOSE ONLY.
 * No forecast, viewport, historical comparison or unfinished candle can trade.
 * No automatic replacement, cancellation of user orders, or reverse entry. */
function stageOneExitSignal(bars,tf,end){
 const n=bars?.length||0,step=candleDuration[tf];
 if(n<202||!(step>0)||bars[n-1].t+step!==end||bars[n-2].t+step!==bars[n-1].t)return null;
 const lines=[20,50,200].map(period=>disparitySeries(bars,period));
 const previous=disparityTransitionAt(...lines,n-2),current=disparityTransitionAt(...lines,n-1);
 if(previous.label===current.label)return null;
 const side=current.label==='하락 전환 1단계'?'LONG':current.label==='상승 전환 1단계'?'SHORT':null;
 return side?{side,tf,closeTime:end,barTime:bars[n-1].t,label:current.label}:null;
}
function stageOneExitPosition(rows,dual,side){
 if(!Array.isArray(rows)||!['LONG','SHORT'].includes(side)||typeof dual!=='boolean'||
    rows.some(p=>p?.symbol!==symbol||!['LONG','SHORT','BOTH'].includes(p.positionSide)||
    (dual?p.positionSide==='BOTH':p.positionSide!=='BOTH')||p.positionAmt==null||p.positionAmt===''||
    !Number.isFinite(Number(p.positionAmt))||(p.positionSide==='LONG'&&Number(p.positionAmt)<0)||
    (p.positionSide==='SHORT'&&Number(p.positionAmt)>0)))throw Error('거래소 실제 포지션 모드/수량 확인 실패');
 const ps=dual?side:'BOTH',sign=side==='LONG'?1:-1;
 const matches=rows.filter(p=>p.positionSide===ps&&Number(p.positionAmt)*sign>0);
 if(matches.length>1)throw Error('청산 대상 포지션 중복');
 return matches[0]||null;
}
function stageOneExitPrice(book,rules,side,kind){
 const bid=Number(book?.bidPrice),ask=Number(book?.askPrice),tick=Number(rules?.tickSize);
 if(book?.symbol!==symbol||!(bid>0&&ask>=bid&&tick>0)||!['GTC','GTX'].includes(kind))throw Error('실시간 호가/가격 필터 확인 실패');
 // GTC: immediately executable quote at this instant, without a market fallback.
 // GTX: passive side of the spread; exchange must enforce maker-only.
 const raw=kind==='GTX'?(side==='LONG'?ask:bid):(side==='LONG'?bid:ask);
 const unit=side==='LONG'?(kind==='GTX'?Math.ceil((raw-tick*1e-7)/tick):Math.floor((raw+tick*1e-7)/tick)):
  (kind==='GTX'?Math.floor((raw+tick*1e-7)/tick):Math.ceil((raw-tick*1e-7)/tick));
 const price=Number((unit*tick).toFixed(Math.min(8,(String(rules.tickSize).split('.')[1]||'').length)));
 if(!(price>0&&(Number(rules.minPrice)<=0||price>=Number(rules.minPrice))&&(Number(rules.maxPrice)<=0||price<=Number(rules.maxPrice))))throw Error('거래소 지정가 허용 범위 오류');
 return String(price);
}
const stageOneExitTerminal=new Set(['FILLED','CANCELED','EXPIRED','EXPIRED_IN_MATCH','REJECTED']);
function stageOneExitOrderState(order,record){
 const state=String(order?.status||''),filled=Number(order?.executedQty),qty=Number(record.quantity);
 if(order?.symbol!==symbol||order.clientOrderId!==record.id||order.side!==record.exitSide||
    order.positionSide!==record.positionSide||!order.orderId||!['NEW','PARTIALLY_FILLED',...stageOneExitTerminal].includes(state)||
    order.origQty==null||order.executedQty==null||!Number.isFinite(Number(order.origQty))||Math.abs(Number(order.origQty)-qty)>1e-8||
    !(filled>=0&&filled<=qty+1e-8)||(state==='FILLED'&&Math.abs(filled-qty)>1e-8)||
    (state==='NEW'&&filled!==0)||(state==='PARTIALLY_FILLED'&&!(filled>0&&filled<qty)))
  throw Error('동일 주문 ID/체결 수량 검증 실패 · 거래소 확인 필요');
 return {state,filled,qty,orderId:order.orderId,terminal:stageOneExitTerminal.has(state)};
}
function createStageOneExitExecutor(io){
 return async(signal,kind)=>{
  io.guard();
  if(!['GTC','GTX','MARKET'].includes(kind))throw Error('청산 방식 선택 필요');
  const [dual,rows,orders,rules]=await Promise.all([io.mode(),io.positions(),io.orders(),io.filters()]);
  io.guard();
  const p=stageOneExitPosition(rows,dual,signal.side);
  if(!p)return {skip:'반대 신호에 해당하는 기존 포지션 없음'};
  // Do not close a position opened or resized AFTER this confirmed signal.
  if(!(Number(p.updateTime)>0)||Number(p.updateTime)>signal.closeTime)return {skip:'신호 이후 포지션 변경 또는 진입 시점 미확인 · 미전송'};
  if(!Array.isArray(orders)||orders.length)throw Error('기존 BTCUSDT 일반 미체결 주문 확인 필요 · 자동 취소/청산 미전송');
  const quantity=Math.abs(Number(p.positionAmt)),lot=kind==='MARKET'?rules.market:rules.lot;
  if(!(Number(lot?.stepSize)>0))throw Error('실제 주문 수량 단위 확인 실패');
  const qty=roundDown(quantity,lot.stepSize);
  if(!(Number(qty)>0&&Number(qty)>=Number(lot.minQty)&&Number(qty)<=Number(lot.maxQty)&&Math.abs(Number(qty)-quantity)<1e-8))
   throw Error('전량 청산 수량이 거래소 필터와 일치하지 않음 · 미전송');
  const exitSide=signal.side==='LONG'?'SELL':'BUY',positionSide=dual?signal.side:'BOTH';
  const id='hnStage1C'+signal.tf+signal.closeTime.toString(36)+(signal.side==='LONG'?'L':'S');
  const fields={symbol,side:exitSide,positionSide,type:kind==='MARKET'?'MARKET':'LIMIT',
   quantity:qty,newClientOrderId:id,newOrderRespType:'RESULT',...(!dual?{reduceOnly:'true'}:{})};
  if(kind!=='MARKET'){
   fields.price=stageOneExitPrice(await io.book(),rules.price,signal.side,kind);
   fields.timeInForce=kind;
  }
  io.guard();
  const [latestMode,latest,latestOrders]=await Promise.all([io.mode(),io.positions(),io.orders()]);
  const final=stageOneExitPosition(latest,latestMode,signal.side);
  if(latestMode!==dual||!final||Math.abs(Number(final.positionAmt)-Number(p.positionAmt))>1e-8||
     Number(final.updateTime)!==Number(p.updateTime)||!Array.isArray(latestOrders)||latestOrders.length)
   throw Error('주문 직전 보유 포지션/모드/미체결 변경 · 미전송');
  io.guard();
  const record={id,tf:signal.tf,closeTime:signal.closeTime,side:signal.side,exitSide,positionSide,kind,quantity:qty,price:fields.price??null,at:Date.now()};
  // Durable journal BEFORE the only exchange write; a crash/timeout cannot
  // silently authorize another order for this signal.
  io.record(record);
  let answer;
  try{answer=await io.place(fields);}
  catch(e){
   if(e?.notSent===true){io.clear(record);throw e;}
   if(kind==='GTX'&&String(e?.message||e).includes('-5022')){io.clear(record);throw Error('포스트온리 호가 변동으로 거래소 거절 · 시장가 전환/재주문 없음');}
   try{answer=await io.lookup(id);}catch(_){throw Error('청산 주문 응답 불확실 · '+id+' · 거래소 확인 필요 · 재전송 없음');}
  }
  const result=stageOneExitOrderState(answer,record);
  return {record,result};
 };
}
function initStageOneAutoExit(){
 if(typeof hanineWindowsHost!=='function'||!hanineWindowsHost()||document.documentElement.id!=='hanine-windows')return;
 const anchor=$('rmiStrategySettingsCard');if(!anchor||$('stageOneExitCard'))return;
 const card=document.createElement('details');card.id='stageOneExitCard';card.className='card';
 card.style.cssText='border-color:#466a80;background:linear-gradient(145deg,#14283a,#0d1b2b)';
 card.innerHTML='<summary>반대 1단계 자동청산 <small id="stageOneExitState" style="color:#91acc6;margin-left:auto;white-space:nowrap">OFF</small></summary>'+
  '<p class="muted" style="line-height:1.55;margin:5px 0 10px">롱 → 하락 전환 1단계 · 숏 → 상승 전환 1단계<br>선택한 실제 확정봉의 이격도 20/50/200 전환만 감시 · 보유 방향 100% 청산, 반대 신규 진입 없음</p>'+
  '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><label>감시 기준봉<select id="stageOneExitTf" style="display:block;width:100%;padding:8px;margin-top:5px"><option value="1m">1분</option><option value="3m">3분</option><option value="5m">5분</option><option value="10m">10분</option><option value="15m">15분</option><option value="30m">30분</option><option value="1h">1시간</option></select></label>'+
  '<label>청산 주문 방식<select id="stageOneExitKind" style="display:block;width:100%;padding:8px;margin-top:5px"><option value="">직접 선택</option><option value="GTC">지정가 (현재 체결 호가)</option><option value="GTX">포스트온리 지정가</option><option value="MARKET">시장가</option></select></label></div>'+
  '<p id="stageOneExitHint" class="muted" style="font-size:11px;line-height:1.5">실제 주문 · 지정가는 미체결 가능 · 시장가는 체결가 변동 가능</p>'+
  '<div class="row" style="gap:6px"><button id="stageOneExitArm" type="button" style="background:#234657;color:#d7f4f2">자동청산 OFF · 시작</button><button id="stageOneExitCheck" type="button" style="background:#24364c">주문 상태 확인</button></div>'+
  '<p id="stageOneExitStatus" role="status" aria-live="polite" class="muted" style="white-space:pre-line;overflow-wrap:anywhere;line-height:1.5;margin-bottom:0">꺼짐 · 직접 시작해야 감시합니다.</p>';
 anchor.insertAdjacentElement('afterend',card);
 const tf=$('stageOneExitTf'),kind=$('stageOneExitKind'),toggle=$('stageOneExitArm'),stateLabel=$('stageOneExitState'),status=$('stageOneExitStatus'),hint=$('stageOneExitHint'),checkButton=$('stageOneExitCheck');
 const prefKey='hanine.stage1.exit.prefs.v1';try{const x=JSON.parse(localStorage.getItem(prefKey)||'{}');tf.value=pcEntryFrames.includes(x.tf)?x.tf:pcEntryFrames.includes($('tf')?.value)?$('tf').value:'5m';kind.value=['GTC','GTX','MARKET'].includes(x.kind)?x.kind:'';}catch{tf.value='5m';kind.value='';}
 let armed=false,starting=false,scanning=false,executing=false,checking=false,epoch=0,armedAt=0,lastEnd=0,lastCheck=0,api=null,fingerprint=null,tracked=null,clock=null,releaseMonitor=null;
 const supported=()=>pcEntryFrames.includes(tf.value)&&['GTC','GTX','MARKET'].includes(kind.value);
 const appVisible=()=>visible()||quadMonitorVisible()||(typeof patternPopup!=='undefined'&&!!patternPopup&&!patternPopup.closed&&typeof patternWindowVisible==='function'&&patternWindowVisible());
 const hasSwitch=()=>!!window.btcLiveSwitchSnapshot?.();
 const pcActive=()=>!!window.btcPcSignalAutomationActive?.()||$('pcSignalArm')?.dataset.armed==='true';
 const tell=(msg,error=false)=>{status.textContent=msg;status.style.color=error?'#ffadb8':'#b7d9e6';};
 const update=()=>{stateLabel.textContent=armed?'ON':starting?'확인 중':'OFF';stateLabel.style.color=armed?'#65eac5':'#91acc6';
  toggle.textContent=armed?'자동청산 ON · 중지':starting?'시작 취소':'자동청산 OFF · 시작';
  toggle.style.background=armed?'#17634f':'#234657';toggle.setAttribute('aria-pressed',String(armed));tf.disabled=kind.disabled=armed||starting||executing;
  toggle.disabled=executing&&!armed;checkButton.disabled=checking||executing||starting;};
 const storageKey=id=>'hanine.stage1.exit.journal.v1.'+id;
 function read(id){const raw=localStorage.getItem(storageKey(id));if(!raw)return {last:{},pending:null};
  const j=JSON.parse(raw);if(!j||typeof j.last!=='object'||Array.isArray(j.last))throw Error('자동청산 주문 기록을 읽을 수 없습니다');return j;}
 function write(id,j){localStorage.setItem(storageKey(id),JSON.stringify(j));}
 function stop(reason,error=false){armed=starting=false;epoch++;if(releaseMonitor){const release=releaseMonitor;releaseMonitor=null;release();}tell(reason,error);update();}
 const modeText=k=>k==='MARKET'?'시장가':k==='GTX'?'포스트온리':'지정가';
 function prefs(){try{localStorage.setItem(prefKey,JSON.stringify({tf:tf.value,kind:kind.value}));}catch{}
  hint.textContent=kind.value==='MARKET'?'시장가 · 즉시 주문이나 체결가/체결량은 시장 상황에 따라 달라집니다.':kind.value==='GTX'?'포스트온리 · 롱 매도 매도호가 / 숏 매수 매수호가 · 즉시 체결 가격이면 거절됩니다.':kind.value==='GTC'?'지정가 · 롱 매도 매수호가 / 숏 매수 매도호가 · 미체결 잔량은 거래소에 남습니다.':'실제 주문 · 방식을 직접 선택하세요.';update();}
 tf.addEventListener('change',prefs);kind.addEventListener('change',prefs);
 window.btcStage1ExitActive=()=>armed||starting||executing||!!tracked;
 window.btcStage1ExitMutationBusy=()=>executing;
 const finish=async(id,record,result)=>{
  tracked=record;
  const text=record.side+' '+modeText(record.kind)+' 100% 청산 #'+result.orderId+' · '+result.state+' · '+fmt(result.filled)+'/'+fmt(result.qty)+' BTC';
  if(result.terminal){
   const j=read(id);if(j.pending?.id!==record.id)throw Error('주문 기록 변경 · 거래소 확인 필요');j.pending=null;write(id,j);tracked=null;
   if(result.state==='FILLED'){
    try{
     const a=cred(),[dual,rows]=await Promise.all([mode(),signed('GET','/fapi/v3/positionRisk',{symbol})]);
     if(!sameApi(a,cred())||await pcAutoAccountFingerprint(a)!==id)throw Error('계좌 변경');
     const remaining=stageOneExitPosition(rows,dual,record.side);
     if(remaining)stop(text+' · 남은 보유 수량 '+fmt(Math.abs(Number(remaining.positionAmt)))+' BTC · 자동 재주문 없음',true);
     else tell(text+' · 실제 '+record.side+' 포지션 종료 확인'+(armed?' · 다음 신호 대기':''));
    }catch(e){stop(text+' · 실제 잔여 포지션 확인 필요 · 재주문 없음',true);}
   }else stop(text+' · 잔여 포지션 확인 필요 · 자동 재주문 없음',true);
   $('realAccountRefresh')?.click();void updateOpenOrders();quickCloseRiskRequestedAt=0;
  }else tell(text+' · 미체결/부분체결 감시 중 · 추가 주문 없음');
  update();
 };
 async function reconcile(allowManual=false){
  if(checking||executing||!credentialsSafeSilent()||!appVisible())return;
  checking=true;update();const a=cred();
  try{
   const id=await pcAutoAccountFingerprint(a);if(!sameApi(a,cred()))return;
   const j=read(id),p=j.pending;tracked=p||null;
   if(!p){if(allowManual)tell(armed?'감시 중 · 확인할 자동청산 주문 없음':'확인할 자동청산 주문 없음 · OFF');return;}
   let o;
   try{o=await signed('GET','/fapi/v1/order',{symbol,origClientOrderId:p.id});}
   catch(e){
    if(allowManual&&Date.now()-p.at>30000&&String(e?.message||e).includes('-2013')&&sameApi(a,cred())){
     const orders=await fetchOpenOrders();
     if(!orders.some(x=>x.clientOrderId===p.id)&&confirm('바이낸스에서 이 주문 ID가 조회되지 않습니다. 거래소 앱에서도 주문/체결 내역을 확인했나요? 확인한 경우에만 미확인 기록을 해제합니다. 주문은 전송하지 않습니다.')){
      if(!sameApi(a,cred()))return;const latest=read(id);if(latest.pending?.id!==p.id)throw Error('기록 변경');
      latest.pending=null;write(id,latest);tracked=null;stop('확인 기록 해제 · 자동청산 OFF · 동일 신호 재주문 없음');return;
     }
    }
    throw e;
   }
   if(!sameApi(a,cred()))return;
   await finish(id,p,stageOneExitOrderState(o,p));
  }catch(e){tell('주문 상태 확인 필요 · '+String(e?.message||e)+' · 재전송 없음',true);}
  finally{checking=false;update();}
 }
 checkButton.onclick=()=>void reconcile(true);
 toggle.onclick=async()=>{
  if(armed||starting){stop('자동청산 OFF · 이미 접수된 거래소 주문은 그대로 유지됩니다.');return;}
  if(executing||checking)return;
  if(!supported()||!credentialsSafeSilent()||!appVisible()||!navigator.locks){tell('기준봉/청산 방식 및 PC 실계좌 API 연결을 확인하세요.',true);return;}
  if(pcActive()||hasSwitch()){tell('기존 자동매매·스위칭부터 중지하세요. 중복 주문 방지.',true);return;}
  if(!confirm(tf.selectedOptions[0].textContent+' 실제 확정봉 반대 1단계 발생 시 기존 롱/숏 포지션 100% '+modeText(kind.value)+' 청산을 시작할까요?\n실제 주문이며 미체결/손실 가능성이 있습니다. 반대 진입 없음. 새로고침/종료 시 OFF.'))return;
  const stamp=++epoch;starting=true;update();tell('실계좌 및 이전 주문 확인 중 · 아직 OFF');
  try{
   const a=cred(),id=await pcAutoAccountFingerprint(a),j=read(id);
   if(j.pending){tracked=j.pending;throw Error('이전 자동청산 주문 확인 필요 · 주문 상태 확인 버튼 이용');}
   await currentManualPositions(true);await mode();
   if(epoch!==stamp||!starting)return;
   if(!sameApi(a,cred())||!supported()||pcActive()||hasSwitch()||!appVisible())throw Error('계좌 또는 설정 상태 변경');
   // The account may have another tab open. Permit only one stage-1 monitor
   // per account/browser profile, in addition to the per-signal execution lock.
   await navigator.locks.request('hanine.stage1.monitor.'+id,{ifAvailable:true},async lock=>{
    if(epoch!==stamp||!starting)return;
    if(!lock)throw Error('다른 창에서 같은 계좌의 1단계 자동청산 감시 중');
    if(!sameApi(a,cred())||pcActive()||hasSwitch()||!appVisible()||read(id).pending)throw Error('감시 시작 전 계좌/주문 상태 변경');
    api=a;fingerprint=id;armedAt=Date.now();lastEnd=0;armed=true;starting=false;tracked=null;
    tell('감시 ON · '+tf.selectedOptions[0].textContent+' 확정봉 · '+modeText(kind.value)+' · 새 반대 1단계 대기');update();
    await new Promise(resolve=>{releaseMonitor=resolve;});
   });
  }catch(e){if(epoch===stamp)stop('시작 실패 · '+String(e?.message||e),true);}
 };
 async function tick(){
  if(!armed||scanning||executing||checking||demo||!appVisible())return;
  if(!sameApi(api,cred())||pcActive()||hasSwitch()){stop('계좌 변경 또는 다른 자동 주문 감지 · 자동청산 OFF',true);return;}
  const now=Date.now();
  if(tracked){if(now-lastCheck>=3000){lastCheck=now;void reconcile();}return;}
  const frame=tf.value,method=kind.value,step=candleDuration[frame],end=Math.floor((now-1800)/step)*step;
  if(!supported()||end<=armedAt||end<=lastEnd||now-end>15000)return;
  lastEnd=end;const stamp=epoch,id=fingerprint,a=api;
  scanning=true;
  try{
   const bars=await pcConfirmedKlines(frame,end),signal=stageOneExitSignal(bars,frame,end);
   if(!signal||epoch!==stamp||!armed)return;
   await navigator.locks.request('hanine.pc.auto.signal.'+stageAccountId(),{ifAvailable:true},async lock=>{
    if(!lock){if(epoch===stamp)stop('동일 계좌 다른 자동 주문 실행 중 · 미전송',true);return;}
    const guard=()=>{
     if(!armed||epoch!==stamp||!sameApi(a,cred())||tf.value!==frame||kind.value!==method||!appVisible()||pcActive()||hasSwitch()||Date.now()-end>20000)
      throw Error('감시/계좌/신호 유효시간 변경 · 청산 미전송');
     if(entrySubmitting||quickCloseBusy||quickCloseTrack||quickCloseUncertain||qcrBusy||orderCancelBusy||window.btcProtectionEditBusy)
      throw Error('다른 실전 주문 처리 중 · 청산 미전송');
    };
    guard();
    const j=read(id);if(j.pending){tracked=j.pending;throw Error('이전 청산 주문 미확인 · 추가 주문 차단');}
    if(Number(j.last[frame])>=end)return;
    if(busy||entrySubmitting||quickCloseBusy||quickCloseTrack||quickCloseUncertain||qcrBusy||orderCancelBusy||window.btcProtectionEditBusy)
     throw Error('기존 실전 주문 처리 중 · 중복 청산 방지');
    j.last[frame]=end;write(id,j); // Consume once even if no position or preflight fails.
    executing=true;busy=true;update();tell(signal.label+' · '+signal.side+' 실보유 포지션 검증 중…');
    try{
     const execute=createStageOneExitExecutor({guard,mode,positions:()=>signed('GET','/fapi/v3/positionRisk',{symbol}),
      orders:fetchOpenOrders,filters,book:()=>publicJson('/fapi/v1/ticker/bookTicker?symbol='+symbol),
      place:fields=>signed('POST','/fapi/v1/order',fields,guard),lookup:clientId=>signed('GET','/fapi/v1/order',{symbol,origClientOrderId:clientId}),
      record:p=>{guard();const latest=read(id);if(latest.pending)throw Error('기존 주문 기록 확인 필요');latest.pending=p;write(id,latest);tracked=p;},
      clear:p=>{const latest=read(id);if(latest.pending?.id===p.id){latest.pending=null;write(id,latest);tracked=null;}}});
     const out=await execute(signal,method);
     if(out.skip){tell(signal.label+' · '+out.skip+(armed?' · 다음 신호 대기':''));return;}
     await finish(id,out.record,out.result);
     quickCloseSetStatus('1단계 자동청산 · '+status.textContent);message(status.textContent);
     $('realAccountRefresh')?.click();void updateOpenOrders();
    }finally{busy=false;executing=false;update();}
   });
  }catch(e){if(epoch===stamp||tracked)stop('자동청산 중지 · '+String(e?.message||e)+' · 자동 재전송 없음',true);}
  finally{scanning=false;update();}
 }
 clock=setInterval(tick,500);
 document.addEventListener('btc:real-account-cleared',()=>{tracked=null;stop('API 잠금/계좌 변경 · 자동청산 OFF');});
 window.addEventListener('pagehide',()=>{stop('창 종료 · 자동청산 OFF');clearInterval(clock);});
 window.addEventListener('pageshow',e=>{if(e.persisted){clearInterval(clock);clock=setInterval(tick,500);stop('앱 복귀 · 자동청산 OFF');}});
 prefs();
}
window.addEventListener('load',initStageOneAutoExit,{once:true});

window.addEventListener('load',initPcSignalExecution,{once:true});

window.addEventListener('focus',()=>{void refreshLoop();});
setTimeout(()=>{if(credentialsSafeSilent())void refreshLoop();},500);
// The MAGMA chart is opaque. Orders originate only from the parent dialog.
// No BTC symbol defaults, strategy hooks, price offsets or ledger are shared.
(()=>{
 const symbol='MAGMAUSDT', infoPath='/fapi/v1/exchangeInfo';
 const requireOk=(test,why)=>{if(!test)throw Error(why)};
 const dir=p=>Number(p.positionAmt)>0?'LONG':'SHORT';
 const qtyText=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:8});
 const orderName=side=>side==='LONG'?'롱':'숏';
 const ledgerKey=side=>'hanine-magma-stages-v1-'+stageAccountId()+'-'+side;
 let modal=null;
 function magmaRules(info){
  const row=info.symbols?.find(s=>s.symbol===symbol);
  requireOk(row?.status==='TRADING'&&row.contractType==='PERPETUAL'&&row.marginAsset==='USDT','MAGMAUSDT 무기한 선물 거래 가능 상태 확인 실패');
  const filter=k=>row.filters.find(v=>v.filterType===k);
  const price=filter('PRICE_FILTER'),lot=filter('LOT_SIZE'),market=filter('MARKET_LOT_SIZE'),minNotional=Number(filter('MIN_NOTIONAL')?.notional);
  requireOk(price?.tickSize>0&&lot?.stepSize>0&&market?.maxQty>0&&minNotional>0,'MAGMA 주문 단위 확인 실패');
  return {price,lot,market:{...market,stepSize:market.stepSize>0?market.stepSize:lot.stepSize,minQty:Math.max(+lot.minQty,+market.minQty)},minNotional};
 }
 // Account data stays in this dialog. A failed estimate must not prevent
 // viewing or closing an existing position.
 async function magmaRiskConfig(){
  try{
   const [cfg,rows]=await Promise.all([signed('GET','/fapi/v1/accountConfig'),signed('GET','/fapi/v1/leverageBracket',{symbol})]);
   if(cfg?.multiAssetsMargin!==false)return {error:'단일 자산 모드 확인 필요'};
   return {tiers:liqBrackets(rows,symbol)};
  }catch(_){return {error:'유지증거금 구간 조회 실패'}}
 }
 function magmaEstimate(s,side,x,risk){
  if(risk?.error)return {value:'산정 불가',meta:risk.error};
  try{
   const {live,marginType,dual,lev,account}=s;
   let crossWallet=0,other=false;
   if(marginType==='CROSSED'){
    crossWallet=liqNum(account.assets.find(a=>a.asset==='USDT')?.crossWalletBalance);
    requireOk(Number.isFinite(crossWallet)&&Array.isArray(account.positions),'교차 지갑 조회 필요');
    const rows=account.positions.filter(p=>liqNum(p.positionAmt)!==0);
    const own=rows.filter(p=>p.symbol===symbol);
    requireOk(own.length===live.length&&live.every(p=>own.some(r=>r.positionSide===p.positionSide&&+r.positionAmt===+p.positionAmt)),'체결 반영 중 · 다시 조회하세요');
    for(const p of rows){
     if(p.symbol===symbol||!p.symbol.endsWith('USDT'))continue;
     const isolated=liqNum(p.isolatedWallet);
     requireOk(Number.isFinite(isolated)&&Number.isFinite(liqNum(p.positionAmt)),'다른 포지션 확인 필요');
     if(isolated!==0)continue;
     const pnl=liqNum(p.unrealizedProfit),mm=liqNum(p.maintMargin);
     requireOk(Number.isFinite(pnl)&&Number.isFinite(mm)&&mm>=0,'다른 교차 포지션 확인 필요');
     crossWallet+=pnl-mm;other=true;
    }
   }
   const result=liqProjected({side,live,price:x.price,qty:Number(x.order.quantity),lev,marginType,crossWallet,otherPositions:false,tiers:risk.tiers,dual});
   const digits=Math.min(8,Math.max(0,(String(s.f.price.tickSize).replace(/0+$/,'').split('.')[1]||'').length));
   const price=p=>p.toFixed(digits);
   const value=result.unsafe?'유지증거금 부족':result.roots.length?result.roots.map(price).join(' / ')+' USDT':'양수 범위 내 미산정';
   const delta=result.roots.length===1?(result.roots[0]/x.price-1)*100:null;
   const meta='체결 후 평단 '+price(result.entry)+(delta===null?'':' · 이번 진입가 대비 '+(delta>=0?'+':'')+delta.toFixed(2)+'%')+(other?' · 타 종목 손익 고정 가정':'');
   return {value,meta};
  }catch(e){return {value:'산정 불가',meta:e.message}}
 }
 async function snapshot(){
  const at=Date.now();
  const [info,dual,config,account,positions,open,book]=await Promise.all([
   publicJson(infoPath),mode(),signed('GET','/fapi/v1/symbolConfig',{symbol}),signed('GET','/fapi/v3/account'),
   signed('GET','/fapi/v3/positionRisk',{symbol}),signed('GET','/fapi/v1/openOrders',{symbol}),
   publicJson('/fapi/v1/ticker/bookTicker?symbol='+symbol)]);
  const f=magmaRules(info),cfg=config.find(c=>c.symbol===symbol),lev=Number(cfg?.leverage);
  const available=Number(account.assets?.find(a=>a.asset==='USDT')?.availableBalance);
  requireOk(Number.isInteger(lev)&&lev>0&&Number.isFinite(available)&&['ISOLATED','CROSSED'].includes(cfg.marginType),'MAGMA 레버리지 또는 잔액 확인 실패');
  requireOk(Array.isArray(positions)&&Array.isArray(open)&&[...positions,...open].every(p=>p.symbol===symbol&&
   (dual?['LONG','SHORT'].includes(p.positionSide):p.positionSide==='BOTH'))&&positions.every(p=>Number.isFinite(+p.positionAmt)&&(!dual||!+p.positionAmt||dir(p)===p.positionSide)),'계좌 포지션 모드 일치 여부 확인 필요');
  const bid=Number(book.bidPrice),ask=Number(book.askPrice);
  requireOk(book.symbol===symbol&&bid>0&&ask>=bid&&Number.isFinite(ask)&&Date.now()-at<10000,'최신 MAGMA 호가 조회 실패');
  return {f,at,dual,lev,available,account,marginType:cfg.marginType,live:positions.filter(p=>+p.positionAmt!==0),open,bid,ask};
 }
 async function stages(s,side){
  const held=s.live.some(p=>dir(p)===side);
  const pending=s.open.filter(o=>!o.reduceOnly&&!o.closePosition&&o.side===(side==='LONG'?'BUY':'SELL')&&(!s.dual||o.positionSide===side));
  const key=ledgerKey(side),previous=JSON.parse(localStorage.getItem(key)||'[]');
  const ids=new Set(pending.map(o=>String(o.orderId))),retained=[];
  let filled=0;
  for(const id of previous){
   if(ids.has(id)){retained.push(id);continue}
   if(!held)continue;
   const o=await signed('GET','/fapi/v1/order',{symbol,orderId:id});
   requireOk(o.symbol===symbol&&String(o.orderId)===id,'단계 이력 확인 실패');
   if(+o.executedQty>0){retained.push(id);filled++}
  }
  return {key,retained,used:Math.max(held?1:0,filled)+ids.size};
 }
 function magmaEntry(s,side,input,used=0){
  const {f,lev,available,dual,live,open,bid,ask}=s;
  const buy=side==='LONG',market=input.type==='MARKET',maker=input.type==='GTX';
  const tick=Number(f.price.tickSize),lot=market?f.market:f.lot;
  const price=market?(buy?ask:bid):input.price;
  requireOk(['LONG','SHORT'].includes(side)&&['MARKET','GTC','GTX'].includes(input.type),'주문 방향 또는 방식 오류');
  requireOk(price>0&&price>=+f.price.minPrice&&price<=+f.price.maxPrice&&Math.abs(price/tick-Math.round(price/tick))<1e-6,'가격 단위 '+tick+' USDT 확인 필요');
  requireOk(!maker||(buy?price<ask:price>bid),'즉시 체결 호가와 겹칩니다. Post Only 가격을 수정하세요.');
  requireOk(available>0,'사용 가능한 USDT 부족');
  requireOk(input.direct!==null||used<input.count,'설정한 진입 단계 한도 도달');
  const allocation=marginPyramidAllocation({available,pct:input.pct,side,dual,live,open,lev,price,lot,minNotional:f.minNotional,count:input.count,used,direct:input.direct});
  const order={symbol,side:buy?'BUY':'SELL',positionSide:dual?side:'BOTH',type:market?'MARKET':'LIMIT',quantity:String(allocation.quantity),newOrderRespType:'RESULT'};
  if(!market){order.price=price.toFixed((String(f.price.tickSize).split('.')[1]||'').length);order.timeInForce=input.type}
  return {order,price,margin:allocation.margin};
 }
 function magmaClose(s,p){
  const current=s.live.find(v=>v.positionSide===p.positionSide);
  requireOk(current&&current.positionAmt===p.positionAmt&&current.entryPrice===p.entryPrice&&+p.positionAmt!==0,'보유 수량 또는 평단 변경 · 다시 조회하세요');
  const quantity=String(p.positionAmt).replace(/^-/,'');
  requireOk(+quantity<=+s.f.market.maxQty,'시장가 최대 수량 초과 · 거래소에서 분할 청산하세요');
  return {symbol,positionSide:p.positionSide,side:+p.positionAmt>0?'SELL':'BUY',type:'MARKET',quantity,...(s.dual?{}:{reduceOnly:'true'}),newOrderRespType:'RESULT'};
 }
 window.openMagmaOrder=async(host,side)=>{
  if(modal||host!==document.getElementById('hanineMagmaAnalysisHost')||host.hidden||!['LONG','SHORT','MANAGE'].includes(side))return;
  const manage=side==='MANAGE',api=cred(),d=document.createElement('dialog');
  modal=d;d.style.cssText='position:fixed;inset:0;margin:auto;width:min(430px,95vw);max-height:90dvh;overflow:auto;border:1px solid #426382;border-radius:15px;background:#111f30;color:#e6f1ff;padding:16px;font:14px/1.65 sans-serif';
  d.innerHTML='<style>dialog.magma-dialog::backdrop{background:#010712bc}dialog.magma-dialog :is(button,input,select){box-sizing:border-box;width:100%;padding:9px 10px;margin:4px 0;background:#21384d;color:#f2f8ff;font-size:14px;border:1px solid #42617e;border-radius:7px}dialog.magma-dialog [hidden]{display:none!important}dialog.magma-dialog button:disabled{opacity:.55}</style><strong></strong><p></p><div></div><output style="display:block;white-space:pre-line;color:#ffdc93" role="status"></output><button type="button">닫기</button>';
  d.className='magma-dialog';document.body.append(d);
  d.querySelector('strong').textContent='MAGMAUSDT · 실전 '+(manage?'포지션 / 미체결':orderName(side)+' 진입');
  const box=d.querySelector('div'),note=d.querySelector('output'),exit=d.querySelector('button');
  let sending=false,finished=false;
  const show=t=>{note.textContent=t};
  const valid=()=>requireOk(d.open&&modal===d&&!host.hidden&&document.visibilityState==='visible'&&sameApi(api,cred()),'창 또는 계좌 변경 · 중단');
  exit.onclick=()=>{if(!sending)d.close()};
  d.oncancel=e=>{if(sending)e.preventDefault()};
  d.onclose=()=>{modal=null;d.remove()};d.showModal();
  const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=e=>{if(e.isTrusted)fn()};box.append(b);return b};
  if(!sameApi(api,api)){show('BTC 화면의 설정에서 바이낸스 API 키 잠금을 해제한 뒤 다시 열어 주세요.');return}
  show('MAGMA 계좌와 호가 확인 중…');
  let initial;
  try{initial=await snapshot();valid()}catch(e){show(e.message);return}
  let s=initial;
  const header=()=>d.querySelector('p').textContent=(s.dual?'헤지':'단방향')+' · '+(s.marginType==='ISOLATED'?'격리':'교차')+' '+s.lev+'배 · 사용 가능 '+qtyText(s.available)+' USDT · 매수 '+s.bid+' / 매도 '+s.ask;
  header();show('');
  async function send(build,description,method='POST'){
   if(sending||finished)return;
   sending=true;exit.disabled=true;
   let dispatched=false,id='';
   const fields=[...box.querySelectorAll('button,input,select')];fields.forEach(el=>el.disabled=true);
   try{
    valid();show('최신 계좌 및 주문 조건 확인 중…');
    const now=await snapshot();valid();
    requireOk(now.dual===s.dual&&now.lev===s.lev&&now.marginType===s.marginType,'계좌 설정 변경 · 창을 다시 열어 주세요');
    const {order,ledger}=await build(now);
    id=method==='POST'?'mag'+crypto.randomUUID().replaceAll('-',''):String(order.orderId);
    if(method==='POST')order.newClientOrderId=id;
    const check=()=>{valid();requireOk(order.symbol===symbol&&Date.now()-now.at<12000,'시세 만료 · 다시 확인하세요')};
    check();
    requireOk(window.confirm('바이낸스 실제 주문 · MAGMAUSDT\n'+description(order)+'\n계속하시겠습니까?'),'사용자가 취소했습니다.');
    check();
    const r=await signed(method,'/fapi/v1/order',order,()=>{check();dispatched=true});
    requireOk(r?.symbol===symbol&&r.orderId,'주문 응답 확인 필요');
    finished=true;
    if(ledger&&['FILLED','NEW','PARTIALLY_FILLED'].includes(r.status)){
     try{localStorage.setItem(ledger.key,JSON.stringify([...ledger.retained,String(r.orderId)].slice(-7)))}catch(_){show('주문 접수 · 단계 저장 실패. 거래소 주문 내역 확인 필요');return}
    }
    box.replaceChildren();show('MAGMAUSDT #'+r.orderId+' · '+r.status+' · 체결 '+(r.executedQty||0)+' MAGMA\n포지션 · 미체결에서 다시 확인하세요.');
   }catch(e){
    if(dispatched)finished=true;
    show(e.message+(dispatched?'\n주문 ID '+id+' · 거래소 내역 확인 전 재주문하지 마세요.':''));
   }finally{sending=false;exit.disabled=false;if(!finished)fields.forEach(el=>el.disabled=false)}
  }
  if(manage){
   if(!s.live.length&&!s.open.length)show('보유 포지션과 일반 미체결 주문이 없습니다.');
   for(const p of s.live){
    const name=orderName(dir(p))+' '+Math.abs(+p.positionAmt)+' MAGMA';
    box.append(document.createTextNode(name+' · 평단 '+p.entryPrice+' · 청산가 '+p.liquidationPrice+' · 미실현 '+qtyText(p.unRealizedProfit)+' USDT'));
    button(name+' 시장가 전량 청산',()=>send(now=>({order:magmaClose(now,p)}),()=>name+' 시장가 전량 청산 · 미체결 주문은 유지됩니다.'));
   }
   for(const o of s.open){
    const label='#'+o.orderId+' '+o.side+' '+o.origQty+' MAGMA @ '+o.price;
    button(label+' 취소',()=>send(now=>{
     requireOk(now.open.some(v=>v.orderId===o.orderId&&v.clientOrderId===o.clientOrderId),'미체결 상태 변경');
     return {order:{symbol,orderId:String(o.orderId)}};
    },()=>label+' 미체결 주문 취소','DELETE'));
   }
   return;
  }
  box.innerHTML='<label>진입 방식<select><option value="direct">증거금 직접 입력</option><option value="staged">전략 설정의 단계별 진입</option></select></label><label>이번 증거금 (USDT)<input type="number" min="0.01" step="0.01" inputmode="decimal" autocomplete="off"></label><label>주문 방식<select><option value="GTX">Post Only 지정가</option><option value="GTC">일반 지정가</option><option value="MARKET">시장가</option></select></label><label>가격 (USDT)<input type="number" min="0" inputmode="decimal"></label><small>MAGMA의 거래소 설정 배율을 사용합니다. 시장가 체결 금액은 달라질 수 있습니다. 자동 익절·손절은 등록되지 않습니다.</small>';
  const [size,type]=box.querySelectorAll('select'),[amount,price]=box.querySelectorAll('input');
  price.step=s.f.price.tickSize;price.value=side==='LONG'?s.bid:s.ask;
  const count=val('pyramidEntryCount'),pct=val('marginPct');
  size.options[1].textContent='단계별 진입 · '+count+'단계 / '+pct+'%';
  const input=()=>({type:type.value,price:Number(price.value),count,pct,direct:size.value==='direct'?Number(amount.value):null});
  const card=document.createElement('section');
  card.style.cssText='display:block;background:#081624;border:1px solid #42617e;border-radius:10px;padding:10px 12px;margin:8px 0;font-variant-numeric:tabular-nums';
  card.innerHTML='<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:17px;color:#86dcff"></b><button type="button" style="width:auto;font-size:12px;margin:0;padding:4px 8px">잔액·호가 갱신</button></div><div style="margin-top:5px">체결 후 예상 청산가</div><strong style="display:block;font-size:21px;line-height:1.3;color:#ffae91" aria-live="polite"></strong><small style="display:block;color:#c7d6e7"></small><small style="color:#95afc8">전량 체결 가정 · 수수료·펀딩비 제외</small>';
  box.append(card);
  const riskValue=card.querySelector('strong'),riskMeta=card.querySelector('small'),refresh=card.querySelector('button');
  let risk=null,stageTask=null,generation=0,updating=false;
  function paintRisk(data){
   card.querySelector('b').textContent=orderName(side)+' · '+(s.marginType==='ISOLATED'?'격리':'교차')+' '+s.lev+'배';
   riskValue.textContent=data.value;
   riskMeta.textContent=(data.meta?data.meta+' · ':'')+new Date(s.at).toLocaleTimeString('ko-KR',{hour12:false})+' 조회 기준';
  }
  async function preview(){
   const g=++generation,v=input();
   amount.parentElement.hidden=v.direct===null;price.parentElement.hidden=v.type==='MARKET';
   paintRisk({value:'계산 대기'});show('');
   if(updating||finished||sending)return;
   if(v.direct!==null&&(!amount.value||!amount.checkValidity())){paintRisk({value:'증거금을 입력하세요'});return}
   try{
    valid();
    if(v.direct===null&&!stageTask)stageTask=stages(s,side);
    const ledger=v.direct===null?await stageTask:null;
    if(g!==generation)return;
    const x=magmaEntry(s,side,v,ledger?.used);
    show((ledger?(ledger.used+1)+'/'+count+'단계 · ':'')+'예상 '+x.order.quantity+' MAGMA · 증거금 '+qtyText(x.margin)+' USDT');
    if(!risk)risk=magmaRiskConfig();
    const r=await risk;
    if(g!==generation)return;
    valid();paintRisk(magmaEstimate(s,side,x,r));
   }catch(e){if(g===generation)paintRisk({value:'계산 대기',meta:e.message})}
  }
  box.addEventListener('input',preview);void preview();
  refresh.onclick=async()=>{
   if(updating||sending||finished)return;
   updating=true;generation++;refresh.disabled=submit.disabled=true;
   paintRisk({value:'조회 중…'});show('');
   try{
    valid();const fresh=await snapshot();valid();s=fresh;header();
    stageTask=risk=null;
   }catch(e){paintRisk({value:'조회 실패',meta:e.message});return}
   finally{updating=false;refresh.disabled=submit.disabled=false}
   void preview();
  };
  const submit=button('실제 '+orderName(side)+' 진입 확인',()=>{
   if(size.value==='direct'&&(!amount.value||!amount.checkValidity())){show('이번 증거금을 0.01 USDT 단위로 입력하세요.');return}
   generation++;const v=input();let detail='';
   send(async now=>{
    const ledger=v.direct===null?await stages(now,side):null;
    const x=magmaEntry(now,side,v,ledger?.used);
    detail=(ledger?(ledger.used+1)+'/'+count+'단계 · ':'')+orderName(side)+' '+v.type+' '+x.order.quantity+' MAGMA\n'+(v.type==='MARKET'?'예상가 ':'지정가 ')+x.price+' USDT · '+now.lev+'배\n예상 증거금 '+qtyText(x.margin)+' USDT · 자동 익절·손절 없음';
    const estimate=magmaEstimate(now,side,x,await magmaRiskConfig());
    valid();s=now;header();paintRisk(estimate);stageTask=risk=null;
    detail+='\n체결 후 예상 청산가 '+estimate.value+'\n'+estimate.meta+'\n전량 체결 가정 · 수수료·펀딩비 제외';
    return {order:x.order,ledger};
   },()=>detail);
  });
  submit.style.background=side==='LONG'?'#087761':'#b73550';
 };
})();
})();
