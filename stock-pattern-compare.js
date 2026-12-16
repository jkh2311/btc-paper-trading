// Independent read-only cross-market comparison. Never writes BTC forecasts,
// comparison persistence, chart data, live position state or trading settings.
(() => {
'use strict';
const $id=id=>document.getElementById(id);
const panel=$id('indicatorPatternPanel');if(!panel)return;
const el=(tag,txt)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;return n};
const add=(parent,tag,txt)=>{const n=el(tag,txt);parent.append(n);return n};
const fieldStyle='width:100%;background:#203c57;border:1px solid #6587a8;border-radius:6px;color:#e8f5ff;padding:7px;font-size:12px;box-sizing:border-box;margin:4px 0';
const label=(p,t)=>{const n=add(p,'label',t);n.style.cssText='display:block;color:#c8deed;font-size:11px;margin-top:7px';return n};
const select=(p,options)=>{const n=add(p,'select');n.style.cssText=fieldStyle;for(const [v,t] of options){const o=add(n,'option',t);o.value=v}return n};
const button=(p,t)=>{const b=add(p,'button',t);b.type='button';b.style.cssText=fieldStyle+';cursor:pointer';return b};
const status=(p,t='')=>{const n=add(p,'div',t);n.setAttribute('role','status');n.style.cssText='color:#aacee7;font-size:11px;line-height:1.6;margin:5px 0;overflow-wrap:anywhere';return n};
const title=panel.firstElementChild,btc=el('div');for(const n of [...panel.children])if(n!==title)btc.append(n);
const modeLabel=label(panel,'비교할 과거 시장 (현재 기준: BTC)');
const market=select(panel,[['btc','BTC · 기존 비트코인 유사검색'],['stock','미국주식 · 나스닥 종목/지수']]);market.setAttribute('aria-label','과거 비교 시장');
panel.append(btc);
const stock=add(panel,'div');stock.hidden=true;
label(stock,'나스닥 종목 선택 · 티커 또는 회사명');
const query=add(stock,'input');query.type='search';query.placeholder='TSLA, NVDA, Apple, Microsoft…';query.autocomplete='off';query.style.cssText=fieldStyle;
const picks=select(stock,[]);picks.setAttribute('aria-label','나스닥 종목 선택');
const listStatus=status(stock,'주요 종목 우선 표시 · 전체 종목 목록 불러오기 가능');
const reload=button(stock,'나스닥 전체 상장 종목 목록 불러오기');
label(stock,'비교 시간봉 · Yahoo 제공 범위');
const tf=select(stock,[['1m','1분 · 최근 5일'],['5m','5분 · 최근 59일'],['15m','15분 · 최근 59일'],['30m','30분 · 최근 59일'],['1h','1시간 · 최대 약 2년'],['1d','일봉 · 가능한 장기 이력'],['1w','주봉'],['1M','월봉']]);tf.value='5m';
label(stock,'비교 방식 / 비교 봉 수');
const basis=select(stock,[['combined','기존 지표 유사도 (이평·이격도·볼밴·RMI)'],['candle','캔들 모양만']]);
const count=select(stock,[['60','60봉'],['90','90봉'],['24','24봉 (주봉)'],['10','10봉 (월봉)']]);
const run=button(stock,'BTC ↔ 선택한 미국 종목 유사검색');
const msg=status(stock,'현재 BTC 완료봉과 선택 종목의 과거 거래 봉을 비교합니다.');const results=add(stock,'div');results.style.cssText='display:grid;gap:5px';
const info=status(stock,'PC 직접통신 서버 필요 · 주식 휴장 시간은 건너뛰며 가짜 봉을 생성하지 않습니다. Yahoo 데이터는 제공 제한이 있을 수 있습니다.');
const common=[['^NDX','나스닥100 지수'],['NQ=F','나스닥100 선물'],['^IXIC','나스닥 종합지수'],['TSLA','Tesla 테슬라'],['NVDA','NVIDIA 엔비디아'],['AAPL','Apple 애플'],['MSFT','Microsoft 마이크로소프트'],['AMZN','Amazon 아마존'],['GOOGL','Alphabet 알파벳'],['META','Meta 메타'],['AMD','AMD'],['QQQ','Invesco QQQ ETF'],['AVGO','Broadcom 브로드컴'],['PLTR','Palantir 팔란티어']].map(([symbol,name])=>({symbol,name}));
let directory=common,loaded=false,busy=false,loading=false;
function syncList(){
 const q=query.value.trim().toLowerCase(),old=picks.value;
 const visible=directory.filter(x=>(x.symbol+' '+x.name).toLowerCase().includes(q)).sort((a,b)=>Number(b.symbol.toLowerCase()===q)-Number(a.symbol.toLowerCase()===q)).slice(0,180);
 picks.replaceChildren();for(const x of visible){const o=add(picks,'option',x.symbol+' · '+x.name);o.value=x.symbol}
 if(visible.some(x=>x.symbol===old)&&!visible.some(x=>x.symbol.toLowerCase()===q))picks.value=old;
 if(!visible.length){const o=add(picks,'option','일치 종목 없음');o.value=''}
 listStatus.textContent=(loaded?'나스닥 공식 목록 '+directory.length.toLocaleString()+'개 (지수·선물 포함)':'주요 종목 목록')+' · 검색 결과 '+visible.length+'개 표시'+(visible.length===180?' · 더 구체적으로 검색':'');
}
query.addEventListener('input',syncList);
function syncCount(){const fixed=tf.value==='1w'||tf.value==='1M';if(fixed)count.value=tf.value==='1w'?'24':'10';else if(!['60','90'].includes(count.value))count.value='60';count.disabled=fixed||busy;for(const o of count.options)o.hidden=Number(o.value)<60&&!fixed}
tf.onchange=syncCount;syncCount();syncList();
async function request(path,params={}){
 const origin=(localStorage.getItem('hanine.direct-sync.origin.v1')||'').trim().toLowerCase().replace(/\/$/,'');
 if(!/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+\.ts\.net$/.test(origin))throw Error('설정에서 기존 PC Tailscale 직접통신 주소를 먼저 저장하세요.');
 let res;try{res=await fetch(origin+'/hanine-market/v1/'+path+'?'+new URLSearchParams(params),{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000)})}catch(e){throw Error('PC 직접통신 서버 연결 실패 · Tailscale 연결 및 새 서버 설치 확인')}
 let data;try{data=await res.json()}catch(_){}
 if(!res.ok)throw Error(res.status===404&&!data?.error?'PC 직접통신 서버 업데이트 필요 (시장 조회 기능 없음)':(data?.error||'PC 시장 조회 실패 HTTP '+res.status));
 if(!data)throw Error('PC 시장 데이터 응답 없음');return data;
}
reload.onclick=async()=>{
 if(loading||busy)return;loading=true;reload.disabled=true;listStatus.textContent='나스닥 공식 목록 조회 중…';
 try{const d=await request('symbols');if(!Array.isArray(d.symbols)||!d.symbols.length)throw Error('종목 목록 없음');const m=new Map(common.map(x=>[x.symbol,x]));for(const x of d.symbols)if(typeof x.symbol==='string'&&typeof x.name==='string'&&!m.has(x.symbol))m.set(x.symbol,x);directory=[...m.values()];loaded=true;syncList()}catch(e){listStatus.textContent='전체 목록 조회 실패: '+e.message+' · 주요 종목은 계속 선택 가능'}finally{loading=false;reload.disabled=false}
};
market.onchange=()=>{btc.hidden=market.value!=='btc';stock.hidden=market.value!=='stock';if(!stock.hidden&&!loaded&&!loading)void reload.onclick()};
function normalize(rows){
 const m=new Map();for(const b of rows||[])if(b&&[b.t,b.o,b.h,b.l,b.c].every(Number.isFinite)&&b.t>0&&b.l>0&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c))m.set(b.t,{t:b.t,o:b.o,h:b.h,l:b.l,c:b.c,v:Number.isFinite(b.v)?b.v:0});return [...m.values()].sort((a,b)=>a.t-b.t)
}
async function compare(current,past,config,method,onProgress){
 const warm=method==='candle'?1:Math.max(config.bb,...config.ma,...config.disparity);
 if(current.length<warm+config.window-1||past.length<warm+config.window+config.lookahead-1)throw Error('완료 캔들 부족 · 더 긴 제공 기간 또는 캔들 모양만 검색 선택');
 const all=method==='candle'?past.concat(current):null;
 const features=method==='candle'?null:historicalPatternFeatures(past,config).concat(historicalPatternFeatures(current,config));
 const anchor=past.length+current.length-1,min=warm+config.window-2,max=past.length-1-config.lookahead;
 const sorted=[];
 for(let i=min;i<=max;i++){
  if((i-min)%400===0){onProgress?.(i-min,max-min+1);await new Promise(r=>setTimeout(r,0))}
  const d=method==='candle'?candleShapeDistance(all,anchor,i,config.window):indicatorPatternDistance(features,anchor,i,config);
  if(Number.isFinite(d))sorted.push({index:i,distance:d});
 }
 sorted.sort((a,b)=>a.distance-b.distance);const out=[];
 for(const r of sorted){if(out.some(x=>Math.abs(x.index-r.index)<config.window))continue;const p=past[r.index].c;
 out.push({...r,time:past[r.index].t,similarity:100*Math.exp(-.65*r.distance),returns:config.returns.map(bars=>({bars,percent:(past[r.index+bars].c/p-1)*100}))});if(out.length===5)break}
 onProgress?.(max-min+1,max-min+1);return out
}
const fmt=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
let dialog=null,resize=null;
function closeView(){if(resize)window.removeEventListener('resize',resize);resize=null;if(dialog){dialog.close?.();dialog.remove();dialog=null}}
function canvas(p){const n=add(p,'canvas');n.style.cssText='display:block;width:100%;height:300px;background:#0b1420;border-radius:5px';return n}
function plot(cv,bars,index,cfg,after=0){
 const n=cfg.window,from=Math.max(0,index-n+1),end=Math.min(bars.length,index+1+after),rows=bars.slice(from,end);
 const w=Math.max(220,cv.clientWidth||320),h=300,dpr=Math.min(2,window.devicePixelRatio||1);cv.width=w*dpr;cv.height=h*dpr;const ctx=cv.getContext('2d');if(!ctx)return;ctx.scale(dpr,dpr);
 const right=56,pw=w-right,top=15,bottom=196,bw=pw/Math.max(1,rows.length),lo=Math.min(...rows.map(b=>b.l)),hi=Math.max(...rows.map(b=>b.h)),pad=Math.max((hi-lo)*.06,hi*.0005),Y=p=>top+(hi+pad-p)/(hi-lo+pad*2)*(bottom-top),X=i=>(i+.5)*bw;
 ctx.fillStyle='#0b1420';ctx.fillRect(0,0,w,h);ctx.font='10px system-ui';ctx.textAlign='left';
 for(let i=0;i<=4;i++){const price=lo-pad+(hi-lo+pad*2)*i/4,y=Y(price);ctx.strokeStyle='#2b3b4f';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(pw,y);ctx.stroke();ctx.fillStyle='#bfd1e4';ctx.fillText(price.toFixed(price<10?3:price<1000?2:0),pw+4,y+3)}
 if(after){ctx.fillStyle='rgba(110,130,160,.12)';ctx.fillRect((index-from+1)*bw,top,pw-(index-from+1)*bw,bottom-top)}
 rows.forEach((b,i)=>{const x=X(i),color=b.c>=b.o?'#43cba3':'#f06c83';ctx.strokeStyle=color;ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(x,Y(b.h));ctx.lineTo(x,Y(b.l));ctx.stroke();ctx.fillRect(x-Math.max(1,bw*.29),Math.min(Y(b.o),Y(b.c)),Math.max(1,bw*.58),Math.max(1,Math.abs(Y(b.o)-Y(b.c))))});
 for(const [period,color] of [[5,'#ffd65e'],[20,'#a8ef69'],[50,'#7ab4ff'],[200,'#ff9d43']]){
  ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath();let begun=false;for(let i=from;i<end;i++){if(i+1<period)continue;let v=0;for(let k=i-period+1;k<=i;k++)v+=bars[k].c;const x=X(i-from),y=Y(v/period);if(y<top||y>bottom){begun=false;continue}if(!begun){ctx.moveTo(x,y);begun=true}else ctx.lineTo(x,y)}ctx.stroke()
 }
 ctx.fillStyle='#aacee7';ctx.fillText('RMI ('+cfg.rmiLength+','+cfg.rmiMomentum+')',4,214);ctx.fillText('이격도 20 / 50 / 200',4,254);
 const rmi=rmiSeries(bars.slice(0,end),cfg.rmiLength,cfg.rmiMomentum);
 const line=(get,color,yy)=>{ctx.strokeStyle=color;ctx.beginPath();let started=false;for(let i=from;i<end;i++){const v=get(i);if(!Number.isFinite(v)){started=false;continue}const x=X(i-from),y=yy(v);if(!started){ctx.moveTo(x,y);started=true}else ctx.lineTo(x,y)}ctx.stroke()};
 line(i=>rmi[i],'#eac36d',v=>242-Math.max(0,Math.min(100,v))*.25);
 const ds={};let max=.1;for(const period of [20,50,200]){ds[period]={};for(let i=from;i<end;i++){if(i+1<period)continue;let s=0;for(let k=i-period+1;k<=i;k++)s+=bars[k].c;const v=(bars[i].c/(s/period)-1)*100;ds[period][i]=v;max=Math.max(max,Math.abs(v))}}
 for(const [p,color] of [[20,'#a8ef69'],[50,'#7ab4ff'],[200,'#ff9d43']])line(i=>ds[p][i],color,v=>275-v/max*14);
 if(after){const x=(index-from+1)*bw;ctx.strokeStyle='#d9b86d';ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();ctx.setLineDash([])}
}
function showView(data,rank){
 closeView();const d=el('dialog');dialog=d;d.style.cssText='position:fixed;inset:0;margin:auto;width:min(1250px,96vw);max-height:94dvh;overflow:auto;border:1px solid #607d99;border-radius:10px;background:#132337;color:#eaf4ff;padding:12px;box-sizing:border-box;z-index:100000';
 const head=add(d,'div');head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px';add(head,'strong','BTC ↔ '+data.symbol+' · 읽기 전용 유사비교');const close=add(head,'button','닫기');close.type='button';close.onclick=closeView;d.addEventListener('cancel',e=>{e.preventDefault();closeView()});
 const rankbar=add(d,'div');rankbar.style.cssText='display:flex;gap:5px;flex-wrap:wrap;margin:8px 0';const note=status(d);
 const columns=add(d,'div');columns.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr));gap:9px';
 const l=add(columns,'section'),r=add(columns,'section');const lt=add(l,'strong','현재 BTCUSDT'),rt=add(r,'strong','과거 '+data.symbol);const ld=status(l),rd=status(r),lc=canvas(l),rc=canvas(r);
 const reveal=add(d,'label');reveal.style.cssText='display:block;margin:8px 0';const cb=add(reveal,'input');cb.type='checkbox';cb.checked=true;reveal.append(document.createTextNode(' 이후 실제 주식 캔들 '+data.cfg.lookahead+'봉 함께 표시'));
 const footer=status(d,'좌측 BTC 기준 · 우측 주식 실제 USD 가격. 거래 봉 순서 비교이므로 휴장 시간은 압축됩니다. 이후 구간은 순위 계산에 사용하지 않았으며 BTC 미래예측이 아닙니다. 이 창은 주문·미래예측 저장과 연결되지 않습니다.');
 function paint(){const hit=data.matches[rank];if(!hit)return;lt.textContent='현재 BTCUSDT · '+data.tf;rt.textContent='과거 '+data.symbol+' · '+(rank+1)+'위';ld.textContent=fmt(data.current.at(-1).t)+' KST · '+data.cfg.window+'봉';rd.textContent=fmt(hit.time)+' KST · 유사도 '+hit.similarity.toFixed(1)+'점';note.textContent='이후 실제 주식 변화: '+hit.returns.map(v=>v.bars+'봉 '+(v.percent>=0?'+':'')+v.percent.toFixed(2)+'%').join(' · ');plot(lc,data.current,data.current.length-1,data.cfg);plot(rc,data.past,hit.index,data.cfg,cb.checked?data.cfg.lookahead:0)}
 for(let i=0;i<data.matches.length;i++){const b=add(rankbar,'button',(i+1)+'위 · '+data.matches[i].similarity.toFixed(1)+'점');b.type='button';b.onclick=()=>{rank=i;paint()}}
 cb.onchange=paint;document.body.append(d);if(d.showModal)d.showModal();else d.setAttribute('open','');resize=paint;window.addEventListener('resize',resize);requestAnimationFrame(paint)
}
run.onclick=async()=>{
 if(busy||loading)return;if(!picks.value){msg.textContent='비교할 종목을 선택하세요.';return}
 busy=true;for(const f of [run,reload,query,picks,tf,basis,market])f.disabled=true;syncCount();results.replaceChildren();
 const symbol=picks.value,frame=tf.value,method=basis.value,cfg=indicatorPatternConfig(frame,Number(count.value));
 try{
  if(typeof demo!=='undefined'&&demo)throw Error('실제 시세 모드에서 검색하세요.');
  msg.textContent=symbol+' Yahoo 과거 캔들 조회 중…';
  const remote=await request('history',{symbol,tf:frame});if(remote.symbol!==symbol||remote.tf!==frame)throw Error('응답 종목/시간봉 불일치');
  const past=normalize(remote.bars);if(!past.length)throw Error('주식 과거 캔들 없음');
  msg.textContent='현재 BTC 완료봉 확인 중…';
  let source=typeof candles!=='undefined'?candles[frame]:null;
  const warm=method==='candle'?1:Math.max(cfg.bb,...cfg.ma,...cfg.disparity);
  if(!source||source.length<warm+cfg.window+2)source=await loadIndicatorPatternHistory(frame);
  const current=normalize(source).filter(b=>nextCandleTime(frame,b.t,1)<=Date.now()).slice(-(warm+cfg.window+10));
  if(!current.length||!indicatorPatternContinuous(current,frame,Math.max(0,current.length-cfg.window),current.length-1))throw Error('현재 BTC 완료봉 연속 구간 부족');
  if(nextCandleTime(frame,current.at(-1).t,1)!==candleOpenTime(frame,Date.now()))throw Error('최신 BTC 완료봉 미확인 · 시세 갱신 후 다시 검색');
  const matches=await compare(current,past,cfg,method,(done,total)=>{msg.textContent=symbol+' 과거 '+past.length.toLocaleString()+'봉 비교 중 '+Math.floor(100*done/Math.max(1,total))+'%'});
  if(!matches.length)throw Error('유효한 비교 후보 없음');
  const data={symbol,tf:frame,cfg,past,current,matches};
  msg.textContent=symbol+' · '+past.length.toLocaleString()+'개 실제 거래 봉 · '+fmt(past[0].t)+' ~ '+fmt(past.at(-1).t)+' KST · TOP '+matches.length+' · Yahoo 최신 반환봉 제외 · 유사도는 적중 확률 아님';
  for(const [i,m] of matches.entries()){const b=button(results,(i+1)+'위 · '+fmt(m.time)+' · '+m.similarity.toFixed(1)+'점\n이후 '+m.returns.map(v=>v.bars+'봉 '+v.percent.toFixed(1)+'%').join(' · '));b.style.whiteSpace='pre-line';b.style.textAlign='left';b.onclick=()=>showView(data,i)}
 }catch(e){msg.textContent='미국주식 검색 실패: '+String(e.message||e)}finally{busy=false;for(const f of [run,reload,query,picks,tf,basis,market])f.disabled=false;syncCount()}
};
})();
