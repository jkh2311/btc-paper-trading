/* Isolated public ETH analysis runtime. No native BTC storage, credentials, signed
 * requests, private websocket streams, cross-frame DOM access or order bridge. */
'use strict';
const ethSeed=(()=>{try{return JSON.parse(document.getElementById('ethAnalysisSeed')?.textContent||'{}')}catch(_){return {}}})();
if(ethSeed.desktop)document.documentElement.id='hanine-windows';if(ethSeed.ipad)document.documentElement.classList.add('hanine-ipad-desktop');
const ethToken=typeof ethSeed.token==='string'?ethSeed.token:'';
const ethValues=new Map(Object.entries(ethSeed.values||{}).filter(([k,v])=>typeof v==='string'));
const ETH_PENDING=new Map();let ethRequest=0;
function ethMessage(op,details={}){
 if(!ethToken||window.parent===window)return Promise.reject(Error('메인 ETH 분석 화면에서 열어 주세요.'));
 const id=String(++ethRequest);
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{ETH_PENDING.delete(id);reject(Error('ETH 저장 응답 시간 초과'))},12000);
  ETH_PENDING.set(id,{resolve,reject,timer});
  window.parent.postMessage({channel:'hanine-eth-analysis',token:ethToken,id,op,...details},'*');
 });
}
window.addEventListener('message',e=>{
 const m=e.data;if(e.source!==window.parent||!m||m.channel!=='hanine-eth-analysis'||m.token!==ethToken||typeof m.id!=='string')return;
 const p=ETH_PENDING.get(m.id);if(!p)return;ETH_PENDING.delete(m.id);clearTimeout(p.timer);
 if(m.ok)p.resolve(m.value);else p.reject(Error(m.value||'ETH 저장 불가'));
});
const ethAnalysisStorage={
 get length(){return ethValues.size},key(i){return [...ethValues.keys()][i]??null},
 getItem(k){return ethValues.get(String(k))??null},
 setItem(k,v){k=String(k);v=String(v);ethValues.set(k,v);void ethMessage('set',{key:k,value:v}).catch(()=>{});},
 removeItem(k){k=String(k);ethValues.delete(k);void ethMessage('remove',{key:k}).catch(()=>{});}
};
const ethPublicFetch=window.fetch.bind(window);
const ethFuturesPaths=new Set(['/fapi/v1/klines','/fapi/v1/ticker/price','/fapi/v1/premiumIndex','/fapi/v1/aggTrades','/fapi/v1/openInterest','/futures/data/openInterestHist','/fapi/v1/ticker/bookTicker']);
function ethAllowedRead(raw,options={}){
 let u;try{u=new URL(raw,document.baseURI)}catch(_){return false}
 if(u.protocol!=='https:'||u.username||u.password||(options.method&&String(options.method).toUpperCase()!=='GET')||options.body)return false;
 for(const k of ['signature','timestamp','apiKey','recvWindow'])if(u.searchParams.has(k))return false;
 if(options.headers&&new Headers(options.headers).has('X-MBX-APIKEY'))return false;
 if(u.hostname==='fapi.binance.com')return ethFuturesPaths.has(u.pathname)&&u.searchParams.getAll('symbol').length===1&&u.searchParams.get('symbol')==='ETHUSDT';
 if(u.hostname==='data-api.binance.vision')return u.pathname==='/api/v3/klines'&&u.searchParams.get('symbol')==='ETHUSDT';
 if(u.hostname==='data.binance.vision')return /^\/data\/futures\/um\/daily\/(?:aggTrades|metrics)\/ETHUSDT\/ETHUSDT-(?:aggTrades|metrics)-\d{4}-\d{2}-\d{2}\.zip$/.test(u.pathname);
 return u.hostname==='open.er-api.com'&&u.pathname==='/v6/latest/USD';
}
window.fetch=(raw,options={})=>ethAllowedRead(raw,options)?ethPublicFetch(raw,{...options,method:'GET',credentials:'omit',redirect:'error'}):Promise.reject(Error('ETH 분석 전용: 공개 시세 외 요청 차단'));
const EthNativeSocket=window.WebSocket;
function ethAllowedSocket(raw){
 let u;try{u=new URL(raw)}catch(_){return false}
 if(u.protocol!=='wss:'||u.hostname!=='fstream.binance.com'||u.username||u.password)return false;
 const valid=s=>/^ethusdt@(?:trade|aggTrade|markPrice@1s|kline_(?:1m|3m|5m|15m|30m|1h|2h|4h|6h|8h|12h|1d|1w|1M))$/.test(s);
 if(/^\/(?:public|market)\/ws\//.test(u.pathname))return !u.search&&valid(u.pathname.split('/').pop());
 return u.pathname==='/market/stream'&&u.searchParams.getAll('streams').length===1&&(u.searchParams.get('streams')||'').split('/').every(valid);
}
window.WebSocket=class EthReadOnlySocket extends EthNativeSocket{
 constructor(url,protocols){if(!ethAllowedSocket(url))throw Error('ETH 분석 전용: 비공개 소켓 차단');super(url,protocols);}
 send(){throw Error('ETH 분석 전용: 소켓 명령 전송 차단');}
};
