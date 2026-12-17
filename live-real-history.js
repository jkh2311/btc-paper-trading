/* v66: Reuse original paper-v61 HISTORY card layout for real Binance BTCUSDT fills.
 * Read-only signed userTrades. No paper logs, fabricated total ROI, or order submission.
 */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const history=$('page-history'),log=$('log'),pending=$('manualPendingHistory');
const summary=$('paperPerformanceSummary'),closed=$('paperClosedTradeList'),refresh=$('paperStatsReset'),clear=$('clear');
if(!history||!log||!pending||!summary||!closed)return;
window.liveHistoryViewActive=true;
const autoPanel=document.getElementById('autoPaperToggle')?.closest('.auto-panel');
if(autoPanel){
 const observer=document.createElement('p');observer.className='muted';
 observer.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
 observer.textContent='AUTO · 신호 관찰만 (실주문 OFF)';
 autoPanel.querySelector('.auto-panel-header')?.insertAdjacentElement('afterend',observer);
 document.addEventListener('btc:live-rmi-observed',e=>{
  const d=e.detail;if(d?.symbol!=='BTCUSDT'||!['LONG','SHORT'].includes(d.side))return;
  observer.textContent='RMI 신호 감지: '+d.side+' · '+new Date(d.barTime+60000).toLocaleTimeString('ko-KR')+
   ' · 실제 주문 미전송';
 });
}
const card=history.querySelector('.paper-history-card');
const title=card?.querySelector('summary span');
if(title)title.textContent='실전매매 거래내역';
const create=(name,text,cls)=>{const e=document.createElement(name);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e};
const status=create('p','실제 바이낸스 BTCUSDT 체결 내역을 조회해 주세요. 모의매매 기록은 표시하지 않습니다.');
status.setAttribute('role','status');status.className='muted';
const get=create('button','실제 체결 내역 조회');get.type='button';
if(card){
 const box=card.querySelector('.paper-history-content');
 if(box)box.prepend(status,get);
}
if(refresh){refresh.textContent='새로고침';refresh.type='button'}
if(clear){clear.textContent='화면 기록 비우기';clear.type='button'}
const pattern=$('paperPatternDetails');if(pattern)pattern.hidden=true;
const style=create('style');style.textContent=`
.live-real-history-note{font-size:11px;color:#aec5dd;line-height:1.35;margin:4px 0}
.live-real-history-row{white-space:pre-line;line-height:1.6}
.live-real-history-row .pnl-positive{color:#4ed6a6}
.live-real-history-row .pnl-negative{color:#ff869b}
#page-history .live-real-closed{padding:0!important;overflow:hidden;display:block!important}
#page-history .live-real-closed>summary{display:grid;grid-template-columns:30px minmax(36px,.6fr) minmax(80px,1.3fr) auto;align-items:center;gap:7px;padding:10px 9px;cursor:pointer;list-style:none;min-height:42px}
#page-history .live-real-closed>summary::-webkit-details-marker{display:none}
#page-history .live-real-closed>summary::marker{content:''}
#page-history .live-real-closed[open]>summary{border-bottom:1px solid #31445f}
#page-history .live-real-closed .live-real-detail{padding:9px 11px 10px;margin:0;font-size:11px;line-height:1.5;white-space:pre-line;color:#a9bdd7}
#page-history .live-real-closed .paper-closed-amount{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#page-history .live-real-closed .paper-closed-rate{font-size:11px;color:#8faac7;white-space:nowrap}
#page-history .live-real-history-note{font-size:10px}
#page-history .live-pnl-settings{margin:4px 0 6px;min-width:0}
#page-history .live-pnl-settings>summary{display:flex;align-items:center;justify-content:flex-end;list-style:none;cursor:pointer;padding:0;min-height:32px}
#page-history .live-pnl-settings>summary::-webkit-details-marker{display:none}
#page-history .live-pnl-settings>summary::marker{content:''}
#page-history .live-pnl-settings>summary .live-pnl-settings-caption{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border:1px solid #4a6485;border-radius:7px;background:#263d5c;color:#dcecff;font-size:11px;line-height:1.4}
#page-history .live-pnl-settings>summary .live-pnl-settings-caption::after{content:'▾'}
#page-history .live-pnl-settings[open]>summary .live-pnl-settings-caption::after{content:'▴'}
#page-history .live-pnl-settings:not([open])>.live-pnl-filter{display:none!important}
#page-history .live-pnl-filter{display:flex;align-items:center;flex-wrap:wrap;gap:10px;border:1px solid #31445f;border-radius:8px;background:#0a1a30;padding:7px 10px;margin:6px 0;min-width:0}
#page-history .live-pnl-filter legend{font-size:11px;color:#a9bdd7;padding:0 4px}
#page-history .live-pnl-filter label{display:inline-flex;align-items:center;gap:5px;margin:0;font-size:12px;cursor:pointer}
#page-history .live-pnl-filter input[type=checkbox]{width:16px;height:16px;margin:0;accent-color:#4e92cc;flex:none}
#page-history .live-pnl-filter .pnl-positive{color:#4ed6a6}
#page-history .live-pnl-filter .pnl-negative{color:#ff869b}
#page-history .live-real-closed[hidden]{display:none!important}
#page-history .live-pnl-filter-empty[hidden]{display:none!important}
`;document.head.append(style);
// Local display filter only. Never change the underlying fills, order
// grouping, cumulative totals, or trigger a new exchange request.
const pnlSettings=create('details',undefined,'live-pnl-settings');
pnlSettings.id='liveHistoryFilterSettings';
pnlSettings.open=false;
const pnlSettingsSummary=create('summary');
const pnlSettingsCaption=create('span','설정 보기','live-pnl-settings-caption');
pnlSettingsSummary.append(pnlSettingsCaption);
pnlSettings.append(pnlSettingsSummary);
pnlSettings.addEventListener('toggle',()=>{
 pnlSettingsCaption.textContent=pnlSettings.open?'설정 닫기':'설정 보기';
});
const pnlFilter=create('fieldset',undefined,'live-pnl-filter');
pnlFilter.setAttribute('aria-label','완료 거래 필터');
const addPnlCheck=(id,label,cls)=>{
 const wrap=create('label',undefined,cls),input=create('input');
 input.type='checkbox';input.id=id;input.checked=true;
 wrap.htmlFor=id;wrap.append(input,create('span',label));pnlFilter.append(wrap);
 return input;
};
const profitCheck=addPnlCheck('liveHistoryProfitCheck','수익','pnl-positive');
const lossCheck=addPnlCheck('liveHistoryLossCheck','손실','pnl-negative');
pnlSettings.append(pnlFilter);
closed.insertAdjacentElement('beforebegin',pnlSettings);
const pnlFilterEmpty=create('p',undefined,'live-real-history-note live-pnl-filter-empty');
pnlFilterEmpty.hidden=true;pnlFilterEmpty.setAttribute('role','status');
closed.insertAdjacentElement('afterend',pnlFilterEmpty);
function matchesPnlFilter(kind,profit,loss){
 return kind==='profit'?profit:kind==='loss'?loss:profit&&loss;
}
function applyPnlFilter(){
 const items=[...closed.querySelectorAll('details.live-real-closed[data-pnl-kind]')];
 let shown=0;
 for(const item of items){
  item.hidden=!matchesPnlFilter(item.dataset.pnlKind,profitCheck.checked,lossCheck.checked);
  if(!item.hidden)shown++;
 }
 pnlFilterEmpty.hidden=items.length===0||shown>0;
 pnlFilterEmpty.textContent=!profitCheck.checked&&!lossCheck.checked?'수익 또는 손실을 체크해 주세요.':'선택한 조건에 해당하는 완료 거래가 없습니다.';
}
profitCheck.addEventListener('change',applyPnlFilter);
lossCheck.addEventListener('change',applyPnlFilter);
let sequence=0,busy=false,controller=null;
let lastTrades=null,realWallet=NaN;
// Preserve expanded real fill details across the app's 5-second account refresh.
// Each item closes only when its own summary is tapped again.
const openRealCloseDetails=new Set();
let cumulative=null,cumulativeBusy=false,cumulativeController=null;
const historyStart=document.createElement('input');
historyStart.type='date';historyStart.value='2026-11-05';
historyStart.setAttribute('aria-label','누적 손익 조회 시작일');
historyStart.style.cssText='background:#294363;color:#e7edf8;border:1px solid #4a6485;border-radius:8px;font:12px -apple-system,BlinkMacSystemFont,sans-serif;padding:7px;max-width:145px;min-height:34px';
const cumulativeBtn=create('button','누적 내역 조회');
cumulativeBtn.type='button';cumulativeBtn.style.cssText='font-size:11px;padding:7px 9px;min-height:34px';
const cumulativeControls=create('div');
cumulativeControls.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin:5px 0 8px';
cumulativeControls.append(create('small','집계 시작일'),historyStart,cumulativeBtn);
summary.insertAdjacentElement('beforebegin',cumulativeControls);
const cumulativeInfo=create('div','누적 조회를 눌러 기간 전체의 실현손익·수수료·펀딩비를 집계하세요.','live-real-history-note');
cumulativeControls.insertAdjacentElement('afterend',cumulativeInfo);
historyStart.onchange=()=>{
 cumulative=null;
 cumulativeController?.abort();
 if(lastTrades)showRows(lastTrades);
 cumulativeInfo.textContent='선택한 날짜의 누적 내역을 조회해 주세요.';
 renderCumulative();
};
function renderCumulative(){
 const grid=summary.querySelector('.paper-performance-grid');
 if(!grid)return;
 const lhs=grid.children[0],rhs=grid.children[1];
 if(!lhs||!rhs)return;
 const leftValue=lhs.querySelector('strong'),rightValue=rhs.querySelector('strong');
 if(!leftValue||!rightValue)return;
 const good=!!cumulative&&cumulative.startDay===historyStart.value;
 const roi=good?cumulative.roi:NaN,net=good?cumulative.net:NaN;
 leftValue.textContent=Number.isFinite(roi)?(roi>=0?'+':'')+roi.toFixed(2)+'%':'—';
 rightValue.textContent=Number.isFinite(net)?won(net):'—';
 leftValue.className=Number.isFinite(roi)?(roi>=0?'paper-stat-profit':'paper-stat-loss'):'';
 rightValue.className=Number.isFinite(net)?(net>=0?'paper-stat-profit':'paper-stat-loss'):'';
 const period=good?historyStart.value+'~'+new Date(cumulative.checkedAt).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}):'';
 lhs.querySelector('small').textContent='선택 기간 실현수익률';
 rhs.querySelector('small').textContent='누적 순실현손익';
 lhs.title=good?'기간 '+period+' · 기간 내 자금 이동을 시간가중 반영한 수정 Dietz 방식의 실현손익률 · 미실현손익 제외':'전체 누적 내역 조회가 필요합니다';
 rhs.title=good?'기간 '+period+' · 선물 USDT 실현손익·수수료·펀딩비 등 합계 (미실현손익 제외)':'전체 누적 내역 조회가 필요합니다';
 if(good&&cumulative.fills){
  lhs.querySelector('small').textContent='누적 실현수익률 (USDT)';
  rhs.querySelector('small').textContent='누적 순실현손익 (자산별)';
  rightValue.textContent=[won(net).replace(/^\+/,''),...cumulative.other].join(' / ');
  rightValue.className=cumulative.other.length?'':rightValue.className;
  rhs.title='기간 내 실현손익·수수료·펀딩비를 지급 자산별로 합산';
  cumulativeInfo.textContent=period+' (한국시간) · 손익 기록 '+cumulative.count+'건 · BTCUSDT 체결 '+cumulative.fills.length+'건'+
   (Number.isFinite(roi)?'':' · USDT 투자원금 확인 불가');
  return;
 }
 if(good)cumulativeInfo.textContent=period+' · USDⓈ-M 선물 계좌 USDT 손익 '+cumulative.count+'건 집계'+
  ' · 미실현손익 제외 · 과거 API 제공 범위 밖 기록은 미포함';
}
async function signedIncome(account,startTime,endTime,page,signal){
 const params=new URLSearchParams({startTime:String(startTime),endTime:String(endTime),
  page:String(page),limit:'1000',recvWindow:'5000',timestamp:String(Date.now())});
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(account.apiSecret),
  {name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(params.toString()));
 params.set('signature',Array.from(new Uint8Array(signature),b=>b.toString(16).padStart(2,'0')).join(''));
 const response=await fetch('https://fapi.binance.com/fapi/v1/income?'+params.toString(),
  {method:'GET',mode:'cors',cache:'no-store',credentials:'omit',redirect:'error',
   headers:{'X-MBX-APIKEY':account.apiKey},signal});
 if(!response.ok)throw Error('바이낸스 누적 손익 조회 HTTP '+response.status);
 const json=await response.json();
 if(!Array.isArray(json))throw Error('선물 누적 손익 데이터 형식 오류');
 return json;
}
async function syncCumulative(){
 if(cumulativeBusy||document.hidden)return;
 const account=typeof getApiCredentials==='function'?getApiCredentials():null;
 if(!account?.apiKey||!account?.apiSecret){cumulativeInfo.textContent='API 잠금 해제 후 조회해 주세요';return;}
 const selected=historyStart.value;
 const start=new Date(selected+'T00:00:00+09:00').getTime();
 const end=Date.now();
 // Regular income-history endpoint documents a 3-month retention limit.
 // Never call an incomplete result 'all-time'.
 const availableSince=new Date();availableSince.setMonth(availableSince.getMonth()-3);
 if(!Number.isFinite(start)||start>=end||start<availableSince.getTime()){
  cumulative=null;renderCumulative();
  cumulativeInfo.textContent='선택한 시작일이 바이낸스 일반 API의 약 3개월 조회 범위를 벗어납니다. 과거 내역 파일을 포함하지 않으면 전체 수익률을 계산할 수 없습니다.';
  return;
 }
 cumulativeBusy=true;cumulativeBtn.disabled=true;cumulativeBtn.textContent='조회 중…';
 cumulative=null;renderCumulative();
 const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),100000);
 cumulativeController=abort;
 const duration=end-start;
 try{
  const seen=new Set(),entries=[],week=7*86400000;
  for(let from=start;from<end;from+=week){
   const until=Math.min(end-1,from+week-1);
   for(let page=1;page<=80;page++){
    if(abort.signal.aborted||document.hidden)throw Error('앱이 백그라운드로 이동하여 조회가 중단되었습니다');
    cumulativeInfo.textContent='누적 실제 내역 조회 '+Math.min(100,Math.round((from-start)/duration*100))+'% · '+new Date(from).toLocaleDateString('ko-KR');
    const rows=await signedIncome(account,from,until,page,abort.signal);
    for(const x of rows){
     const amount=Number(x.income),t=Number(x.time);
     if(!Number.isFinite(amount)||!Number.isFinite(t)||!x.incomeType||!x.asset)
      throw Error('거래소 손익 기록의 필수 항목 누락');
     const k=String(x.tranId)+'/'+String(x.incomeType)+'/'+String(x.asset)+'/'+t+'/'+String(x.symbol||'');
     if(t<start||t>end)continue;
     if(seen.has(k))continue;seen.add(k);entries.push({asset:String(x.asset),kind:String(x.incomeType),value:amount,time:t,symbol:String(x.symbol||'')});
    }
    if(rows.length<1000)break;
    if(page===80)throw Error('손익 거래내역이 많아 일부 기록이 누락될 수 있어 집계를 중단했습니다');
   }
  }
  // Realized exchange income already includes actual commissions. Do not
  // multiply PnL/fees by leverage, and do not count cash transfers as trading returns.
  const realizedTypes=new Set(['REALIZED_PNL','COMMISSION','FUNDING_FEE','INSURANCE_CLEAR',
   'COMMISSION_REBATE','API_REBATE','FEE_RETURN']);
  const usdtEntries=entries.filter(x=>x.asset==='USDT');
  const totalWalletChange=usdtEntries.reduce((a,x)=>a+x.value,0);
  const beginning=realWallet-totalWalletChange;
  const flows=usdtEntries.filter(x=>!realizedTypes.has(x.kind));
  const trading=usdtEntries.filter(x=>realizedTypes.has(x.kind));
  const net=trading.reduce((a,x)=>a+x.value,0);
  // Modified Dietz: realized trading return divided by starting capital plus
  // time-weighted contributions. PnL here excludes open-position unrealized PnL.
  const capital=beginning+flows.reduce((a,x)=>a+x.value*Math.max(0,Math.min(1,(end-x.time)/duration)),0);
  const roi=capital>0?net/capital*100:NaN;
  const fills=await trades(account,abort.signal,{start,end});
  if(abort.signal.aborted||historyStart.value!==selected)return;
  const totals=new Map();
  for(const row of entries){
   if(row.asset!=='USDT'&&realizedTypes.has(row.kind))
    totals.set(row.asset,(totals.get(row.asset)||0)+row.value);
  }
  const other=Array.from(totals,([asset,value])=>value.toLocaleString('ko-KR',{maximumFractionDigits:12,signDisplay:'exceptZero'})+' '+asset);
  cumulative={startDay:selected,checkedAt:end,net,roi,count:entries.length,other,fills};
  showRows(lastTrades||[]);
 }catch(e){
  if(cumulativeController!==abort)return;
  if(historyStart.value!==selected)return;
  cumulative=null;renderCumulative();
  cumulativeInfo.textContent='누적 내역 계산 미완료: '+String(e?.message||e)+' · 일부 기록만 합산해 표시하지 않습니다';
 }finally{cumulativeController=null;clearTimeout(timeout);cumulativeBusy=false;cumulativeBtn.disabled=false;cumulativeBtn.textContent='누적 내역 조회';}
}
cumulativeBtn.onclick=syncCumulative;

// Period returns (read-only). Income history supplies cash flows and realized
// trading PnL; exchange account observations supply equity (wallet + UPNL).
// Keep only daily aggregate cash flows and observed starting equities, encrypted
// locally with an account-specific key. Never persist API credentials or fills.
const returnDay=86400000,returnZone=9*3600000;
const returnDayStart=t=>Math.floor((t+returnZone)/returnDay)*returnDay-returnZone;
const returnDate=t=>new Date(t+returnZone).toISOString().slice(0,10);
const returnTolerance=0.002;
const returnRealized=new Set(['REALIZED_PNL','COMMISSION','FUNDING_FEE','INSURANCE_CLEAR','COMMISSION_REBATE','API_REBATE','FEE_RETURN','REFERRAL_KICKBACK']);
const returnTransfers=new Set(['TRANSFER','INTERNAL_TRANSFER','CROSS_COLLATERAL_TRANSFER','ASSET_TRANSFER','DEPOSIT','WITHDRAW','CONVERT','COIN_SWAP_DEPOSIT','COIN_SWAP_WITHDRAW','ADMIN_DEPOSIT','ADMIN_WITHDRAW','WELCOME_BONUS','BONUS','TRANSFER_IN','TRANSFER_OUT']);
function returnPeriods(at,selected){
 const today=returnDayStart(at),d=new Date(today+returnZone);
 return [
  ['일간 수익률',today],
  ['주간 수익률',today-((d.getUTCDay()+6)%7)*returnDay],
  ['월간 수익률',Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)-returnZone],
  ['연간 수익률',Date.UTC(d.getUTCFullYear(),0,1)-returnZone],
  ['누적 수익률',new Date(selected+'T00:00:00+09:00').getTime()]
 ];
}
function returnBlank(){return {delta:0,net:0,flow:0,flowMoment:0,unknown:0,other:0}}
function returnRecord(buckets,x){
 const t=Number(x.time),v=Number(x.income),asset=String(x.asset||''),type=String(x.incomeType||'');
 if(!Number.isFinite(t)||x.income==null||x.income===''||!Number.isFinite(v)||!asset||!type||x.tranId==null)
  throw Error('수익률 집계용 거래소 데이터 불완전');
 const d=returnDayStart(t),r=buckets[d]??(buckets[d]=returnBlank());
 if(!v)return;
 if(asset!=='USDT'){r.other++;return}
 r.delta+=v;
 if(returnRealized.has(type))r.net+=v;
 else if(returnTransfers.has(type)){r.flow+=v;r.flowMoment+=v*(t-d)}
 else r.unknown++;
}
function returnAggregate(book,start,end){
 const r={delta:0,net:0,flow:0,weighted:0,unknown:0,other:0};
 for(const [key,v] of Object.entries(book.buckets)){
  const d=Number(key);if(d<start||d>=end)continue;
  r.delta+=v.delta;r.net+=v.net;r.flow+=v.flow;
  r.weighted+=(v.flow*(end-d)-v.flowMoment)/(end-start);
  r.unknown+=v.unknown;r.other+=v.other;
 }
 return r;
}
function returnDietz(begin,end,flows){
 const capital=begin+flows.weighted;
 return begin>=0&&capital>0&&Number.isFinite(end)?(end-begin-flows.flow)/capital:NaN;
}
function returnValue(book,start){
 const end=book.end;
 if(!Number.isFinite(start)||start>=end)return {note:'집계 기간 없음'};
 if(start<book.coverage)return {note:'과거 기록 부족'};
 const totals=returnAggregate(book,start,end);
 if(totals.unknown)return {note:'자금 이동 유형 확인 필요'};
 const beginWallet=book.wallet-totals.delta;
 const fallback=()=>{
  const capital=beginWallet+totals.weighted,rate=beginWallet>=-returnTolerance&&capital>0?100*totals.net/capital:NaN;
  return Number.isFinite(rate)?{rate,mode:'실현 기준',note:'기초 순자산 미확인 · 미실현손익 제외'+(totals.other?' · 기타 자산 제외':'')}:{note:'투자원금 확인 불가'};
 };
 if(!book.single||totals.other){const f=fallback();if(Number.isFinite(f.rate))f.note='기타 자산 또는 다중 자산 계좌 · USDT 실현손익만 반영';return f;}
 const validAnchor=t=>{
  const a=book.anchors[t];if(!a||a.at<t||a.at-t>60000||!Number.isFinite(a.equity))return null;
  const wallet=book.wallet-returnAggregate(book,t,end).delta;
  return Math.abs(a.wallet-wallet)<=returnTolerance?a:null;
 };
 const first=validAnchor(start);
 if(!first)return fallback();
 // Link available observed equity periods geometrically. Within each segment
 // use time-weighted cash flow capital (Modified Dietz), not leveraged ROI.
 const points=Object.keys(book.anchors).map(Number).filter(t=>t>start&&t<end).sort((a,b)=>a-b)
  .map(t=>({t,a:validAnchor(t)})).filter(x=>x.a);
 let t=start,equity=first.equity,multiplier=1;
 for(const p of [...points,{t:end,a:{equity:book.equity}}]){
  const r=returnDietz(equity,p.a.equity,returnAggregate(book,t,p.t));
  if(!Number.isFinite(r)||r< -1)return {note:'순자산 투자원금 확인 불가'};
  multiplier*=1+r;t=p.t;equity=p.a.equity;
 }
 return {rate:100*(multiplier-1),mode:'순자산 기준',note:'미실현 포함 · 자금 이동 시간가중 · 관측 구간 복리 연결'};
}
const returnPanel=create('section');
returnPanel.id='livePeriodReturns';
returnPanel.style.cssText='margin:8px 0 10px;min-width:0';
const returnHeading=create('div');
returnHeading.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:7px;margin:5px 0';
const returnTitle=create('b','기간별 수익률 · USDT 선물계좌');
returnTitle.style.cssText='font-size:12px;color:#dcecff';
const returnRefresh=create('button','수익률 갱신');
returnRefresh.type='button';returnRefresh.style.cssText='font-size:10px;min-height:29px;padding:4px 8px';
returnHeading.append(returnTitle,returnRefresh);
const returnGrid=create('div',undefined,'paper-performance-grid paper-performance-minimal');
const returnTiles=[];
for(const [label] of returnPeriods(Date.now(),historyStart.value)){
 const tile=create('div'),value=create('strong','—'),desc=create('small','확인 중');
 const name=create('small',label);
 desc.style.cssText='font-size:9px;line-height:1.3;white-space:normal;color:#aec5dd';
 tile.append(name,value,desc);returnGrid.append(tile);returnTiles.push({tile,value,desc});
}
returnTiles[4].tile.style.gridColumn='1 / -1';
const returnInfo=create('p','API 잠금 해제 후 자동 조회 · 기준: 한국시간, 월요일 시작','live-real-history-note');
returnInfo.setAttribute('role','status');
returnPanel.append(returnHeading,returnGrid,returnInfo);
summary.insertAdjacentElement('beforebegin',returnPanel);
let returnBook=null,returnScope=null,returnKey=null,returnLast=0,returnBusy=false,returnController=null,returnEpoch=0,returnPending={};
function renderReturns(message){
 const b=returnBook;
 const periods=returnPeriods(b?.end??Date.now(),historyStart.value);
 for(let i=0;i<periods.length;i++){
  const [,start]=periods[i],{tile,value,desc}=returnTiles[i];
  const result=b?returnValue(b,start):{note:'자료 조회 전'};
  value.textContent=Number.isFinite(result.rate)?(result.rate>=0?'+':'')+result.rate.toFixed(2)+'%':'—';
  value.className=Number.isFinite(result.rate)?(result.rate>=0?'paper-stat-profit':'paper-stat-loss'):'';
  desc.textContent=(result.mode?result.mode+' · ':'')+(Number.isFinite(result.rate)?returnDate(start)+'부터':result.note);
  tile.title=(Number.isFinite(start)?returnDate(start)+'부터 · ':'')+result.note;
 }
 if(message)returnInfo.textContent=message;
 else if(b)returnInfo.textContent='한국시간 · 월요일 시작 · '+new Date(b.end).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+
  ' 갱신 · 기초 순자산이 없는 기간은 실현 기준으로 별도 표시 · 순자산 기준은 자정 1분 이내 실제 관측값 사용';
}
function currentReturnSnapshot(){
 // Existing signed account response already contains all USD-M assets. Do
 // not substitute BTC-only PnL or available margin for account equity.
 const raw=typeof liveAccountSnapshot!=='undefined'?liveAccountSnapshot:null;
 if(!raw||!Number.isFinite(raw.at)||Date.now()-raw.at>20000||!Array.isArray(raw.data?.assets))return null;
 const usdt=raw.data.assets.find(a=>a.asset==='USDT');
 const read=x=>x===null||x===undefined||x===''?NaN:Number(x);
 const wallet=read(usdt?.walletBalance),equity=read(usdt?.marginBalance);
 if(!Number.isFinite(wallet)||!Number.isFinite(equity))return null;
 const single=raw.data.assets.every(a=>a.asset==='USDT'||(Math.abs(read(a.walletBalance))<=1e-8&&Math.abs(read(a.unrealizedProfit))<=1e-8));
 return {at:raw.at,wallet,equity,single};
}
async function returnIdentity(account){
 const encoder=new TextEncoder();
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode('hanine-return-id-v1:'+account.apiKey)));
 const id='hanine-return-v1:'+Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
 const material=await crypto.subtle.digest('SHA-256',encoder.encode('hanine-return-encryption-v1:'+account.apiKey+':'+account.apiSecret));
 const key=await crypto.subtle.importKey('raw',material,'AES-GCM',false,['encrypt','decrypt']);
 return {id,key};
}
async function loadReturnBook(id,key){
 try{
  const raw=JSON.parse(localStorage.getItem(id)||'null');if(!raw)return null;
  const bytes=a=>Uint8Array.from(atob(a),c=>c.charCodeAt(0));
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(raw.iv)},key,bytes(raw.data));
  const b=JSON.parse(new TextDecoder().decode(plain));
  return b.v===1&&Number.isFinite(b.end)&&Number.isFinite(b.coverage)&&Number.isFinite(b.wallet)&&b.buckets&&b.anchors?b:null;
 }catch(_){return null}
}
async function saveReturnBook(id,key,book,epoch){
 try{
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(book))));
  const b64=a=>{let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)};
  if(epoch!==returnEpoch||id!==returnScope)return false;
  const previous=JSON.parse(localStorage.getItem(id)||'null');
  if(previous&&previous.end>book.end)return true;
  localStorage.setItem(id,JSON.stringify({end:book.end,iv:b64(iv),data:b64(encrypted)}));return true;
 }catch(_){return false}
}
async function syncReturns(force=false){
 if(returnBusy||cumulativeBusy||document.hidden||(!force&&Date.now()-returnLast<60000))return;
 const account=typeof getApiCredentials==='function'?getApiCredentials():null;
 const snap=currentReturnSnapshot();
 if(!account?.apiKey||!account?.apiSecret||!snap){
  if(force)renderReturns('실제 계좌 조회 후 수익률을 갱신해 주세요.');return;
 }
 returnLast=Date.now();returnBusy=true;returnRefresh.disabled=true;
 const epoch=returnEpoch,abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),90000);
 returnController=abort;
 try{
  const {id,key}=await returnIdentity(account);
  if(epoch!==returnEpoch)return;
  if(returnScope!==id){
   if(returnScope!==null)returnPending={};
   returnScope=id;returnKey=key;returnBook=null;
   returnBook=await loadReturnBook(id,key);
   if(epoch!==returnEpoch)return;
  }
  // Query at most a conservative 85-day initial window (normal income API
  // retention is limited). Subsequent queries refresh the previous and current
  // KST days, preserving older verified daily totals on this device.
  const cutoff=returnDayStart(snap.at-85*returnDay);
  const old=returnBook&&returnBook.end<=snap.at&&returnBook.end>cutoff?returnBook:null;
  const from=old?Math.max(old.coverage,cutoff,returnDayStart(old.end-1)-returnDay):cutoff;
  const buckets=old?{...old.buckets}:{},anchors=old?{...old.anchors}:{};
  for(const k of Object.keys(buckets))if(Number(k)>=from)delete buckets[k];
  const seen=new Set();
  returnInfo.textContent='기간별 수익률 · 실제 손익 기록 동기화 중…';
  for(let begin=from;begin<snap.at;begin+=7*returnDay){
   const until=Math.min(snap.at-1,begin+7*returnDay-1);
   for(let p=1;p<=80;p++){
    if(abort.signal.aborted||document.hidden||epoch!==returnEpoch)throw Error('수익률 조회 중단');
    const rows=await signedIncome(account,begin,until,p,abort.signal);
    for(const row of rows){
     const t=Number(row.time);
     if(t<begin||t>until)continue;
     const k=String(row.tranId)+'/'+row.incomeType+'/'+row.asset+'/'+t+'/'+String(row.symbol||'');
     if(seen.has(k))continue;seen.add(k);returnRecord(buckets,row);
    }
    if(rows.length<1000)break;
    if(p===80)throw Error('손익 기록 일부 누락 가능 · 조회 중단');
   }
  }
  if(epoch!==returnEpoch||abort.signal.aborted)return;
  const latest=currentReturnSnapshot();
  if(!latest||Math.abs(latest.wallet-snap.wallet)>returnTolerance)
   throw Error('계좌 잔액 변경 · 다음 동기화에서 재확인');
  const coverage=old?.coverage??from;
  const next={v:1,coverage,end:snap.at,wallet:snap.wallet,equity:snap.equity,single:snap.single,buckets,anchors};
  if(old){
   const before=returnAggregate(old,from,old.end).delta,after=returnAggregate(next,from,next.end).delta;
   if(Math.abs((snap.wallet-old.wallet)-(after-before))>returnTolerance)
    throw Error('거래소 잔액과 손익 기록 불일치 · 다음 동기화에서 재확인');
  }
  // Near-midnight observation only. Never manufacture historical UPNL from
  // current positions; absent starting equity yields explicitly realized ROI.
  for(const [day,a] of Object.entries(returnPending)){
   if(a.at<=snap.at&&a.single&&Number(day)>=coverage&&!anchors[day])
    anchors[day]={at:a.at,wallet:a.wallet,equity:a.equity};
  }
  if(snap.single&&snap.at-returnDayStart(snap.at)<=60000&&!anchors[returnDayStart(snap.at)])
   anchors[returnDayStart(snap.at)]={at:snap.at,wallet:snap.wallet,equity:snap.equity};
  // Keep a bounded long-term archive; do not silently fill gaps.
  const keep=returnDayStart(snap.at-5*366*returnDay);
  if(coverage<keep){next.coverage=keep;for(const k of Object.keys(buckets))if(Number(k)<keep)delete buckets[k];for(const k of Object.keys(anchors))if(Number(k)<keep)delete anchors[k]}
  returnBook=next;
  const saved=await saveReturnBook(id,returnKey,next,epoch);
  if(epoch!==returnEpoch)return;
  renderReturns();
  if(!saved)returnInfo.textContent+=' · 기기 저장 불가 (현재 세션만 유지)';
 }catch(e){
  if(epoch===returnEpoch){renderReturns('수익률 재조회 대기 · '+String(e?.message||e)+(returnBook?' · 이전 조회값 유지':' · 임의 수치 미표시'));}
 }finally{
  clearTimeout(timeout);if(returnController===abort){returnController=null;returnBusy=false;returnRefresh.disabled=false;}
 }
}
returnRefresh.onclick=()=>void syncReturns(true);
document.addEventListener('btc:real-account-updated',()=>{
 const s=currentReturnSnapshot();
 if(s&&s.single&&s.at-returnDayStart(s.at)<=60000){
  const day=returnDayStart(s.at);if(!returnPending[day])returnPending[day]=s;
  for(const k of Object.keys(returnPending))if(Number(k)<day-returnDay)delete returnPending[k];
 }
 void syncReturns();
});
document.addEventListener('btc:real-account-cleared',()=>{
 returnEpoch++;returnController?.abort();returnController=null;returnBusy=false;returnRefresh.disabled=false;
 returnBook=null;returnScope=null;returnKey=null;returnLast=0;returnPending={};renderReturns('API 잠금 해제 후 자동 조회');
});
historyStart.addEventListener('change',()=>{renderReturns();void syncReturns(true)});
renderReturns();


const num=v=>v===null||v===undefined||v===''?NaN:Number(v);
const fmt=(v,d=4)=>Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:d}):'—';
const signed=v=>v>0?'+'+fmt(v):fmt(v);
const currentFx=()=>{const x=num($('fx')?.value);return Number.isFinite(x)&&x>0?x:NaN;};
const won=(v)=>{
 const rate=currentFx();if(!Number.isFinite(v)||!Number.isFinite(rate))return '원화 환산 불가';
 const krw=Math.round(v*rate);
 return (krw>0?'+':krw<0?'-':'')+Math.abs(krw).toLocaleString('ko-KR')+'원';
};
const feeWon=(v,asset)=>asset==='USDT'?won(-v).replace(/^-/, ''):
 (v>0?'수수료 '+fmt(v,6)+' '+asset+' (원화 미지원)':'0원');

const showError=message=>{status.textContent=message;status.style.color='#ff9aaa'};
function empty(heading){
 log.replaceChildren();log.textContent=heading||'실제 체결 내역 조회 전';
 pending.replaceChildren();pending.textContent='체결 조회 전';
 summary.replaceChildren();summary.textContent='손익 조회 전';
 closed.replaceChildren();closed.textContent='청산 조회 전';pnlFilterEmpty.hidden=true;
}
function validateTrade(t){
 if(t?.symbol!=='BTCUSDT')return null;
 const price=num(t.price),qty=num(t.qty),pnl=num(t.realizedPnl),fee=num(t.commission),time=num(t.time);
 if(!(price>0&&qty>0&&Number.isFinite(pnl)&&fee>=0&&Number.isFinite(time)&&
  ['BUY','SELL'].includes(t.side)))return null;
 return {id:String(t.id??''),orderId:String(t.orderId??''),side:t.side,
  positionSide:String(t.positionSide||''),price,qty,pnl,fee,time,feeAsset:String(t.commissionAsset||'')};
}
// Fetch latest executions FIRST in explicit 24h windows. The old no-time
// limit:100 query can miss recent closes on high-fill accounts.
// Split full 1000-fill windows instead of silently truncating them.
async function signedTradesWindow(account,startTime,endTime,signal){
 const params=new URLSearchParams({symbol:'BTCUSDT',startTime:String(startTime),
  endTime:String(endTime),limit:'1000',recvWindow:'5000',timestamp:String(Date.now())});
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(account.apiSecret),
  {name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(params.toString()));
 params.set('signature',Array.from(new Uint8Array(signature),x=>x.toString(16).padStart(2,'0')).join(''));
 const response=await fetch('https://fapi.binance.com/fapi/v1/userTrades?'+params.toString(),
  {method:'GET',mode:'cors',cache:'no-store',credentials:'omit',redirect:'error',
   headers:{'X-MBX-APIKEY':account.apiKey},signal});
 if(!response.ok)throw Error('바이낸스 거래내역 조회 HTTP '+response.status);
 const json=await response.json();
 if(!Array.isArray(json)||json.some(t=>t?.symbol!=='BTCUSDT'||!validateTrade(t)))
  throw Error('체결 데이터가 불완전해 조회를 중단했습니다.');
 return json.map(validateTrade);
}
async function trades(account,signal,period){
 const end=period?.end??Date.now(),day=86400000,oldest=period?.start??(end-7*day);
 const seen=new Map();
 let requests=0;
 async function range(from,until){
  if(signal.aborted)throw Error('조회가 취소되었습니다');
  if(!period&&++requests>48)throw Error('체결이 많아 조회 상한에 도달했습니다. 전체 기록을 확인해 주세요.');
  const rows=await signedTradesWindow(account,from,until,signal);
  if(rows.length>=1000){
   const half=Math.floor((from+until)/2);
   if(half<=from||half>=until||(!period&&until-from<60000))
    throw Error('1분 안에 체결 1000건 이상으로 일부 기록을 확인할 수 없습니다.');
   // Recent half first so the newest records are considered before old ones.
   await range(half+1,until);await range(from,half);
   return;
  }
  for(const row of rows)if(!period||(row.time>=from&&row.time<=until))seen.set(row.id,row);
 }
 for(let to=end;to>=oldest;){
  const from=Math.max(oldest,to-(period?7:1)*day+1);
  await range(from,to);
  if(!period&&seen.size>=100)break;
  to=from-1;
 }
 const sorted=[...seen.values()].sort((a,b)=>a.time-b.time||Number(a.id)-Number(b.id));
 return period?sorted:sorted.slice(-100);
}

function showRows(rows){
 // Remember native <details> state before replacing refreshed Binance rows.
 // A toggle event also updates the set immediately after any user tap.
 for(const node of closed.querySelectorAll('details.live-real-closed[data-real-close-key]')){
  if(node.open)openRealCloseDetails.add(node.dataset.realCloseKey);
  else openRealCloseDetails.delete(node.dataset.realCloseKey);
 }
 lastTrades=rows;
 const period=cumulative?.startDay===historyStart.value?cumulative:null;
 if(period)rows=period.fills;
 empty();
 const latest=rows.at(-1)?.time;
 const tradesDesc=create('div','조회 '+new Date().toLocaleTimeString('ko-KR')+(latest?' · 최근 체결 '+new Date(latest).toLocaleString('ko-KR'):' · 최근 7일 체결 없음')+' · 최대 100건','live-real-history-note');
 if(period)tradesDesc.textContent=period.startDay+'부터 조회 시점까지 · BTCUSDT 체결 '+rows.length+'건';
 pending.replaceChildren(tradesDesc);
 log.replaceChildren();
 if(!rows.length){
  log.textContent='최근 조회 범위에 BTCUSDT 체결이 없습니다. 누적 내역은 별도로 조회할 수 있습니다.';
 }
 for(const t of [...rows].reverse()){
  const box=create('div',undefined,'trade-log-item live-real-history-row');
  const isUsdt=t.feeAsset==='USDT',net=t.pnl-(isUsdt?t.fee:0);
  const pnl=create('span',won(t.pnl));
  pnl.className=t.pnl>=0?'pnl-positive':'pnl-negative';
  box.append(create('span',new Date(t.time).toLocaleTimeString('ko-KR')+' · 실제 '+t.side+' '+
   fmt(t.qty,8)+' BTC @ '+fmt(t.price,2)+' USDT\n주문 #'+t.orderId+' · 실현손익 '),pnl,
   create('span',' · 수수료 '+(isUsdt?feeWon(t.fee,'USDT'):fmt(t.fee,6)+' '+t.feeAsset+' (원화 환산 제외)')+
    '\n수수료 차감 후 '+won(net)+(isUsdt?'':' · 기타 자산 수수료 별도')));
  log.append(box);
 }
 const pnlSum=rows.reduce((x,t)=>x+t.pnl,0);
 const usdtFees=rows.filter(t=>t.feeAsset==='USDT').reduce((x,t)=>x+t.fee,0);
 const otherFee=rows.some(t=>t.feeAsset!=='USDT'&&t.fee>0);
 const net=pnlSum-usdtFees;
 const candidates=rows.filter(t=>Math.abs(t.pnl)>1e-10);
 // Realized fills are not equivalent to fully closed round-trip positions.
 // Keep original section, but explicitly label this narrower evidence.
 const byOrder=new Map();
 for(const t of candidates){
  const id=t.orderId+'-'+t.positionSide+'-'+t.side;
  const entry=byOrder.get(id)||{id:t.orderId,side:t.side,positionSide:t.positionSide,
   time:t.time,qty:0,pnl:0,commission:0,otherCommission:false,entryNotional:0,exitNotional:0,validEntryBasis:true};
  entry.qty+=t.qty;entry.pnl+=t.pnl;entry.time=Math.max(entry.time,t.time);
  entry.exitNotional+=t.price*t.qty;
  // USD-M linear BTCUSDT: realized PnL of a closing fill is
  // (close - entry)*qty for LONG, (entry - close)*qty for SHORT.
  // Derive the cost basis of the closed quantity without guessing
  // the historical leverage or requiring the opening fill in the last 100 trades.
  const positionDirection=t.positionSide==='LONG'?1:t.positionSide==='SHORT'?-1:
   t.positionSide==='BOTH'?(t.side==='SELL'?1:-1):NaN;
  const entryPrice=t.price-positionDirection*t.pnl/t.qty;
  if(Number.isFinite(entryPrice)&&entryPrice>0&&Number.isFinite(positionDirection)){
   entry.entryNotional+=entryPrice*t.qty;
  }else entry.validEntryBasis=false;
  entry.commission+=t.feeAsset==='USDT'?t.fee:0;
  if(t.feeAsset!=='USDT'&&t.fee>0)entry.otherCommission=true;
  byOrder.set(id,entry);
 }
 const groups=[...byOrder.values()].sort((a,b)=>b.time-a.time);
 const success=groups.filter(t=>t.pnl-t.commission>0).length;
 const failure=groups.filter(t=>t.pnl-t.commission<0).length;
 summary.replaceChildren();
 const grid=create('div',undefined,'paper-performance-grid paper-performance-minimal');
 const roi=NaN; // never mislabel the latest 100 fills as total account return
 const totalReturn=create('div');
 totalReturn.hidden=true;totalReturn.style.display='none';
 const rateLabel=Number.isFinite(roi)?(roi>=0?'+':'')+roi.toFixed(2)+'%':'—';
 const rateValue=create('strong',rateLabel);
 rateValue.className=Number.isFinite(roi)?(roi>=0?'paper-stat-profit':'paper-stat-loss'):'';
 totalReturn.append(create('small','누적 실현수익률'),rateValue);
 totalReturn.title='실제 전체 조회가 끝난 경우에만 기간 총 수익률 표시';
 const totalGain=create('div');totalGain.style.gridColumn='1 / -1';
 const netValue=create('strong',won(net)+(otherFee?'*':''));
 netValue.className=net>=0?'paper-stat-profit':'paper-stat-loss';
 totalGain.append(create('small','누적 순실현손익'),netValue);
 grid.append(totalReturn,totalGain);summary.append(grid);
 renderCumulative();
 const count=create('div',undefined,'paper-performance-count');
 count.append(create('span','청산 체결 '+groups.length+'건 · '));
 const wins=create('span','수익 '+success+'건');wins.className='paper-stat-profit';
 const losses=create('span','손실 '+failure+'건');losses.className='paper-stat-loss';
 count.append(wins,create('span',' · '),losses);
 summary.append(count);
 const notice=create('p','완료 거래 목록은 최근 100체결 기준 · 기간별 수익률은 위 계좌 손익 집계 기준','live-real-history-note');
 notice.title='위 누적 손익은 거래소 소득내역을 기간별 조회하고 펀딩비와 USDT 수수료를 포함합니다. 최근 거래 목록은 최대 100체결만 보여줍니다.';
 if(period){notice.textContent='선택 기간의 BTCUSDT 청산 체결을 주문별로 집계했습니다.';notice.title='';}
 summary.append(notice);
 closed.replaceChildren();
 if(!groups.length)closed.textContent='조회 범위 내 실현손익이 확인된 청산 체결이 없어요.';
 for(const entry of groups){
  const netResult=entry.pnl-entry.commission;
  const isLong=entry.positionSide==='LONG'||entry.positionSide==='BOTH'&&entry.side==='SELL';
  const direction=entry.positionSide==='LONG'?'롱':entry.positionSide==='SHORT'?'숏':isLong?'롱':'숏';
  // Actual historical leverage is unavailable in userTrades; current setting is an estimate.
  const currentLeverage=num($('lev')?.value);
  const factor=Number.isInteger(currentLeverage)&&currentLeverage>=1&&currentLeverage<=125?currentLeverage:NaN;
  const priceReturn=entry.validEntryBasis&&entry.entryNotional>0&&Number.isFinite(factor)?
   netResult*factor/entry.entryNotional*100:NaN;
  const node=create('details',undefined,'paper-closed-item paper-closed-compact live-real-closed');
  const detailKey=entry.id+'-'+entry.positionSide+'-'+entry.side;
  node.dataset.realCloseKey=detailKey;
  node.dataset.pnlKind=netResult>0?'profit':netResult<0?'loss':'zero';
  node.open=openRealCloseDetails.has(detailKey);
  node.addEventListener('toggle',()=>{
   // A queued toggle from an old refreshed node must not override new state.
   if(!node.isConnected)return;
   if(node.open)openRealCloseDetails.add(detailKey);
   else openRealCloseDetails.delete(detailKey);
  });
  const header=create('summary');
  const side=create('b',direction,'paper-closed-side '+(direction==='롱'?'hedge-long-text':'hedge-short-text'));
  const rate=create('span',Number.isFinite(priceReturn)?
   (priceReturn>=0?'+':'')+priceReturn.toFixed(2)+'%':'—','paper-closed-rate');
  rate.className+=' '+(Number.isFinite(priceReturn)?(priceReturn>=0?'paper-stat-profit':'paper-stat-loss'):'');
  rate.title='현재 설정 '+factor+'배 기준 추정 수익률 · 거래 당시 실제 배율 미확인 · 실제 청산 수수료 차감';
  const amount=create('span',won(netResult),'paper-closed-amount '+(netResult>=0?'paper-stat-profit':'paper-stat-loss'));
  const time=create('small',new Date(entry.time).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}),'paper-closed-time');
  header.append(side,rate,amount,time);
  const detail=create('div',undefined,'live-real-detail');
  const avgEntry=entry.validEntryBasis&&entry.qty>0?entry.entryNotional/entry.qty:NaN;
  const avgExit=entry.qty>0?entry.exitNotional/entry.qty:NaN;
  detail.textContent='진입가 '+(Number.isFinite(avgEntry)?fmt(avgEntry,2)+' USDT':'확인 불가')+
   '\n판매가 '+(Number.isFinite(avgExit)?fmt(avgExit,2)+' USDT':'확인 불가')+
   '\n수익률 '+(Number.isFinite(priceReturn)?(priceReturn>=0?'+':'')+priceReturn.toFixed(2)+'%':'계산 불가')+
   '\n실현손익 '+won(entry.pnl)+' · 수수료 '+feeWon(entry.commission,'USDT')+
   '\n수수료 차감 후 '+won(netResult)+(entry.otherCommission?' (기타 자산 수수료 별도)':'');
  node.append(header,detail);closed.append(node);
 }
 applyPnlFilter();
}
async function run(){
 if(busy||document.hidden)return;
 const account=typeof getApiCredentials==='function'?getApiCredentials():null;
 if(!account?.apiKey||!account?.apiSecret){
  showError('설정에서 실제 바이낸스 API 키 잠금을 해제해 주세요. 가상 거래 기록은 표시하지 않습니다.');return;
 }
 busy=true;get.disabled=true;if(refresh)refresh.disabled=true;
 const token=++sequence;
 controller?.abort();controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),40000);
 status.style.color='';status.textContent='바이낸스 실제 거래 체결 내역 읽는 중…';
 try{
  const list=await trades(account,controller.signal);
  if(token!==sequence||document.hidden)return;
  showRows(list);status.textContent='조회 완료 '+new Date().toLocaleTimeString('ko-KR')+' · 최신 체결 '+(list.length?new Date(list.at(-1).time).toLocaleString('ko-KR'):'없음')+' · '+list.length+'건';
 }catch(e){
  if(token!==sequence||document.hidden)return;
  if(cumulative?.fills)showRows(lastTrades||[]);else empty('조회 실패 · 가상 기록으로 대체하지 않습니다.');
  showError('실제 내역 조회 실패: '+String(e?.message||'브라우저 네트워크/CORS 제한')+
   ' · 연결·권한을 확인해 주세요.');
 }finally{
  clearTimeout(timeout);busy=false;get.disabled=false;if(refresh)refresh.disabled=false;
 }
}
let lastRunAt=0;
const originalRun=run;
async function runThrottled(){
 if(busy||Date.now()-lastRunAt<60000)return;
 lastRunAt=Date.now();
 await originalRun();
}
get.onclick=()=>run();
if(refresh)refresh.onclick=()=>run();
if(clear)clear.onclick=()=>{sequence++;controller?.abort();empty('화면에서만 비웠습니다. 실제 거래소 기록은 삭제되지 않습니다.');status.textContent='화면 기록 초기화 · 실제 거래소 데이터는 그대로예요.'};
const reset=()=>{cumulativeController?.abort();cumulativeController=null;cumulative=null;lastTrades=null;realWallet=NaN;cumulativeInfo.textContent='누적 내역 재조회 필요';sequence++;controller?.abort();empty('API 잠금 또는 화면 비활성화 · 다시 조회해 주세요.');status.textContent='실제 거래내역 재조회 필요'};
document.addEventListener('btc:real-account-cleared',reset);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void runThrottled()});
document.addEventListener('btc:credentials-unlocked',()=>void runThrottled());
document.addEventListener('btc:history-auto-refresh',()=>void runThrottled());

document.addEventListener('btc:real-account-updated',e=>{
 const wallet=num(e.detail?.wallet);
 if(Number.isFinite(wallet)&&wallet>0&&wallet!==realWallet){
  realWallet=wallet;
  if(lastTrades)showRows(lastTrades);
 }
});
$('fx')?.addEventListener('input',()=>{if(lastTrades)showRows(lastTrades)});
$('lev')?.addEventListener('input',()=>{if(lastTrades)showRows(lastTrades)});

// Retain last fetched fills on brief app switches; resume refreshes on return.
// Do not erase the visible last-read history merely because iOS suspends the page.
empty();
})();
