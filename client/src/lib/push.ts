import {api} from "./api";
export function pushAvailable(){return isSecureContext&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window}
const scope=()=>new URL(import.meta.env.BASE_URL,location.origin).href;
async function existing(){return navigator.serviceWorker.getRegistration(scope())}
export async function pushState(){
 if(!pushAvailable())return false;
 const reg=await existing(),sub=await reg?.pushManager.getSubscription();
 if(!sub)return false;
 return (await api.pushStatus(sub.endpoint)).subscribed;
}
export async function enablePush(){
 if(!pushAvailable())throw new Error("This browser does not support web push");
 // Permission must be requested directly from a user gesture.
 const permission=await Notification.requestPermission();
 if(permission!=="granted")throw new Error("Notification permission was not granted");
 const {publicKey}=await api.pushKey();
 const reg=await navigator.serviceWorker.register(new URL("sw.js",scope()),{scope:scope()});
 const ready=reg.active?reg:await navigator.serviceWorker.ready;
 let subscription=await ready.pushManager.getSubscription();
 if(subscription){
  const result=await api.pushStatus(subscription.endpoint);
  if(result.subscribed)return;
  await subscription.unsubscribe();
 }
 const bytes=Uint8Array.from(atob(publicKey.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(publicKey.length/4)*4,"=")),c=>c.charCodeAt(0));
 subscription=await ready.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
 try{await api.pushSubscribe(subscription.toJSON())}catch(e){await subscription.unsubscribe().catch(()=>{});throw e}
}
export async function disablePush(){
 const reg=await existing(),sub=await reg?.pushManager.getSubscription();if(!sub)return;
 await api.pushUnsubscribe(sub.endpoint);await sub.unsubscribe();
}
export async function testPush(){
 const reg=await existing(),sub=await reg?.pushManager.getSubscription();if(!sub)throw new Error("Enable notifications first");
 return api.pushTest(sub.endpoint);
}
