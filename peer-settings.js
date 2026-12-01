// Phone-first settings synchronization between two paired devices.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const fields = ['hanineWakeLockEnabled','rmiSignalStrategy','paperPositionMode','autoMarketMode',
    'lev','stop','rr','fx','sizeMode','marginPct','pyramidEntryCount','autoMaxChasePct',
    'autoMaxPositions','autoDailyLossPct','autoCooldownMin'];
  const calculated = new Set(['lev','stop','rr','fx','sizeMode','marginPct','pyramidEntryCount']);
  const optional=['pcSignalDirection','pcSignalOpposite','pcSignalTimeframe'];
  const keys = [...fields,...optional,'quickSwitch','signalAlerts','priceAlerts'];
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
      if(!old&&optional.includes(key)&&!v)continue;
      if(!old||!equal(v,old[2])){
        pair.state[key]=[(old?.[0]||0)+1,pair.role==='phone'?1:0,v];changed=true;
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
      if(!old||row[0]>old[0]||(row[0]===old[0]&&row[1]>old[1])){
        write(k,row[2]);pair.state[k]=row;
      }
    }
    return true;
  }
  // Commands are transient and bound to one fresh PC status response.
  // Never restore an ON command from the persistent settings snapshot.
  let grant=null,remote=null,requestId=null,remoteTimer;
  const desktop=()=>document.documentElement.id==='hanine-windows';
  const viewingControl=()=>!desktop()&&!document.hidden&&byId('signalPrefsCard')?.open&&byId('pcSignalArm')?.getClientRects().length>0;
  function remoteIdle(text){
    clearTimeout(remoteTimer);remote=null;requestId=null;
    const toggle=byId('pcSignalArm');
    if(desktop()||!toggle)return;
    toggle.disabled=true;toggle.textContent='PC 상태 확인 필요';
    byId('pcSignalExecutionStatus').textContent=text;
  }
  async function sendControl(s,data){
    if(!s?.open||!pair?.paired||session!==s)throw Error();
    const message=await packet(s,{role:pair.role,control:data});
    if(session!==s)throw Error();
    const response=await fetch(s.url+'?cache=no&firebase=no',{method:'POST',body:message,
      signal:s.abort.signal,credentials:'omit',referrerPolicy:'no-referrer'});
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
           (!m.on||(m.direction===byId('pcSignalDirection').value&&m.opposite===byId('pcSignalOpposite').value&&m.timeframe===byId('pcSignalTimeframe').value)))button.click();
      }else if(m.kind!=='query')return;
      grant={token:crypto.randomUUID(),until:Date.now()+30000,armed:armed()};
      await sendControl(s,{kind:'state',id:m.id,token:grant.token,on:armed(),enabled:!button.disabled,text:(m.kind==='set'&&m.on&&!armed()?'시작되지 않음 · PC의 API 잠금 해제와 진입 설정을 확인하세요.':info.textContent.slice(0,140))});
    }else if(!desktop()&&pair.role==='phone'){
      if(m.kind==='changed'){if(byId('signalPrefsCard')?.open)askPc();return;}
      if(m.kind!=='state'||m.id!==requestId||typeof m.on!=='boolean'||typeof m.token!=='string')return;
      clearTimeout(remoteTimer);requestId=null;remote=m;
      button.disabled=m.enabled!==true;button.textContent=m.on?'실전자동매매 끄기':'실전자동매매 시작';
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
      if(!remote||button.disabled)return;
      const command={kind:'set',token:remote.token,on:!remote.on,id:crypto.randomUUID(),
        direction:byId('pcSignalDirection').value,opposite:byId('pcSignalOpposite').value,timeframe:byId('pcSignalTimeframe').value};
      remoteIdle('PC에 요청 중…');requestId=command.id;
      remoteTimer=setTimeout(()=>remoteIdle('실행 상태 미확인 · PC 상태를 다시 확인하세요.'),12000);
      sendControl(session,command).catch(()=>{if(requestId===command.id)remoteIdle('PC 전송 실패 · 상태 다시 확인');});
    };
  });
  function halt(){
    grant=null;remoteIdle('PC 연결 상태 미확인');
    const old=session;session=null;
    clearInterval(scanTimer);
    if(old){clearTimeout(old.retry);clearTimeout(old.handshakeTimer);clearTimeout(old.sendTimer);old.stream?.close();old.abort.abort();}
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
    let delay=250,retryAfter=0,reason='네트워크 전송 실패';
    try{
      const state=Object.fromEntries(Object.entries(pair.state).filter(([key])=>!optional.includes(key)||(s.controlVersion&&(key!=='pcSignalTimeframe'||s.timeframes))));
      const message=await packet(s,{role:pair.role,hello,state,controlVersion:1,timeframes:true});
      if(session!==s)return;
      const response=await fetch(s.url+'?cache=no&firebase=no',{
        method:'POST',body:message,credentials:'omit',referrerPolicy:'no-referrer',signal:s.abort.signal
      });
      if(!response.ok){
        reason='전송 오류 HTTP '+response.status;
        if(response.status===429){
          reason='중계 서비스 요청 한도 (HTTP 429)';
          const header=response.headers.get('Retry-After');
          const seconds=Number(header);
          retryAfter=Math.max(60000,Number.isFinite(seconds)?seconds*1000:(Date.parse(header)-Date.now()||0));
        }
        throw Error(reason);
      }
      s.backoff=1000;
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
      delay=Math.max(s.backoff,retryAfter);s.backoff=Math.min(120000,delay*2);
      status('연결 정보 유지 중 · '+reason+' · '+Math.ceil(delay/1000)+'초 후 재시도');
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
    if(msg.control){try{await control(s,msg.control);}catch{}return;}
    s.controlVersion=msg.controlVersion===1;s.timeframes=msg.timeframes===true;
    if(msg.unlink){forget();return;}
    try{
      const changed=scan();
      if(!merge(msg.state))return;
      if(pair.role==='phone'&&!pair.paired&&!Object.keys(msg.state).length){
        queueSend(s);return;
      }
      clearTimeout(s.handshakeTimer);s.handshakeTimer=null;
      pair.paired=true;saved();controls();status('동기화 연결됨 · 설정 변경을 양쪽에 반영합니다.');
      if(msg.hello||changed||!s.confirmed){
        const reconnect=msg.hello||!s.confirmed;
        s.confirmed=true;queueSend(s);
        if(reconnect&&viewingControl())askPc();
      }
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
      clearTimeout(s.handshakeTimer);s.handshakeTimer=null;
      grant=null;remoteIdle('PC 연결 상태 미확인');s.open=false;s.confirmed=false;status('기기 연결 유지 중 · 인터넷 재연결 대기');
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
  window.addEventListener('online',()=>{if(pair&&!session?.open)void connect();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden||!pair)return;
    if(!session?.open){void connect();return;}
    if(!session.confirmed)queueSend(session,true);
  });
  try{pair=JSON.parse(localStorage.getItem(storageKey));}catch{}
  controls();
  if(pair)window.addEventListener('load',()=>{
    try{
      for(const key of keys)if(pair.state[key])write(key,pair.state[key][2]);
      void connect();
    }catch{status('기기 연결 유지 중 · 저장된 설정을 복구하지 못했습니다.');}
  },{once:true});
})();
