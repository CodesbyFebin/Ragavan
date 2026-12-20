// Scope is the installed app only. No fetch handler: credentials, voice and
// organizer responses are never cached by this service worker.
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
 let tag="ragavan-reminder";
 try{const data=event.data?.json();if(typeof data?.tag==="string"&&/^ragavan-[a-z0-9-]{1,64}$/.test(data.tag))tag=data.tag}catch{}
 event.waitUntil(self.registration.showNotification(tag==="ragavan-test"?"Ragavan notification test":"Ragavan reminder",{body:"Open Ragavan to view your organizer.",tag,icon:new URL("ragavan.svg",self.registration.scope).href}));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const scope=self.registration.scope;
  const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  const existing=windows.find(client=>client.url.startsWith(scope));
  if(existing)return existing.focus();
  return self.clients.openWindow(scope);
 })());
});
