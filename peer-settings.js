// Bidirectional settings synchronization: real edits win, not device startup.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const fields = ['hanineWakeLockEnabled','rmiSignalStrategy','paperPositionMode','autoMarketMode',
    'lev','stop','rr','fx','sizeMode','marginPct','pyramidEntryCount','autoMaxChasePct',
    'autoMaxPositions','autoDailyLossPct','autoCooldownMin'];
  const calculated = new Set(['lev','stop','rr','fx','sizeMode','marginPct','pyramidEntryCount']);
  const entryPolicyFields=['pcSignalAlignmentMode','pcSignalStrength','pcSignalMinuteException'];
  const slotKeys=['chartSlot1','chartSlot2','chartSlot3','chartSlot4'];
  const framedKeys=['chartForecast',...slotKeys];
  const chartKeys=['chartPrefs',...framedKeys];
  const optional=['pcSignalDirection','pcSignalOpposite','pcSignalTimeframe',...entryPolicyFields,'pcSignalOrderType',...chartKeys];
  const keys = [...fields,...optional,'quickSwitch','signalAlerts','priceAlerts'];
  const quickKey = 'hanine.quick-switch.preferences.v265';
  const status = message => { byId('peerStatus').textContent = message; };
  const equal = (a,b) => a===b||JSON.stringify(a) === JSON.stringify(b);
  // On first migration, prefer the existing PC chart over a default phone
  // chart. Later edits use the normal revision ordering.
  function newer(key,row,old){
    if(!old)return true;
    if(row[0]!==old[0])return row[0]>old[0];
    return chartKeys.includes(key)&&row[0]===1?row[1]<old[1]:row[1]>old[1];
  }

  function read(key) {
    if(key==='chartPrefs')return readChartPeerPrefs();
    if(key==='chartForecast')return readChartPeerForecast();
    if(slotKeys.includes(key))return readForecastSlot(Number(key.slice(-1)));
    if (key === 'quickSwitch') return JSON.parse(localStorage.getItem(quickKey) || '{"marginPct":95,"tpRoi":5,"slRoi":5}');
    if (key === 'signalAlerts') return signalAlertEnabled;
    if (key === 'priceAlerts') return priceAlertRows().map(({id,price}) => ({id,price:Number(price)}));
    const field = byId(key);
    return field.type === 'checkbox' ? field.checked : field.value;
  }

  function write(key,value,revision=null) {
    // Even equal payloads must retain the received slot's actual revision.
    if(slotKeys.includes(key))return applyForecastSlot(Number(key.slice(-1)),value,revision);
    if (equal(read(key),value)) return;
    if(key==='chartPrefs'){applyChartPeerPrefs(value);return;}
    if(key==='chartForecast'){applyChartPeerForecast(value);return;}
    if (key === 'signalAlerts') {
      if (typeof value !== 'boolean') throw Error();
      signalAlertEnabled = value;
      localStorage.setItem(SIGNAL_ALERT_KEY,JSON.stringify({enabled:value,lastKey:signalAlertLastKey}));
      renderSignalAlertStatus();
    } else if (key === 'priceAlerts') {
      if (!Array.isArray(value) || value.length > 10 || value.some(a => !a ||
        !/^[a-zA-Z0-9_-]{8,64}$/.test(a.id) || !Number.isFinite(a.price) || a.price<1000 || a.price>10000000)) throw Error();
      const current = priceAlertRows();
      priceAlertSave(value.map(({id,price}) => ({id,price,status:current.find(a=>a.id===id && Number(a.price)===price)?.status || 'armed'})));
      priceAlertRender();
    } else if (key === 'quickSwitch') {
      // Validate and save with the existing settings form, never an order button.
      for (const [id,prop] of [['quickSwitchMarginSetting','marginPct'],['quickSwitchTpSetting','tpRoi'],['quickSwitchSlSetting','slRoi']]) {
        if (!Number.isFinite(value?.[prop])) throw Error();
        byId(id).value = String(value[prop]);
      }
      byId('quickSwitchSettingsSave').click();
    } else {
      const field = byId(key);
      if (field.type === 'checkbox') {
        if (typeof value !== 'boolean') throw Error();
        field.checked = value;
      } else {
        if (typeof value !== 'string' || value.length>64) throw Error();
        if (field.options && !Array.from(field.options).some(o=>o.value===value)) throw Error();
        if (field.type==='number' && (!value.trim() || !Number.isFinite(Number(value)) ||
          (field.min && Number(value)<Number(field.min)) || (field.max && Number(value)>Number(field.max)))) throw Error();
        field.value = value;
      }
      if (calculated.has(key)) field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    }
    if (!equal(read(key),value)) throw Error();
  }

  const storageKey='hanine.settings-pair.v2';
  const enc=new TextEncoder(),dec=new TextDecoder();
  const relayKey='hanine.direct-sync.origin.v1';
  function validOrigin(value){
    const origin=value.trim().toLowerCase().replace(/\/$/,'');
    return /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+\.ts\.net$/.test(origin)?origin:'';
  }
  let relayOrigin=validOrigin(localStorage.getItem(relayKey)||'');
  const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  let pair=null,session=null,scanTimer,waitingForCode=false,hiddenAt=0;
  const HEARTBEAT_MS=20000,PEER_TIMEOUT_MS=65000,POLL_TIMEOUT_MS=40000;
  function saved(){
    try{localStorage.setItem(storageKey,JSON.stringify(pair));}
    catch(e){
      // Storage pressure must not break pairing or normal setting recovery.
      if(!framedKeys.some(k=>pair?.state[k]))throw e;
      const state=Object.fromEntries(Object.entries(pair.state).filter(([k])=>!framedKeys.includes(k)));
      localStorage.setItem(storageKey,JSON.stringify({...pair,state}));
    }
  }
  const exchange=byId('peerExchange'),input=byId('peerIn'),output=byId('peerOut');
  const relayRow=document.createElement('div');
  const relayLabel=document.createElement('label');
  const relayInput=document.createElement('input');
  relayInput.id='peerDirectOrigin';relayInput.type='url';relayInput.autocomplete='off';
  relayInput.placeholder='https://PC이름.tailnet이름.ts.net';
  relayInput.value=relayOrigin;relayInput.style.width='100%';
  relayLabel.htmlFor=relayInput.id;relayLabel.textContent='PC 직접통신 주소 (Tailscale HTTPS)';
  const relaySave=document.createElement('button');
  relaySave.type='button';relaySave.textContent='직접통신 주소 저장 / 재연결';
  relayRow.append(relayLabel,relayInput,relaySave);
  exchange.before(relayRow);
  relaySave.onclick=()=>{
    const origin=validOrigin(relayInput.value);
    if(!origin){status('Tailscale의 전체 HTTPS 주소(.ts.net)를 입력하세요.');return;}
    relayOrigin=origin;relayInput.value=origin;localStorage.setItem(relayKey,origin);
    controls();
    if(pair)void connect();else status('직접통신 주소 저장됨 · 휴대폰 연결 코드를 사용하세요.');
  };
  function controls(){
    const inviting=pair?.role==='phone';
    exchange.hidden=!inviting&&!waitingForCode;
    output.hidden=byId('peerCopy').hidden=output.labels[0].hidden=!inviting;
    input.hidden=byId('peerAccept').hidden=input.labels[0].hidden=!waitingForCode;
    output.value=inviting?pair.secret:'';
    const ipad=typeof hanineIpadDevice==='function'&&hanineIpadDevice();
    byId('peerPhone').disabled=!relayOrigin||!!pair||waitingForCode;
    byId('peerPc').disabled=byId('peerPhone').disabled;
    if(ipad){
      byId('peerPhone').textContent='아이패드에서 시작';
      byId('peerPc').textContent='기존 연결 코드 입력';
    }
    byId('peerStop').hidden=!pair&&!waitingForCode;
    byId('peerStop').textContent=pair?'기기 연결 해제':'취소';
  }
  const actor=()=>pair?.role==='pc'||desktop()?0:1;
  const nextEditRevision=(...rows)=>Math.max(Date.now(),...rows.map(r=>(r?.[0]||0)+1));
  const validSlotRow=row=>Array.isArray(row)&&row.length===3&&validForecastSlotRevision(row.slice(0,2))&&validateForecastSlot(row[2]);
  // Existing v1 slot payloads keep their old revision on migration.
  // A restored value must NEVER get a fresh timestamp merely on startup.
  function restoreSlotState(key){
    const n=Number(key.slice(-1)),old=pair.state[key],value=readForecastSlot(n),rev=readForecastSlotRevision(n);
    const local=value&&rev?[rev[0],rev[1],value]:null;
    if(local&&(!validSlotRow(old)||newer(key,local,old))){
      pair.state[key]=local;return;
    }
    if(validSlotRow(old)){
      if(!local||newer(key,old,local)||!equal(value,old[2])){
        if(write(key,old[2],old.slice(0,2))===false)scanSlot(key);
      }
      return;
    }
    if(value){
      const row=[1,actor(),value];write(key,value,row.slice(0,2));pair.state[key]=row;
    }else delete pair.state[key];
  }
  function scanSlot(key){
    const n=Number(key.slice(-1)),value=readForecastSlot(n),rev=readForecastSlotRevision(n),old=pair.state[key];
    if(!value)return false; // absence is not a deletion
    if(!rev){
      if(validSlotRow(old))return false;
      const row=[1,actor(),value];write(key,value,row.slice(0,2));pair.state[key]=row;return true;
    }
    const row=[rev[0],rev[1],value];
    if(!validSlotRow(old)||newer(key,row,old)){pair.state[key]=row;return true;}
    return false;
  }
  window.haninePeerNextSlotRevision=n=>[nextEditRevision(readForecastSlotRevision(n),pair?.state?.['chartSlot'+n]),actor()];
  window.haninePeerSlotSaved=(n,value,rev)=>{
    if(!pair)return;
    const key='chartSlot'+n,row=[rev[0],rev[1],value];
    if(!validSlotRow(pair.state[key])||newer(key,row,pair.state[key])){
      pair.state[key]=row;
      // The slot record already contains this exact revision, even if the
      // larger pairing snapshot cannot be saved due to storage pressure.
      try{saved();}catch(_){}
      if(session)queueSend(session);
    }
  };
  function scan(){
    if(!pair||(pair.role==='pc'&&!pair.paired))return false;
    let changed=false;
    for(const key of keys){
      if(slotKeys.includes(key)){if(scanSlot(key))changed=true;continue;}
      const field=fields.includes(key)&&byId(key);
      if(field?.type==='number'&&(!field.value||field.validity.rangeOverflow||field.validity.rangeUnderflow||document.activeElement===field))continue;
      const v=read(key),old=pair.state[key];
      if((!old&&optional.includes(key)&&!v)||(framedKeys.includes(key)&&!v))continue;
      if(framedKeys.includes(key)&&old&&equal(v,old[2])){old[2]=v;continue;}
      if(!old||!equal(v,old[2])){
        pair.state[key]=[old?nextEditRevision(old):1,actor(),v];changed=true;
      }
    }
    if(changed)saved();
    return changed;
  }
  function merge(state){
    if(!state||typeof state!=='object'||Array.isArray(state))throw Error();
    if(!pair.paired&&pair.role==='pc'&&!keys.every(k=>optional.includes(k)||Object.hasOwn(state,k)))return false;
    for(const [k,row] of Object.entries(state)){
      if(!keys.includes(k)||!Array.isArray(row)||row.length!==3||!Number.isSafeInteger(row[0])||row[0]<1||![0,1].includes(row[1]))throw Error();
      const old=pair.state[k];
      if(framedKeys.includes(k))throw Error('chart forecast must be framed');
      if(newer(k,row,old)){
        write(k,row[2]);pair.state[k]=row;
      }
    }
    return true;
  }
  // Commands are transient and bound to one fresh PC status response.
  // Never restore an ON command from the persistent settings snapshot.
  let grant=null,remote=null,requestId=null,remoteTimer;
  const desktop=()=>typeof hanineWindowsHost==='function'&&hanineWindowsHost()&&document.documentElement.id==='hanine-windows';
  const viewingControl=()=>!desktop()&&!document.hidden&&byId('signalPrefsCard')?.open&&byId('pcSignalArm')?.getClientRects().length>0;
  function remoteIdle(text){
    clearTimeout(remoteTimer);remote=null;requestId=null;
    const toggle=byId('pcSignalArm');
    if(desktop()||!toggle)return;
    toggle.disabled=true;toggle.textContent='PC 상태 확인 필요';
    byId('pcSignalExecutionStatus').textContent=text;
  }
  async function requestRelay(s,method,query='',body){
    const controller=new AbortController();
    const abort=()=>controller.abort();
    if(s.abort.signal.aborted)abort();
    else s.abort.signal.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,method==='GET'?25000:10000);
    try{
      const response=await fetch(s.url+query,{method,body,signal:controller.signal,
        credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error'});
      return {response,data:method==='GET'&&response.ok?await response.json():null};
    }finally{
      clearTimeout(timer);s.abort.signal.removeEventListener('abort',abort);
    }
  }
  async function sendControl(s,data){
    if(!s?.open||!s.confirmed||!pair?.paired||session!==s)throw Error();
    const message=await packet(s,{role:pair.role,control:data});
    if(session!==s)throw Error();
    const {response}=await requestRelay(s,'POST','',message);
    if(!response.ok)throw Error();
  }
  function askPc(){
    if(desktop())return;
    remoteIdle('연결된 PC의 상태 확인 중…');
    const id=requestId=crypto.randomUUID();
    remoteTimer=setTimeout(()=>remoteIdle('PC 응답 없음 · 상태 다시 확인'),12000);
    sendControl(session,{kind:'query',id}).catch(()=>{
      if(requestId===id)remoteIdle('PC 연결 확인 필요 · 휴대폰과 PC에서 앱을 열어 주세요.');
    });
  }
  function entryPolicyMatches(m){
    return [...entryPolicyFields,'pcSignalOrderType'].every(id=>typeof m[id]==='string'&&m[id]===byId(id)?.value);
  }
  async function control(s,m){
    if(!pair?.paired||!m||typeof m.id!=='string'||m.id.length>64)return;
    const button=byId('pcSignalArm'),info=byId('pcSignalExecutionStatus');
    if(!button||!info)return;
    if(desktop()&&pair.role==='pc'){
      const armed=()=>button.dataset.armed==='true';
      if(m.kind==='set'){
        if(grant?.token!==m.token||grant.until<Date.now()||typeof m.on!=='boolean')return;
        const approved=grant;grant=null;
        if(!button.disabled&&armed()===approved.armed&&m.on!==armed()&&
           (!m.on||(m.direction===byId('pcSignalDirection').value&&m.opposite===byId('pcSignalOpposite').value&&m.timeframe===byId('pcSignalTimeframe').value&&entryPolicyMatches(m))))button.click();
      }else if(m.kind!=='query')return;
      grant={token:crypto.randomUUID(),until:Date.now()+30000,armed:armed()};
      await sendControl(s,{kind:'state',id:m.id,token:grant.token,on:armed(),enabled:!button.disabled,text:(m.kind==='set'&&m.on&&!armed()?'시작되지 않음 · PC의 API 잠금 해제와 진입 설정을 확인하세요.':info.textContent.slice(0,140))});
    }else if(!desktop()&&pair.role!=='pc'){
      if(m.kind==='changed'){if(byId('signalPrefsCard')?.open)askPc();return;}
      if(m.kind!=='state'||m.id!==requestId||typeof m.on!=='boolean'||typeof m.token!=='string')return;
      clearTimeout(remoteTimer);requestId=null;remote=m;
      button.disabled=m.enabled!==true||(!m.on&&!(s.entryPolicies&&s.entryOrderTypes));button.textContent=m.on?'실전자동매매 끄기':s.entryPolicies&&s.entryOrderTypes?'실전자동매매 시작':'PC 업데이트 필요';
      info.textContent='PC 확인 '+new Date().toLocaleTimeString('ko-KR')+' · '+(m.on?'ON':'OFF')+' · '+m.text;
      remoteTimer=setTimeout(()=>{
        if(viewingControl()&&session?.open){askPc();return;}
        remoteIdle('PC 상태 확인을 눌러 현재 상태를 확인하세요.');
      },25000);
    }
  }
  window.addEventListener('load',()=>{
    const card=byId('signalPrefsCard'),button=byId('pcSignalArm');
    if(!card||!button)return;
    if(desktop()){
      const changed=()=>{
        grant=null;
        if(pair?.role==='pc'&&pair.paired&&session?.open)
          void sendControl(session,{kind:'changed',id:crypto.randomUUID()}).catch(()=>{});
      };
      new MutationObserver(changed).observe(button,{attributes:true,attributeFilter:['data-armed']});
      return;
    }
    card.querySelector('summary').textContent='실전자동매매 · PC 원격 제어';
    remoteIdle('PC 상태 미확인');
    const refresh=document.createElement('button');refresh.type='button';refresh.textContent='PC 상태 확인';
    button.after(refresh);refresh.onclick=askPc;
    card.addEventListener('toggle',()=>{if(card.open)askPc();});
    document.addEventListener('visibilitychange',()=>{if(viewingControl())askPc();});
    const visibility=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)&&viewingControl()&&!remote&&!requestId)askPc();
    });
    visibility.observe(button);
    button.onclick=()=>{
      if(!remote||button.disabled||(!remote.on&&!(session?.entryPolicies&&session?.entryOrderTypes)))return;
      const command={kind:'set',token:remote.token,on:!remote.on,id:crypto.randomUUID(),
        direction:byId('pcSignalDirection').value,opposite:byId('pcSignalOpposite').value,timeframe:byId('pcSignalTimeframe').value,
        ...Object.fromEntries([...entryPolicyFields,'pcSignalOrderType'].map(id=>[id,byId(id).value]))};
      remoteIdle('PC에 요청 중…');requestId=command.id;
      remoteTimer=setTimeout(()=>remoteIdle('실행 상태 미확인 · PC 상태를 다시 확인하세요.'),12000);
      sendControl(session,command).catch(()=>{if(requestId===command.id)remoteIdle('PC 전송 실패 · 상태 다시 확인');});
    };
  });
  function halt(){
    grant=null;remoteIdle('PC 연결 상태 미확인');
    const old=session;session=null;
    clearInterval(scanTimer);
    if(old){clearTimeout(old.retry);clearTimeout(old.handshakeTimer);clearTimeout(old.sendTimer);old.abort.abort();}
  }
  function forget(){
    halt();pair=null;waitingForCode=false;localStorage.removeItem(storageKey);
    input.value='';controls();status('연결 해제됨');
  }
  async function packet(s,data){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const body=await crypto.subtle.encrypt({name:'AES-GCM',iv},s.key,enc.encode(JSON.stringify(data)));
    return btoa(String.fromCharCode(...iv,...new Uint8Array(body)));
  }
  function queueSend(s,hello=false){
    if(session!==s)return;
    s.hello ||= hello;s.dirty=true;
    if(!s.sending&&!s.sendTimer&&s.open)pump(s);
  }
  // Forecasts may exceed the private server's 16 KiB encrypted-message
  // limit. Send separately in bounded, authenticated chunks; never attach
  // them to ordinary trading-setting heartbeats.
  const CHART_CHUNK=6000,CHART_PARTS=96,CHART_RAW_LIMIT=800000;
  const chartRevision=row=>row[0]+':'+row[1];
  async function chartBytes(raw,gzip){
    const bytes=enc.encode(raw);
    if(bytes.length>CHART_RAW_LIMIT)throw Error('차트 예측 자료 용량 초과');
    if(gzip&&typeof CompressionStream==='function'){
      const compressed=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
      if(compressed.length<bytes.length)return {bytes:compressed,gzip:true};
    }
    return {bytes,gzip:false};
  }
  async function decodeChartBytes(bytes,gzip){
    if(!gzip){if(bytes.length>CHART_RAW_LIMIT)throw Error();return dec.decode(bytes);}
    if(typeof DecompressionStream!=='function')throw Error();
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    let total=0;const parts=[];
    try{
      while(true){
        const {done,value}=await reader.read();if(done)break;
        total+=value.length;if(total>CHART_RAW_LIMIT){await reader.cancel();throw Error();}
        parts.push(value);
      }
    }finally{reader.releaseLock();}
    const out=new Uint8Array(total);let at=0;
    for(const part of parts){out.set(part,at);at+=part.length;}
    return dec.decode(out);
  }
  function supportsChartKey(s,key){
    // A legacy app can re-date an old slot during startup. Do not exchange
    // numbered slots with it until both devices use durable edit revisions.
    return s.chartSync&&(!slotKeys.includes(key)||s.latestSlotEdits&&s.chartSlots&&Number(key.slice(-1))<=(s.chartSlotCount||2));
  }
  async function sendChartForecast(s,force=false,key='chartForecast'){
    const row=pair?.state[key];
    if(!row||!supportsChartKey(s,key))return;
    const rev=chartRevision(row),generation=s.chartReplay||0;
    const sent=s.chartSent||(s.chartSent={});
    if(!force&&sent[key]===rev)return;
    const raw=JSON.stringify(row[2]);
    const packed=await chartBytes(raw,s.chartGzip);
    const total=Math.ceil(packed.bytes.length/CHART_CHUNK);
    if(total<1||total>CHART_PARTS)throw Error('차트 예측 자료 용량 초과');
    const id=crypto.randomUUID();
    for(let i=0;i<total;i++){
      if(session!==s||!s.open||!pair?.state[key]||chartRevision(pair.state[key])!==rev)return;
      const data=btoa(String.fromCharCode(...packed.bytes.subarray(i*CHART_CHUNK,(i+1)*CHART_CHUNK)));
      const message=await packet(s,{role:pair.role,chartPart:{id,rev:row[0],actor:row[1],i,total,gzip:packed.gzip,data,...(key==='chartForecast'?{}:{key})}});
      if(message.length>16384)throw Error('차트 메시지 용량 초과');
      const {response}=await requestRelay(s,'POST','',message);
      if(!response.ok)throw Error('차트 전송 HTTP '+response.status);
    }
    if(session===s&&(s.chartReplay||0)===generation)(s.chartSent||(s.chartSent={}))[key]=rev;
  }
  async function receiveChartPart(s,m){
    if(!s.chartSync||!m||typeof m.id!=='string'||m.id.length>64||!Number.isSafeInteger(m.rev)||m.rev<1||
       ![0,1].includes(m.actor)||!Number.isInteger(m.total)||m.total<1||m.total>CHART_PARTS||
       !Number.isInteger(m.i)||m.i<0||m.i>=m.total||typeof m.gzip!=='boolean'||
       typeof m.data!=='string'||m.data.length>8000)return;
    const key=m.key===undefined?'chartForecast':m.key;
    if(!framedKeys.includes(key)||!supportsChartKey(s,key))return;
    const row=[m.rev,m.actor,null];
    // Preserve edits made locally while a large snapshot was in transit.
    const changed=scan();
    if(!newer(key,row,pair.state[key])){
      if(changed)queueSend(s);return;
    }
    const incomingMap=s.chartIncoming||(s.chartIncoming={});
    let incoming=incomingMap[key];
    if(!incoming||incoming.id!==m.id){
      if(incoming&&!newer(key,row,incoming.row)&&chartRevision(row)!==chartRevision(incoming.row))return;
      incoming=incomingMap[key]={id:m.id,row,total:m.total,gzip:m.gzip,parts:new Map()};
    }
    if(incoming.total!==m.total||incoming.gzip!==m.gzip||chartRevision(incoming.row)!==chartRevision(row))return;
    const bytes=Uint8Array.from(atob(m.data),c=>c.charCodeAt(0));
    if(bytes.length<1||bytes.length>CHART_CHUNK||m.i<m.total-1&&bytes.length!==CHART_CHUNK)return;
    incoming.parts.set(m.i,bytes);
    if(incoming.parts.size!==m.total){if(changed)queueSend(s);return;}
    delete incomingMap[key];
    const length=[...incoming.parts.values()].reduce((n,p)=>n+p.length,0),combined=new Uint8Array(length);
    let at=0;
    for(let i=0;i<m.total;i++){const p=incoming.parts.get(i);combined.set(p,at);at+=p.length;}
    row[2]=JSON.parse(await decodeChartBytes(combined,m.gzip));
    if(session!==s||!(key==='chartForecast'?validateChartPeerForecast(row[2]):validateForecastSlot(row[2])))return;
    const localChanged=scan();
    if(newer(key,row,pair.state[key])){
      if(write(key,row[2],slotKeys.includes(key)?row.slice(0,2):null)===false){if(scan())queueSend(s);return;}
      pair.state[key]=row;saved();
      // The peer already owns this exact revision. No large echo packet.
      (s.chartSent||(s.chartSent={}))[key]=chartRevision(row);
    }
    if(changed||localChanged)queueSend(s);
  }
  async function pump(s){
    s.sending=true;s.dirty=false;
    const hello=s.hello;s.hello=false;
    let delay=250,retryAfter=0,reason='네트워크 전송 실패';
    try{
      const state=Object.fromEntries(Object.entries(pair.state).filter(([key])=>!framedKeys.includes(key)&&
        (!chartKeys.includes(key)||s.chartSync)&&(key!=='pcSignalOrderType'||s.entryOrderTypes)&&(!optional.includes(key)||(s.controlVersion&&(key!=='pcSignalTimeframe'||s.timeframes)&&(!entryPolicyFields.includes(key)||s.entryPolicies)))));
      const message=await packet(s,{role:pair.role,hello,state,controlVersion:1,timeframes:true,entryPolicies:true,entryOrderTypes:true,
        chartSync:true,chartSlots:true,chartSlotCount:4,latestSlotEdits:true,chartGzip:typeof DecompressionStream==='function'});
      if(session!==s)return;
      const {response}=await requestRelay(s,'POST','',message);
      if(!response.ok){
        reason='전송 오류 HTTP '+response.status;
        if(response.status===429){
          reason='PC 통신 서버 요청 오류 (HTTP 429)';
          const header=response.headers.get('Retry-After');
          const seconds=Number(header);
          retryAfter=Math.max(60000,Number.isFinite(seconds)?seconds*1000:(Date.parse(header)-Date.now()||0));
        }
        throw Error(reason);
      }
      s.backoff=1000;
      // A chart transfer failure must not invalidate ordinary settings or
      // remote-control liveness. Retry on a later heartbeat/reconnect.
      if(s.chartSync){
        for(const key of framedKeys){
          try{await sendChartForecast(s,hello,key);}
          catch(e){if(s.chartSent)delete s.chartSent[key];if(session===s)status('설정 연결 유지 · 차트 예측 재전송 대기');}
        }
      }
      if(session!==s)return;
      if(!s.confirmed){
        status('연결 정보 유지 중 · 상대 기기 응답 대기');
        if(!s.handshakeTimer)s.handshakeTimer=setTimeout(()=>{
          s.handshakeTimer=null;
          if(session===s&&s.open&&!s.confirmed)queueSend(s,true);
        },60000);
      }
    }catch{
      if(session!==s)return;
      s.confirmed=false;s.dirty=true;s.hello=true;
      grant=null;remoteIdle('PC 연결 상태 미확인 · 자동 재연결 중');
      delay=Math.max(s.backoff,retryAfter);s.backoff=Math.min(120000,delay*2);
      status('연결 정보 유지 중 · '+reason+' · '+Math.ceil(delay/1000)+'초 후 재시도');
    }finally{
      s.sending=false;
      if(session===s){
        s.sendTimer=setTimeout(()=>{s.sendTimer=null;if(s.open&&s.dirty)pump(s);},delay);
      }
    }
  }
  async function receive(s,message){
    let msg;
    try{
      if(typeof message!=='string'||message.length>16384)return;
      const bytes=Uint8Array.from(atob(message),c=>c.charCodeAt(0));
      msg=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},s.key,bytes.slice(12))));
    }catch{return;}
    if(session!==s||!msg||!['phone','pc','ipad'].includes(msg.role)||msg.role===pair.role)return;
    if(msg.control){try{await control(s,msg.control);}catch{}return;}
    if(msg.chartPart){try{await receiveChartPart(s,msg.chartPart);}catch{status('설정 연결 유지 · 차트 자료 수신 실패');}return;}
    const chartSlotCount=msg.chartSlots===true?(msg.chartSlotCount===4?4:msg.chartSlotCount===3?3:2):0;
    const newChartPeer=(!s.chartSync&&msg.chartSync===true)||(!s.chartSlots&&msg.chartSlots===true)||chartSlotCount>(s.chartSlotCount||0)||(!s.latestSlotEdits&&msg.latestSlotEdits===true);
    const newOrderTypePeer=!s.entryOrderTypes&&msg.entryOrderTypes===true;
    s.controlVersion=msg.controlVersion===1;s.timeframes=msg.timeframes===true;s.entryPolicies=msg.entryPolicies===true;s.entryOrderTypes=msg.entryOrderTypes===true;
    s.chartSync=msg.chartSync===true;s.chartSlots=msg.chartSlots===true;s.chartSlotCount=chartSlotCount;s.chartGzip=msg.chartGzip===true;s.latestSlotEdits=msg.latestSlotEdits===true;
    // A newly opened peer may have missed earlier broadcasts; replay the
    // last chart on its hello, even if our own socket never disconnected.
    if(msg.hello||newChartPeer){s.chartSent=null;s.chartReplay=(s.chartReplay||0)+1;}
    if(msg.unlink){forget();return;}
    try{
      const changed=scan();
      if(!merge(msg.state))return;
      if(pair.role!=='pc'&&!pair.paired&&!Object.keys(msg.state).length){
        queueSend(s);return;
      }
      clearTimeout(s.handshakeTimer);s.handshakeTimer=null;
      s.lastSeen=Date.now();
      pair.paired=true;saved();controls();status(s.latestSlotEdits?'동기화 연결됨 · 최근 수정값 우선 반영':'설정 연결됨 · 미래예측 보호 중 · 상대 기기 새로고침 필요');
      if(msg.hello||changed||!s.confirmed||newChartPeer||newOrderTypePeer){
        const reconnect=msg.hello||!s.confirmed;
        s.confirmed=true;queueSend(s);
        if((reconnect||newOrderTypePeer)&&viewingControl())askPc();
      }
    }catch{status('기기 연결 유지 중 · 적용하지 못한 설정이 있습니다.');}
  }
  function validPoll(data){
    return data&&typeof data.epoch==='string'&&/^[0-9a-f]{32}$/.test(data.epoch)&&
      Number.isSafeInteger(data.cursor)&&data.cursor>=0&&Array.isArray(data.messages)&&
      data.messages.length<=128&&data.messages.every(m=>typeof m==='string'&&m.length<=16384);
  }
  async function listen(s){
    if(session!==s)return;
    s.retry=null;
    try{
      let {response,data}=await requestRelay(s,'GET');
      if(session!==s)return;
      if(!response.ok||!validPoll(data)||data.messages.length)throw Error('initial poll');
      let {epoch,cursor}=data;
      s.open=true;s.reconnect=1000;s.lastPoll=Date.now();s.lastSeen=0;s.chartSent=null;s.chartIncoming=null;s.latestSlotEdits=false;s.entryOrderTypes=false;
      s.nextHeartbeat=s.lastPoll+HEARTBEAT_MS;s.backoff=1000;
      if(!s.sending){clearTimeout(s.sendTimer);s.sendTimer=null;}
      status('PC 직접통신 연결됨 · 상대 기기 응답 대기');
      queueSend(s,true);
      while(session===s){
        ({response,data}=await requestRelay(s,'GET','?epoch='+epoch+'&after='+cursor));
        if(session!==s)return;
        if(!response.ok||!validPoll(data)||data.epoch!==epoch||
           data.cursor!==cursor+data.messages.length)throw Error('poll reset');
        s.lastPoll=Date.now();cursor=data.cursor;
        for(const message of data.messages){
          if(session!==s)return;
          await receive(s,message);
        }
      }
    }catch{
      if(session!==s)return;
      clearTimeout(s.handshakeTimer);s.handshakeTimer=null;
      grant=null;remoteIdle('PC 연결 상태 미확인');s.open=false;s.confirmed=false;
      status('연결 정보 유지 · PC 직접통신 자동 재연결 중');
      s.retry=setTimeout(()=>listen(s),s.reconnect);s.reconnect=Math.min(10000,s.reconnect*2);
    }
  }
  // Keep the pairing independent of transport availability. State heartbeats
  // are never queued remote ON/OFF commands, and loss of liveness revokes grants.
  function maintain(s,now=Date.now()){
    if(session!==s||!s.open)return;
    if(now-s.lastPoll>POLL_TIMEOUT_MS){void connect();return;}
    if(s.confirmed&&now-s.lastSeen>PEER_TIMEOUT_MS){
      s.confirmed=false;grant=null;remoteIdle('상대 기기 응답 대기 · 자동 복구 중');
      status('연결 정보 유지 · 상대 기기 응답 대기 · 자동 재연결 중');
      s.nextHeartbeat=now;
    }
    if(now>=s.nextHeartbeat){
      s.nextHeartbeat=now+HEARTBEAT_MS;
      queueSend(s,!s.confirmed);
    }
  }
  async function connect(){
    halt();if(!pair)return;
    controls();
    if(!relayOrigin){status('PC 직접통신 주소를 먼저 저장하세요 · 기존 연결 정보 유지 중');return;}
    const s={open:false,confirmed:false,backoff:1000,reconnect:1000,abort:new AbortController()};
    session=s;
    try{
      const seed=Uint8Array.from(pair.secret.match(/../g),x=>parseInt(x,16));
      s.key=await crypto.subtle.importKey('raw',seed,'AES-GCM',false,['encrypt','decrypt']);
      const digest=await crypto.subtle.digest('SHA-256',seed);
      if(session!==s)return;
      s.url=relayOrigin+'/hanine-sync/v1/'+hex(new Uint8Array(digest));
      try{scan();}catch{}listen(s);
      scanTimer=setInterval(()=>{try{if(scan())queueSend(s);}catch{}maintain(s);},700);
    }catch{if(session===s){status('연결 정보 유지 · 연결 준비 재시도 중');s.retry=setTimeout(()=>{if(session===s)void connect();},10000);}}
  }
  function start(role,secret){
    pair={role,secret,paired:false,state:{}};waitingForCode=false;saved();controls();void connect();
  }
  byId('peerPhone').onclick=()=>start('phone',hex(crypto.getRandomValues(new Uint8Array(32))));
  byId('peerPc').onclick=()=>{waitingForCode=true;controls();input.focus();status('휴대폰의 연결 코드를 입력하세요.');};
  byId('peerAccept').onclick=()=>{
    const secret=input.value.trim().toLowerCase();
    if(!/^[a-f0-9]{64}$/.test(secret)){status('휴대폰의 연결 코드 전체를 붙여넣으세요.');return;}
    input.value='';start(desktop()?'pc':hanineIpadDevice()?'ipad':'phone',secret);
  };
  byId('peerCopy').onclick=async()=>{
    try{await navigator.clipboard.writeText(output.value);status('복사됨 · 연결할 다른 기기에 입력하세요.');}
    catch{output.focus();output.select();status('선택한 코드를 복사하세요.');}
  };
  byId('peerStop').onclick=async()=>{
    const s=session,role=pair?.role;const goodbye=s?.key&&s.url?packet(s,{role,unlink:true}):null;
    forget();
    if(goodbye)try{await fetch(s.url,{method:'POST',body:await goodbye,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});}catch{}
  };
  document.addEventListener('change',e=>{
    if(!e.isTrusted||!pair||!keys.includes(e.target?.id))return;
    queueMicrotask(()=>{try{if(scan()&&session)queueSend(session);}catch(_){}});
  });
  window.addEventListener('pagehide',()=>{try{scan();}finally{halt();}});
  window.addEventListener('pageshow',()=>{if(pair&&!session)void connect();});
  window.addEventListener('online',()=>{if(pair&&!session?.open)void connect();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){hiddenAt=Date.now();return;}
    const slept=hiddenAt&&Date.now()-hiddenAt>HEARTBEAT_MS;hiddenAt=0;
    if(!pair)return;
    if(!session?.open||Date.now()-session.lastPoll>POLL_TIMEOUT_MS||(!desktop()&&slept)){void connect();return;}
    maintain(session);
    if(!session.confirmed)queueSend(session,true);
  });
  try{pair=JSON.parse(localStorage.getItem(storageKey));}catch{}
  controls();
  if(!relayOrigin)status('PC 직접통신 주소를 먼저 저장하세요 · 기존 연결 정보 유지 중');
  if(pair)window.addEventListener('load',()=>{
    try{
      for(const key of keys){
        if(slotKeys.includes(key)){restoreSlotState(key);continue;}
        if(pair.state[key])write(key,pair.state[key][2]);
      }
      saved();
      void connect();
    }catch{status('기기 연결 유지 중 · 저장된 설정을 복구하지 못했습니다.');}
  },{once:true});
})();
