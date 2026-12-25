import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
if(process.env.RAGAVAN_SKIP_DOTENV!=="1")dotenv.config({path:path.join(root,".env")});
export const config={
  port:Number(process.env.PORT||8787),
  host:process.env.HOST||"127.0.0.1",
  password:process.env.RAGAVAN_PASSWORD||"",
  origin:process.env.APP_ORIGIN||"",
  secure:process.env.COOKIE_SECURE==="true",
  timezone:process.env.TZ||"Asia/Kolkata",
  // v3.0 RC1 additions
  username:process.env.RAGAVAN_USERNAME||"owner",
  sessionHours:Number(process.env.RAGAVAN_SESSION_HOURS||12),
  approvalThreshold:(process.env.RAGAVAN_APPROVAL_THRESHOLD||"high").toLowerCase(),
  schedulerIntervalMs:Number(process.env.RAGAVAN_SCHEDULER_INTERVAL_MS||15000),
  approvalTtlMinutes:Number(process.env.RAGAVAN_APPROVAL_TTL_MINUTES||10)
};
export function assertConfig(){
  if(!config.password && (config.origin||!["127.0.0.1","::1","localhost"].includes(config.host)||process.env.NODE_ENV==="production"))
    throw new Error("RAGAVAN_PASSWORD is required for production or network access.");
  if(!Number.isInteger(config.port)||config.port<1||config.port>65535)throw new Error("Invalid PORT");
 if(config.password && (config.password.length<16||config.password.length>1024||!config.password.trim())) throw new Error("RAGAVAN_PASSWORD must contain at least 16 characters.");
  if(config.origin){
    let url;
    try{url=new URL(config.origin)}catch{throw new Error("APP_ORIGIN must be an exact HTTPS origin");}
    const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
    if(config.origin!==url.origin||url.username||url.password||
       (url.protocol!=="https:"&&!(url.protocol==="http:"&&local)))
      throw new Error("APP_ORIGIN must be an exact HTTPS origin (HTTP loopback allowed for local tests)");
  }
  if(!Number.isFinite(config.sessionHours)||config.sessionHours<1||config.sessionHours>720)throw new Error("Invalid RAGAVAN_SESSION_HOURS");
  if(!["off","low","medium","high"].includes(config.approvalThreshold))throw new Error("RAGAVAN_APPROVAL_THRESHOLD must be off, low, medium or high");
  if(!Number.isInteger(config.schedulerIntervalMs)||config.schedulerIntervalMs<1000||config.schedulerIntervalMs>3600000)throw new Error("Invalid RAGAVAN_SCHEDULER_INTERVAL_MS");
  if(!Number.isInteger(config.approvalTtlMinutes)||config.approvalTtlMinutes<1||config.approvalTtlMinutes>1440)throw new Error("Invalid RAGAVAN_APPROVAL_TTL_MINUTES");
  new Intl.DateTimeFormat("en",{timeZone:config.timezone});
}
