// Provider responses must be bounded before JSON decoding. Never forward upstream
// response bodies, which may contain credentials, proprietary text or diagnostics.
import {error} from "./validation.js";
export async function readBounded(response, maxBytes){
 const declared=Number(response.headers.get("content-length"));
 if(declared>maxBytes){await response.body?.cancel().catch(()=>{});throw error("Provider response exceeds size limit",502)}
 if(!response.body)throw error("Provider returned an empty response",502);
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>maxBytes)throw error("Provider response exceeds size limit",502);
   chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks,size);
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export async function readProviderJSON(response,maxBytes){
 try{return JSON.parse((await readBounded(response,maxBytes)).toString("utf8"))}
 catch(e){if(e.status)throw e;throw error("Provider returned invalid JSON",502)}
}
export async function providerFetch(url,options,label){
 let response;
 try{response=await fetch(url,options)}catch(e){
  throw error(label+(["TimeoutError","AbortError"].includes(e.name)?" timed out":" connection failed"),["TimeoutError","AbortError"].includes(e.name)?504:502);
 }
 if(!response.ok){await response.body?.cancel().catch(()=>{});throw error(label+" rejected the request ("+response.status+")",response.status===429?429:502)}
 return response;
}
