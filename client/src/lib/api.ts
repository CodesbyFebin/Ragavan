// Empty = same origin (server serves the client). Set VITE_API_URL when the client
// is hosted elsewhere (e.g. GitHub Pages) and the API runs on its own host.
const API=(import.meta.env.VITE_API_URL||"").replace(/\/$/,"");
const CREDENTIALS:RequestCredentials=API?"include":"same-origin";
async function req<T=any>(path:string,opts:RequestInit={}):Promise<T>{
 const res=await fetch(API+path,{...opts,credentials:CREDENTIALS,headers:{"Content-Type":"application/json",...opts.headers},signal:opts.signal||AbortSignal.timeout(40000)});
 if(!res.ok){
  if(res.status===401&&path!=="/api/login")window.dispatchEvent(new Event("ragavan-auth-required"));
  throw new Error((await res.json().catch(()=>({}))).error||"HTTP "+res.status);
 }
 return res.json();
}
const json=(method:string,body={})=>({method,body:JSON.stringify(body)});
export const api={
 session:()=>req("/api/session"),
 login:(password:string)=>req("/api/login",json("POST",{password})),
 logout:()=>req("/api/logout",json("POST")),
 health:()=>req("/api/capabilities"),
 prefs:()=>req("/api/prefs"),
 savePrefs:(p:any)=>req("/api/prefs",json("PUT",p)),
 list:(name:string)=>req("/api/"+name),
 create:(name:string,body:any)=>req("/api/"+name,json("POST",body)),
 patch:(name:string,id:string,body:any)=>req("/api/"+name+"/"+encodeURIComponent(id),json("PATCH",body)),
 remove:(name:string,id:string)=>req("/api/"+name+"/"+encodeURIComponent(id),json("DELETE")),
 clear:(name:string)=>req("/api/"+name,json("DELETE")),
 command:(text:string,lang:string)=>req("/api/command",json("POST",{text,lang})),
 mood:(patch:any)=>req("/api/mood/apply",json("POST",patch)),
 reportNow:()=>req("/api/report/now",json("POST")),
 ha:(domain:string,service:string)=>req("/api/ha/call-service",json("POST",{domain,service})),
 export:()=>req("/api/export"),
 async sarvamAudio(text:string,speaker:string,mood:string,lang:string,signal:AbortSignal):Promise<Blob>{
  const res=await fetch(API+"/api/tts/sarvam",{...json("POST",{text,speaker,mood,lang:lang==="ml"?"ml-IN":"en-IN"}),headers:{"Content-Type":"application/json"},credentials:CREDENTIALS,signal});
  if(!res.ok)throw new Error((await res.json().catch(()=>({}))).error||"Sarvam "+res.status);
  return res.blob();
 },
 subscribe(onEvent:(event:string,data:any)=>void,onConnection:(online:boolean)=>void){
  const es=new EventSource(API+"/api/events/stream",{withCredentials:Boolean(API)});
  es.onopen=()=>onConnection(true);es.onerror=()=>onConnection(false);
  for(const ev of ["report","reminder","mood"])es.addEventListener(ev,(e:any)=>{try{onEvent(ev,JSON.parse(e.data))}catch{}});
  return ()=>es.close();
 }
};
