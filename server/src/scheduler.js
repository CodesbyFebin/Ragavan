import {db,transaction,id} from "./db.js";
import {buildReport} from "./report.js";
import {dispatchPush} from "./push.js";
import {error} from "./validation.js";
const clients=new Map();
export function sseHandler(req,res){
 if(clients.size>=32)throw error("Too many live connections; close unused tabs",429);
 res.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-store, no-transform","Connection":"keep-alive","X-Accel-Buffering":"no"});
 res.write("event: hello\ndata: {}\n\n");
 clients.set(res,req.isAuthorized);
 const heartbeat=setInterval(()=>{if(res.writableEnded)return;if(!req.isAuthorized()||res.writableLength>65536){res.end();return}res.write(": heartbeat\n\n")},15000);
 res.on("close",()=>{clearInterval(heartbeat);clients.delete(res)});
}
export function closeExpiredStreams(){for(const [res,valid] of clients)if(!valid())res.end()}
export function closeStreams(){for(const res of clients.keys())res.end()}
export function broadcast(event,data){
 for(const [res,isAuthorized] of clients) if(!res.writableEnded){if(!isAuthorized()){res.end();continue}if(res.writableLength>65536){res.end();continue}res.write("event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n")}
}
export function recordReport(){
 const msg=transaction(d=>{const m={id:id(),role:"ragavan",text:buildReport(d,d.prefs.lang),intent:"REPORT",at:new Date().toISOString()};d.messages.push(m);return m});
 broadcast("report",msg);return msg;
}
const hourKey=d=>new Intl.DateTimeFormat("en-CA",{timeZone:process.env.TZ||"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).format(d);
let lastHour=hourKey(new Date());
export function tick(now=new Date()){
 const due=db().reminders.filter(r=>!r.done&&!r.fired&&Number.isFinite(Date.parse(r.at))&&Date.parse(r.at)<=now.getTime()).map(r=>r.id);
 if(due.length){
  const msgs=transaction(d=>due.map(rid=>{const r=d.reminders.find(x=>x.id===rid);r.fired=true;r.firedAt=now.toISOString();
   const label={ml:"ഓർമ്മിപ്പിക്കൽ: ",manglish:"Ormippikkal: ",en:"Reminder: "}[d.prefs.lang];
   const m={id:id(),role:"ragavan",text:label+r.title,intent:"REMINDER",at:now.toISOString()};d.messages.push(m);return m}));
  for(const m of msgs)broadcast("reminder",m);
 }
 const hour=hourKey(now);
 if(hour!==lastHour){lastHour=hour;if(db().prefs.hourly)recordReport()}
 return dispatchPush(now.getTime()).catch(()=>{console.error("Reminder push worker failed");return false});
}
export function startScheduler(){tick();const timer=setInterval(()=>{try{tick()}catch(e){console.error("Scheduler error:",e.message)}},15000);return ()=>clearInterval(timer)}
