/* v67: Restore familiar position actions, show actual Binance positions/orders,
 * bind real USDT and strategy fields to READ-ONLY manual/RMI trade previews.
 * No order.place, order.cancel, position-close or automatic order transmission.
 */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const section=$('paperPositionCard'),settings=$('page-settings');
if(!section||!settings)return;
const create=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e};
const style=create('style');
style.textContent=[
'body.real-position-ready #page-position #paperPositionCard>.row{display:flex!important;gap:8px}',
'body.real-position-ready #page-position #paperPositionCard>.row button{flex:1;min-width:0}',
'.real-trade-action-result{background:#0b1b31;border:1px solid #385271;padding:12px;border-radius:12px;line-height:1.65;font-size:12px;white-space:pre-line;margin-top:10px}',
'.real-balance-note{font-size:11px;color:#abc4df;line-height:1.5}'
].join('\n');
document.head.append(style);
const close=$('close'),cancel=$('cancel');
const result=create('div','실제 포지션을 선택하면 청산할 수량과 방향을 확인할 수 있어요.','real-trade-action-result');
result.setAttribute('role','status');
const row=close?.parentElement;if(row){row.insertAdjacentElement('afterend',result)}
if(close){close.type='button';close.textContent='포지션 선택 후 청산';close.disabled=true}
if(cancel){cancel.type='button';cancel.textContent='대기 주문 취소';cancel.disabled=false}
let account=null,selected=null;
const value=x=>x===null||x===undefined||x===''?NaN:Number(x);
const fmt=(v,n=6)=>Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:n}):'—';
const fresh=a=>a&&Date.now()-a.at<60000;
const credential=()=>typeof getApiCredentials==='function'?getApiCredentials():null;
function reset(){
 account=null;selected=null;
 if(close)close.disabled=true;
 result.textContent='실제 계좌 재조회가 필요합니다. 오래된 포지션으로 청산 주문을 만들지 않습니다.';
 resetBalance();
}
document.addEventListener('btc:real-position-selected',e=>{
 const p=e.detail;
 selected=p&&['LONG','SHORT'].includes(p.side)?p:null;
 if(close)close.disabled=!selected;
 result.textContent=selected?'선택 '+selected.side+' · '+fmt(Math.abs(value(selected.amount)),8)+' BTC':'포지션을 선택해 주세요.';
});
document.addEventListener('btc:real-account-updated',e=>{
 const d=e.detail;
 if(!d||!Number.isFinite(d.at)||!Array.isArray(d.positions))return;
 account={at:d.at,wallet:value(d.wallet),available:value(d.available),positions:d.positions};
 if(selected){
  const match=account.positions.find(p=>p.side===selected.positionSide&&Math.abs(value(p.amount)-value(selected.amount))<1e-8);
  if(match)selected={...selected,accountAt:d.at};else selected=null;
 }
 if(close)close.disabled=!selected;
 if(!selected)result.textContent='실계좌 조회 '+new Date(d.at).toLocaleTimeString('ko-KR');
 updateBalance();
});
document.addEventListener('btc:real-account-cleared',reset);
const balance=$('balance');
const originalLabel=balance?.closest('label')||balance?.previousElementSibling;
if(originalLabel&&originalLabel.tagName==='LABEL')originalLabel.textContent='실제 계좌 USDT';
if(balance){balance.value='';balance.readOnly=true;balance.placeholder='바이낸스 실제 잔고 조회 후 표시';balance.setAttribute('aria-label','바이낸스 실제 USDT 잔고, 읽기 전용')}
const note=create('p','실제 바이낸스 선물 계좌 조회값입니다. 조회 전에는 가상 잔고를 표시하지 않습니다.','real-balance-note');
if(balance)balance.insertAdjacentElement('afterend',note);
function updateBalance(){
 if(!balance)return;
 balance.value=fresh(account)&&Number.isFinite(account.wallet)?account.wallet.toFixed(2):'';
 note.textContent=fresh(account)?
  '바이낸스 실제 총 USDT '+fmt(account.wallet,4)+' · 주문 가능 '+fmt(account.available,4)+
  ' USDT · 마지막 조회 '+new Date(account.at).toLocaleTimeString('ko-KR'):
  '실제 계좌 조회 전 · API 키 잠금 해제 후 포지션 탭에서 새로고침하세요.';
}
function resetBalance(){if(balance)balance.value='';note.textContent='실제 계좌 연결 해제 · 재조회 필요'}
if(close)close.onclick=()=>{
 if(!fresh(account)||!selected||Math.abs(account.at-selected.accountAt)>1000){
  result.textContent='실제 계좌를 다시 조회하고 포지션을 선택해야 합니다.';return;
 }
 const p=account.positions.find(p=>
  p.side===selected.positionSide&&Math.abs(value(p.amount)-value(selected.amount))<1e-8);
 if(!p){result.textContent='선택 포지션이 최신 조회 목록과 맞지 않습니다. 재조회하세요.';return}
 const qty=Math.abs(value(p.amount)),exit=selected.side==='LONG'?'SELL':'BUY';
 if(!(qty>0)){result.textContent='실제 보유 수량 확인 실패';return}
 result.textContent='실제 청산 주문 확인\n'+selected.side+' · '+fmt(qty,8)+' BTC\n거래소 청산 방향: '+
  exit+' / positionSide '+selected.positionSide+(selected.positionSide==='BOTH'?' / reduceOnly=true':'')+
  '\n이 화면에서는 청산 주문을 보내지 않습니다. 실제 청산은 바이낸스 앱에서 확인 후 실행해 주세요.';
};
if(cancel)cancel.onclick=async()=>{
 if(!credential()?.apiKey||!credential()?.apiSecret){
  result.textContent='실제 미체결 주문을 보려면 API 키를 잠금 해제해 주세요.';return;
 }
 cancel.disabled=true;result.textContent='바이낸스 실제 BTCUSDT 미체결 주문 조회 중…';
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),11000);
 try{
  const creds=credential();
  const params=new URLSearchParams({symbol:'BTCUSDT',recvWindow:'5000',timestamp:String(Date.now())});
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(creds.apiSecret),
   {name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(params.toString()));
  params.set('signature',[...new Uint8Array(signature)].map(x=>x.toString(16).padStart(2,'0')).join(''));
  const resp=await fetch('https://fapi.binance.com/fapi/v1/openOrders?'+params.toString(),{
   method:'GET',headers:{'X-MBX-APIKEY':creds.apiKey},credentials:'omit',cache:'no-store',
   mode:'cors',redirect:'error',signal:controller.signal
  });
  if(!resp.ok)throw Error('바이낸스 응답 HTTP '+resp.status);
  const orders=await resp.json();
  if(!Array.isArray(orders)||orders.some(o=>o.symbol!=='BTCUSDT'))throw Error('미체결 주문 응답 오류');
  result.textContent=orders.length?
   '실제 BTCUSDT 미체결 주문 '+orders.length+'건\n'+orders.slice(0,10).map(o=>
    '#'+o.orderId+' · '+o.side+' '+o.type+' · '+fmt(value(o.origQty),8)+
    ' BTC @ '+fmt(value(o.price),2)+' USDT').join('\n')+
    '\n실제 취소는 아직 미연결입니다. 바이낸스 앱에서 주문 ID를 확인해 취소해 주세요.':
   '바이낸스 일반 미체결 주문 0건 (조건부 Algo 주문은 별도 조회 필요)';
 }catch(err){result.textContent='실제 미체결 조회 실패 · 주문 없음으로 단정할 수 없습니다.\n'+String(err?.message||err)}
 finally{clearTimeout(timer);cancel.disabled=false}
};
// Keep the last known account snapshot across brief app switches; freshness is checked before use.
})();
