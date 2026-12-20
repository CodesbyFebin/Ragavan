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
  timezone:process.env.TZ||"Asia/Kolkata"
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
  new Intl.DateTimeFormat("en",{timeZone:config.timezone});
}
