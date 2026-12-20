import {error} from "./validation.js";
import {providerFetch,readProviderJSON} from "./upstream.js";
export function llmInfo(){
 if(process.env.LLM_URL||process.env.LLM_MODEL)return process.env.LLM_URL&&process.env.LLM_MODEL?{provider:"custom",model:process.env.LLM_MODEL}:null;
 return process.env.SARVAM_API_KEY?{provider:"Sarvam",model:"sarvam-105b-conversations"}:null;
}
export const llmConfigured=()=>Boolean(llmInfo());
export async function chatCompletion(text,lang,mood){
 if(!llmConfigured())throw error("LLM provider not configured",503);
 const info=llmInfo(),sarvam=info.provider==="Sarvam";
 const url=new URL(sarvam?"https://api.sarvam.ai/v2/chat/completions":process.env.LLM_URL);
 if(!["https:","http:"].includes(url.protocol)||url.username||url.password)throw error("Invalid LLM_URL",503);
 const res=await providerFetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),
 headers:{"Content-Type":"application/json",...(sarvam?{"api-subscription-key":process.env.SARVAM_API_KEY}:process.env.LLM_API_KEY?{Authorization:"Bearer "+process.env.LLM_API_KEY}:{})},
 body:JSON.stringify({model:info.model,messages:[{role:"system",content:"You are Ragavan, a friendly Malayalam-first personal assistant. Reply in "+({ml:"Malayalam",manglish:"Romanized Malayalam",en:"English"}[lang])+". Character mood: "+mood+". Keep it brief. Do not claim to operate devices or save data. You have no tools."},{role:"user",content:text}],max_tokens:300,stream:false})},"LLM provider");
 const reply=(await readProviderJSON(res,1024*1024))?.choices?.[0]?.message?.content;
 if(typeof reply!=="string"||!reply.trim())throw error("LLM provider returned no text",502);
 return reply.trim().slice(0,2000);
}
