// Hostinger Cron Jobs: run with --env-file pointing to the private deployed
// config. This calls the running API, never opens db.json in another process.
import {cronToken} from "../server/src/cron-auth.js";
import {fileURLToPath} from "node:url";
const domain=fileURLToPath(import.meta.url).match(/\/domains\/([^/]+)\/hbuilds\//)?.[1];
let origin;
try{
 origin=new URL(process.argv[2]||process.env.RAGAVAN_CRON_ORIGIN||(domain?"https://"+domain:""));
 if(origin.protocol!=="https:"||origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash)throw Error();
}catch{console.error("Set the trusted HTTPS RAGAVAN_CRON_ORIGIN or pass it as an argument");process.exit(1)}
const token=cronToken();
if(!token){console.error("Ragavan cron credential unavailable");process.exit(1)}
try{
 const r=await fetch(origin.origin+"/api/cron/tick",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:"{}",redirect:"error",signal:AbortSignal.timeout(110000)});
 if(!r.ok)throw Error("HTTP "+r.status);
 const body=await r.json();if(body.ok!==true)throw Error("Invalid response");
 console.log("Ragavan reminder scheduler OK",new Date().toISOString());
}catch(e){console.error("Ragavan cron request failed:",e.message);process.exitCode=1}
