/* HANINE cross-market premium: public spot market quotes only.
 * No private API keys, account state, order execution or trading inputs. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const toggle=$('haninePremiumToggle'),details=$('haninePremiumDetails');
if(!toggle||!details)return;
const QUOTE_INTERVAL=20000,RETRY_INTERVAL=60000,FX_INTERVAL=3600000,MAX_FX_AGE=48*3600000,MAX_QUOTE_AGE=90000;
let rate=null,rateCheckAt=0,rateNextCheck=0,quotes=null,busy=false,nextAt=0,error='',timer=null;
const positive=n=>Number.isFinite(n)&&n>0;
function premiumValue(krw,usdt,fx){
 if(![krw,usdt,fx].every(positive))return null;
 const converted=usdt*fx,pct=(krw/converted-1)*100;
 if(!positive(converted)||!Number.isFinite(pct))return null;
 const rounded=Math.round(pct*100)/100;
 return {converted,pct,kind:rounded>0?'positive':rounded<0?'negative':'flat',label:rounded>0?'김프':rounded<0?'역프':'보합',display:(rounded>0?'+':'')+(rounded===0?0:rounded).toFixed(2)+'%'};
}
function validRate(value,now){
 return !!value&&positive(value.fx)&&positive(value.updated)&&value.updated<=now+300000&&now-value.updated<=MAX_FX_AGE;
}
function validQuotes(value,now){
 return !!value&&positive(value.krw)&&positive(value.usdt)&&positive(value.at)&&now-value.at<=MAX_QUOTE_AGE&&value.at<=now+5000;
}
const money=n=>Math.round(n).toLocaleString('ko-KR')+'원';
const kst=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
function render(){
 const now=Date.now(),fxOk=validRate(rate,now),quoteOk=validQuotes(quotes,now);
 const result=fxOk&&quoteOk&&!error?premiumValue(quotes.krw,quotes.usdt,rate.fx):null;
 toggle.dataset.kind=result?.kind||(error||quotes?'error':'waiting');
 $('haninePremiumKind').textContent=result?.label||(error?'조회 실패':quotes?'갱신 대기':'김프·역프');
 $('haninePremiumValue').textContent=result?.display||'—%';
 $('haninePremiumKr').textContent=quoteOk?money(quotes.krw):'—';
 $('haninePremiumUs').textContent=quoteOk?quotes.usdt.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})+' USDT':'—';
 $('haninePremiumConverted').textContent=fxOk&&quoteOk?money(quotes.usdt*rate.fx):'—';
 $('haninePremiumFx').textContent=fxOk?rate.fx.toLocaleString('ko-KR',{maximumFractionDigits:2})+'원':'—';
 const status=result?'시세 '+kst(quotes.at)+' KST · 환율 '+kst(rate.updated)+' KST':error||'시세·환율 갱신 대기';
 $('haninePremiumStatus').textContent=status;
 toggle.title=result?result.label+' '+result.display+' (추정) · '+status+' · 눌러 상세 보기':status;
 toggle.setAttribute('aria-label',result?result.label+' '+result.display+' 추정, 가격 비교 상세 보기':'김프 역프 가격 비교 상세 보기, '+status);
}
async function getJson(url){
 const response=await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('HTTP '+response.status);
 return response.json();
}
async function refreshRate(now){
 if(validRate(rate,now)&&now<rateNextCheck)return;
 if(rateCheckAt&&now-rateCheckAt<60000){if(validRate(rate,now))return;throw Error('환율 재조회 대기');}
 rateCheckAt=now;
 try{
  const data=await getJson('https://open.er-api.com/v6/latest/USD');
  const r={fx:Number(data?.rates?.KRW),updated:Number(data?.time_last_update_unix)*1000};
  if(data?.result!=='success'||data?.base_code!=='USD'||!validRate(r,Date.now()))throw Error('환율 자료 오래됨 또는 응답 오류');
  rate=r;
  const next=Number(data.time_next_update_unix)*1000;
  rateNextCheck=Number.isFinite(next)&&next>now?Math.min(next+60000,now+FX_INTERVAL):now+FX_INTERVAL;
 }catch(e){if(!validRate(rate,Date.now()))throw Error('환율 조회 실패');rateNextCheck=now+RETRY_INTERVAL;}
}
async function update(){
 if(document.hidden||busy||Date.now()<nextAt)return;
 busy=true;nextAt=Date.now()+QUOTE_INTERVAL;
 try{
  const [local,global]=await Promise.all([
   getJson('https://api.upbit.com/v1/ticker?markets=KRW-BTC'),
   getJson('https://data-api.binance.vision/api/v3/ticker/24hr?symbol=BTCUSDT'),
   refreshRate(Date.now())
  ]);
  const now=Date.now(),l=local?.[0],krw=Number(l?.trade_price),usdt=Number(global?.lastPrice),lt=Number(l?.trade_timestamp),gt=Number(global?.closeTime);
  if(l?.market!=='KRW-BTC'||global?.symbol!=='BTCUSDT'||![krw,usdt,lt,gt].every(positive)||now-lt>MAX_QUOTE_AGE||now-gt>MAX_QUOTE_AGE||lt>now+5000||gt>now+5000)throw Error('최신 현물 시세 확인 실패');
  quotes={krw,usdt,at:Math.min(now,lt,gt)};error='';
 }catch(e){error='가격 비교 조회 실패 · '+String(e?.message||e);nextAt=Date.now()+RETRY_INTERVAL;}
 finally{busy=false;render();}
}
function show(open){details.hidden=!open;toggle.setAttribute('aria-expanded',String(open));if(open){render();void update();}}
toggle.addEventListener('click',()=>show(details.hidden));
document.addEventListener('click',e=>{if(!details.hidden&&!details.contains(e.target)&&!toggle.contains(e.target))show(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!details.hidden){e.stopPropagation();show(false);toggle.focus();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){render();void update();}});
window.addEventListener('pagehide',()=>{if(timer!==null){clearInterval(timer);timer=null;}});
window.addEventListener('pageshow',()=>{if(timer===null)timer=setInterval(()=>{render();void update();},5000);});
render();void update();timer=setInterval(()=>{if(!document.hidden){render();void update();}},5000);
})();