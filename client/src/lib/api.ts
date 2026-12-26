// A static GitHub Pages deployment has no API by itself. The configured
// HTTPS backend can be changed at runtime when a temporary tunnel rotates.
// Never auto-select an endpoint from URL/query parameters.
const endpointKey="ragavan.backend.v2";
function normalizeEndpoint(value:string):string {
 const url=new URL(value.trim());
 const loopback=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
 if((url.protocol!=="https:"&&!(url.protocol==="http:"&&loopback))||
    url.username||url.password||url.pathname!=="/"||url.search||url.hash)
  throw new Error("Enter an HTTPS origin only, without credentials, path, or query.");
 return url.origin;
}
function configuredEndpoint(){
 let saved="";try{saved=sessionStorage.getItem(endpointKey)||""}catch{}
 for(const value of [saved,import.meta.env.VITE_API_URL||""]){
  if(value)try{return normalizeEndpoint(value)}catch{}
 }return "";
}
let endpoint=configuredEndpoint();
const projectPage=import.meta.env.BASE_URL!=="/";
let bearer="";
let generation=0;let sessionAbort=new AbortController();
function resetSession(){generation++;bearer="";sessionAbort.abort();sessionAbort=new AbortController()} // Intentionally memory only, never localStorage, URL or logs.
function remote(){return Boolean(endpoint&&endpoint!==window.location.origin)}
function url(path:string){
 if(projectPage&&!endpoint)throw new Error("Enter the HTTPS URL of your running Ragavan backend.");
 return endpoint+path;
}
function setEndpoint(value:string){
 const next=normalizeEndpoint(value);
 if(location.protocol==="https:"&&next.startsWith("http:"))throw new Error("An HTTPS page requires an HTTPS backend.");
 resetSession();endpoint=next;try{sessionStorage.setItem(endpointKey,next)}catch{}
}
function authRequired(){resetSession();window.dispatchEvent(new Event("ragavan-auth-required"))}
function responseError(res:Response,path:string,epoch=generation){
 if(res.status===401&&path!=="/api/login"&&epoch===generation)authRequired();
 return res.json().catch(()=>({})).then(body=>new Error(body.error||"HTTP "+res.status));
}
/** AbortSignal.any() where available, with a manual fallback for older WebKit. */
function anySignal(signals: AbortSignal[]): AbortSignal {
 const anyFn=(AbortSignal as any).any;
 if(typeof anyFn==="function")return anyFn.call(AbortSignal,signals);
 const controller=new AbortController();
 for(const s of signals){
  if(s.aborted){controller.abort(s.reason);return controller.signal}
  s.addEventListener("abort",()=>controller.abort(s.reason),{once:true});
 }
 return controller.signal;
}
function request(path:string,opts:RequestInit={}){
 const headers=new Headers(opts.headers);
 if(opts.body!==undefined&&!headers.has("Content-Type"))headers.set("Content-Type","application/json");
 if(remote()&&bearer)headers.set("Authorization","Bearer "+bearer);
 return fetch(url(path),{...opts,signal:opts.signal?anySignal([opts.signal,sessionAbort.signal]):sessionAbort.signal,headers,credentials:remote()?"omit":"same-origin",redirect:remote()?"error":"follow",cache:"no-store"});
}
async function req<T=any>(path:string,opts:RequestInit={}):Promise<T>{
 const epoch=generation;
 const res=await request(path,{...opts,signal:opts.signal||AbortSignal.timeout(40000)});
 if(!res.ok)throw await responseError(res,path,epoch);
 const body=await res.json();if(epoch!==generation)throw new Error("Session changed");return body;
}
const json=(method:string,body={})=>({method,body:JSON.stringify(body)});
export const api={
 endpoint:()=>endpoint,
 needsEndpoint:()=>projectPage&&!endpoint,
 connect:setEndpoint,
 clearSession:resetSession,
 generation:()=>generation,
 async session(){
  const data=await req("/api/session");
  if(typeof data.required!=="boolean"||typeof data.authenticated!=="boolean"||(remote()&&!data.required))
   throw new Error("The configured backend does not offer a protected Ragavan session.");
  return data;
 },
 async login(password:string){
  const data=await req("/api/login",json("POST",{password}));
  if(remote()){
   if(typeof data.token!=="string"||!(/^[a-f0-9]{64}$/i.test(data.token)))
     throw new Error("The backend needs the latest Ragavan cross-origin update.");
   bearer=data.token;
  }
  return {authenticated:data.authenticated};
 },
 async logout(){try{return await req("/api/logout",json("POST"))}finally{resetSession()}},
 health:()=>req("/api/capabilities"),
 pushKey:()=>req<{publicKey:string}>("/api/push/key"),
 pushSubscribe:(subscription:PushSubscriptionJSON)=>req("/api/push/subscribe",json("POST",subscription)),
 pushUnsubscribe:(endpoint:string)=>req("/api/push/unsubscribe",json("POST",{endpoint})),
 pushStatus:(endpoint:string)=>req<{subscribed:boolean}>("/api/push/status",json("POST",{endpoint})),
 pushTest:(endpoint:string)=>req("/api/push/test",json("POST",{endpoint})),
 transcribe:(audio:Blob,lang:string,signal?:AbortSignal)=>req<{transcript:string;language:string;model:string;elapsedMs:number}>("/api/stt/sarvam?lang="+encodeURIComponent(lang),{method:"POST",headers:{"Content-Type":audio.type},body:audio,signal:signal?anySignal([signal,AbortSignal.timeout(35000)]):AbortSignal.timeout(35000)}),
 speechTest:()=>req<{transcript:string;expected:string;model:string;match:boolean;elapsedMs:number;source:string}>("/api/stt/test",{...json("POST"),signal:AbortSignal.timeout(60000)}),
 aiTest:()=>req<{provider:string;model:string;reply:string;elapsedMs:number}>("/api/ai/test",json("POST")),
 prefs:()=>req("/api/prefs"),
 savePrefs:(p:any)=>req("/api/prefs",json("PUT",p)),
 list:(name:string)=>req("/api/"+name),
 create:(name:string,body:any)=>req("/api/"+name,json("POST",body)),
 patch:(name:string,id:string,body:any)=>req("/api/"+name+"/"+encodeURIComponent(id),json("PATCH",body)),
 remove:(name:string,id:string)=>req("/api/"+name+"/"+encodeURIComponent(id),json("DELETE")),
 clear:(name:string)=>req("/api/"+name,json("DELETE")),
 command:(text:string,lang:string)=>req("/api/command",json("POST",{text,lang})),
 browserReply:(messageId:string,text:string)=>req("/api/browser-reply",json("POST",{messageId,text})),
 mood:(patch:any)=>req("/api/mood/apply",json("POST",patch)),
 reportNow:()=>req("/api/report/now",json("POST")),
 ha:(domain:string,service:string)=>req("/api/ha/call-service",json("POST",{domain,service})),
 export:()=>req("/api/export"),
 async sarvamAudio(text:string,speaker:string,mood:string,lang:string,signal:AbortSignal):Promise<Blob>{
  const epoch=generation;
  const res=await request("/api/tts/sarvam",{...json("POST",{text,speaker,mood,lang:lang==="en"?"en-IN":"ml-IN"}),signal:anySignal([signal,AbortSignal.timeout(30000)])});
  if(!res.ok)throw await responseError(res,"/api/tts/sarvam",epoch);
  if(!res.headers.get("Content-Type")?.startsWith("audio/mpeg"))throw new Error("Voice server returned unexpected content");
  const blob=await res.blob();if(epoch!==generation||!blob.size||blob.size>8*1024*1024)throw new Error("Voice response rejected");return blob;
 },
 subscribe(onEvent:(event:string,data:any)=>void,onConnection:(online:boolean)=>void){
  // EventSource cannot attach bearer headers. Fetch streaming preserves SSE
  // framing, supports both authentication modes, and aborts cleanly on logout.
  const controller=new AbortController(), signal=controller.signal;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let disconnected=false;let failures=0;const epoch=generation;
  const reconnect=()=>{if(!signal.aborted)timer=setTimeout(()=>void stream(),Math.min(30000,1000*2**Math.min(failures++,5))+Math.random()*300)};
  async function stream(){
   const connection=new AbortController();let watchdog:ReturnType<typeof setTimeout>;
   const arm=()=>{clearTimeout(watchdog);watchdog=setTimeout(()=>connection.abort(),45000)};arm();
   try{
    const response=await request("/api/events/stream",{signal:anySignal([signal,connection.signal]),headers:{Accept:"text/event-stream"}});
    if(response.status===401){if(epoch===generation)authRequired();return}
    if(!response.ok||!response.body||!response.headers.get("Content-Type")?.includes("text/event-stream"))throw new Error("SSE unavailable");
    if(signal.aborted)return;
    onConnection(true);disconnected=false;failures=0;
    const reader=response.body.getReader(), decoder=new TextDecoder();
    let buffer="",event="message",data:string[]=[];
    function line(input:string){
     const value=input.endsWith("\r")?input.slice(0,-1):input;
     if(!value){
      if(data.length&&["report","reminder","mood"].includes(event)){
       try{onEvent(event,JSON.parse(data.join("\n")))}catch{}
      }
      event="message";data=[];return;
     }
     if(value.startsWith(":"))return;
     const idx=value.indexOf(":");
     const name=idx<0?value:value.slice(0,idx);
     let raw=idx<0?"":value.slice(idx+1);if(raw.startsWith(" "))raw=raw.slice(1);
     if(name==="event")event=raw;else if(name==="data")data.push(raw);
    }
    try{
     while(!signal.aborted){
      const {done,value}=await reader.read();if(done)break;arm();
      buffer+=decoder.decode(value,{stream:true});
      let i:number;while((i=buffer.indexOf("\n"))>=0){line(buffer.slice(0,i));buffer=buffer.slice(i+1)}
      if(buffer.length>65536||data.join("").length>65536)throw new Error("Invalid SSE frame");
     }
    }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
   }catch{/* Network failure is recoverable; application remains connected only after a successful stream. */}
   finally{clearTimeout(watchdog)}
   if(!signal.aborted&&epoch===generation){if(!disconnected){onConnection(false);disconnected=true}reconnect()}
  }
  void stream();
  return ()=>{controller.abort();if(timer!==undefined)clearTimeout(timer)};
 }
};
