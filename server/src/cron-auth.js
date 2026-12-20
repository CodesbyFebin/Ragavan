// Domain-separated service credential. Never send the access password itself
// to the scheduler endpoint or put either credential in a URL.
import {createHmac,timingSafeEqual} from "node:crypto";
export function cronToken(env=process.env){
 if(env.RAGAVAN_CRON_TOKEN)return env.RAGAVAN_CRON_TOKEN.length>=32?env.RAGAVAN_CRON_TOKEN:"";
 return env.RAGAVAN_PASSWORD?createHmac("sha256",env.RAGAVAN_PASSWORD).update("ragavan-cron-v1").digest("hex"):"";
}
export function validCronToken(header,env=process.env){
 const expected=cronToken(env),supplied=typeof header==="string"?header.match(/^Bearer (\S{1,1024})$/)?.[1]:"";
 if(!expected||!supplied)return false;
 const a=Buffer.from(expected),b=Buffer.from(supplied);
 return a.length===b.length&&timingSafeEqual(a,b);
}
