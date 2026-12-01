// Direct, session-only synchronization. The phone serializes edits from both peers.
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const fields = ['hanineWakeLockEnabled','rmiSignalStrategy','paperPositionMode','autoMarketMode',
    'lev','stop','rr','fx','sizeMode','marginPct','pyramidEntryCount','autoMaxChasePct',
    'autoMaxPositions','autoDailyLossPct','autoCooldownMin'];
  const calculated = new Set(['lev','stop','rr','fx','sizeMode','marginPct','pyramidEntryCount']);
  const keys = [...fields,'quickSwitch','signalAlerts','priceAlerts'];
  const quickKey = 'hanine.quick-switch.preferences.v265';
  let timer, peer, channel, phone, ready = false, baseline = {}, applying = false;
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

  function stop(message='연결 종료됨') {
    clearInterval(timer);
    ready = false;
    const old = peer;
    peer = channel = null;
    old?.close();
    byId('peerStop').hidden = byId('peerExchange').hidden = true;
    byId('peerIn').value = byId('peerOut').value = '';
    byId('peerPhone').disabled = byId('peerPc').disabled = false;
    status(message);
  }
  function send(type,values) { channel.send(JSON.stringify({v:1,type,values})); }
  function apply(values) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw Error();
    applying = true;
    try {
      for (const [key,value] of Object.entries(values)) {
        if (!keys.includes(key)) throw Error();
        write(key,value);
        baseline[key] = read(key);
      }
    } finally { applying = false; }
  }
  function connected() {
    ready = true;
    timer = setInterval(flush,450);
    byId('peerExchange').hidden = true;
    byId('peerIn').value = byId('peerOut').value = '';
    status('연결됨 · 설정 변경을 양쪽에 반영합니다.');
  }
  function attach(dc,owner) {
    if (dc.label !== 'hanine-settings-v1' || channel) { dc.close(); return; }
    channel = dc;
    dc.onopen = () => {
      if (owner !== peer) return;
      baseline = Object.fromEntries(keys.map(k=>[k,read(k)]));
      if (phone) send('initial',baseline);
    };
    dc.onmessage = e => {
      if (owner !== peer) return;
      try {
        if (typeof e.data !== 'string' || e.data.length>16384) throw Error();
        const {v,type,values} = JSON.parse(e.data);
        if (v!==1) throw Error();
        if (!ready && !phone && type==='initial' && Object.keys(values).length===keys.length) {
          apply(values); send('ack',{}); connected(); return;
        }
        if (!ready && phone && type==='ack') { connected(); flush(); return; }
        if (!ready || type!==(phone?'edit':'commit')) throw Error();
        apply(values);
        if (phone) send('commit',values);
      } catch { stop('일부 설정을 적용할 수 없어 연결을 종료했습니다. 양쪽 설정을 확인해 주세요.'); }
    };
    dc.onerror = () => { if (owner===peer) stop('설정 전송 연결에 문제가 발생했습니다. 다시 연결하세요.'); };
    dc.onclose = () => { if (owner===peer) stop('상대 기기와 연결이 끊겼습니다.'); };
  }
  function flush() {
    if (!ready || applying || channel?.readyState!=='open') return;
    const diff = {};
    for (const key of keys) {
      const value = read(key);
      if (fields.includes(key) && document.activeElement===byId(key) && byId(key).type==='number') continue;
      if (fields.includes(key) && byId(key).type==='number' && (!value || byId(key).validity.rangeOverflow || byId(key).validity.rangeUnderflow)) continue;
      if (!equal(value,baseline[key])) { diff[key] = value; baseline[key] = value; }
    }
    if (Object.keys(diff).length) send(phone?'commit':'edit',diff);
  }

  async function publish(owner,description) {
    await owner.setLocalDescription(description);
    if (owner.iceGatheringState!=='complete') await new Promise((resolve,reject) => {
      const timeout = setTimeout(() => { clean(); reject(Error('로컬 주소를 찾지 못했습니다. 같은 Wi-Fi인지 확인하고 다시 연결하세요.')); },15000);
      const clean = () => {
        clearTimeout(timeout);
        owner.removeEventListener('icegatheringstatechange',done);
        owner.removeEventListener('signalingstatechange',done);
      };
      const done = () => {
        if (owner.iceGatheringState==='complete' || owner.signalingState==='closed') {
          clean(); resolve();
        }
      };
      owner.addEventListener('icegatheringstatechange',done);
      owner.addEventListener('signalingstatechange',done); done();
    });
    if (peer!==owner) return;
    if (!/^a=candidate:.* typ host/m.test(owner.localDescription.sdp)) throw Error('로컬 연결 주소가 없습니다. 브라우저의 로컬 네트워크 접근 설정을 확인하세요.');
    byId('peerOut').value = JSON.stringify(owner.localDescription.toJSON());
    status(phone?'이 정보를 PC에 전달한 뒤 PC의 응답을 아래에 붙여넣으세요.':'이 응답을 휴대폰으로 전달해 주세요.');
  }
  async function start(asPhone) {
    stop(); phone = asPhone;
    try {
      const owner = new RTCPeerConnection({iceServers:[]});
      peer = owner;
      byId('peerPhone').disabled = byId('peerPc').disabled = true;
      byId('peerStop').hidden = byId('peerExchange').hidden = false;
      owner.onconnectionstatechange = () => {
        if (peer===owner && owner.connectionState==='failed') stop('직접 연결 실패 · 같은 네트워크 및 기기 간 통신 허용 여부를 확인하세요.');
      };
      if (phone) {
        status('휴대폰 연결 정보 준비 중…');
        attach(owner.createDataChannel('hanine-settings-v1'),owner);
        await publish(owner,await owner.createOffer());
      } else {
        owner.ondatachannel = e => { if (peer===owner) attach(e.channel,owner); };
        status('휴대폰에서 복사한 연결 정보를 붙여넣으세요.');
      }
    } catch(e) { stop('연결 준비 실패 · '+e.message); }
  }
  byId('peerPhone').onclick = () => start(true);
  byId('peerPc').onclick = () => start(false);
  byId('peerStop').onclick = () => stop();
  byId('peerCopy').onclick = async () => {
    const output = byId('peerOut');
    if (!output.value) return;
    try { await navigator.clipboard.writeText(output.value); status('복사됨 · 상대 기기에 전달하세요.'); }
    catch { output.focus(); output.select(); status('선택된 연결 정보를 복사하세요.'); }
  };
  byId('peerAccept').onclick = async () => {
    const owner = peer;
    try {
      const d = JSON.parse(byId('peerIn').value);
      if (d.type!==(phone?'answer':'offer') || typeof d.sdp!=='string' || d.sdp.length>32768 ||
        !/^m=application /m.test(d.sdp) || /^m=(audio|video) /m.test(d.sdp)) throw Error();
      await owner.setRemoteDescription({type:d.type,sdp:d.sdp});
      if (!phone) await publish(owner,await owner.createAnswer());
      else if (!ready) status('PC에 직접 연결 중…');
    } catch { if (owner===peer) status('연결 정보를 확인하세요. 필요하면 양쪽에서 연결을 종료하고 다시 시작하세요.'); }
  };
  window.addEventListener('pagehide',()=>{ if (peer) stop(); });
})();
