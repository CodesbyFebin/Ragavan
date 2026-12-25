import {error} from "./validation.js";
import {providerFetch,readBounded} from "./upstream.js";
const spec={
 light:{env:"HA_LIGHT_ENTITY",services:["turn_on","turn_off"],pref:"haLights"},
 fan:{env:"HA_FAN_ENTITY",services:["turn_on","turn_off"],pref:"haFan"},
 media_player:{env:"HA_MEDIA_ENTITY",services:["media_play","media_pause"],pref:"haMusic"}
};
export const haEntities=()=>Object.fromEntries(Object.entries(spec).map(([k,s])=>[k,Boolean(process.env[s.env]&&new RegExp("^"+k+"\\.[a-z0-9_]+$").test(process.env[s.env]))]));
export const haAllowed=(domain,service)=>Boolean(Object.hasOwn(spec,domain)&&spec[domain]&&spec[domain].services.includes(service));
export const haConfigured=()=>Boolean(process.env.HA_URL&&process.env.HA_TOKEN&&Object.values(haEntities()).some(Boolean));
export async function haCallService(domain,service){
 const s=Object.hasOwn(spec,domain)&&spec[domain];
 if(!s||!s.services.includes(service))throw error("Home Assistant action is not allowed");
 if(!haConfigured()||!haEntities()[domain])throw error("Home Assistant device is not configured",503);
 const base=new URL(process.env.HA_URL);
 if(!["http:","https:"].includes(base.protocol)||base.username||base.password)throw error("Invalid HA_URL",503);
 const res=await providerFetch(new URL("/api/services/"+domain+"/"+service,base),{
  method:"POST",headers:{Authorization:"Bearer "+process.env.HA_TOKEN,"Content-Type":"application/json"},
  body:JSON.stringify({entity_id:process.env[s.env]}),signal:AbortSignal.timeout(10000),redirect:"error"
 },"Home Assistant");
 // HA confirms service acceptance, not physical state.
 await readBounded(res,1024*1024);
 return {accepted:true,pref:s.pref,value:["turn_on","media_play"].includes(service)};
}
