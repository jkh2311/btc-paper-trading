"""Generate isolated ETH chart from the owned BTC interface.
Run with current index.html and the three pinned read-only display modules.
It deliberately fails if critical source anchors change so BTC remains untouched.
"""
import re,sys
from pathlib import Path
src=Path(sys.argv[1] if len(sys.argv)>1 else 'index.html').read_text()
output=Path(sys.argv[2] if len(sys.argv)>2 else 'eth-analysis.html')
def replace(s,a,b):
 assert s.count(a)==1, (a[:130],s.count(a))
 return s.replace(a,b)
def section(s,a,b,replacement):
 assert s.count(a)==1 and s.count(b)==1,(a,b)
 i=s.index(a);j=s.index(b,i)
 return s[:i]+replacement+s[j:]
def symbol(s):
 return re.sub(r'\bBTC\b','ETH',s).replace('비트코인','이더리움').replace('Sep 2019','Nov 2019').replace('BTCUSDT','ETHUSDT').replace('btcusdt','ethusdt').replace('2019-09-09','2019-11-28').replace('Date.UTC(2019,8,9)','Date.UTC(2019,10,28)').replace('localStorage','ethAnalysisStorage')
scripts=list(re.finditer(r'<script(?:\s[^>]*)?>(.*?)</script>',src,re.S))
core=next(m[1] for m in scripts if "function draw()" in m[1] and "function initPatternComparison()" in m[1])
assert 'function draw()' in core and 'function initPatternComparison()' in core
# Remove actual account and credential code completely; keep inert signatures
# needed by common analysis/render helpers. The distinct BTC app is unmodified.
core=section(core,'// Password-protected API vault with a device-local persistent unlock option.',"$('sheetLong').onclick", """// ETH analysis mode: no account or credential implementation.
const liveAccountSnapshot=null;
function getApiCredentials(){return null;}
async function refreshRealBinanceAccount(){return false;}
function readStoredFee(){return null;}
""")
core=section(core,'// Local-only RMI alert. A system notification can be shown while the PWA\'s','/* Chart focus mode moves',"""// ETH signals are rendered visually only; no BTC system/push alerts.
function maybeAlertChartSignal(){}
async function pushSyncSettings(){}
""")
# Stop any residual simulated order handlers and exact public chart-side order entry.
for anchor in ['function process(){','function request(side){','function showOrderSheet(side){','function openTrade(side,entry,reserved=null){','function openPatternEntry(price){','function openPatternEntryRealStage(index){','function openPatternMainEntry(side){','function initPatternEntry(){','function initChartPriceOrderChoice(){','function initReservationLineHold(){','function savePaperState(){','function saveAutoSignals(){','function startDemo(){']:
 if anchor in core:core=replace(core,anchor,anchor+'return false; /* ETH chart only */')
 else:print('optional not present',anchor)
core=replace(core,'function syncChartPriceOrderTap(canvas,plotW,labelY,price){','function syncChartPriceOrderTap(canvas,plotW,labelY,price){const b=$(\'chartCrosshairPriceTap\');if(b)b.hidden=true;return;')
core=replace(core,'function desktopPatternWindow(){return hanineWindowsHost()&&document.documentElement.id===\'hanine-windows\';}','function desktopPatternWindow(){return false;} // keep comparison inside the same isolated ETH chart')
core=replace(core,'function chartOrderDraftOpen(){','function chartOrderDraftOpen(){return false; /* analysis only */')
core=replace(core,"if(document.body.classList.contains('chart-focus-mode'))saveVolumeDivider();","if(document.body.classList.contains('chart-focus-mode'))saveFocusHeights();")
core=replace(core,"function switchTab(name){","function switchTab(name){if(name!=='chart')return;")
core=replace(core,"$('settingsTop').onclick=()=>selectMenuTab('settings');","$('settingsTop').onclick=()=>$('chartIndicatorToggle').click();")
# Public signal monitor reuses the same ETH candle streams and calculations;
# retain a separate movable panel inside the sandbox, with no order capability.
core=section(core,"  win=window.open('about:blank','hanineLiveSignalPanel'","  const style=doc.createElement('style');\n  style.textContent=`*{box-sizing:border-box}html{color-scheme:dark}", """  const overlay=document.createElement('section');overlay.id='ethSignalMonitorOverlay';overlay.setAttribute('aria-label','ETH 실시간 신호 분석');
  overlay.style.cssText='position:fixed;top:75px;right:12px;width:min(1080px,calc(100% - 24px));height:min(76vh,730px);min-width:280px;min-height:240px;max-width:100%;max-height:90vh;resize:both;overflow:hidden;background:#101c2c;z-index:2147482000;border:1px solid #52718b;border-radius:8px;box-shadow:0 10px 35px #0009;display:flex;flex-direction:column';
  const handle=document.createElement('div');handle.textContent='ETH 실시간 신호 · 드래그하여 이동';handle.style.cssText='padding:6px 10px;background:#203950;cursor:move;touch-action:none;color:#cce4f6;font-size:12px;flex:none';
  const host=document.createElement('div');host.style.cssText='min-height:0;flex:1;overflow:auto';overlay.append(handle,host);document.body.append(overlay);
  const shadow=host.attachShadow({mode:'open'}),signalRoot=document.createElement('div');signalRoot.className='eth-signal-body';shadow.append(signalRoot);
  const lifecycle=new EventTarget();let closed=false,drag=null;
  handle.addEventListener('pointerdown',e=>{if(e.button!==0)return;const r=overlay.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top};handle.setPointerCapture(e.pointerId);e.preventDefault()});
  handle.addEventListener('pointermove',e=>{if(drag?.id!==e.pointerId)return;overlay.style.right='auto';overlay.style.left=Math.max(0,Math.min(innerWidth-80,e.clientX-drag.x))+'px';overlay.style.top=Math.max(0,Math.min(innerHeight-40,e.clientY-drag.y))+'px'});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(name,()=>{drag=null});
  const doc={createElement:tag=>document.createElement(tag),getElementById:id=>shadow.getElementById(id),body:signalRoot,head:shadow};
  win={document:doc,get closed(){return closed},focus:()=>{overlay.style.zIndex='2147482000'},close:()=>{if(closed)return;closed=true;lifecycle.dispatchEvent(new Event('pagehide'));overlay.remove()},addEventListener:(...args)=>lifecycle.addEventListener(...args),
   setInterval:(...args)=>window.setInterval(...args),clearInterval:id=>window.clearInterval(id),setTimeout:(...args)=>window.setTimeout(...args),clearTimeout:id=>window.clearTimeout(id)};
""")
core=replace(core,"html{color-scheme:dark}body{margin:0;padding:18px;"," .eth-signal-body{color-scheme:dark;margin:0;padding:12px;")
core=replace(core,"alert('실시간 알림 독립창을 열 수 없습니다. 브라우저 팝업을 허용한 뒤 다시 눌러 주세요.');","alert('ETH 실시간 신호창을 열 수 없습니다. 다시 시도해 주세요.');")
# Chart history cache and forecast records use the dedicated parent ETH database.
core=section(core,'async function chartCacheRead(store,key){','function normalizeChartCacheBars(raw){',"""async function chartCacheRead(store,key){return ethMessage('cacheRead',{store,key})}
async function chartCacheWrite(store,row){await ethMessage('cacheWrite',{store,key:row.tf,value:row});return true}
""")
core=section(core,'async function readForecastVault(){','function forecastPrevious(n){',"""async function readForecastVault(){return ethMessage('forecastAll')}
function backupForecastRecord(n,current,previous=null){
 const task=forecastVaultWrites.catch(()=>{}).then(async()=>{
  const old=forecastVaultRows.get(n),prior=old?.current;
  if(prior&&localForecastRevision(prior)[0]>localForecastRevision(current)[0])return true;
  const history=Array.isArray(old?.history)?old.history.filter(v=>validateForecastSlot(v)&&v.snapshot):[];
  for(const v of [previous,prior])if(validateForecastSlot(v)&&v.snapshot&&JSON.stringify(v.snapshot)!==JSON.stringify(current.snapshot)&&!history.some(x=>JSON.stringify(x.snapshot)===JSON.stringify(v.snapshot)))history.unshift(v);
  const row={n,current,history:history.slice(0,5)};await ethMessage('forecastPut',{key:n,value:row});forecastVaultRows.set(n,row);return true;
 });
 forecastVaultWrites=task;task.then(()=>refreshForecastVaultUi(),e=>{forecastVaultError=String(e?.message||e);refreshForecastVaultUi()});return task;
}
""")
# In shadow-hosted quad panes, window-level capture events are retargeted.
# The composed path gives the actual originating canvas and keeps the ruler usable.
i=core.index('function priceMeasureStart(cv,repaint){')
j=core.index('function paintPriceMeasure(',i)
price=core[i:j].replace('e.target!==cv','(e.composedPath?.()[0]||e.target)!==cv').replace('e.target===cv','(e.composedPath?.()[0]||e.target)===cv')
core=core[:i]+price+core[j:]
core=replace(core,"win?.addEventListener('blur',clear);\n}\nfunction manualPatternDraftTitle", "win?.addEventListener('blur',clear);\n state.destroy=()=>{dispose();win?.removeEventListener('blur',clear)};\n}\nfunction manualPatternDraftTitle")
# Native IndexedDB never used for ETH, including retired-record migration.
core=section(core,'function openChartHistoryDb(){','async function chartCacheRead(store,key){',"function openChartHistoryDb(){return Promise.reject(Error('ETH 전용 저장 브리지'));}\n")
core=section(core,'function openForecastVault(){','async function readForecastVault(){',"function openForecastVault(){return Promise.reject(Error('ETH 전용 저장 브리지'));}\n")
# Remove the BTC startup that turns on its paper/real trade engines, alert
# engine, default automatic refresh/update, and private storage restoration.
a=core.index('setInterval(checkAppUpdate,60000);')
b=core.index('setInterval(()=>{\n  if(demo)return;',a)
btcStart=core[a:b]
assert 'restorePaperState();' in btcStart and 'initSignalAlerts();' in btcStart
core=core[:a]+"""document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
document.addEventListener('gesturechange',e=>e.preventDefault(),{passive:false});
document.addEventListener('gestureend',e=>e.preventDefault(),{passive:false});
document.addEventListener('dblclick',e=>{if(!e.target.closest('input,textarea,select'))e.preventDefault()},{passive:false});
const ethStrategyBtn=document.createElement('button');ethStrategyBtn.type='button';ethStrategyBtn.id='ethMainRmiStrategy';ethStrategyBtn.textContent='RMI 전략 ▾';ethStrategyBtn.style.cssText='width:auto;min-height:24px;font-size:11px;padding:3px 7px';$('chartIndicatorToggle').after(ethStrategyBtn);bindChartRmiStrategy(ethStrategyBtn);
initCandleDimensionMode();initForecastSlotChecks();initChartIndicatorControls();initDailyHistoryJump();initIntradayHistoryJump();initChartDateRangeTool();initChartTimeJump();initPatternComparison();initIndicatorPatternSearch();initLiveSignalMonitor();
const ethTfSaved=ethAnalysisStorage.getItem('hanine-eth-timeframe-v1');
if([...$('tf').options].some(x=>x.value===ethTfSaved)){$('tf').value=ethTfSaved;$('expandedChartTf').value=ethTfSaved;}
$('tf').addEventListener('change',()=>ethAnalysisStorage.setItem('hanine-eth-timeframe-v1',$('tf').value));
$('retry').onclick=()=>{void refresh();void tick();connectWs();};
render();const lastViewChartCacheTask=restoreChartHistoryCache();refresh();
setTimeout(()=>{Promise.resolve(lastViewChartCacheTask).then(()=>restoreLastVisibleScreen()).catch(e=>console.warn('ETH 화면 복구 실패',e))},350);
loadFx();tick();connectWs();updateFunding();updateDailyVolume();
setInterval(updateFunding,30000);setInterval(updateDailyVolume,60000);
setInterval(()=>{if(!$('oiPanel').hidden)updateOi()},60000);setInterval(renderFundingCountdown,1000);
setInterval(()=>{if(document.visibilityState==='visible'&&chartViewBars()?.length>=22)draw()},1000);setInterval(tick,2000);
void ethMessage('ready').catch(()=>{});
"""+core[b:]
# The final pre-existing interval includes an unreachable demo branch, but
# its real branch is kept for periodic read-only OHLC refresh.
core=symbol(core).replace('hanine-forecast-backup','hanine-eth-forecast-backup')
# Distinguish trade events; even though isolated, never use the parent's event name.
core=core.replace("'btc:live-trade-price'","'eth:analysis-trade-price'").replace("'btc:comparison-order-trade-price'","'eth:analysis-comparison-price'")
# Validate inbound WebSocket and REST quote symbols.
core=replace(core,'const d=JSON.parse(e.data);\n        const p=Number(d.p)',"const d=JSON.parse(e.data);if(d.s!=='ETHUSDT')return;\n        const p=Number(d.p)")
core=replace(core,'let d=await r.json(),p=Number(d.price);if(!(p>0))','let d=await r.json(),p=Number(d.price);if(d.symbol!==\'ETHUSDT\'||!(p>0))')
# No synthetic DEMO replay or paper processing. All candle generation is the
# same genuine public market engine with ETH symbol and launch date.
# Restore the original desktop input handlers and chart toolbar without
# restoring any of the real-trading settings or account code in that script.
pc=next(m[1] for m in scripts if 'function fitDesktopPlot()' in m[1] and 'function startMouseDrag(event)' in m[1])
pc=pc[pc.index('  let hoverFrame = 0;'):pc.rindex('})();')]
desktop_prefix="""(()=> {
 const page=$('page-chart'),plot=$('combinedChart'),tablet=hanineIpadDevice();
 const desktop=document.documentElement.id==='hanine-windows'||hanineWindowsHost()||tablet||matchMedia('(any-pointer:fine)').matches;
 if(desktop){
  document.documentElement.id='hanine-windows';
  document.documentElement.classList.toggle('hanine-ipad-desktop',tablet||document.documentElement.classList.contains('hanine-ipad-desktop'));
  const strategy=page.querySelector('.auto-panel');
  const toolbar=document.createElement('div');toolbar.className='pc-strategy-tools';strategy.before(toolbar);
  const actions=document.createElement('div');actions.className='pc-chart-actions';
  actions.append($('zoomIn'),$('zoomOut'),$('latest'),$('expandChartBtn'),$('ethMainRmiStrategy'),$('liveSignalPanelOpen'));
  toolbar.append(strategy,actions);
  function fitDesktopPlot(){
   if(!page.classList.contains('active')||!page.contains(plot)||document.body.classList.contains('chart-focus-mode'))return;
   if(innerWidth<=800&&!tablet)return;
   const height=Math.max(150,Math.floor(innerHeight-plot.getBoundingClientRect().top-5));
   const value=height+'px';
   page.parentElement.style.setProperty('--pc-order-reserve','0px');
   if(plot.style.getPropertyValue('--pc-plot-height')===value)return;
   plot.style.setProperty('--pc-plot-height',value);requestAnimationFrame(()=>{draw();drawRmi()});
  }
  let fitFrame=0;const schedule=()=>{if(!fitFrame)fitFrame=requestAnimationFrame(()=>{fitFrame=0;fitDesktopPlot()});};
  const observer=new ResizeObserver(schedule);
  for(const el of [document.querySelector('.app-header'),...page.children])if(el&&!el.contains(plot))observer.observe(el);
  window.addEventListener('resize',schedule);new MutationObserver(schedule).observe(page,{attributes:true,attributeFilter:['class']});schedule();
 }
 // Register mouse controls regardless of OS. Touch handlers remain original.
"""
# ordinary indicator hovering now has the same synchronized crosshair as the
# price pane. A separate transient guide preserves the existing axis-hold guide.
pc=section(pc,'  let manualIndicatorHover=false;',"  chartHoverLabel.addEventListener('pointerenter'","""  let manualIndicatorHover=false;
  function clearManualIndicatorHover(){
    if(!manualIndicatorHover)return;
    manualIndicatorHover=false;ethIndicatorPointerGuide=null;clearHover();
    drawRmi();
  }
  rmiCanvas.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse'||event.buttons||indicatorInspect||rmiAxisDrag||dateRangeMode||drawingTool||drawingEditing)return;
    const rect=rmiCanvas.getBoundingClientRect(),pw=Math.max(1,rect.width-80),x=event.clientX-rect.left,y=event.clientY-rect.top;
    if(x<0||x>=pw||y<0||y>=rect.height){clearManualIndicatorHover();return;}
    if(chartIndicators.rmi===false&&chartIndicators.disparity===false){clearManualIndicatorHover();return;}
    const split=Math.max(31,Math.min(rect.height-23,Math.round(rect.height*rmiDisparityRatio)));
    const zone=chartIndicators.rmi===false?'disparity':chartIndicators.disparity===false?'rmi':y<split?'rmi':'disparity';
    manualIndicatorHover=true;cancelPendingHover();
    hoverFrame=requestAnimationFrame(()=>{
     hoverFrame=0;if(!manualIndicatorHover||dateRangeMode||drawingTool||drawingEditing||indicatorInspect||rmiAxisDrag)return;
     ethIndicatorPointerGuide={zone,y};indicatorInspectAt(event.clientX);
    });
  });
  rmiCanvas.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse')clearManualIndicatorHover()});
  rmiCanvas.addEventListener('pointerdown',()=>{manualIndicatorHover=false;ethIndicatorPointerGuide=null;cancelPendingHover()});
  window.addEventListener('blur',clearManualIndicatorHover);
""")
# Clear the indicator cursor before switching to price hover; all main price
# wheel, hover, drag and axis behavior below is copied from BTC.
pc=pc.replace("    const {clientX,clientY} = event;","    ethIndicatorPointerGuide=null;manualIndicatorHover=false;\n    const {clientX,clientY} = event;",1)
core=replace(core,'let indicatorAxisGuide=null;','let ethIndicatorPointerGuide=null;\nlet indicatorAxisGuide=null;')
core=replace(core,'if(indicatorAxisGuide){\n  const guide=indicatorAxisGuide,zone=guide.zone;','if(indicatorAxisGuide||(!dualRenderScope&&ethIndicatorPointerGuide)){\n  const guide=(!dualRenderScope&&ethIndicatorPointerGuide)||indicatorAxisGuide,zone=guide.zone;')
pc=desktop_prefix+pc+'\n})();'
# The original 2-way chart and original 4-way analysis engine, with private
# order footer and account/socket wiring removed. The quad uses a same-frame
# overlay with a shadow root instead of breaking ETH's opaque sandbox.
dualSource=next(m[1] for m in scripts if '(function initDualLiveChart(){' in m[1])
dual=dualSource[dualSource.index('(function initDualLiveChart(){'):dualSource.index('(function initQuadWindow(){')]
quad=dualSource[dualSource.index('(function initQuadWindow(){'):]
quad=replace(quad,"button.textContent='4분할 차트';","button.id='quadChartToggle';button.textContent='4분할 차트';")
quad=replace(quad," if(popup&&!popup.closed){popup.focus();return;}"," if(popup&&!popup.closed){popup.focus();return;}")
quad=section(quad," const win=window.open('about:blank','hanineQuadChart'"," const css=doc.createElement('style');", """ const overlay=document.createElement('section');overlay.id='ethQuadOverlay';overlay.setAttribute('aria-label','ETH 4분할 분석 차트');
 overlay.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#080f19;overflow:hidden';
 const shadow=overlay.attachShadow({mode:'open'});document.body.append(overlay);
 const body=document.createElement('div');body.className='eth-quad-body';shadow.append(body);
 let closed=false;const lifecycle=new EventTarget(),controller=new AbortController(),signal=controller.signal;
 const doc={createElement:tag=>document.createElement(tag),createTextNode:t=>document.createTextNode(t),body,head:shadow,
  get hidden(){return document.hidden},
  addEventListener:(name,fn,opts)=>document.addEventListener(name,fn,{...(typeof opts==='object'?opts:{capture:!!opts}),signal}),
  removeEventListener:(...args)=>document.removeEventListener(...args)};
 const win={document:doc,devicePixelRatio:window.devicePixelRatio,get closed(){return closed},focus:()=>overlay.focus(),
  setTimeout:(...args)=>window.setTimeout(...args),clearTimeout:id=>window.clearTimeout(id),
  setInterval:(...args)=>window.setInterval(...args),clearInterval:id=>window.clearInterval(id),
  addEventListener:(name,fn,opts)=>name==='pagehide'?lifecycle.addEventListener(name,fn,opts):window.addEventListener(name,fn,{...(typeof opts==='object'?opts:{capture:!!opts}),signal}),
  removeEventListener:(name,fn,opts)=>name==='pagehide'?lifecycle.removeEventListener(name,fn,opts):window.removeEventListener(name,fn,opts)};
 function closeQuad(){
  if(closed)return;closed=true;for(const canvas of shadow.querySelectorAll('.quad-price')){priceMeasureExit(canvas,false);canvas.manualPatternGuide?.destroy?.();}lifecycle.dispatchEvent(new Event('pagehide'));controller.abort();overlay.remove();button.focus();
 }
 window.addEventListener('pagehide',closeQuad,{once:true,signal});
 popup=win;clearInterval(refresh);
 """)
quad=replace(quad,'body{margin:0;background:#080f19',' .eth-quad-body{margin:0;background:#080f19')
quad=section(quad,"doc.head.append(css);const orderCss="," const root=doc.createElement('main');","doc.head.append(css);\n")
quad=section(quad," const controls=[['long','롱 진입']"," const strategy=doc.createElement('button');",""" const close=doc.createElement('button');close.type='button';close.textContent='4분할 닫기';close.onclick=closeQuad;trade.append(close);
 const status=doc.createElement('strong');status.textContent='ETHUSDT · 4분할 분석 전용';trade.append(status);
""")
quad=section(quad," let quadQuoteSocket=null"," const paints=['5m'","")
quad=quad.replace("const originals=[...source.querySelectorAll('input,select,button')],copies=", "const originals=[...source.querySelectorAll('input,select,button')],copies=")
# Exclude BTC-specific chart options from the cloned quad indicator menu.
quad=replace(quad,"clone.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));","clone.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));")
quad=replace(quad,"const o=originals[i];if(el.type==='file')","const o=originals[i];if(['dominanceChartToggle','chartPositionLevelVisibility','chartReservedProtection'].includes(o.id)){el.closest('label')?.remove();el.remove();return;}if(el.type==='file')")
# Original date/price, pattern, mini chart, layout and all per-pane controls stay intact.
full=[m[1] for m in scripts if 'html.classList.toggle(\'ipad-main-fullscreen\'' in m[1] or 'const root=document.getElementById("patternCompare"),btn=' in m[1]]
assert len(full)==2
# Retain styles and DOM, remove unrelated external scripts and inline engines.
# Core and supplemental display scripts are then embedded directly under CSP.
html=src[:scripts[0].start()]+''.join(src[scripts[i].end():scripts[i+1].start()] for i in range(len(scripts)-1))+src[scripts[-1].end():]
html=symbol(html)
html=html.replace('BTC 차트 확대 화면','ETH 차트 확대 화면').replace('BTC 현물 비교','ETH 현물 비교').replace('한이네프로그램 ETHUSDT 거래 터미널','한이네프로그램 ETHUSDT 분석 전용').replace('<title>한이네프로그램</title>','<title>한이네 · ETHUSDT 분석</title>')
# Not a standalone PWA (no BTC manifest, worker or icon installation).
html=re.sub(r'<link rel="(?:manifest|apple-touch-icon)"[^>]*>','',html)
html=replace(html,'<head>','''<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src https://fapi.binance.com https://data-api.binance.vision https://data.binance.vision https://open.er-api.com wss://fstream.binance.com; font-src data:; object-src 'none'; base-uri 'none'; form-action 'none'">''')
# Source page has all DOM nodes because the shared chart runtime addresses
# some hidden elements. Keep them inaccessible with CSS + inert.
css="""<style id="ethAnalysisOnlyCss">
 html,body{width:100%;height:100%;margin:0}
 body #tradeBar,body #entrySheet,body .account-strip,body .bottom-nav,body #page-position,body #page-history,body #page-liquidation,body #page-settings,
 body #autoPaperQuickToggle,body #autoPaperToggle,body #autoPaperSettings,body #pcSignalTradingPanel,body #aiEntryToggle,body #aiEntryDetails,body .hanine-premium-wrap,body #optionsExpiryOpen,body #cmeGapTools,body #chartPositionLevelVisibility,
 body #patternEntryOpen,body #patternMainLong,body #patternMainShort,body #patternCompareEntryModal,body #patternMainEntryBackdrop,body #chartPriceOrderChoice,body #chartCrosshairPriceTap,body #quickSwitchDialog,
 body #realAccountPanel,body #quickSwitchModal,body #focusPnlStrip,body #expandedChartBalance,body #dominanceChartToggle,body #liveSignalOpen,body #averageCalcOpen,body #fxCalcOpen,body #chartReservedProtection{display:none!important;visibility:hidden!important;pointer-events:none!important}
 body:not(.chart-focus-mode) main{padding-bottom:4px!important;min-height:0!important}
 body:not(.chart-focus-mode) #page-chart{padding-bottom:0!important}
 body header.app-header{position:relative!important;min-height:36px!important;height:auto!important;padding:4px 9px!important}
 #ethAnalysisTag{font-size:12px;font-weight:700;color:#83e4d7;padding-left:5px}
 body #settingsTop{display:inline-flex!important}
 body label:has(#dominanceChartToggle),body label:has(#chartPositionLevelVisibility),body label:has(#chartReservedProtection){display:none!important}
 #hanine-windows #page-chart .pc-chart-actions #ethMainRmiStrategy{width:auto!important;min-width:80px;padding:0 8px;font-size:12px!important}
 #hanine-windows #page-chart>.pc-strategy-tools{display:flex!important;flex-wrap:wrap}
 #hanine-windows #page-chart .pc-chart-actions{flex-wrap:wrap}
 
 #ethAnalysisStorageNote{font-size:10px;color:#9fb9d1;margin-left:5px}
 </style>"""
html=replace(html,'</head>',css+'</head>')
html=html.replace('시간봉별 실시간 롱·숏 신호 독립창','시간봉별 ETH 실시간 롱·숏 신호 분석창')
html=replace(html,'<header class="app-header"><div class="hanine-header-market">','<header class="app-header"><div class="hanine-header-market"><strong id="ethAnalysisTag">ETHUSDT · 분석 전용</strong>')
# Mark trade and unrelated menu elements inert before running any JS.
blocked=['tradeBar','entrySheet','page-position','page-history','page-liquidation','page-settings','patternCompareEntryModal','patternMainEntryBackdrop','chartPriceOrderChoice','chartCrosshairPriceTap','autoPaperQuickToggle','autoPaperToggle','autoPaperSettings','optionsExpiryOpen','cmeGapTools','chartPositionLevelVisibility','patternMainLong','patternMainShort']
for id in blocked:html=re.sub(r'(\bid="'+id+r'")',r'\1 inert',html,count=1)
# Use only display modules checked to have no credentials/order/storage sharing.
external=[]
for name in ['market-stats-stream.js','daily-convergence-forecast.js','six-d-webgl-chart.js']:
 f=Path('eth-source-'+name)
 if not f.exists():f=Path(name)
 external.append(symbol(f.read_text()))
boot=Path('eth-analysis-boot.js').read_text()
# Keep the same allowed key list in both ends of the bridge.
host=Path('eth-analysis-host.js').read_text()
allow=host[host.index('const chartKeys='):host.index('const tfs=')]
boot=replace(boot,'const ethAnalysisStorage={',allow+"\nconst ethAnalysisStorage={")
boot=boot.replace("k=String(k);v=String(v);ethValues.set(k,v);","k=String(k);if(!allowedKey(k))return;v=String(v);ethValues.set(k,v);").replace("k=String(k);ethValues.delete(k);","k=String(k);if(!allowedKey(k))return;ethValues.delete(k);")
# Core UI mode detection normally comes from the original runtime; don't let
# desktop popup handling cross the isolation boundary.
finish="""(()=>{const selectors=['#tradeBar','#entrySheet','#page-position','#page-history','#page-liquidation','#page-settings','#patternCompareEntryModal','#patternMainEntryBackdrop','#chartPriceOrderChoice','#chartCrosshairPriceTap'];for(const sel of selectors){const el=document.querySelector(sel);if(el)el.inert=true;}for(const el of document.querySelectorAll('#patternCompare button')){if(/예약진입|예약 진입|실전 진입|롱 진입|숏 진입/.test(el.textContent)){el.hidden=true;el.inert=true;el.style.display='none';}}})();"""
# New comparison indicator layout uses this pure geometry helper in BTC.
layout=re.search(r'function dominancePanelLayout\(height,splits\)\{.*?\n\}',src,re.S)
assert layout
all_scripts=[boot,symbol(Path('chart-notes.js').read_text()),layout[0]+'\n'+core,*external,symbol(pc),*map(symbol,full),symbol(dual),symbol(quad),finish]
for script in all_scripts:assert '</script>' not in script.lower()
html=replace(html,'</body>','<!--ETH_ANALYSIS_BOOT_SEED-->'+'\n'.join('<script>'+x+'</script>' for x in all_scripts)+'</body>')
output.write_text(html)
print(output,len(html),'chars')
