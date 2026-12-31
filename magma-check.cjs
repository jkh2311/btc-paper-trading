const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const js=fs.readFileSync('live-manual-orders.js','utf8'),html=fs.readFileSync('magma-analysis.html','utf8');
const cut=(s,a,b)=>{let i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)};
const tests={fmt:String,window:{},document:{},console};
vm.createContext(tests);
vm.runInContext(cut(js,'function roundDown(','async function run(')+cut(js,"const symbol='MAGMAUSDT', infoPath",' window.openMagmaOrder='),tests);
const symbol='MAGMAUSDT',tickSize='0.0000100',cfg={status:'TRADING',contractType:'PERPETUAL',marginAsset:'USDT',symbol,filters:[
{filterType:'LOT_SIZE',minQty:'1',maxQty:'1000000',stepSize:'1'},
{filterType:'MARKET_LOT_SIZE',minQty:'1',maxQty:'500000',stepSize:'1'},
{filterType:'PRICE_FILTER',tickSize,minPrice:'0.00001',maxPrice:10000},{filterType:'MIN_NOTIONAL',notional:5}]};
const f=tests.magmaRules({symbols:[cfg]});
for(const status of ['PENDING_TRADING','SETTLING','CLOSED'])assert.throws(()=>tests.magmaRules({symbols:[{...cfg,status}]}));
assert.throws(()=>tests.magmaRules({symbols:[{...cfg,symbol:'BTCUSDT'}]}));
const s={lev:5,bid:.05649,ask:.0565,available:1000,live:[],open:[],f};
for(const dual of [true,false])for(const side of ['LONG','SHORT'])for(const type of ['GTX','MARKET','GTC']){
 const buy=side==='LONG',price=buy?s.bid:s.ask,v={price,type,direct:100};
 const a=tests.magmaEntry({...s,dual},side,v),o=a.order;
 assert.equal(o.symbol,symbol);assert.equal(o.side,buy?'BUY':'SELL');assert.equal(o.positionSide,dual?side:'BOTH');
 assert(a.margin<=100&&a.margin>99.97);
 if(type==='GTX')assert.throws(()=>tests.magmaEntry({...s,dual},side,{...v,price:buy?s.ask:s.bid}));
 assert.throws(()=>tests.magmaEntry({...s,dual},side,{...v,direct:1001}));
 assert.throws(()=>tests.magmaEntry({...s,dual},side,{...v,direct:0}));
 const p={positionSide:o.positionSide,positionAmt:buy?'90':'-90',entryPrice:price,positionInitialMargin:1};
 const c=tests.magmaClose({...s,dual,live:[p]},p);
 assert.equal(c.side,buy?'SELL':'BUY');assert.equal(c.symbol,symbol);assert.equal(c.reduceOnly,dual?undefined:'true');
 assert.throws(()=>tests.magmaClose({...s,dual,live:[]},p));
 if(!dual)assert.throws(()=>tests.magmaEntry({...s,dual,live:[p]},buy?'SHORT':'LONG',{...v,type:'MARKET'}));
 const stage={...v,direct:null,pct:15,count:7};
 assert(tests.magmaEntry({...s,dual},side,stage).order.quantity>0);
 assert.throws(()=>tests.magmaEntry({...s,dual},side,stage,7));
}
console.log('12 entry routes, market rules, limits, stage caps, reverse and close checks passed');
let scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
new vm.Script(scripts.join('\n;\n'));
const w={document:{getElementById:()=>null,baseURI:'https://example.com'},addEventListener(){},WebSocket:class{},fetch(){},URL,Headers,console};
w.window=w;vm.createContext(w);vm.runInContext(scripts[0],w);
for(const [sym,ok] of [['MAGMAUSDT',true],['BTCUSDT',false],['ETHUSDT',false]]){
 assert.equal(w.ethAllowedRead('https://fapi.binance.com/fapi/v1/klines?symbol='+sym),ok);
 assert.equal(w.ethAllowedSocket('wss://fstream.binance.com/public/ws/'+sym.toLowerCase()+'@trade'),ok);
}
assert(!w.ethAllowedRead('https://fapi.binance.com/fapi/v1/order?symbol=MAGMAUSDT',{method:'POST'}));
vm.runInContext(cut(html,'function candleOpenTime(','function nextCandleTime(')+cut(html,'function addFuturesThirtyTrade(','function futuresThirtyDayKey(')+cut(html,'function fitMainChartVisiblePriceRange(','/* Experimental')+";const candleDuration={'1s':1000,'30s':30000};let verticalZoom=1,verticalPan=0;"+html.match(/const fmt=n=>[^;]+;/)[0]+'this.display=fmt;',w);
const buckets=new Map();
for(const [time,p] of [[1001,.05651],[1100,.05649],[2001,.05650]])w.addFuturesThirtyTrade(buckets,time,p,100,'1s');
assert.equal(buckets.size,2);assert.equal(buckets.get(1000).c,.05649);
const range={};w.fitMainChartVisiblePriceRange(range,[...buckets.values()],true);
assert(range.hi-range.lo<.0001);assert.equal(w.display(.05649),'0.05649');
const texts=[];
vm.runInNewContext(cut(html,' if(selected!==null&&(showRmi||showDisparity)){',' if(showRmi&&selected===null)'),{selected:2,metricOffset:1,showDisparity:true,showRmi:true,left:0,bw:10,pw:300,h:100,values:[0,42],d20:[0,-2],d50:[0,4],d200:[0,.3],ctx:{save(){},restore(){},fillRect(){},fillText(t){texts.push(t)}}});
assert.deepEqual(texts,['RMI  42.00','이격 20  -2.00%','이격 50  4.00%','이격 200  0.30%']);
console.log('isolated quote routes, sub-cent scale, OHLC, candle readout passed')
// Synthetic brackets, not hard-coded product settings.
vm.runInContext(cut(js,'const liqNum=','const liqMoney=')+cut(js,'function liqBrackets(','function liqActive()'),tests);
const sample=[{symbol:'BTCUSDT',brackets:[]},{symbol,brackets:[{notionalFloor:0,notionalCap:5000,maintMarginRatio:.01,cum:0},{notionalFloor:5000,notionalCap:50000,maintMarginRatio:.025,cum:75}]}];
const risk={tiers:tests.liqBrackets(sample,symbol)};
assert.throws(()=>tests.liqBrackets(sample,'BTCUSDT'));
const screen={...s,dual:true,marginType:'CROSSED',lev:15,available:207.27658694,bid:4.4552,ask:4.45714,account:{assets:[{asset:'USDT',crossWalletBalance:207.27658694}],positions:[]}};
const entry=(s,side,m=200)=>tests.magmaEntry(s,side,{direct:m,type:'GTX',price:side==='LONG'?s.bid:s.ask});
const approx=(x,p)=>assert(Math.abs(parseFloat(x.value)-p)<.000006,JSON.stringify(x));
for(const side of ['LONG','SHORT']){
 const sign=side==='LONG'?1:-1;
 const x=entry(screen,side);
 assert.equal(x.order.quantity,'673');
 for(const n of [100,200]){
  const trade=entry(screen,side,n),q=+trade.order.quantity;
  const est=tests.magmaEstimate(screen,side,trade,risk);
  approx(est,(trade.price-sign*screen.available/q)/(1-sign*.01));
  const isolated={...screen,marginType:'ISOLATED'};
  approx(tests.magmaEstimate(isolated,side,trade,risk),trade.price*(1-sign/15)/(1-sign*.01));
 }
 const p={symbol,positionSide:side,positionAmt:String(sign*750),entryPrice:x.price,isolatedWallet:230};
 const combined={...screen,live:[p],account:{...screen.account,positions:[p]}};
 approx(tests.magmaEstimate(combined,side,x,risk),(x.price-sign*(screen.available+75)/1423)/(1-sign*.025));
 approx(tests.magmaEstimate({...combined,marginType:'ISOLATED'},side,x,risk),(x.price-sign*(230+x.margin+75)/1423)/(1-sign*.025));
 const other={symbol:'BTCUSDT',positionAmt:.04,unrealizedProfit:-30,isolatedWallet:0,maintMargin:10};
 approx(tests.magmaEstimate({...screen,account:{...screen.account,positions:[other]}},side,x,risk),(x.price-sign*(screen.available-40)/673)/(1-sign*.01));
 assert.equal(tests.magmaEstimate(screen,side,x,{error:'test'}).value,'산정 불가');
 assert.equal(tests.magmaEstimate({...screen,live:[p]},side,x,risk).value,'산정 불가');
}
console.log('MAGMA 15x 200 USDT 673 qty, cross, isolated, both directions, tiers, missing data OK')
