/* Hanine read-only BTC perpetual market observer. No account credentials or orders. */
(function(){
'use strict';
const KEY='hanine.whale.local.v1', MAX_WALLETS=8, MAX_CANDIDATES=40, POSITION_USD=1000000, DISCOVER_USD=50000;
const validAddr=a=>typeof a==='string'&&/^0x[0-9a-f]{40}$/i.test(a);
const num=v=>v===null||v===undefined||v===''?NaN:Number(v);
const fmt=n=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:1}):'—';
const usd=n=>Number.isFinite(n)?'$'+fmt(n):'—';
const el=(tag,t,cls)=>{const n=document.createElement(tag);if(t!=null)n.textContent=t;if(cls)n.className=cls;return n};
function normalizeTrade(d,exchange,now=Date.now()){
 if(exchange==='BN'?(d?.s!=='BTCUSDT'||d.e!=='aggTrade'||typeof d.m!=='boolean'):(d?.coin!=='BTC'||!['B','A'].includes(d.side)))return null;
 const p=num(exchange==='BN'?d.p:d.px),q=num(exchange==='BN'?d.q:d.sz),t=num(exchange==='BN'?d.T:d.time),id=exchange==='BN'?d.a:d.tid;
 if(id==null||!(p>0&&q>0&&Number.isFinite(p*q)&&t>now-300000&&t<=now+5000))return null;
 return {exchange,p,q,t,n:p*q,buy:exchange==='BN'?!d.m:d.side==='B',id:exchange+':'+t+':'+id,users:exchange==='HL'&&Array.isArray(d.users)?d.users.filter(validAddr).map(x=>x.toLowerCase()):[]};
}
function normalizePosition(raw){
 if(!Array.isArray(raw?.assetPositions))throw Error('포지션 응답 오류');
 const p=raw.assetPositions.find(x=>x.position?.coin==='BTC')?.position;
 if(!p)return {size:0,value:0,entry:null,liq:null,lev:null,pnl:null};
 const size=num(p.szi),value=num(p.positionValue),entry=num(p.entryPx);
 if(!Number.isFinite(size)||!Number.isFinite(value)||value<0||(size!==0&&!(entry>0)))throw Error('BTC 포지션 응답 오류');
 return {size,value,entry:size?entry:null,liq:num(p.liquidationPx)>0?num(p.liquidationPx):null,lev:num(p.leverage?.value),pnl:num(p.unrealizedPnl)};
}
function fillAction(f){
 const before=num(f.startPosition),q=num(f.sz);
 if(!Number.isFinite(before)||!(q>0)||!['B','A'].includes(f.side))return '체결 · 방향 미확인';
 const after=before+(f.side==='B'?q:-q),eps=1e-8;
 if(Math.abs(before)<eps)return after>0?'롱 신규':'숏 신규';
 if(Math.abs(after)<eps)return before>0?'롱 전체 종료':'숏 전체 종료';
 if(Math.sign(before)!==Math.sign(after))return after>0?'숏→롱 전환':'롱→숏 전환';
 return Math.abs(after)>Math.abs(before)?(after>0?'롱 추가':'숏 추가'):(before>0?'롱 부분 종료':'숏 부분 종료');
}
function addBucket(map,e){
 const sec=Math.floor(e.t/1000);let b=map.get(sec);
 if(!b){b={buy:0,sell:0,levels:new Map()};map.set(sec,b)}
 const side=e.buy?'buy':'sell';b[side]+=e.n;
 const k=Math.floor(e.p/10)*10;let level=b.levels.get(k);
 if(!level&&b.levels.size<100){level={buy:0,sell:0};b.levels.set(k,level)}
 if(level)level[side]+=e.n;
}
function flow(map,seconds,now=Date.now()){
 let buy=0,sell=0;const levels=new Map(),min=Math.floor(now/1000)-seconds+1;
 for(const [s,b] of map)if(s>=min&&s<=Math.floor(now/1000)){
  buy+=b.buy;sell+=b.sell;
  if(seconds===60)for(const [k,v] of b.levels){const a=levels.get(k)||{buy:0,sell:0};a.buy+=v.buy;a.sell+=v.sell;levels.set(k,a)}
 }
 return {buy,sell,levels:[...levels].map(([p,v])=>({p,...v})).sort((a,b)=>(b.buy+b.sell)-(a.buy+a.sell)).slice(0,5)};
}
let prefs={enabled:false,markers:true,lines:true,liq:false,minUsd:75000,manual:[]};
try{const v=JSON.parse(localStorage.getItem(KEY));if(v){for(const k of ['enabled','markers','lines','liq'])if(typeof v[k]==='boolean')prefs[k]=v[k];if(Number.isFinite(v.minUsd)&&v.minUsd>=1000&&v.minUsd<=1e8)prefs.minUsd=v.minUsd;if(Array.isArray(v.manual))prefs.manual=[...new Set(v.manual.filter(validAddr).map(a=>a.toLowerCase()))].slice(0,MAX_WALLETS)}}catch(_){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(prefs))}catch(_){}};
const rates=()=>{const n=num(document.getElementById('fx')?.value);return n>0&&Number.isFinite(n)?n:null};
function money(n,compact=false){const fx=rates();if(!Number.isFinite(n))return '—';if(!fx)return usd(n);const w=n*fx;return compact&&Math.abs(w)>=1e8?fmt(w/1e8)+'억 원':Math.round(w).toLocaleString('ko-KR')+'원'}
const short=a=>a.slice(0,6)+'…'+a.slice(-4);
const stamp=t=>new Date(t).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
const streams={BN:{name:'바이낸스 BTCUSDT',url:'wss://fstream.binance.com/market/ws/btcusdt@aggTrade'},HL:{name:'하이퍼리퀴드 BTC',url:'wss://api.hyperliquid.xyz/ws'}};
for(const s of Object.values(streams))Object.assign(s,{socket:null,next:0,fail:0,seenAt:0,since:0,opened:0,buckets:new Map(),status:'대기'});
let active=false,epoch=0,pollBusy=false,pollNext=0,pollBackoff=0,pollError='',big=[],walletEvents=[];
const wallets=new Map(),candidates=new Map(),seen=new Map();
function remember(id,t){if(seen.has(id))return false;seen.set(id,t);if(seen.size>16000)seen.delete(seen.keys().next().value);return true}
function trim(now){
 for(const s of Object.values(streams))for(const k of s.buckets.keys())if(k<Math.floor(now/1000)-300)s.buckets.delete(k);
 for(const [id,t] of seen)if(t<now-300000)seen.delete(id);
 big=big.filter(x=>x.t>=now-3600000).slice(-500);
 walletEvents=walletEvents.filter(x=>x.t>=now-3600000).slice(-300);
 for(const [a,v] of candidates)if(v.last<now-600000)candidates.delete(a);
}
function discover(a,n,t){
 if(wallets.has(a))return;
 const old=candidates.get(a);candidates.set(a,{n:Math.max(n,old?.n||0),last:t});
 if(candidates.size>MAX_CANDIDATES){const k=[...candidates].sort((a,b)=>a[1].n-b[1].n)[0][0];candidates.delete(k)}
}
function trade(d,exchange){
 const e=normalizeTrade(d,exchange);if(!e||!remember(e.id,e.t))return;
 const s=streams[exchange];if(e.t<s.since-2000)return;
 s.seenAt=Date.now();s.fail=0;s.lastTrade=e;
 addBucket(s.buckets,e);
 if(e.n>=Math.min(prefs.minUsd,10000)){big.push(e);if(big.length>500)big.shift()}
 if(exchange==='HL'&&e.n>=DISCOVER_USD)for(const a of e.users)discover(a,e.n,e.t);
}
function send(msg){const ws=streams.HL.socket;if(ws?.readyState===1)try{ws.send(JSON.stringify(msg))}catch(_){}}
function subscribe(a,on=true){send({method:on?'subscribe':'unsubscribe',subscription:{type:'userFills',user:a}})}
function observeFill(data){
 const a=typeof data?.user==='string'?data.user.toLowerCase():'',w=wallets.get(a);
 if(!w||data.isSnapshot||!Array.isArray(data.fills))return;
 for(const f of data.fills){
  const p=num(f.px),q=num(f.sz),t=num(f.time),now=Date.now();
  if(f.coin!=='BTC'||f.tid==null||!(p>0&&q>0&&Number.isFinite(p*q)&&t>now-300000&&t<=now+5000)||!remember('fill:'+a+':'+t+':'+f.tid,t))continue;
  walletEvents.push({a,p,q,t,n:p*q,action:fillAction(f),buy:f.side==='B',exchange:'HL'});if(walletEvents.length>300)walletEvents.shift();
  w.dirty=true;
 }
}
function connect(key){
 const s=streams[key],now=Date.now();if(!active||s.socket||now<s.next)return;
 const fail=()=>{s.fail=Math.min(7,s.fail+1);s.next=Date.now()+Math.min(120000,2000*Math.pow(2,s.fail-1));s.status='재연결 대기'};
 try{
  const ws=new WebSocket(s.url);s.socket=ws;s.opened=now;s.seenAt=0;s.since=0;s.lastTrade=null;s.buckets.clear();s.status='연결 중';
  ws.onopen=()=>{if(s.socket!==ws)return;s.since=Date.now();s.status='수신 대기';if(key==='HL'){send({method:'subscribe',subscription:{type:'trades',coin:'BTC'}});for(const a of wallets.keys())subscribe(a)}};
  ws.onmessage=e=>{if(!active||s.socket!==ws)return;try{const d=JSON.parse(e.data);if(key==='BN')trade(d,'BN');else if(d.channel==='trades'&&Array.isArray(d.data)){for(const x of d.data)trade(x,'HL')}else if(d.channel==='userFills')observeFill(d.data)}catch(_){}};
  ws.onclose=()=>{if(s.socket===ws){s.socket=null;fail()}};
  ws.onerror=()=>{try{ws.close()}catch(_){}};
 }catch(_){fail()}
}
function disconnect(s){const ws=s.socket;s.socket=null;if(ws){ws.onclose=null;try{ws.close()}catch(_){}}s.status='중지';s.since=0;s.seenAt=0;s.lastTrade=null;s.buckets.clear()}
function drop(a){if(wallets.has(a)){subscribe(a,false);wallets.delete(a)}}
function addManual(a){
 if(!validAddr(a))throw Error('공개 지갑 주소(0x + 40자리)를 입력하세요.');
 a=a.toLowerCase();if(prefs.manual.includes(a))return;
 if(prefs.manual.length>=MAX_WALLETS)throw Error('최대 8개 지갑까지 추적합니다.');
 if(wallets.size>=MAX_WALLETS&&!wallets.has(a)){const auto=[...wallets].filter(([a])=>!prefs.manual.includes(a)).sort((a,b)=>(a[1].position?.value||0)-(b[1].position?.value||0))[0];if(auto)drop(auto[0]);else throw Error('추적 한도')}
 prefs.manual.push(a);if(!wallets.has(a)){wallets.set(a,{at:0,dirty:true,position:null});if(active)subscribe(a)}save();
}
for(const a of prefs.manual)wallets.set(a,{at:0,dirty:true,position:null});
async function pollWallet(now){
 if(!active||pollBusy||now<pollNext||now<pollBackoff)return;
 const tracked=[...wallets].sort((a,b)=>a[1].at-b[1].at),due=tracked.find(([,w])=>now-w.at>=30000||(w.dirty&&now-w.at>=8000));
 const candidate=wallets.size<MAX_WALLETS?[...candidates].sort((a,b)=>b[1].n-a[1].n)[0]:null;
 // Give pending discovery a turn without starving known accounts.
 const chosen=candidate&&(!due||tracked.every(([,w])=>w.at>0)&&Math.floor(now/3000)%2===0)?candidate:due;
 if(!chosen)return;
 const a=chosen[0],token=epoch;pollBusy=true;pollNext=now+3000;
 try{
  const res=await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'clearinghouseState',user:a}),signal:AbortSignal.timeout(10000),credentials:'omit',cache:'no-store'});
  if(!res.ok){if(res.status===429||res.status===418)pollBackoff=Date.now()+Math.max(60000,(num(res.headers.get('Retry-After'))||0)*1000);throw Error('HTTP '+res.status)}
  const p=normalizePosition(await res.json());if(!active||token!==epoch)return;
  candidates.delete(a);pollError='';
  if(wallets.has(a)){const w=wallets.get(a);w.position=p;w.at=Date.now();w.dirty=false;w.failAt=0;if(!prefs.manual.includes(a)&&p.value<POSITION_USD){if(!w.smallAt)w.smallAt=Date.now();if(Date.now()-w.smallAt>120000)drop(a)}else w.smallAt=0}
  else if(p.value>=POSITION_USD&&wallets.size<MAX_WALLETS){wallets.set(a,{at:Date.now(),position:p,dirty:false});subscribe(a)}
 }catch(e){if(token===epoch){pollError=String(e.message||e);pollBackoff=Math.max(pollBackoff,Date.now()+15000)}}
 finally{pollBusy=false}
}
function isFresh(s,now=Date.now()){return active&&s.socket?.readyState===1&&s.seenAt>0&&now-s.seenAt<30000}
// The dashboard is detached from the main chart. Its single collector
// remains owned by the main app, regardless of whether the dashboard is open.
const menu=document.getElementById('page-liquidation');
if(!menu)return;
const launchCard=el('div',null,'card liquidation-card'),launchTitle=el('h2','고래 추적 · 실시간 자금 흐름'),launch=el('button','고래 추적 독립창 열기 ↗'),launchStatus=el('p','', 'muted');
launch.type='button';launch.style.cssText='width:100%;margin-top:5px;padding:10px';
launchStatus.style.cssText='font-size:11px;margin:8px 0 0;line-height:1.5';
launchCard.append(launchTitle,launch,launchStatus);menu.append(launchCard);
const root=el('section',null,'hw-root');root.id='hanineWhales';
const title=el('h1','고래 추적 · 실시간 자금 흐름');root.append(title);
const body=el('div',null,'hw-body');root.append(body);
let popup=null,launchError='';
function popupAlive(){try{return !!popup&&!popup.closed&&root.ownerDocument===popup.document&&root.isConnected}catch(_){return false}}
function popupVisible(){try{return popupAlive()&&!popup.document.hidden}catch(_){return false}}
function releaseDashboard(win=popup){
 if(win!==popup)return;
 popup=null;
 try{root.remove();document.adoptNode(root)}catch(_){}
 sync();renderLauncher();
}
function renderLauncher(){
 const n=Object.values(streams).filter(s=>isFresh(s)).length;
 launchStatus.textContent=(prefs.enabled?(active?'추적 켜짐 · '+n+'/2 거래소 수신':'추적 켜짐 · 화면 숨김으로 일시 중지'):'추적 꺼짐')+' · 차트 표시 설정 유지'+(launchError?' · '+launchError:'');
 launch.textContent=popupAlive()?'고래 추적 독립창 보기 ↗':'고래 추적 독립창 열기 ↗';
}
function openDashboard(){
 if(popupAlive()){try{popup.focus()}catch(_){}return}
 if(popup)releaseDashboard(popup);
 launchError='';
 let win;
 try{win=window.open('about:blank','_blank','popup=yes,resizable=yes,scrollbars=yes,width=1100,height=820')}catch(_){}
 if(!win||win.closed){launchError='팝업이 차단되었습니다. 이 사이트의 팝업을 허용하고 다시 열어 주세요.';renderLauncher();return}
 try{
  const doc=win.document;doc.title='한이네 프로그램 · 고래 추적';doc.documentElement.lang='ko';
  const meta=doc.createElement('meta');meta.name='viewport';meta.content='width=device-width, initial-scale=1';doc.head.append(meta);
  const css=doc.createElement('style');css.textContent='*{box-sizing:border-box}html{color-scheme:dark}body{margin:0;padding:12px;background:#09111f;color:#dce8f7;font:14px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif}button,input{font:inherit;background:#21364d;color:#eaf2ff;border:1px solid #4b6480;border-radius:6px;padding:7px}button{cursor:pointer}input[type=checkbox]{accent-color:#269b83}#hanineWhales>h1{font-size:20px;margin:0;padding:13px 12px}#hanineWhales .hw-scroll{scrollbar-width:thin}'+style.textContent+'#hanineWhales{margin:0;font-size:13px}#hanineWhales .hw-scroll{max-height:340px}#hanineWhales table{font-size:12px}';doc.head.append(css);
  popup=win;doc.body.replaceChildren(root);
  const close=doc.createElement('button');close.type='button';close.textContent='창 닫기';close.style.cssText='position:fixed;right:19px;top:19px;z-index:2';close.onclick=()=>win.close();doc.body.append(close);
  doc.addEventListener('visibilitychange',()=>{if(popup===win){sync();render();renderLauncher()}});
  win.addEventListener('pagehide',()=>releaseDashboard(win),{once:true});
  // On desktop, dismiss the navigation side panel so the whole main chart is visible.
  if(document.documentElement.id==='hanine-windows'&&typeof switchTab==='function')switchTab('chart');
  sync();render();renderLauncher();try{win.focus()}catch(_){}
 }catch(e){try{win.close()}catch(_){}if(popup===win)releaseDashboard(win);launchError='독립창 열기 실패 · '+String(e.message||e);renderLauncher()}
}
launch.onclick=openDashboard;
const style=el('style');style.textContent=
'#hanineWhales{margin:7px 0;border:1px solid #40546e;border-radius:8px;background:#101d2e;color:#dce8f7;font-size:12px}#hanineWhales>summary{cursor:pointer;padding:9px 10px;font-weight:750}#hanineWhales .hw-body{padding:0 9px 9px}#hanineWhales .hw-controls{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:5px 0}#hanineWhales .hw-controls label{display:inline-flex;align-items:center;gap:4px;margin:0}#hanineWhales input[type=checkbox]{width:auto;margin:0}#hanineWhales input[type=number]{width:100px}#hanineWhales .hw-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:7px;margin:6px 0}#hanineWhales .hw-card{border:1px solid #344862;border-radius:6px;padding:8px;min-width:0}#hanineWhales .hw-scroll{overflow:auto;max-height:230px}#hanineWhales table{width:100%;border-collapse:collapse;white-space:nowrap;font-size:11px}#hanineWhales td,#hanineWhales th{padding:5px 6px;border-bottom:1px solid #293b52;text-align:left}#hanineWhales .hw-muted{color:#aabbd0;font-size:11px;line-height:1.5}#hanineWhales .hw-buy{color:#4ed6a6}#hanineWhales .hw-sell{color:#ff7288}#hanineWhales .hw-neutral{color:#dce8f7}#hanineWhales button{font-size:11px;padding:5px 8px}';
// The style is installed only in the independent window.
const controls=el('div',null,'hw-controls');body.append(controls);
for(const [k,label] of [['enabled','실시간 추적 켜기'],['markers','대량 체결 원형'],['lines','고래 평단가'],['liq','예상 강제청산가']]){
 const l=el('label'),i=el('input');i.type='checkbox';i.checked=prefs[k];l.append(i,document.createTextNode(label));controls.append(l);
 i.onchange=()=>{prefs[k]=i.checked;save();sync();render();renderLauncher();repaint()}
}
const minLabel=el('label','대량 체결 기준 (USD 상당액) '),min=el('input');min.type='number';min.min='1000';min.max='100000000';min.step='1000';min.value=String(prefs.minUsd);minLabel.append(min);controls.append(minLabel);
min.onchange=()=>{const n=num(min.value);if(n>=1000&&n<=1e8){prefs.minUsd=n;save();render();repaint()}else min.value=String(prefs.minUsd)};
const state=el('div','추적을 켜면 공개 데이터를 수신합니다.','hw-muted'),grid=el('div',null,'hw-grid'),notes=el('div','체결 명목액 = 체결가 × BTC 수량. 매수·매도는 공격 주문 방향이며 신규 자금 유입이나 롱·숏 개시와 동일하지 않습니다. 하이퍼리퀴드 USD 계열 가격을 바이낸스 USDT 축에 참고 표시합니다. 원화는 현재 설정 환율 기준.','hw-muted');body.append(state,grid,notes);
const flows={};for(const [k,s] of Object.entries(streams)){const card=el('div',null,'hw-card'),h=el('strong',s.name),content=el('div');card.append(h,content);grid.append(card);flows[k]=content}
const walletCard=el('div',null,'hw-card'),walletTitle=el('strong','하이퍼리퀴드 실제 BTC 보유 포지션'),walletStatus=el('div',null,'hw-muted'),walletTable=el('div',null,'hw-scroll'),manual=el('div',null,'hw-controls'),address=el('input'),add=el('button','공개 지갑 추가');address.placeholder='0x… 공개 지갑 주소';address.style.cssText='flex:1;min-width:120px';add.type='button';manual.append(address,add);
walletCard.append(walletTitle,walletStatus,manual,walletTable);body.append(walletCard);
const feedCard=el('div',null,'hw-card'),feed=el('div',null,'hw-scroll');feedCard.append(el('strong','최근 대량 체결 / 추적 지갑 실제 체결'),el('div','바이낸스·HL 공개 체결과 개별 지갑 체결은 별도 행입니다. 같은 거래가 양쪽에 표시될 수 있어 합산하지 않습니다.','hw-muted'),feed);body.append(feedCard);
add.onclick=()=>{try{addManual(address.value.trim());address.value='';render()}catch(e){walletStatus.textContent=e.message}};
function table(parent,headers,rows){const t=el('table'),head=el('tr');for(const h of headers)head.append(el('th',h));t.append(head);for(const cells of rows){const tr=el('tr');for(const v of cells){const td=el('td');if(v&&typeof v==='object'&&v.nodeType)td.append(v);else if(Array.isArray(v)){td.textContent=v[0];td.className=v[1]}else td.textContent=String(v??'—');tr.append(td)}t.append(tr)}parent.replaceChildren(t)}
function render(){
 if(!popupVisible())return;
 const now=Date.now();state.textContent=!prefs.enabled?'추적 꺼짐':!active?'화면 숨김 · 수집 일시 중지':Object.values(streams).map(s=>s.name+' '+(isFresh(s,now)?'수신 중 '+stamp(s.seenAt):s.status==='수신 대기'?'데이터 대기/지연':s.status)).join(' · ');
 for(const [k,s] of Object.entries(streams)){
  const node=flows[k],f=flow(s.buckets,60,now),g=flow(s.buckets,300,now),fresh=isFresh(s,now);
  node.replaceChildren();
  if(!fresh){node.append(el('div','실시간 데이터 미확보','hw-muted'));continue}
  if(s.lastTrade)node.append(el('strong','최근 체결가 '+fmt(s.lastTrade.p)+' · '+stamp(s.lastTrade.t)),el('div',(s.lastTrade.buy?'공격 매수 ':'공격 매도 ')+money(s.lastTrade.n,true),s.lastTrade.buy?'hw-buy':'hw-sell'));
  for(const [sec,v] of [[60,f],[300,g]]){
   const label=Math.min(sec,Math.max(0,Math.floor((now-s.since)/1000)))<sec?' · 부분 수집':'';
   node.append(el('div',(sec/60)+'분'+label,'hw-muted'),el('div','공격 매수 '+money(v.buy),'hw-buy'),el('div','공격 매도 '+money(v.sell),'hw-sell'),el('strong','체결 차이 '+money(v.buy-v.sell),v.buy>=v.sell?'hw-buy':'hw-sell'))
  }
  node.append(el('div','최근 1분 체결 집중 가격대 (10 단위)','hw-muted'));
  for(const l of f.levels.slice(0,3))node.append(el('div',fmt(l.p)+'~'+fmt(l.p+10)+' · 매수 '+money(l.buy,true)+' / 매도 '+money(l.sell,true)));
 }
 const verified=[...wallets].filter(([,w])=>w.position&&now-w.at<=90000),long=verified.reduce((n,[,w])=>n+(w.position.size>0?w.position.value:0),0),shortValue=verified.reduce((n,[,w])=>n+(w.position.size<0?w.position.value:0),0);
 walletStatus.textContent='추적 '+wallets.size+'/8 · 최근 확인 '+verified.length+'개 · 자동 발굴: 대량 체결 참여 지갑 중 BTC 보유액 $100만 이상 · 전 시장 순위 아님 · '+(verified.length?'롱 '+money(long,true)+' / 숏 '+money(shortValue,true):'확인된 포지션 집계 없음')+(pollError?' · 조회 지연: '+pollError:'');
 const rows=[...wallets].sort((a,b)=>(b[1].position?.value||0)-(a[1].position?.value||0)).map(([a,w])=>{
  const p=w.position,remove=el('button','제거');remove.type='button';remove.onclick=()=>{prefs.manual=prefs.manual.filter(v=>v!==a);drop(a);candidates.delete(a);save();render();repaint()};
  const name=el('span',short(a));name.title=a;const stale=!p||now-w.at>90000,side=!p?'조회 대기':p.size>0?'롱':p.size<0?'숏':'없음';
  return [name,[side,p?.size>0?'hw-buy':p?.size<0?'hw-sell':'hw-neutral'],p?money(p.value,true):'—',fmt(p?.entry),fmt(p?.liq),Number.isFinite(p?.lev)?fmt(p.lev)+'x':'—',p?money(p.pnl,true):'—',w.at?stamp(w.at)+(stale?' (지연)':''):'미조회',remove];
 });
 table(walletTable,['공개 지갑','방향','명목액','평단','예상 청산','레버리지','미실현','조회 KST',''],rows);
 const events=[...big.filter(e=>e.n>=prefs.minUsd),...walletEvents].sort((a,b)=>b.t-a.t).slice(0,30);
 table(feed,['시각 KST','출처 / 지갑','체결','가격','금액'],events.map(e=>[stamp(e.t),e.a?'HL '+short(e.a):e.exchange==='BN'?'바이낸스':'HL 공개',[e.action||(e.buy?'공격 매수':'공격 매도'),e.buy?'hw-buy':'hw-sell'],fmt(e.p),money(e.n,true)]));
}
function repaint(){try{if(!document.hidden&&typeof draw==='function')draw()}catch(_){}}
function sync(){
 const want=prefs.enabled&&(!document.hidden||popupVisible());
 if(want===active)return;active=want;epoch++;
 if(!active){for(const s of Object.values(streams))disconnect(s);return}
 for(const s of Object.values(streams)){s.next=0;s.fail=0}
 for(const w of wallets.values())w.dirty=true;
}
document.addEventListener('visibilitychange',()=>{sync();render();renderLauncher()});
window.addEventListener('pagehide',()=>{
 const win=popup;if(win){releaseDashboard(win);try{win.close()}catch(_){}}
 active=false;epoch++;for(const s of Object.values(streams))disconnect(s);
});
window.addEventListener('pageshow',()=>{sync();render();renderLauncher()});
let lastPing=0;
setInterval(()=>{
 if(popup&&!popupAlive())releaseDashboard(popup);
 sync();renderLauncher();if(!active)return;const now=Date.now();
 for(const [k,s] of Object.entries(streams)){
  if(s.socket&&now-Math.max(s.opened,s.seenAt)>45000){disconnect(s);s.next=now+5000}
  connect(k);
 }
 if(now-lastPing>=25000){send({method:'ping'});lastPing=now}
 trim(now);void pollWallet(now);render();
},1000);
sync();renderLauncher();
// Main-chart rendering only. No scale changes, no pointer or trading handlers.
window.btcDrawWhaleOverlay=function(ctx,g){
 if(!prefs.enabled||!active||!g.bars?.length||g.plotW<100||g.priceBottom-g.top<50)return;
 const now=Date.now(),{bars,start,end,left,bw,y,top,priceBottom,plotW}=g;
 const placed=[];ctx.save();try{
 ctx.beginPath();ctx.rect(0,top,plotW,priceBottom-top);ctx.clip();ctx.font='bold 11px sans-serif';
 const label=(s,x,yy,color)=>{
  const width=Math.min(plotW-8,ctx.measureText(s).width+10),h=18;
  x=Math.max(4,Math.min(plotW-width-4,x));yy=Math.max(top+2,Math.min(priceBottom-h-2,yy));
  if(placed.some(b=>x<b.x+b.w+3&&x+width+3>b.x&&yy<b.y+h+2&&yy+h+2>b.y))return false;
  placed.push({x,y:yy,w:width});ctx.fillStyle='rgba(9,19,31,.93)';ctx.fillRect(x,yy,width,h);ctx.strokeStyle=color;ctx.strokeRect(x,yy,width,h);ctx.fillStyle=color;ctx.fillText(s,x+5,yy+13,width-10);return true;
 };
 if(prefs.lines&&end===bars.length&&isFresh(streams.HL,now)){
  const positions=[...wallets].filter(([,w])=>w.position?.size&&now-w.at<=90000).sort((a,b)=>b[1].position.value-a[1].position.value).slice(0,6);
  for(const [a,w] of positions){
   const p=w.position,color=p.size>0?'#4ed6a6':'#ff7288';
   for(const [price,kind] of [[p.entry,'평단'],...(prefs.liq&&p.liq?[[p.liq,'예상 청산']]:[])]){
    const yy=y(price);if(!Number.isFinite(yy)||yy<top+4||yy>priceBottom-4)continue;
    ctx.strokeStyle=color;ctx.globalAlpha=.6;ctx.setLineDash(kind==='평단'?[5,5]:[2,5]);ctx.beginPath();ctx.moveTo(0,yy);ctx.lineTo(plotW,yy);ctx.stroke();ctx.setLineDash([]);ctx.globalAlpha=1;
    const s='HL '+short(a)+' '+(p.size>0?'롱 ':'숏 ')+kind+' '+fmt(price)+(kind==='평단'?' · '+money(p.value,true):'');
    label(s,plotW-ctx.measureText(s).width-15,yy-20,color);
   }
  }
 }
 if(prefs.markers){
  // Display only verified executions that map to an actual visible candle.
  const events=[...big.filter(e=>e.n>=prefs.minUsd),...walletEvents].filter(e=>e.t>=bars[start]?.t&&e.t<g.nextEnd);
  const groups=new Map();
  for(const e of events){
   const t=g.openTime(e.t);let lo=start,hi=end;while(lo<hi){const m=(lo+hi)>>1;if(bars[m].t<t)lo=m+1;else hi=m}
   if(lo>=end||bars[lo]?.t!==t)continue;
   const key=lo+':'+(e.a?e.a+':'+e.action:e.exchange+':'+e.buy);
   const old=groups.get(key);
   if(!old)groups.set(key,{...e,i:lo});else{old.p=(old.p*old.q+e.p*e.q)/(old.q+e.q);old.q+=e.q;old.n+=e.n}
  }
  for(const e of [...groups.values()].sort((a,b)=>b.n-a.n).slice(0,14)){
   const x=(e.i-left+.5)*bw,yy=y(e.p);if(x<0||x>plotW||!Number.isFinite(yy)||yy<top||yy>priceBottom)continue;
   const color=e.buy?'#4ed6a6':'#ff7288',radius=Math.min(12,4+Math.log10(Math.max(1,e.n/prefs.minUsd))*4);
   ctx.fillStyle=color;ctx.globalAlpha=.25;ctx.beginPath();ctx.arc(x,yy,radius,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=color;ctx.lineWidth=1.6;ctx.stroke();
   const s=(e.a?'HL '+short(e.a)+' '+e.action:(e.exchange==='BN'?'BN ':'HL ')+(e.buy?'매수':'매도'))+' '+money(e.n,true);
   label(s,x-ctx.measureText(s).width/2,yy-radius-20,color)||label(s,x+radius+3,yy+radius,color);
  }
 }
 }finally{ctx.restore()}
};
})();
