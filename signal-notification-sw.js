/* BTCUSDT push notification worker (retained desktop alerts v205).
 * Remote Web Push triggers this worker even when no app window is running.
 * Server must be deployed separately; this worker never polls Binance.
 */
'use strict';
// Activate this additive click-handler update immediately; remote push
// handling below is unchanged.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
function retainedDesktopSignalKey(key){
 return typeof key==='string'&&(/^(30m|1h):(range|bear|bull):\d{10,16}:(LONG|SHORT)$/.test(key)||/^test:(30m|1h):(LONG|SHORT):\d{10,16}:[a-z0-9]+$/.test(key));
}
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const url=new URL('./',self.registration.scope);
 event.waitUntil((async()=>{
  const clientsList=await clients.matchAll({type:'window',includeUncontrolled:true});
  const key=event.notification.data?.desktopSignalKey;
  if(retainedDesktopSignalKey(key)){
   const appClients=clientsList.filter(c=>c.url.startsWith(self.registration.scope));
   if(appClients.length){
    // Confirm this specific alert in all running app windows without
    // bringing the main trading chart to the foreground.
    for(const client of appClients)client.postMessage({type:'hanine-desktop-signal-ack',key});
    return;
   }
   // If the app was closed, land on the normal app with an acknowledgment
   // parameter. The app validates it and removes it from the address bar.
   url.searchParams.set('desktopSignalAck',key);
   if(clients.openWindow)return clients.openWindow(url.href);
   return;
  }
  for(const client of clientsList){
   if(client.url.startsWith(self.registration.scope)){
    if('focus' in client)return client.focus();
   }
  }
  if(clients.openWindow)return clients.openWindow(url.href);
 })());
});

self.addEventListener('push',event=>{
 let data={};
 try{data=event.data?event.data.json():{}}catch(_){data={}}
 const title=typeof data.title==='string'?data.title:'🔔 BTCUSDT 신호';
 const opts={
  body:typeof data.body==='string'?data.body:'1분봉 RMI 확정 신호',
  tag:typeof data.tag==='string'?data.tag:'btc-rmi-alert',
  icon:'./push-icon.svg',
  badge:'./push-icon.svg',
  renotify:true,
  data:{url:new URL('./',self.registration.scope).href}
 };
 // Apple requires a visible notification for EVERY Web Push event.
 event.waitUntil(self.registration.showNotification(title,opts));
});
