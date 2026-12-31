"""Build the public MAGMA frame from the current main chart and its sandbox builder."""
from pathlib import Path
import re, subprocess, sys, tempfile

with tempfile.TemporaryDirectory() as d:
    src=Path(d)/'chart.html'
    subprocess.run([sys.executable,'eth-analysis-build.py','index.html',str(src)],check=True)
    s=src.read_text()

def cut(start,end,body=''):
    global s
    i=s.index(start)
    s=s[:i]+body+s[s.index(end,i):]

# Limit chart history to the MAGMA futures contract.
cut('// The first futures contract launched','    const before=candles',"""if(earliest>FUTURES_DAILY_START)throw Error('선물 일봉 시작 구간 미조회');
""")
cut("  const spot=await fetchPeriod(","  // Search dropdown")
s=s.replace('mergeDailyCandles(spot,mergeDailyCandles(future,candles[tf]))','mergeDailyCandles(future,candles[tf])')
s=s.replace("hasFutures?'ETHUSDT · 2019-11-28 이전 현물 / 이후 선물':'ETHUSDT 현물 · 선물 상장 이전'","'MAGMAUSDT 선물'")
s=s.replace('ETH','MAGMA').replace('ethusdt','magmausdt').replace('hanine-eth-','hanine-magma-').replace('이더리움','마그마')
s=re.sub(r'Date.UTC\((?:2017,\d+,\d+|2019,10,28)\)','Date.UTC(2025,11,31)',s)
s=s.replace('2017년 8월','2025년 12월').replace('2019-11-28','2025-12-31').replace('2017','2025').replace('2019','2025')
for text in ('현물·선물','현물+선물','현물 / 선물','현물/선물','현물(2025년부터) 및 선물'):
    s=s.replace(text,'선물')
s=s.replace('2025 현물','2025 선물')
s=s.replace('return Date.UTC(year,month-months,Math.min(date.getUTCDate(),lastDay));','return Math.max(FUTURES_DAILY_START,Date.UTC(year,month-months,Math.min(date.getUTCDate(),lastDay)));')
# Use sub-cent precision in price labels, drawings and viewport padding only.
s=re.sub(r"('en-US',\{(?:minimumFractionDigits:[12],)?maximumFractionDigits:)[12](?=\})",r'\g<1>6',s)

s=s.replace('Math.round(value*10)/10; // MAGMAUSDT 0.1 display only','Math.round(value*1e6)/1e6;')
for expr in ['price','p','(hi-(y-4)/(ph-8)*(hi-lo))','v.o','v.h','v.l','v.c']:
    s=s.replace(expr+'.toFixed(2)',expr+'.toFixed(6)')
for term in ['(topPrice-bottom)','(high-low)','(hi-lo)','base.hi-base.lo','(base.hi-base.lo)','view.priceBaselineRange','hi-lo','slow','previous','safeAtr','risk','Math.max(last.c']:
    s=re.sub(r'Math.max\((?:1|2|10|\.1|\.01),'+re.escape(term),'Math.max(1e-6,'+term,s)
# Enable the same pattern engine and its preferences inside the chart sandbox.
patterns=Path('price-patterns.js').read_text().replace('localStorage','ethAnalysisStorage')
keys="'hanine.price-patterns.v1','hanine.long-channel-lines.v1','hanine.elliott.v1','hanine.auto-trend.v1',"
s=s.replace('const chartKeys=new Set([','const chartKeys=new Set(['+keys)
anchor='<script>function dominancePanelLayout'
assert s.count(anchor)==1
s=s.replace(anchor,'<script>'+patterns+'</script>\n'+anchor)
assert s.count('<!--MAGMA_ANALYSIS_BOOT_SEED-->')==1
assert not any(term in s for term in ('BTCUSDT','ETHUSDT','btcusdt','ethusdt','/fapi/v1/order','live-manual-orders.js','localStorage','<script src='))
# Short monthly history can still be charted before indicators warm up.
s=s.replace("($('tf').value==='30s'?1:22)", "(['30s','1s','1M'].includes($('tf').value)?1:22)")
s=s.replace("existing?.length>=22&&target","existing?.length>=(tf==='1M'?1:22)&&target")
s=s.replace("bars.length<22||!bars.some","bars.length<(tf==='1M'?1:22)||!bars.some")
s=s.replace("if(dualPinIndex(a,tf,pinTime)>=0&&a.length>=22)","if(dualPinIndex(a,tf,pinTime)>=0&&a.length>=(tf==='1M'?1:22))")
s=s.replace("bars.length<22||dualPinIndex","bars.length<(tf==='1M'?1:22)||dualPinIndex")
s=s.replace("for(let i=0;i<5;i++){let p=lo+(hi-lo)*i,yy=y(p)","for(let i=0;i<5;i++){let p=lo+(hi-lo)*i/4,yy=y(p)")
s=s.replace('MAGMAUSDT · 분석 전용','MAGMAUSDT · 무기한 선물')
# The 1s chart uses the same futures trade tape, including historical paging.
s=s.replace("addFuturesThirtyTrade(buckets,time,price,qty){","addFuturesThirtyTrade(buckets,time,price,qty,tf='30s'){").replace("const t=candleOpenTime('30s',time),bar=buckets.get(t);","const t=candleOpenTime(tf,time),bar=buckets.get(t);")
s=s.replace('async function fetchFuturesThirtyRange(start,end){',"async function fetchFuturesThirtyRange(start,end,tf='30s'){").replace('addFuturesThirtyTrade(buckets,+row.T,+row.p,+row.q);','addFuturesThirtyTrade(buckets,+row.T,+row.p,+row.q,tf);')
cut('  const last=spotSecondBars.at(-1)?.t;', ' }catch(e){',"""  const end=Date.now(),start=Math.max(Math.floor(end/1000)*1000-600000,(spotSecondBars.at(-1)?.t||0)-2000);
  const next=await fetchFuturesThirtyRange(start,end,'1s');
  if(!next.length)return;
  if(!spotSecondBars.length)resetStableChartScale();
  spotSecondBars=mergeDailyCandles(spotSecondBars,next).slice(-5000);
  spotSecondStatus='선물 1초봉 · 실제 체결 기준';
""")
s=s.replace('setInterval(()=>void refreshSpotSecondChart(),1000);','setInterval(()=>void refreshSpotSecondChart(),10000);')
s=s.replace('if(p>0)applyLiveTrade(p,time);',"""if(p>0&&isSpotSecondsTf()&&!chartJumpSegment&&d.q>0){
          const t=candleOpenTime('1s',time),prev=spotSecondBars.at(-1);
          if(!prev||t>=prev.t){
            const bucket=new Map();
            if(t===prev?.t)bucket.set(t,prev);
            addFuturesThirtyTrade(bucket,time,p,+d.q,'1s');
            if(t!==prev?.t)spotSecondBars.push(bucket.get(t));
            if(spotSecondBars.length>5000)spotSecondBars.shift();
          }
        }
        if(p>0)applyLiveTrade(p,time);""")
s=s.replace('spotSecondBars=mergeDailyCandles(spotSecondBars,next).slice(-5000);',"""const fresh=spotSecondBars.filter(b=>b.last>end||b.last>=(next.at(-1)?.last??end));
  spotSecondBars=mergeDailyCandles(mergeDailyCandles(spotSecondBars,next),fresh).slice(-5000);""")
for step in ['sourceStep','sourceDuration']:
    anchor="const url=endpoint+'?symbol=MAGMAUSDT&interval='+source+'&limit=1000'+"
    start=s.index(anchor,s.index('for(let cursor=Math.floor('+('start' if step=='sourceStep' else 'from')+'/'+step))
    s=s[:start]+"""if(isSpotSecondsTf(tf)){
       fetched.push(...await fetchFuturesThirtyRange(cursor,end,'1s'));
       cursor=end+"""+step+""";continue;
     }
     """+s[start:]
s=s.replace('현물 1초봉','선물 1초봉').replace('현물 · 1초봉','선물 · 1초봉').replace('1초 · 현물','1초 · 선물').replace('현물 초봉','선물 초봉')
# A movable readout tracks the selected candle on the same horizontal scale.
cut(" if (selected!==null && document.documentElement.id==='hanine-windows' && showDisparity) {"," if(showRmi){\n  ctx.fillStyle=pcReadout", """ if(selected!==null&&(showRmi||showDisparity)){
  const i=selected-metricOffset,guide=(selected-left+.5)*bw,labels=[];
  if(showRmi)labels.push(['RMI',values[i],'#ff9296','']);
  if(showDisparity)for(const [period,series,color] of [[20,d20,'#59eab8'],[50,d50,'#81baff'],[200,d200,'#ff9898']])
   labels.push(['이격 '+period,series[i],color,'%']);
  const line=Math.max(10,Math.min(15,Math.floor((h-12)/labels.length))),width=Math.min(116,pw);
  const leftX=Math.max(0,Math.min(pw-width,guide+width+8<=pw?guide+7:guide-width-7));
  ctx.save();ctx.fillStyle='rgba(5,13,25,.87)';ctx.fillRect(leftX,2,width,labels.length*line+6);
  ctx.font='bold '+Math.min(11,line-1)+'px sans-serif';
  labels.forEach(([k,value,color,suffix],j)=>{
    ctx.fillStyle=color;ctx.fillText(k+'  '+(Number.isFinite(value)?value.toFixed(2)+suffix:'—'),leftX+5,4+(j+1)*line,width-9);
  });ctx.restore();
 }
""")
s=s.replace("if(showRmi){\n  ctx.fillStyle=pcReadout","if(showRmi&&selected===null){\n  ctx.fillStyle=pcReadout")
s=s.replace("if(showDisparity){\n  ctx.font='9px sans-serif';ctx.fillStyle='#ed303c'","if(showDisparity&&selected===null){\n  ctx.font='9px sans-serif';ctx.fillStyle='#ed303c'")
Path('magma-analysis.html').write_text(s)
