/* Hanine read-only BTC perpetual market observer. No account credentials or orders. */
(function(){
'use strict';
const KEY='hanine.whale.local.v1', MARKER_TTL=6000, MARKER_BATCH=2000, MAX_WALLETS=8, MAX_CANDIDATES=40, POSITION_USD=1000000, DISCOVER_USD=50000;
const validAddr=a=>typeof a==='string'&&/^0x[0-9a-f]{40}$/i.test(a);
const num=v=>v===null||v===undefined||v===''?NaN:Number(v);
const fmt=n=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:1}):'—';
const usd=n=>Number.isFinite(n)?'$'+fmt(n):'—';
const el=(tag,t,cls)=>{const n=document.createElement(tag);if(t!=null)n.textContent=t;if(cls)n.className=cls;return n};
const exchangeNames={BN:'바이낸스',HL:'하이퍼리퀴드',BY:'바이비트',OK:'OKX',DY:'dYdX'};
function normalizeTrade(d,exchange,now=Date.now()){
 let p,q,t,id,buy;
 if(exchange==='BN'){
  if(d?.s!=='BTCUSDT'||d.e!=='aggTrade'||typeof d.m!=='boolean')return null;
  p=num(d.p);q=num(d.q);t=num(d.T);id=d.a;buy=!d.m;
 }else if(exchange==='HL'){
  if(d?.coin!=='BTC'||!['B','A'].includes(d.side))return null;
  p=num(d.px);q=num(d.sz);t=num(d.time);id=d.tid;buy=d.side==='B';
 }else if(exchange==='BY'){
  if(d?.s!=='BTCUSDT'||!['Buy','Sell'].includes(d.S))return null;
  p=num(d.p);q=num(d.v);t=num(d.T);id=d.i;buy=d.S==='Buy';
 }else if(exchange==='OK'){
  if(d?.instId!=='BTC-USDT-SWAP'||!['buy','sell'].includes(d.side))return null;
  // Official linear BTC-USDT-SWAP contract size is 0.01 BTC.
  p=num(d.px);q=num(d.sz)*0.01;t=num(d.ts);id=d.tradeId;buy=d.side==='buy';
 }else if(exchange==='DY'){
  if(!['BUY','SELL'].includes(d?.side))return null;
  p=num(d.price);q=num(d.size);t=Date.parse(d.createdAt);id=d.id;buy=d.side==='BUY';
 }else return null;
 if(id==null||!(p>0&&q>0&&Number.isFinite(p*q)&&t>now-300000&&t<=now+5000))return null;
 return {exchange,p,q,t,n:p*q,buy,id:exchange+':'+id,tid:String(id),users:exchange==='HL'&&Array.isArray(d.users)?d.users.slice(0,2).map(x=>validAddr(x)?x.toLowerCase():null):[]};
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
 if(!b){b={buy:0,sell:0,levels:new Map(),firstPrice:e.p,lastPrice:e.p,firstAt:e.t,lastAt:e.t};map.set(sec,b)}
 if(e.t<b.firstAt){b.firstAt=e.t;b.firstPrice=e.p}
 if(e.t>=b.lastAt){b.lastAt=e.t;b.lastPrice=e.p}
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
// All exchanges use the same completed-second window; a reconnect cannot
// compete with a full window using only a few seconds of turnover.
function marketSummary(streamMap,requested,now,fresh){
 const end=Math.floor(now/1000)-1;
 const eligible=Object.entries(streamMap).filter(([,s])=>fresh(s,now)&&s.since>0&&end-Math.ceil(s.since/1000)+1>=15);
 if(!eligible.length)return null;
 const seconds=Math.min(requested,...eligible.map(([,s])=>end-Math.ceil(s.since/1000)+1)),start=end-seconds+1;
 const ref=eligible.find(([k])=>k==='BN')?.[1],refRows=ref?[...ref.buckets].filter(([k,b])=>k>=start&&k<=end&&b.firstPrice>0&&b.lastPrice>0).sort((a,b)=>a[0]-b[0]):[];
 const first=refRows[0],last=refRows.at(-1);
 const change=first&&last&&first[0]<=start+4&&last[0]>=end-4&&last[0]>first[0]?(last[1].lastPrice/first[1].firstPrice-1)*100:null;
 const direction=change===null?'unknown':change>=.05?'up':change<=-.05?'down':'flat';
 const phases=new Map();let previous=null,upSeconds=0,downSeconds=0;
 for(const [sec,b] of refRows){
  if(previous&&sec-previous[0]<=3){
   const delta=b.lastPrice-previous[1].lastPrice;
   if(delta!==0){const phase=delta>0?'up':'down';phases.set(sec,phase);if(phase==='up')upSeconds++;else downSeconds++}
  }previous=[sec,b];
 }
 const rows=eligible.map(([key,s])=>{
  let buy=0,sell=0,up=0,down=0,upNet=0,downNet=0;
  for(const [sec,b] of s.buckets){if(sec<start||sec>end)continue;buy+=b.buy;sell+=b.sell;
   if(phases.get(sec)==='up'){up+=b.buy+b.sell;upNet+=b.buy-b.sell}
   if(phases.get(sec)==='down'){down+=b.buy+b.sell;downNet+=b.buy-b.sell}
  }
  return {key,buy,sell,total:buy+sell,net:buy-sell,up,down,upNet,downNet};
 }).sort((a,b)=>b.total-a.total);
 const total=rows.reduce((n,r)=>n+r.total,0);
 const top=(key,sign=1)=>rows.filter(r=>sign*r[key]>0).sort((a,b)=>sign*(b[key]-a[key]))[0]||null;
 return {start,end,seconds,change,direction,rows,total,upSeconds,downSeconds,volume:top('total'),buy:top('net'),sell:top('net',-1),upVenue:upSeconds>=5?top('up'):null,downVenue:downSeconds>=5?top('down'):null,upPressure:upSeconds>=5?top('upNet'):null,downPressure:downSeconds>=5?top('downNet',-1):null};
}
function walletPressure(events,start,end,direction){
 const groups=new Map();
 for(const e of events){if(!e.a||!Number.isFinite(e.n)||e.t<start*1000||e.t>=(end+1)*1000)continue;
  // These are observed signed fills, not necessarily aggressive orders.
  const key=e.exchange+':'+e.a+':'+(e.sub??''),g=groups.get(key)||{buy:0,sell:0,events:[],latest:null,largest:null};
  g[e.buy?'buy':'sell']+=e.n;g.events.push(e);
  if(!g.latest||g.latest.t<e.t)g.latest=e;if(!g.largest||g.largest.n<e.n)g.largest=e;groups.set(key,g);
 }
 const sign=direction==='up'?1:direction==='down'?-1:0;
 const rows=[...groups.values()].map(g=>({...g,net:g.buy-g.sell,total:g.buy+g.sell})).sort((a,b)=>b.total-a.total);
 return {largest:rows[0]||null,aligned:sign?rows.filter(g=>sign*g.net>0).sort((a,b)=>sign*(b.net-a.net))[0]||null:null};
}
function freshMarkerEvents(events,now){return events.filter(e=>e.t<=now&&now-e.t<MARKER_TTL)}
let prefs={enabled:false,markers:true,lines:true,liq:false,minUsd:75000,manual:[],dyManual:[],trendSeconds:300};
try{const v=JSON.parse(localStorage.getItem(KEY));if(v){for(const k of ['enabled','markers','lines','liq'])if(typeof v[k]==='boolean')prefs[k]=v[k];if(Number.isFinite(v.minUsd)&&v.minUsd>=1000&&v.minUsd<=1e8)prefs.minUsd=v.minUsd;if(Array.isArray(v.manual))prefs.manual=[...new Set(v.manual.filter(validAddr).map(a=>a.toLowerCase()))].slice(0,MAX_WALLETS)}}catch(_){}
try{const v=JSON.parse(localStorage.getItem(KEY));if([60,300].includes(v?.trendSeconds))prefs.trendSeconds=v.trendSeconds}catch(_){}
const validDy=a=>typeof a==='string'&&/^dydx1[023456789acdefghjklmnpqrstuvwxyz]{38,70}$/.test(a);
try{const v=JSON.parse(localStorage.getItem(KEY));if(Array.isArray(v?.dyManual))prefs.dyManual=v.dyManual.filter(x=>validDy(x?.a)&&Number.isInteger(x.n)&&x.n>=0&&x.n<=127).slice(0,8)}catch(_){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(prefs))}catch(_){}};
const rates=()=>{const n=num(document.getElementById('fx')?.value);return n>0&&Number.isFinite(n)?n:null};
function money(n,compact=false){const fx=rates();if(!Number.isFinite(n))return '—';if(!fx)return usd(n);const w=n*fx;return compact&&Math.abs(w)>=1e8?fmt(w/1e8)+'억 원':Math.round(w).toLocaleString('ko-KR')+'원'}
const short=a=>a.slice(0,6)+'…'+a.slice(-4);
const stamp=t=>new Date(t).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
const streams={BN:{name:'바이낸스 BTCUSDT',url:'wss://fstream.binance.com/market/ws/btcusdt@aggTrade'},HL:{name:'하이퍼리퀴드 BTC',url:'wss://api.hyperliquid.xyz/ws'},BY:{name:'바이비트 BTCUSDT',url:'wss://stream.bybit.com/v5/public/linear'},OK:{name:'OKX BTC-USDT-SWAP',url:'wss://ws.okx.com:8443/ws/v5/public'},DY:{name:'dYdX BTC-USD',url:'wss://indexer.dydx.trade/v4/ws'}};
for(const s of Object.values(streams))Object.assign(s,{socket:null,next:0,fail:0,seenAt:0,since:0,opened:0,buckets:new Map(),status:'대기'});
let detailBusy=false,detailNext=0,detailWin=null;
let active=false,epoch=0,pollBusy=false,pollNext=0,pollBackoff=0,pollError='',big=[],walletEvents=[];
const wallets=new Map(),candidates=new Map(),seen=new Map();
const dyWallets=new Map(prefs.dyManual.map(x=>[x.a+'/'+x.n,{...x,at:0,position:null}]));
let dyBusy=false,dyNext=0,dyError='',dyChanges=[];
function remember(id,t){if(seen.has(id))return false;seen.set(id,t);if(seen.size>16000)seen.delete(seen.keys().next().value);return true}
function trim(now){
 for(const s of Object.values(streams))for(const k of s.buckets.keys())if(k<Math.floor(now/1000)-300)s.buckets.delete(k);
 for(const [id,t] of seen)if(t<now-300000)seen.delete(id);
 big=big.filter(x=>x.t>=now-3600000).slice(-1000);
 walletEvents=walletEvents.filter(x=>x.t>=now-3600000).slice(-300);
 dyChanges=dyChanges.filter(x=>x.t>=now-3600000).slice(-150);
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
 if(e.n>=Math.min(prefs.minUsd,10000)){big.push(e);if(big.length>1000)big.shift()}
 if(exchange==='HL'&&e.n>=DISCOVER_USD)for(const a of e.users)if(validAddr(a))discover(a,e.n,e.t);
}
function send(msg){const ws=streams.HL.socket;if(ws?.readyState===1)try{ws.send(JSON.stringify(msg))}catch(_){}}
function subscribe(a,on=true){send({method:on?'subscribe':'unsubscribe',subscription:{type:'userFills',user:a}})}
function observeFill(data){
 const a=typeof data?.user==='string'?data.user.toLowerCase():'',w=wallets.get(a);
 if(!w||data.isSnapshot||!Array.isArray(data.fills))return;
 for(const f of data.fills){
  const p=num(f.px),q=num(f.sz),t=num(f.time),now=Date.now();
  if(f.coin!=='BTC'||f.tid==null||!(p>0&&q>0&&Number.isFinite(p*q)&&t>now-300000&&t<=now+5000)||!remember('fill:'+a+':'+t+':'+f.tid,t))continue;
  walletEvents.push({a,p,q,t,n:p*q,tid:String(f.tid),action:fillAction(f),buy:f.side==='B',exchange:'HL',before:num(f.startPosition),fee:num(f.fee),closedPnl:num(f.closedPnl)});if(walletEvents.length>300)walletEvents.shift();
  w.dirty=true;
 }
}
function connect(key){
 const s=streams[key],now=Date.now();if(!active||s.socket||now<s.next)return;
 const fail=()=>{s.fail=Math.min(7,s.fail+1);s.next=Date.now()+Math.min(120000,2000*Math.pow(2,s.fail-1));s.status='재연결 대기'};
 try{
  const ws=new WebSocket(s.url);s.socket=ws;s.opened=now;s.seenAt=0;s.since=0;s.lastTrade=null;s.buckets.clear();s.status='연결 중';
  ws.onopen=()=>{if(s.socket!==ws)return;s.since=Date.now();s.status='수신 대기';if(key==='HL'){send({method:'subscribe',subscription:{type:'trades',coin:'BTC'}});for(const a of wallets.keys())subscribe(a)}else if(key==='BY')ws.send(JSON.stringify({op:'subscribe',args:['publicTrade.BTCUSDT']}));else if(key==='OK')ws.send(JSON.stringify({op:'subscribe',args:[{channel:'trades',instId:'BTC-USDT-SWAP'}]}));else if(key==='DY'){ws.send(JSON.stringify({type:'subscribe',channel:'v4_trades',id:'BTC-USD'}));for(const id of dyWallets.keys())dySubscribe(id,true);}};
  ws.onmessage=e=>{if(!active||s.socket!==ws)return;try{const d=JSON.parse(e.data);if(key==='BN')trade(d,'BN');else if(key==='HL'){if(d.channel==='trades'&&Array.isArray(d.data))for(const x of d.data)trade(x,'HL');else if(d.channel==='userFills')observeFill(d.data)}else if(key==='BY'&&d.topic==='publicTrade.BTCUSDT'&&Array.isArray(d.data)){for(const x of d.data)trade(x,'BY')}else if(key==='OK'&&d.arg?.channel==='trades'&&d.arg.instId==='BTC-USDT-SWAP'&&Array.isArray(d.data)){for(const x of d.data)trade(x,'OK')}else if(key==='DY'&&d.channel==='v4_trades'&&d.id==='BTC-USD'&&d.type==='channel_data'&&Array.isArray(d.contents?.trades)){for(const x of d.contents.trades)trade(x,'DY')}else if(key==='DY'&&d.channel==='v4_subaccounts')observeDyFills(d)}catch(_){}};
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
 if(!active||pollBusy||detailBusy||now<pollNext||now<pollBackoff)return;
 const tracked=[...wallets].sort((a,b)=>a[1].at-b[1].at),due=tracked.find(([,w])=>now-w.at>=30000||(w.dirty&&now-w.at>=8000));
 const weakest=[...wallets].filter(([a,w])=>!prefs.manual.includes(a)&&w.position&&now-w.at<90000).sort((a,b)=>a[1].position.value-b[1].position.value)[0];
 const candidate=wallets.size<MAX_WALLETS||weakest?[...candidates].sort((a,b)=>b[1].n-a[1].n)[0]:null;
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
  else if(p.value>=POSITION_USD){
   if(wallets.size>=MAX_WALLETS&&weakest&&p.value>Math.max(POSITION_USD,weakest[1].position.value*1.5)&&!prefs.manual.includes(weakest[0]))drop(weakest[0]);
   if(wallets.size<MAX_WALLETS){wallets.set(a,{at:Date.now(),position:p,dirty:false});subscribe(a)}
  }
 }catch(e){if(token===epoch){pollError=String(e.message||e);pollBackoff=Math.max(pollBackoff,Date.now()+15000)}}
 finally{pollBusy=false}
}
// dYdX public subaccount snapshots, separate from confirmed individual fills.
function dySubscribe(id,on){const ws=streams.DY.socket;if(ws?.readyState===1)try{ws.send(JSON.stringify({type:on?'subscribe':'unsubscribe',channel:'v4_subaccounts',id}))}catch(_){}}
function observeDyFills(msg){
 const w=dyWallets.get(msg.id);if(!w||msg.type!=='channel_data'||!Array.isArray(msg.contents?.fills))return;
 for(const f of msg.contents.fills){
  if(f.market!=='BTC-USD')continue;
  const e=normalizeTrade(f,'DY');if(!e||!remember('dyfill:'+msg.id+':'+e.tid,e.t))continue;
  walletEvents.push({...e,a:w.a,sub:w.n,action:e.buy?'지갑 매수 체결':'지갑 매도 체결'});if(walletEvents.length>300)walletEvents.shift();
 }
}
function normalizeDyPosition(raw){
 const sub=raw?.subaccount;
 if(!sub||!sub.openPerpetualPositions||typeof sub.openPerpetualPositions!=='object'||Array.isArray(sub.openPerpetualPositions))throw Error('공개 서브계좌 응답 형식 오류');
 const p=sub.openPerpetualPositions['BTC-USD'];
 if(!p)return {size:0,entry:null,pnl:null};
 const size=num(p.size),entry=num(p.entryPrice);
 if(!Number.isFinite(size)||!['LONG','SHORT'].includes(p.side)||!(entry>0))throw Error('BTC 포지션 형식 오류');
 return {size:p.side==='LONG'?Math.abs(size):-Math.abs(size),entry,pnl:num(p.unrealizedPnl)};
}
function dyChange(before,after){
 const a=before.size,b=after.size;if(Math.abs(a-b)<1e-10)return null;
 if(a===0)return b>0?'롱 신규 관측':'숏 신규 관측';
 if(b===0)return a>0?'롱 종료 관측':'숏 종료 관측';
 if(Math.sign(a)!==Math.sign(b))return b>0?'숏→롱 전환 관측':'롱→숏 전환 관측';
 return Math.abs(b)>Math.abs(a)?(b>0?'롱 증가 관측':'숏 증가 관측'):(b>0?'롱 감소 관측':'숏 감소 관측');
}
async function pollDy(now){
 if(!active||dyBusy||now<dyNext||!dyWallets.size)return;
 const w=[...dyWallets.values()].sort((a,b)=>a.at-b.at)[0];if(now-w.at<10000)return;
 const token=epoch,key=w.a+'/'+w.n;dyBusy=true;dyNext=now+5000;
 try{
  const res=await fetch('https://indexer.dydx.trade/v4/addresses/'+encodeURIComponent(w.a)+'/subaccountNumber/'+w.n,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)});
  if(!res.ok){dyNext=Date.now()+Math.max(res.status===429?60000:15000,(num(res.headers.get('Retry-After'))||0)*1000);throw Error('HTTP '+res.status)}
  const p=normalizeDyPosition(await res.json());if(!active||epoch!==token||dyWallets.get(key)!==w)return;
  const action=w.position&&dyChange(w.position,p);
  if(action)dyChanges.push({t:Date.now(),a:w.a,n:w.n,action,before:w.position.size,after:p.size,entry:p.entry});
  if(dyChanges.length>150)dyChanges.shift();
  w.position=p;w.at=Date.now();dyError='';
 }catch(e){if(epoch===token){dyError=String(e.message||e);dyNext=Math.max(dyNext,Date.now()+15000)}}finally{dyBusy=false}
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
 launchStatus.textContent=(prefs.enabled?(active?'추적 켜짐 · '+n+'/'+Object.keys(streams).length+' 거래소 수신':'추적 켜짐 · 화면 숨김으로 일시 중지'):'추적 꺼짐')+' · 차트 표시 설정 유지'+(launchError?' · '+launchError:'');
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
for(const [k,label] of [['enabled','실시간 추적 켜기'],['markers','실시간 체결 화살표 (6초)'],['lines','고래 평단가'],['liq','예상 강제청산가']]){
 const l=el('label'),i=el('input');i.type='checkbox';i.checked=prefs[k];l.append(i,document.createTextNode(label));controls.append(l);
 i.onchange=()=>{prefs[k]=i.checked;save();sync();render();renderLauncher();repaint()}
}
const minLabel=el('label','대량 체결 기준 (USD 상당액) '),min=el('input');min.type='number';min.min='1000';min.max='100000000';min.step='1000';min.value=String(prefs.minUsd);minLabel.append(min);controls.append(minLabel);
min.onchange=()=>{const n=num(min.value);if(n>=1000&&n<=1e8){prefs.minUsd=n;save();render();repaint()}else min.value=String(prefs.minUsd)};
const state=el('div','추적을 켜면 공개 데이터를 수신합니다.','hw-muted'),grid=el('div',null,'hw-grid'),notes=el('div','체결 명목액 = 체결가 × BTC 수량. 매수·매도는 공격 주문 방향이며 신규 자금 유입이나 롱·숏 개시와 동일하지 않습니다. 하이퍼리퀴드 USD 계열 가격을 바이낸스 USDT 축에 참고 표시합니다. 원화는 현재 설정 환율 기준.','hw-muted');body.append(state);
const overview=el('section',null,'hw-card'),overviewHeader=el('div',null,'hw-controls'),overviewTitle=el('strong','현재 시장 추세 · 거래소 주도 후보'),period=el('select'),overviewStatus=el('div',null,'hw-muted'),overviewCards=el('div',null,'hw-grid'),overviewRank=el('div',null,'hw-scroll');
overviewTitle.style.cssText='font-size:18px;flex:1';period.style.cssText='background:#21364d;color:#eaf2ff;border:1px solid #4b6480;padding:6px;border-radius:5px';
for(const s of [60,300]){const o=el('option',s===60?'최근 1분':'최근 5분');o.value=String(s);period.append(o)}period.value=String(prefs.trendSeconds);period.onchange=()=>{prefs.trendSeconds=Number(period.value)===60?60:300;save();render()};
overviewHeader.append(overviewTitle,period);overview.append(overviewHeader,overviewStatus,overviewCards,overviewRank,el('div','가격 기준: 바이낸스 BTCUSDT. 거래소 순위는 관측된 체결액·매수/매도 차이이며 시장 움직임의 인과관계, 신규 증거금 또는 시장 전체 고래 순위를 뜻하지 않습니다.','hw-muted'));body.append(overview);
const exchangeDetails=el('details',null,'hw-card');exchangeDetails.append(el('summary','거래소별 상세 체결·가격대 분석 펼치기'),grid,notes);body.append(exchangeDetails);
const flows={};for(const [k,s] of Object.entries(streams)){const card=el('div',null,'hw-card'),h=el('strong',s.name),content=el('div');card.append(h,content);grid.append(card);flows[k]=content}
const confirmedCard=el('div',null,'hw-card'),confirmedFeed=el('div',null,'hw-scroll');confirmedCard.append(el('strong','실제 공개 지갑 체결 · 하이퍼리퀴드 / dYdX'),el('div','HL은 실제 롱·숏 진입/종료, dYdX는 확인된 지갑 매수/매도 · 익명 체결 제외','hw-muted'),confirmedFeed);body.insertBefore(confirmedCard,exchangeDetails);
const walletCard=el('div',null,'hw-card'),walletTitle=el('strong','하이퍼리퀴드 실제 BTC 보유 포지션'),walletStatus=el('div',null,'hw-muted'),walletTable=el('div',null,'hw-scroll'),manual=el('div',null,'hw-controls'),address=el('input'),add=el('button','공개 지갑 추가');address.placeholder='0x… 공개 지갑 주소';address.style.cssText='flex:1;min-width:120px';add.type='button';manual.append(address,add);
walletCard.append(walletTitle,walletStatus,manual,walletTable);body.append(walletCard);
const dyCard=el('div',null,'hw-card'),dyStatus=el('div',null,'hw-muted'),dyTable=el('div',null,'hw-scroll'),dyFeed=el('div',null,'hw-scroll'),dyControls=el('div',null,'hw-controls'),dyAddress=el('input'),dySub=el('input'),dyAdd=el('button','dYdX 지갑 추가');dyAddress.placeholder='dydx1… 공개 지갑';dyAddress.style.cssText='flex:1;min-width:120px';dySub.type='number';dySub.min='0';dySub.max='127';dySub.value='0';dyAdd.type='button';dyControls.append(dyAddress,dySub,dyAdd);dyCard.append(el('strong','dYdX 공개 지갑 · BTC 포지션'),el('div','주소와 서브계좌 번호를 직접 등록 · 실제 체결은 실시간 목록, 순환 조회로 확인한 보유량 변화는 아래 별도 표시','hw-muted'),dyControls,dyStatus,dyTable,dyFeed);body.append(dyCard);
 dyAdd.onclick=()=>{const a=dyAddress.value.trim(),n=Number(dySub.value),key=a+'/'+n;if(!validDy(a)||!Number.isInteger(n)||n<0||n>127){dyStatus.textContent='dydx1 공개 주소와 0~127 서브계좌 번호를 확인하세요.';return}if(dyWallets.size>=8&&!dyWallets.has(key)){dyStatus.textContent='최대 8개 서브계좌';return}if(!dyWallets.has(key)){dyWallets.set(key,{a,n,at:0,position:null});prefs.dyManual.push({a,n});save();dySubscribe(key,true)}dyAddress.value='';render()};
const feedCard=el('div',null,'hw-card'),feed=el('div',null,'hw-scroll');feedCard.append(el('strong','전체 거래소 · 익명/공개 대량 체결'),el('div','공개 시장 체결의 공격 매수/매도 방향입니다. 개인의 롱·숏 진입 여부는 확정하지 않습니다.','hw-muted'),feed);body.append(feedCard);
add.onclick=()=>{try{addManual(address.value.trim());address.value='';render()}catch(e){walletStatus.textContent=e.message}};
function table(parent,headers,rows){const t=el('table'),head=el('tr');for(const h of headers)head.append(el('th',h));t.append(head);for(const cells of rows){const tr=el('tr');for(const v of cells){const td=el('td');if(v&&typeof v==='object'&&v.nodeType)td.append(v);else if(Array.isArray(v)){td.textContent=v[0];td.className=v[1]}else td.textContent=String(v??'—');tr.append(td)}t.append(tr)}parent.replaceChildren(t)}
function renderOverview(now){
 const result=marketSummary(streams,prefs.trendSeconds,now,isFresh);
 overviewCards.replaceChildren();overviewRank.replaceChildren();
 if(!result){overviewStatus.textContent=prefs.enabled?'공통 관측 구간 확보 중 · 최소 15초 실시간 수집 필요':'실시간 추적을 켜면 분석합니다.';return}
 const m=result,dir=m.direction==='up'?'상승 우세':m.direction==='down'?'하락 우세':m.direction==='flat'?'횡보':'판단 보류';
 const trendColor=m.direction==='up'?'hw-buy':m.direction==='down'?'hw-sell':'hw-neutral';
 overviewStatus.textContent='동일 '+m.seconds+'초 비교 · '+m.rows.length+'/'+Object.keys(streams).length+'개 거래소'+(m.seconds<prefs.trendSeconds?' · 부분 수집':'')+' · 미확보 거래소 제외 · 추세 기준 ±0.05%';
 function card(label,value,sub,color='hw-neutral'){
  const box=el('div',null,'hw-card'),v=el('div',value,color);v.style.cssText='font-size:21px;font-weight:800;margin:6px 0;overflow-wrap:anywhere';box.append(el('div',label,'hw-muted'),v,el('div',sub,'hw-muted'));overviewCards.append(box);return box
 }
 const name=r=>r?exchangeNames[r.key]:'확인 대기';
 card('현재 가격 추세',dir,m.change===null?'바이낸스 기준 가격 자료 부족':(m.change>=0?'+':'')+m.change.toFixed(3)+'% · '+m.seconds+'초 가격 변화',trendColor);
 card('거래량 1위',name(m.volume),m.volume?money(m.volume.total,true)+' · 관측 거래액 '+(m.total?100*m.volume.total/m.total:0).toFixed(1)+'%':'체결 미확보');
 const leader=m.direction==='up'?m.buy:m.direction==='down'?m.sell:null;
 card('현재 추세 방향 체결 우세',name(leader),leader?(leader.net>0?'매수 우세 ':'매도 우세 ')+money(Math.abs(leader.net),true):m.direction==='flat'?'횡보 · 방향 후보 없음':'방향 일치 순체결 미확보',leader?trendColor:'hw-neutral');
 card('상승 구간 거래량 1위',name(m.upVenue),m.upVenue?money(m.upVenue.up,true)+' · 매수 우세 '+(m.upPressure?name(m.upPressure):'없음')+' · '+m.upSeconds+'초 관측':'상승 가격 변화 구간 5회 이상 필요','hw-buy');
 card('하락 구간 거래량 1위',name(m.downVenue),m.downVenue?money(m.downVenue.down,true)+' · 매도 우세 '+(m.downPressure?name(m.downPressure):'없음')+' · '+m.downSeconds+'초 관측':'하락 가격 변화 구간 5회 이상 필요','hw-sell');
 const w=walletPressure(walletEvents,m.start,m.end,m.direction),actor=w.aligned||w.largest;
 if(actor){const e=actor.latest,b=card(w.aligned?'추세 방향 공개 지갑 후보':'관측 공개 지갑 거래량 1위',e.exchange+' '+short(e.a)+(e.exchange==='DY'?'/'+e.sub:''),'최근 동작 '+e.action+' · 순'+(actor.net>=0?'매수 ':'매도 ')+money(Math.abs(actor.net),true)+' · 관측 체결 총 '+money(actor.total,true),actor.net>=0?'hw-buy':'hw-sell');const more=el('button','최근 체결 상세');more.type='button';more.onclick=()=>openDetail({kind:'trade',events:[e]});b.append(more)}
 else card('추세 방향 공개 지갑 후보','확인된 체결 없음','추적 지갑의 체결만 집계 · 미수신 또는 거래 없음');
 const heading=el('div','거래소 활동 순위 · 같은 관측 구간','hw-muted');overviewRank.append(heading);
 const rankTable=el('div');overviewRank.append(rankTable);
 table(rankTable,['순위','거래소','총 체결액 / 비중','공격 매수','공격 매도','순체결 차이','상승 구간 거래액','하락 구간 거래액'],m.rows.map((v,i)=>[i+1,exchangeNames[v.key],money(v.total,true)+' / '+(m.total?v.total/m.total*100:0).toFixed(1)+'%',[money(v.buy,true),'hw-buy'],[money(v.sell,true),'hw-sell'],[money(v.net,true),v.net>=0?'hw-buy':'hw-sell'],m.upSeconds>=5?money(v.up,true):'—',m.downSeconds>=5?money(v.down,true):'—']));
}
function render(){
 if(!popupVisible())return;
 const now=Date.now();state.textContent=!prefs.enabled?'추적 꺼짐':!active?'화면 숨김 · 수집 일시 중지':Object.values(streams).map(s=>s.name+' '+(isFresh(s,now)?'수신 중 '+stamp(s.seenAt):s.status==='수신 대기'?'데이터 대기/지연':s.status)).join(' · ');
 renderOverview(now);
 if(exchangeDetails.open)for(const [k,s] of Object.entries(streams)){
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
 walletStatus.textContent='추적 '+wallets.size+'/8 · 최근 확인 '+verified.length+'개 · 자동 발굴: 대량 체결 참여 지갑 중 BTC 보유액 $100만 이상 · 더 큰 후보 자동 교체 · 전 시장 순위 아님 · '+(verified.length?'롱 '+money(long,true)+' / 숏 '+money(shortValue,true):'확인된 포지션 집계 없음')+(pollError?' · 조회 지연: '+pollError:'');
 const rows=[...wallets].sort((a,b)=>(b[1].position?.value||0)-(a[1].position?.value||0)).map(([a,w])=>{
  const p=w.position,remove=el('button','제거');remove.type='button';remove.onclick=()=>{prefs.manual=prefs.manual.filter(v=>v!==a);drop(a);candidates.delete(a);save();render();repaint()};
  const name=el('button',short(a));name.type='button';name.title=a;name.onclick=()=>openDetail({kind:'position',address:a});const stale=!p||now-w.at>90000,side=!p?'조회 대기':p.size>0?'롱':p.size<0?'숏':'없음';
  return [name,[side,p?.size>0?'hw-buy':p?.size<0?'hw-sell':'hw-neutral'],p?money(p.value,true):'—',fmt(p?.entry),fmt(p?.liq),Number.isFinite(p?.lev)?fmt(p.lev)+'x':'—',p?money(p.pnl,true):'—',w.at?stamp(w.at)+(stale?' (지연)':''):'미조회',remove];
 });
 table(walletTable,['공개 지갑','방향','명목액','평단','예상 청산','레버리지','미실현','조회 KST',''],rows);
 const eventRow=e=>{const b=el('button',e.a?e.exchange+' '+short(e.a)+(e.exchange==='DY'?'/'+e.sub:''):exchangeNames[e.exchange]+(e.exchange==='HL'?' 공개':' · 익명'));b.type='button';b.onclick=()=>openDetail({kind:'trade',events:[e]});return [stamp(e.t),b,[e.action||(e.buy?'공격 매수':'공격 매도'),e.buy?'hw-buy':'hw-sell'],fmt(e.p),money(e.n,true)]};
 table(confirmedFeed,['시각 KST','공개 지갑','실제 포지션 동작','가격','금액'],walletEvents.slice().sort((a,b)=>b.t-a.t).slice(0,50).map(eventRow));
 if(!walletEvents.length)confirmedFeed.append(el('div','아직 확인된 공개 지갑 체결이 없습니다. 거래소의 익명 매수·매도를 실제 롱·숏 진입으로 표시하지 않습니다.','hw-muted'));
 table(feed,['시각 KST','거래소','체결','가격','금액'],big.filter(e=>e.n>=prefs.minUsd).sort((a,b)=>b.t-a.t).slice(0,50).map(eventRow));
 dyStatus.textContent='등록 '+dyWallets.size+'/8 · 순환 조회'+(dyError?' · '+dyError:'')+(dyWallets.size?'':' · 공개 주소를 등록하세요.');
 table(dyTable,['서브계좌','보유 방향','수량 BTC','평단','미실현','조회 KST',''],[...dyWallets].map(([key,w])=>{const p=w.position,b=el('button','제거');b.type='button';b.onclick=()=>{dySubscribe(key,false);dyWallets.delete(key);prefs.dyManual=prefs.dyManual.filter(x=>x.a+'/'+x.n!==key);save();render()};const name=el('span',short(w.a)+'/'+w.n);name.title=w.a;return [name,p?(p.size>0?'롱':p.size<0?'숏':'없음'):'미조회',fmt(p?.size),fmt(p?.entry),money(p?.pnl),w.at?stamp(w.at)+(now-w.at>90000?' (지연)':''):'—',b]}));
 table(dyFeed,['관측 시각 KST','공개 지갑','포지션 변화','이전→현재 BTC','현재 평단'],dyChanges.slice().reverse().slice(0,30).map(e=>[stamp(e.t),short(e.a)+'/'+e.n,e.action,fmt(e.before)+' → '+fmt(e.after),fmt(e.entry)]));
}
function repaint(){try{if(!document.hidden&&typeof draw==='function')draw()}catch(_){}}
function sync(){
 const want=prefs.enabled&&(!document.hidden||popupVisible());
 if(want===active)return;active=want;epoch++;
 if(!active){for(const s of Object.values(streams))disconnect(s);expireTradeMarkers(Date.now(),true);return}
 for(const s of Object.values(streams)){s.next=0;s.fail=0}
 for(const w of wallets.values())w.dirty=true;
}
document.addEventListener('visibilitychange',()=>{sync();render();renderLauncher()});
window.addEventListener('pagehide',()=>{
 const win=popup;if(win){releaseDashboard(win);try{win.close()}catch(_){}}
 if(detailWin){try{detailWin.close()}catch(_){}detailWin=null;}
 active=false;epoch++;for(const s of Object.values(streams))disconnect(s);
});
window.addEventListener('pageshow',()=>{sync();render();renderLauncher()});
let lastPing=0;
setInterval(()=>{
 if(popup&&!popupAlive())releaseDashboard(popup);
 sync();renderLauncher();const now=Date.now();expireTradeMarkers(now,!active||!prefs.markers||document.hidden);if(!active)return;
 for(const [k,s] of Object.entries(streams)){
  if(s.socket&&now-Math.max(s.opened,s.seenAt)>45000){disconnect(s);s.next=now+5000}
  connect(k);
 }
 if(now-lastPing>=20000){send({method:'ping'});try{if(streams.BY.socket?.readyState===1)streams.BY.socket.send(JSON.stringify({op:'ping'}));if(streams.OK.socket?.readyState===1)streams.OK.socket.send('ping')}catch(_){}lastPing=now}
 trim(now);void pollWallet(now);void pollDy(now);render();
},1000);
sync();renderLauncher();
// Trade details are read-only. Buyer/seller order in HL WsTrade.users is
// explicitly [buyer, seller]; never infer a private identity or entry action.
function tradeParticipants(e){
 if(e.exchange!=='HL')return [null,null];
 const publicTrade=e.a?big.find(x=>x.exchange==='HL'&&x.t===e.t&&x.tid===e.tid&&x.users?.[e.buy?0:1]===e.a):e;
 return [publicTrade?.users?.[0]||(e.a&&e.buy?e.a:null),publicTrade?.users?.[1]||(e.a&&!e.buy?e.a:null)].map(a=>validAddr(a)?a:null);
}
const detailNum=n=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:8}):'—';
function detailPositionText(p,at){
 if(!p)return '현재 포지션 미조회';
 return '현재 BTC '+(p.size>0?'롱':p.size<0?'숏':'보유 없음')+' · '+detailNum(Math.abs(p.size))+' BTC\n명목액 '+money(p.value)+' · 평단 '+fmt(p.entry)+'\n예상 강제청산가 '+fmt(p.liq)+' · 레버리지 '+(Number.isFinite(p.lev)?fmt(p.lev)+'x':'—')+'\n미실현 손익 '+money(p.pnl)+'\n조회 시각 '+stamp(at)+' KST (체결 당시 정보 아님)';
}
async function detailPosition(a,output,button){
 const now=Date.now(),cached=wallets.get(a);
 if(cached?.position&&now-cached.at<8000){output.textContent=detailPositionText(cached.position,cached.at);return}
 if(detailBusy||pollBusy||now<detailNext||now<pollBackoff){output.textContent='조회 간격 제한 · 잠시 후 조회 버튼을 다시 눌러 주세요.';return}
 detailBusy=true;detailNext=now+3000;button.disabled=true;output.textContent='현재 공개 BTC 포지션 조회 중…';
 try{
  const res=await fetch('https://api.hyperliquid.xyz/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'clearinghouseState',user:a}),signal:AbortSignal.timeout(10000),credentials:'omit',cache:'no-store'});
  if(!res.ok){if([418,429].includes(res.status))pollBackoff=Date.now()+Math.max(60000,(num(res.headers.get('Retry-After'))||0)*1000);throw Error('HTTP '+res.status)}
  const p=normalizePosition(await res.json());output.textContent=detailPositionText(p,Date.now());
 }catch(e){output.textContent='조회 실패 · '+String(e.message||e)}finally{detailBusy=false;button.disabled=false}
}
function openDetail(data){
 let win=detailWin;
 try{if(!win||win.closed)win=window.open('about:blank','_blank','popup=yes,resizable=yes,scrollbars=yes,width=760,height=720')}catch(_){win=null}
 if(!win||win.closed){window.alert('고래 상세정보창 팝업을 허용해 주세요.');return}
 detailWin=win;
 try{
  const doc=win.document;doc.title='한이네 · 체결 / 고래 상세정보';doc.documentElement.lang='ko';
  const make=(tag,t)=>{const x=doc.createElement(tag);if(t!=null)x.textContent=t;return x};
  const css=make('style');css.textContent='*{box-sizing:border-box}html{color-scheme:dark}body{margin:0;padding:16px;background:#09111f;color:#e0ebf8;font:14px system-ui,sans-serif;line-height:1.55}h1{font-size:21px;margin:0 0 10px}h2{font-size:16px;margin:0 0 8px}section{border:1px solid #39516b;border-radius:9px;padding:12px;margin:10px 0;background:#111e2f}button{border:1px solid #4b6480;border-radius:6px;background:#21364d;color:#eaf2ff;padding:7px 10px;cursor:pointer;margin:5px 5px 5px 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:5px 0;color:#bfd0e4}.address{overflow-wrap:anywhere;color:#b9d8ff}.muted{color:#9fb2ca;font-size:12px}';doc.head.replaceChildren(css);doc.body.replaceChildren();
  const h=make('h1',data.kind==='position'?'고래 지갑 상세정보':'실시간 체결 상세정보'),close=make('button','닫기');close.onclick=()=>win.close();doc.body.append(h,close);
  function addressCard(parent,role,a){
   const box=make('section');box.append(make('h2',role));
   if(!validAddr(a)){box.append(make('p','공개 지갑 정보 없음 · 개별 계좌 확인 불가'));parent.append(box);return}
   const address=make('div',a);address.className='address';
   const cached=wallets.get(a),output=make('pre',cached?.position?detailPositionText(cached.position,cached.at):'현재 BTC 포지션을 조회할 수 있습니다.');
   const b=make('button','현재 포지션 조회');b.onclick=()=>void detailPosition(a,output,b);
   box.append(address,b,output);parent.append(box);
  }
  if(data.kind==='position'){addressCard(doc.body,'하이퍼리퀴드 공개 지갑',data.address);const w=wallets.get(data.address);if(!w?.position||Date.now()-w.at>90000){const b=doc.body.querySelector('section button');b?.click()}}
  else{
   const events=data.events.slice(),sum=events.reduce((n,e)=>n+e.n,0),qty=events.reduce((n,e)=>n+e.q,0);
   const summary=make('section');summary.append(make('h2',(exchangeNames[events[0]?.exchange]||'거래소')+' BTC'+' · '+(events[0]?.action||(events[0]?.buy?'공격 매수':'공격 매도'))),make('pre','표시 체결 '+events.length+'건 · 총 '+money(sum)+'\n수량 '+detailNum(qty)+' BTC · 체결 가중평균 '+detailNum(sum/qty)+'\n명목 체결액이며 신규 증거금 유입액이 아닙니다.'));doc.body.append(summary);
   const sorted=events.sort((a,b)=>b.t-a.t);const limit=50;
   if(sorted.length>limit)doc.body.append(make('p','최근 '+limit+'건의 개별 체결을 표시합니다. 전체 금액은 위 집계에 포함됩니다.'));
   for(const e of sorted.slice(0,limit)){
    const box=make('section'),t=new Date(e.t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}),[buyer,seller]=tradeParticipants(e);
    box.append(make('h2',t+' KST · '+(e.action||(e.buy?'공격 매수':'공격 매도'))),make('pre','체결가 '+detailNum(e.p)+' · '+detailNum(e.q)+' BTC\n체결액 '+money(e.n)+(e.tid?'\n체결 ID '+e.tid:'')));
    if(e.a&&Number.isFinite(e.before))box.append(make('pre','추적 지갑 '+e.a+'\n체결 전 순수량 '+detailNum(e.before)+' BTC → 체결 후 '+detailNum(e.before+(e.buy?e.q:-e.q))+' BTC'+(Number.isFinite(e.closedPnl)?'\n실현손익 '+money(e.closedPnl):'')+(Number.isFinite(e.fee)?'\n수수료 '+money(e.fee):'')));
    if(e.exchange==='DY'&&e.a){const w=dyWallets.get(e.a+'/'+e.sub);box.append(make('pre','dYdX 공개 지갑 '+e.a+' / '+e.sub+'\n'+(w?.position?'최근 확인 포지션 '+(w.position.size>0?'롱 ':w.position.size<0?'숏 ':'없음 ')+detailNum(Math.abs(w.position.size))+' BTC · 평단 '+fmt(w.position.entry)+'\n조회 '+stamp(w.at)+' KST':'포지션 미조회')+'\n개별 매수/매도 체결이며 정확한 신규/종료 여부는 별도 포지션 변화로 확인합니다.'));}else if(e.exchange!=='HL')box.append(make('p',(exchangeNames[e.exchange]||'거래소')+' 공개 시장 체결에는 양쪽 개별 계좌 주소, 평단가, 레버리지가 포함되지 않습니다. 롱·숏 신규 진입 여부도 확인할 수 없습니다.'));
    else {addressCard(box,'매수자'+(e.a===buyer?' · 추적 지갑':''),buyer);addressCard(box,'매도자'+(e.a===seller?' · 추적 지갑':''),seller)}
    doc.body.append(box);
   }
  }
  win.focus();
 }catch(e){try{win.close()}catch(_){}detailWin=null;window.alert('상세정보창을 열지 못했습니다.')}
}
// Interactive labels live in a separate absolute layer. They never intercept
// canvas drag/order events and never reserve chart layout space.
let markerLayer=null;const markerNodes=new Map();
function expireTradeMarkers(now,all=false){
 for(const [key,node] of markerNodes)if(key.startsWith('trade:')&&(all||node.whaleExpires<=now)){node.remove();markerNodes.delete(key)}
}
window.btcHideWhaleMarkers=function(){if(markerLayer)markerLayer.style.visibility='hidden'};
function intersects(a,b,pad=0){return a.x<b.x+b.w+pad&&a.x+a.w+pad>b.x&&a.y<b.y+b.h+pad&&a.y+a.h+pad>b.y}
function safeMarker(candidates,blocked,used,bounds){
 return candidates.find(b=>b.x>=bounds.x&&b.y>=bounds.y&&b.x+b.w<=bounds.x+bounds.w&&b.y+b.h<=bounds.y+bounds.h&&!blocked.some(k=>intersects(b,k,3))&&!used.some(k=>intersects(b,k,3)))||null;
}
function markerRoot(){
 const cv=document.getElementById('chart'),parent=cv?.parentElement;if(!parent)return null;
 if(!markerLayer){markerLayer=el('div');markerLayer.id='hanineWhaleMarkers';markerLayer.style.cssText='position:absolute;pointer-events:none;z-index:4;overflow:hidden;visibility:hidden';}
 if(markerLayer.parentElement!==parent)parent.append(markerLayer);
 const a=cv.getBoundingClientRect(),b=parent.getBoundingClientRect();
 markerLayer.style.left=(a.left-b.left-parent.clientLeft)+'px';markerLayer.style.top=(a.top-b.top-parent.clientTop)+'px';markerLayer.style.width=a.width+'px';markerLayer.style.height=a.height+'px';
 return markerLayer;
}
function displayMarker(root,key,box,text,color,data,used,keep){
 let b=markerNodes.get(key);
 if(!b){b=el('button');b.type='button';b.style.cssText='position:absolute;pointer-events:auto;box-sizing:border-box;padding:0 3px;min-width:0;min-height:0;margin:0;border:1px solid;border-radius:3px;background:rgba(9,19,31,.94);font:bold 11px system-ui,sans-serif;line-height:16px;white-space:nowrap;overflow:hidden;cursor:pointer;touch-action:manipulation';
  for(const name of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','dblclick','contextmenu'])b.addEventListener(name,e=>e.stopPropagation());
  b.onclick=e=>{e.preventDefault();e.stopPropagation();openDetail(b.whaleData)};markerNodes.set(key,b);root.append(b);
 }
 b.whaleData=data;b.whaleExpires=data.kind==='trade'?Math.max(...data.events.map(e=>e.t))+MARKER_TTL:Infinity;b.textContent=text;b.title=text+' · 클릭하여 상세정보';b.style.color=color;b.style.borderColor=color;
 b.style.left=box.x+'px';b.style.top=box.y+'px';b.style.width=box.w+'px';b.style.height=box.h+'px';used.push(box);keep.add(key);
}
function groupedEvents(events,g){
 const {bars,start,end}=g,groups=new Map();
 for(const e of events){
  const t=g.openTime(e.t);let lo=start,hi=end;while(lo<hi){const m=(lo+hi)>>1;if(bars[m].t<t)lo=m+1;else hi=m}
  if(lo>=end||bars[lo]?.t!==t)continue;
  const key=t+':'+Math.floor(e.t/MARKER_BATCH)+':'+(e.a?e.exchange+':'+e.a+':'+(e.sub??'')+':'+e.action:e.exchange+':'+e.buy);
  let v=groups.get(key);if(!v){v={...e,i:lo,key,events:[]};groups.set(key,v)}
  else{v.p=(v.p*v.q+e.p*e.q)/(v.q+e.q);v.q+=e.q;v.n+=e.n}
  v.events.push(e);
 }
 return [...groups.values()];
}
window.btcDrawWhaleOverlay=function(ctx,g){
 window.btcHideWhaleMarkers();
 if(!prefs.enabled||!active||!g.bars?.length||g.plotW<100||g.priceBottom-g.top<50)return;
 const root=markerRoot();if(!root)return;
 const now=Date.now(),{bars,start,end,left,bw,y,top,priceBottom,plotW}=g,used=[],keep=new Set(),blocked=[];
 const bounds={x:3,y:top+2,w:plotW-6,h:priceBottom-top-4};
 for(let j=start;j<end;j++){const b=bars[j],x=(j-left+.5)*bw,hi=y(b.h),lo=y(b.l);if(Number.isFinite(hi)&&Number.isFinite(lo))blocked.push({x:x-Math.max(2,bw*.48),y:Math.min(hi,lo),w:Math.max(4,bw*.96),h:Math.max(1,Math.abs(lo-hi))})}
 ctx.save();try{
 ctx.beginPath();ctx.rect(0,top,plotW,priceBottom-top);ctx.clip();ctx.font='bold 11px system-ui,sans-serif';
 const width=s=>Math.min(plotW-8,Math.ceil(ctx.measureText(s).width)+12);
 if(prefs.markers){
  const events=freshMarkerEvents([...big.filter(e=>e.n>=prefs.minUsd),...walletEvents],now).filter(e=>e.t>=bars[start]?.t&&e.t<g.nextEnd);
  const groups=groupedEvents(events,g).sort((a,b)=>Number(!!b.a)-Number(!!a.a)||Math.max(...b.events.map(e=>e.t))-Math.max(...a.events.map(e=>e.t))||b.n-a.n).slice(0,5);
  for(const e of groups){
   const x=(e.i-left+.5)*bw,bar=bars[e.i],high=y(bar.h),low=y(bar.l);
   if(x<0||x>plotW||!Number.isFinite(high)||!Number.isFinite(low))continue;
   const color=e.buy?'#4ed6a6':'#ff7288',arrow=e.buy?'▲':'▼';
   const publicActors=e.exchange==='HL'&&!e.a?[...new Set(e.events.map(v=>v.users?.[e.buy?0:1]).filter(validAddr))]:[];
   const publicName=publicActors.length===1&&e.events.every(v=>v.users?.[e.buy?0:1]===publicActors[0])?short(publicActors[0])+' ':publicActors.length>1?'복수 지갑 ':'';
   const name=e.a?e.exchange+' '+short(e.a)+' '+e.action:(e.exchange==='HL'?'HL '+publicName:e.exchange+' ')+(e.buy?'매수':'매도');
   const text=arrow+' '+name+' '+money(e.n,true),w=width(text),h=19;
   const choices=[];
   for(const d of [7,28,49,70])for(const xx of [x-w/2,x+7,x-w-7])choices.push({x:Math.max(3,Math.min(plotW-w-3,xx)),y:e.buy?low+d:high-d-h,w,h});
   let box=safeMarker(choices,blocked,used,bounds),label=text;
   // Compact arrow is still clickable; title and detail expose the full trade.
   if(!box){label=arrow;box=safeMarker([7,26,45].flatMap(d=>[{x:x-9,y:e.buy?low+d:high-d-18,w:18,h:18},{x:x-9,y:e.buy?high-d-18:low+d,w:18,h:18}]),blocked,used,bounds)}
   if(box){displayMarker(root,'trade:'+e.key,box,label,color,{kind:'trade',events:e.events},used,keep);markerNodes.get('trade:'+e.key).title=text+' · 클릭하여 상세정보'}
  }
 }
 if(prefs.lines&&end===bars.length&&isFresh(streams.HL,now)){
  const positions=[...wallets].filter(([,w])=>w.position?.size&&now-w.at<=90000).sort((a,b)=>b[1].position.value-a[1].position.value).slice(0,6);
  for(const [a,w] of positions){const p=w.position,color=p.size>0?'#4ed6a6':'#ff7288';
   for(const [price,kind] of [[p.entry,'평단'],...(prefs.liq&&p.liq?[[p.liq,'예상 청산']]:[])]){
    const yy=y(price);if(!Number.isFinite(yy)||yy<top+4||yy>priceBottom-4)continue;
    // Draw the price line only in gaps, leaving candle bodies and wicks intact.
    ctx.strokeStyle=color;ctx.globalAlpha=.45;ctx.lineWidth=1;ctx.setLineDash(kind==='평단'?[5,5]:[2,5]);ctx.beginPath();let from=0;
    for(const b of blocked){if(yy<b.y-2||yy>b.y+b.h+2)continue;const to=Math.max(0,b.x-2);if(to>from){ctx.moveTo(from,yy);ctx.lineTo(Math.min(plotW,to),yy)}from=Math.max(from,b.x+b.w+2)}
    if(from<plotW){ctx.moveTo(from,yy);ctx.lineTo(plotW,yy)}ctx.stroke();ctx.setLineDash([]);ctx.globalAlpha=1;
    const s='HL '+short(a)+' '+(p.size>0?'롱 ':'숏 ')+kind+' '+fmt(price)+(kind==='평단'?' · '+money(p.value,true):''),ww=width(s);
    const box=safeMarker([-21,3,-42,24].map(d=>({x:plotW-ww-4,y:yy+d,w:ww,h:19})),blocked,used,bounds);
    if(box)displayMarker(root,'position:'+a+':'+kind,box,s,color,{kind:'position',address:a},used,keep);
   }
  }
 }
 }finally{ctx.restore();for(const [key,node] of markerNodes)if(!keep.has(key)){node.remove();markerNodes.delete(key)}root.style.visibility='visible'}
};
})();
