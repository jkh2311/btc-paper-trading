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
core=scripts[0][1]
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
core=replace(core,"function switchTab(name){","function switchTab(name){if(name!=='chart')return;")
core=replace(core,"$('settingsTop').onclick=()=>selectMenuTab('settings');","$('settingsTop').onclick=()=>$('chartIndicatorToggle').click();")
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
const ethStrategyBtn=document.createElement('button');ethStrategyBtn.type='button';ethStrategyBtn.textContent='RMI 전략 ▾';ethStrategyBtn.style.cssText='width:auto;min-height:24px;font-size:11px;padding:3px 7px';$('chartIndicatorToggle').after(ethStrategyBtn);bindChartRmiStrategy(ethStrategyBtn);
initCandleDimensionMode();initForecastSlotChecks();initChartIndicatorControls();initDailyHistoryJump();initIntradayHistoryJump();initChartDateRangeTool();initChartTimeJump();initPatternComparison();initIndicatorPatternSearch();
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
# Limit to the original display-only dual-chart engine and fullscreen helpers.
dual=next(m[1] for m in scripts if '(function initDualLiveChart(){' in m[1])
dual=dual[dual.index('(function initDualLiveChart(){'):dual.index('(function initQuadWindow(){')]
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
 body #realAccountPanel,body #liveSignalPanelOpen,body #quickSwitchModal,body #focusPnlStrip,body #expandedChartBalance,body #dominanceChartToggle,body #liveSignalOpen,body #averageCalcOpen,body #fxCalcOpen,body #quadChartToggle,body #chartReservedProtection{display:none!important;visibility:hidden!important;pointer-events:none!important}
 body:not(.chart-focus-mode) main{padding-bottom:4px!important;min-height:0!important}
 body:not(.chart-focus-mode) #page-chart{padding-bottom:0!important}
 body header.app-header{position:relative!important;min-height:36px!important;height:auto!important;padding:4px 9px!important}
 #ethAnalysisTag{font-size:12px;font-weight:700;color:#83e4d7;padding-left:5px}
 body #settingsTop{display:inline-flex!important}
 #ethAnalysisStorageNote{font-size:10px;color:#9fb9d1;margin-left:5px}
 </style>"""
html=replace(html,'</head>',css+'</head>')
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
all_scripts=[boot,core,*external,*map(symbol,full),symbol(dual),finish]
for script in all_scripts:assert '</script>' not in script.lower()
html=replace(html,'</body>','<!--ETH_ANALYSIS_BOOT_SEED-->'+'\n'.join('<script>'+x+'</script>' for x in all_scripts)+'</body>')
output.write_text(html)
print(output,len(html),'chars')
