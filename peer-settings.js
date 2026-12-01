// Phone-first settings synchronization between two paired devices.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const fields = ['hanineWakeLockEnabled','rmiSignalStrategy','paperPositionMode','autoMarketMode',
    'lev','stop','rr','fx','sizeMode','marginPct','pyramidEntryCount','autoMaxChasePct',
    'autoMaxPositions','autoDailyLossPct','autoCooldownMin'];
  const calculated = new Set(['lev','stop','rr','fx','sizeMode','marginPct','pyramidEntryCount']);
  const keys = [...fields,'quickSwitch','signalAlerts','priceAlerts'];
  const quickKey = 'hanine.quick-switch.preferences.v265';
  const status = message => { byId('peerStatus').textContent = message; };
  const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);

  function read(key) {
    if (key === 'quickSwitch') return JSON.parse(localStorage.getItem(quickKey) || '{"marginPct":95,"tpRoi":5,"slRoi":5}');
    if (key === 'signalAlerts') return signalAlertEnabled;
    if (key === 'priceAlerts') return priceAlertRows().map(({id,price}) => ({id,price:Number(price)}));
    const field = byId(key);
    return field.type === 'checkbox' ? field.checked : field.value;
  }

  function write(key,value) {
    if (equal(read(key),value)) return;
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
  const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  let pair=null,session=null,scanTimer,waitingForCode=false;
  const saved=()=>localStorage.setItem(storageKey,JSON.stringify(pair));
  const exchange=byId('peerExchange'),input=byId('peerIn'),output=byId('peerOut');
  function controls(){
    const inviting=pair?.role==='phone'&&!pair.paired;
    exchange.hidden=!inviting&&!waitingForCode;
    output.hidden=byId('peerCopy').hidden=output.labels[0].hidden=!inviting;
    input.hidden=byId('peerAccept').hidden=input.labels[0].hidden=!waitingForCode;
    output.value=inviting?pair.secret:'';
    byId('peerPhone').disabled=byId('peerPc').disabled=!!pair||waitingForCode;
    byId('peerStop').hidden=!pair&&!waitingForCode;
    byId('peerStop').textContent=pair?'기기 연결 해제':'취소';
  }
  function scan(){
    if(!pair||(pair.role==='pc'&&!pair.paired))return false;
    let changed=false;
    for(const key of keys){
      const field=fields.includes(key)&&byId(key);
      if(field?.type==='number'&&(!field.value||field.validity.rangeOverflow||field.validity.rangeUnderflow||document.activeElement===field))continue;
      const v=read(key),old=pair.state[key];
      if(!old||!equal(v,old[2])){
        pair.state[key]=[(old?.[0]||0)+1,pair.role==='phone'?1:0,v];changed=true;
      }
    }
    if(changed)saved();
    return changed;
  }
  function merge(state){
    if(!state||typeof state!=='object'||Array.isArray(state))throw Error();
    if(!pair.paired&&pair.role==='pc'&&!keys.every(k=>Object.hasOwn(state,k)))return false;
    for(const [k,row] of Object.entries(state)){
      if(!keys.includes(k)||!Array.isArray(row)||row.length!==3||!Number.isSafeInteger(row[0])||row[0]<1||![0,1].includes(row[1]))throw Error();
      const old=pair.state[k];
      if(!old||row[0]>old[0]||(row[0]===old[0]&&row[1]>old[1])){
        write(k,row[2]);pair.state[k]=row;
      }
    }
    return true;
  }
  function halt(){
    const old=session;session=null;
    clearInterval(scanTimer);
    if(old){clearTimeout(old.retry);clearTimeout(old.sendTimer);old.stream?.close();old.abort.abort();}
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
  async function pump(s){
    s.sending=true;s.dirty=false;
    const hello=s.hello;s.hello=false;
    let delay=250;
    try{
      const message=await packet(s,{role:pair.role,hello,state:pair.state});
      if(session!==s)return;
      const response=await fetch(s.url+'?cache=no&firebase=no',{
        method:'POST',body:message,credentials:'omit',referrerPolicy:'no-referrer',signal:s.abort.signal
      });
      if(!response.ok){if(response.status===429)s.backoff=Math.max(30000,s.backoff);throw Error();}
      s.backoff=1000;
    }catch{
      if(session!==s)return;
      s.dirty=true;s.hello ||= hello;delay=s.backoff;s.backoff=Math.min(120000,delay*2);
      status('연결 정보 유지 중 · 전송을 다시 시도합니다.');
    }finally{
      s.sending=false;
      if(session===s){
        s.sendTimer=setTimeout(()=>{s.sendTimer=null;if(s.open&&s.dirty)pump(s);},delay);
      }
    }
  }
  async function receive(s,event){
    let msg;
    try{
      const envelope=JSON.parse(event.data);
      if(envelope.event==='open'){s.open=true;queueSend(s,true);return;}
      if(envelope.event!=='message'||typeof envelope.message!=='string'||envelope.message.length>4080)return;
      const bytes=Uint8Array.from(atob(envelope.message),c=>c.charCodeAt(0));
      msg=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},s.key,bytes.slice(12))));
    }catch{return;}
    if(session!==s||msg.role!==(pair.role==='phone'?'pc':'phone'))return;
    if(msg.unlink){forget();return;}
    try{
      const changed=scan();
      if(!merge(msg.state))return;
      if(pair.role==='phone'&&!pair.paired&&!Object.keys(msg.state).length){
        queueSend(s);return;
      }
      pair.paired=true;saved();controls();status('동기화 연결됨 · 설정 변경을 양쪽에 반영합니다.');
      if(msg.hello||changed||!s.confirmed){s.confirmed=true;queueSend(s);}
    }catch{status('기기 연결 유지 중 · 적용하지 못한 설정이 있습니다.');}
  }
  function listen(s){
    if(session!==s)return;
    const ws=new WebSocket(s.url.replace('https:','wss:')+'/ws');s.stream=ws;
    let chain=Promise.resolve();
    ws.onmessage=e=>{if(session===s&&s.stream===ws)chain=chain.then(()=>session===s&&receive(s,e)).catch(()=>{});};
    ws.onerror=()=>ws.close();
    ws.onclose=()=>{
      if(session!==s||s.stream!==ws)return;
      s.open=false;s.confirmed=false;status('기기 연결 유지 중 · 인터넷 재연결 대기');
      s.retry=setTimeout(()=>listen(s),s.reconnect);s.reconnect=Math.min(30000,s.reconnect*2);
    };
    ws.onopen=()=>{s.reconnect=1000;status('연결 정보 저장됨 · 상대 기기를 기다립니다.');};
  }
  async function connect(){
    halt();if(!pair)return;
    controls();
    const s={open:false,confirmed:false,backoff:1000,reconnect:1000,abort:new AbortController()};
    session=s;
    try{
      const seed=Uint8Array.from(pair.secret.match(/../g),x=>parseInt(x,16));
      s.key=await crypto.subtle.importKey('raw',seed,'AES-GCM',false,['encrypt','decrypt']);
      const digest=await crypto.subtle.digest('SHA-256',seed);
      if(session!==s)return;
      s.url='https://ntfy.sh/hanine-'+hex(new Uint8Array(digest)).slice(0,40);
      scan();listen(s);
      scanTimer=setInterval(()=>{if(scan())queueSend(s);},700);
    }catch{if(session===s)status('연결 준비 실패 · 새로고침하여 다시 시도하세요.');}
  }
  function start(role,secret){
    pair={role,secret,paired:false,state:{}};waitingForCode=false;saved();controls();void connect();
  }
  byId('peerPhone').onclick=()=>start('phone',hex(crypto.getRandomValues(new Uint8Array(32))));
  byId('peerPc').onclick=()=>{waitingForCode=true;controls();input.focus();status('휴대폰의 연결 코드를 입력하세요.');};
  byId('peerAccept').onclick=()=>{
    const secret=input.value.trim().toLowerCase();
    if(!/^[a-f0-9]{64}$/.test(secret)){status('휴대폰의 연결 코드 전체를 붙여넣으세요.');return;}
    input.value='';start('pc',secret);
  };
  byId('peerCopy').onclick=async()=>{
    try{await navigator.clipboard.writeText(output.value);status('복사됨 · 본인의 PC에 한 번 입력하세요.');}
    catch{output.focus();output.select();status('선택한 코드를 복사하세요.');}
  };
  byId('peerStop').onclick=async()=>{
    const s=session,role=pair?.role;const goodbye=s?.key&&s.url?packet(s,{role,unlink:true}):null;
    forget();
    if(goodbye)try{await fetch(s.url+'?cache=no&firebase=no',{method:'POST',body:await goodbye,credentials:'omit',referrerPolicy:'no-referrer'});}catch{}
  };
  window.addEventListener('pagehide',()=>{try{scan();}finally{halt();}});
  window.addEventListener('pageshow',()=>{if(pair&&!session)void connect();});
  window.addEventListener('online',()=>{if(pair)void connect();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&pair)void connect();});
  try{pair=JSON.parse(localStorage.getItem(storageKey));}catch{}
  controls();
  if(pair)window.addEventListener('load',()=>{
    try{
      for(const key of keys)if(pair.state[key])write(key,pair.state[key][2]);
      void connect();
    }catch{status('기기 연결 유지 중 · 저장된 설정을 복구하지 못했습니다.');}
  },{once:true});
})();
