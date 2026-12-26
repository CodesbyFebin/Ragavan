import {config,assertConfig,root} from "./config.js";
import path from "node:path";
import fs from "node:fs";
import {pathToFileURL} from "node:url";
import express from "express";
import {db,transaction,id,COLLECTIONS,listItems,archiveItems,sqlite,getPrefs} from "./db.js";
import {runCommand} from "./parser.js";
import {buildReport} from "./report.js";
import {sarvamTTS,sarvamSTT,speechRoundTrip,STT_MAX_BYTES,SPEAKERS} from "./sarvam.js";
import {sseHandler,startScheduler,recordReport,broadcast,tick,closeExpiredStreams,closeStreams,schedulerHealth,dispatchOutbox} from "./scheduler.js";
import {haConfigured,haEntities,haCallService,haAllowed} from "./ha.js";
import {llmConfigured,llmInfo,chatCompletion} from "./llm.js";
import {pushPublicKey,subscribePush,unsubscribePush,pushStatus,testPush} from "./push.js";
import {validCronToken} from "./cron-auth.js";
import {computeMood} from "./mood.js";
import {error,object,str,prefsPatch,itemPatch,LANGS} from "./validation.js";
import {authenticate,createSession,findSession,deleteSession,createUser,listUsers,setUserDisabled,listDevices,revokeDevice,registerDevice,ensureBootstrapUser,throttle as throttleDb,userCount} from "./auth.js";
import {approvalRequired,riskFor,createApproval,listApprovals,getApproval,decideApproval,expireApprovals} from "./approvals.js";

export const VERSION="3.0.0-rc1";

export function createApp(){
 assertConfig();db();ensureBootstrapUser();
 const app=express();app.disable("x-powered-by");
 const passwordRequired=()=>Boolean(config.password)||userCount()>0;
 let providerRequests=0;
 async function providerWork(fn){if(providerRequests>=4)throw error("Voice or device provider busy; retry shortly",503);providerRequests++;try{return await fn()}finally{providerRequests--}}
 const now=()=>Date.now();
 // A first-party session stays HttpOnly. The allowlisted remote frontend gets
 // a separate, expiring bearer session, so blocked third-party cookies do not
 // break GitHub Pages. A cookie must never authenticate a cross-origin call.
 const token=req=>{
  if(req.ragavanRemoteOrigin)return req.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
  return req.headers.cookie?.split(";").map(x=>x.trim()).find(x=>x.startsWith("ragavan_session="))?.slice(16);
 };
 // Sessions are rows in SQLite (token hash, user, device, expiry), so a restart
 // no longer signs everyone out. The mode (cookie/bearer) is bound to the row.
 const sessionOf=req=>{
  if(!passwordRequired())return {userId:null,username:null,role:"owner",deviceId:null,local:true};
  if(req.ragavanRemoteOrigin&&!req.ragavanRemoteOrigin)return null;
  const t=token(req);
  if(!t)return null;
  const session=findSession(t,req.ragavanRemoteOrigin?"bearer":"cookie");
  if(session)req.ragavanSession=session;
  return session;
 };
 const authorized=req=>Boolean(sessionOf(req));
 const cookie=(res,t,maxAge)=>res.cookie("ragavan_session",t,{httpOnly:true,sameSite:"strict",secure:config.secure,path:"/",maxAge});
 function throttle(req,kind,limit){throttleDb(kind+":"+req.ip,limit)};
 app.use((req,res,next)=>{
  res.set({"X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer",
   "Content-Security-Policy":"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' https://huggingface.co https://*.huggingface.co https://cdn-lfs.huggingface.co https://*.hf.co https://raw.githubusercontent.com https://*.githubusercontent.com; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
   "Permissions-Policy":"microphone=(self), camera=(), geolocation=()"});
  next();
 });
 app.use("/api",(req,res,next)=>{
  res.set("Cache-Control","no-store");
  // Exact allowlist, not a wildcard. Fetch Metadata filters untrusted origins
  // but MUST NOT reject an explicitly allowed cross-site frontend.
  const origin=req.get("origin");
  const host=req.get("host");
  const sameOrigin=origin&&(origin===req.protocol+"://"+host||
    (config.secure&&origin==="https://"+host));
  const allowedOrigin=Boolean(origin&&config.origin&&origin===config.origin&&!sameOrigin);
  req.ragavanRemoteOrigin=allowedOrigin;
  res.vary("Origin");
  if(origin&&!sameOrigin&&!allowedOrigin)return next(error("Cross-origin request denied",403));
  if(req.get("sec-fetch-site")==="cross-site"&&!allowedOrigin)
    return next(error("Cross-site request denied",403));
  if(allowedOrigin){
   res.set({"Access-Control-Allow-Origin":origin,
    "Access-Control-Allow-Methods":"GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type, Authorization",
    "Access-Control-Max-Age":"600"});
   if(req.method==="OPTIONS")return res.status(204).end();
  }
  // Mitigate public DNS rebinding in passwordless local mode.
  if(!passwordRequired()&&!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.get("host")||""))return next(error("Local host required",403));
  if(!["GET","HEAD","OPTIONS"].includes(req.method)&&!req.is("application/json")&&!(req.path==="/stt/sarvam"&&req.method==="POST"&&req.is("audio/*")))return next(error("JSON content type required",415));
  next();
 });
 app.use(express.json({limit:"32kb"}));
 const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
 app.get("/api/health",(_,res)=>res.json({ok:true,app:"ragavan",version:VERSION}));
 app.get("/api/session",(req,res)=>res.json({required:passwordRequired(),authenticated:authorized(req)}));
 app.post("/api/login",(req,res)=>{
  throttle(req,"login",6);
  const body=object(req.body),pass=body.password;
  if(typeof pass!=="string"||!pass.length||pass.length>1024)throw error("Invalid username or password",401);
  if(!passwordRequired())return res.json({authenticated:true});
  const username=typeof body.username==="string"&&body.username.trim()?body.username.trim().toLowerCase():config.username;
  const user=authenticate(username,pass);
  if(!user)throw error("Invalid username or password",401);
  const deviceId=registerDevice(user.id,typeof body.device==="string"?body.device:req.get("user-agent")||"Browser");
  const mode=req.ragavanRemoteOrigin?"bearer":"cookie";
  const session=createSession({userId:user.id,deviceId,mode});
  if(mode==="bearer")return res.json({authenticated:true,token:session.token,deviceId,username:user.username});
  cookie(res,session.token,config.sessionHours*3600000);
  res.json({authenticated:true,deviceId,username:user.username});
 });
 app.post("/api/logout",(req,res)=>{
  deleteSession(token(req));closeExpiredStreams();
  if(!req.ragavanRemoteOrigin)cookie(res,"",0);
  res.json({ok:true})
 });
 // Host cron authenticates only to this narrow action. It cannot establish a
 // user session, read records, or use the Pages bearer token.
 app.post("/api/cron/tick",asyncRoute(async(req,res)=>{
  throttle(req,"cron",12);
  if(req.get("origin")||!validCronToken(req.get("authorization")))throw error("Scheduler authorization required",401);
  const result=await tick();if(result===false)throw error("Reminder worker failed",503);
  res.json({ok:true,scheduler:schedulerHealth()});
 }));
 app.use("/api",(req,res,next)=>{
  const session=sessionOf(req);
  if(!session)return next(error("Sign in required",401));
  req.ragavanUser=session;
  req.isAuthorized=()=>authorized(req);
  if(!["GET","HEAD"].includes(req.method))throttle(req,"write",240);
  next();
 });
 const isOwner=req=>!passwordRequired()||req.ragavanUser?.role==="owner";
 app.get("/api/me",(req,res)=>res.json({userId:req.ragavanUser.userId||null,username:req.ragavanUser.username||"local",role:req.ragavanUser.role||"owner",deviceId:req.ragavanUser.deviceId||null,local:Boolean(req.ragavanUser.local)}));
 app.get("/api/capabilities",(_,res)=>res.json({sarvamConfigured:!!process.env.SARVAM_API_KEY,haConfigured:haConfigured(),haEntities:haEntities(),llmConfigured:llmConfigured(),llm:llmInfo(),sttConfigured:!!process.env.SARVAM_API_KEY,pushSupported:true,speakers:SPEAKERS,timezone:config.timezone,approvalThreshold:config.approvalThreshold,storage:"sqlite",version:VERSION}));
 app.get("/api/prefs",(_,res)=>res.json(getPrefs()));
 app.put("/api/prefs",(req,res)=>{const patch=prefsPatch(req.body);res.json(transaction(d=>{Object.assign(d.prefs,patch);return d.prefs}))});
 app.post("/api/mood/apply",(req,res)=>{
  const patch=prefsPatch(req.body);
  if(Object.keys(patch).some(k=>!["energy","joy","calm","focus","comfort","social","light","temp"].includes(k)))throw error("Only mood sliders accepted");
  const item=transaction(d=>{Object.assign(d.prefs,patch);const m=computeMood(d.prefs);
   Object.assign(d.prefs,{mood:m.mood,expression:m.expression});
   const entry={id:id(),...m,at:new Date().toISOString()};d.moodHistory.push(entry);return {entry,prefs:d.prefs}});
  broadcast("mood",item.entry);res.json(item);
 });

 /* ---------- identity: users and devices (P1-7) ---------- */
 app.get("/api/users",(req,res)=>{if(!isOwner(req))throw error("Owner account required",403);res.json(listUsers())});
 app.post("/api/users",(req,res)=>{
  if(!isOwner(req))throw error("Owner account required",403);
  const body=object(req.body);
  res.status(201).json(createUser({username:body.username,password:body.password,role:"member"}));
 });
 app.patch("/api/users/:id",(req,res)=>{
  if(!isOwner(req))throw error("Owner account required",403);
  const body=object(req.body);
  if(typeof body.disabled!=="boolean")throw error("Expected boolean disabled");
  if(req.ragavanUser?.userId===req.params.id&&body.disabled)throw error("You cannot disable your own account");
  res.json(setUserDisabled(req.params.id,body.disabled));
 });
 app.get("/api/devices",(req,res)=>{res.json(listDevices(req.ragavanUser.userId||""))});
 app.delete("/api/devices/:id",(req,res)=>{
  if(!req.ragavanUser.userId)throw error("Device management requires a signed-in account",409);
  const result=revokeDevice(req.ragavanUser.userId,req.params.id);closeExpiredStreams();res.json(result);
 });

 for(const name of COLLECTIONS){
  app.get("/api/"+name,(req,res)=>{
   // Back-compatible default: the full array. Paginated mode: ?limit=&cursor=
   if(req.query.limit!==undefined||req.query.cursor!==undefined){
    const limit=Number(req.query.limit??100);
    if(!Number.isFinite(limit)||limit<1||limit>1000)throw error("Invalid limit");
    const page=listItems(name,{limit,cursor:req.query.cursor??null});
    res.set("X-Total-Count",String(page.total));
    return res.json(page);
   }
   res.set("X-Total-Count",String(db()[name].length));
   res.json(db()[name]);
  });
  app.post("/api/"+name,(req,res)=>{
   const patch=itemPatch(name,req.body,true);
   const item=transaction(d=>{const item={id:id(),createdAt:new Date().toISOString(),done:false,...patch};d[name].push(item);return item});
   if(name==="reminders")queueDueReminders();
   res.status(201).json(item);
  });
  app.patch("/api/"+name+"/:id",(req,res)=>{
   const patch=itemPatch(name,req.body);
   const item=transaction(d=>{const item=d[name].find(i=>i.id===req.params.id);if(!item)throw error("Not found",404);Object.assign(item,patch);if(name==="reminders"&&Object.hasOwn(patch,"at")){item.fired=false;delete item.firedAt;}return item});
   if(name==="reminders")queueDueReminders();
   res.json(item);
  });
  app.delete("/api/"+name+"/:id",(req,res)=>{transaction(d=>{const i=d[name].findIndex(x=>x.id===req.params.id);if(i<0)throw error("Not found",404);d[name].splice(i,1)});res.json({ok:true})});
  app.delete("/api/"+name,(_,res)=>{transaction(d=>{d[name]=[]});res.json({ok:true})});
 }
 // A reminder created or rescheduled into the past is due now: run one bounded
 // scheduler pass instead of making every authenticated request pay for it.
 function queueDueReminders(){try{const p=tick();p?.catch?.(()=>{})}catch(e){console.error("Scheduler pass failed:",e.message)}}

 app.get("/api/archive/:collection",(req,res)=>{
  const name=req.params.collection;
  if(!COLLECTIONS.includes(name))throw error("Unknown collection",404);
  const limit=Number(req.query.limit||100);
  if(!Number.isFinite(limit)||limit<1||limit>1000)throw error("Invalid limit");
  res.json({items:archiveItems(name,{limit}),total:sqlite().prepare("SELECT COUNT(*) AS n FROM archive WHERE collection = ?").get(name).n});
 });
 app.get("/api/scheduler/health",(_,res)=>res.json(schedulerHealth()));
 app.get("/api/export",(_,res)=>res.json(db()));

 /* ---------- risk-based device approvals (P1-10) ---------- */
 function approvalBody(req,domain,service){
  const risk=riskFor(domain,service);
  const approval=createApproval({userId:req.ragavanUser?.userId||"local",deviceId:req.ragavanUser?.deviceId||null,action:`${domain}.${service}`,args:{domain,service},risk,reason:`${domain}.${service} is a ${risk}-risk home action`,ttlMs:config.approvalTtlMinutes*60000});
  return {approvalId:approval.id,risk,expiresAt:new Date(approval.expiresAt).toISOString()};
 }
 app.get("/api/approvals",(req,res)=>{expireApprovals();const status=typeof req.query.status==="string"?req.query.status:undefined;res.json(listApprovals({status,limit:50}))});
 app.post("/api/approvals/:id/approve",asyncRoute(async(req,res)=>{
  expireApprovals();
  const approval=getApproval(req.params.id);
  if(!approval)throw error("Approval not found",404);
  if(approval.status!=="pending")throw error(`Approval is ${approval.status}`,409);
  const args=approval.args;
  throttle(req,"ha",15);
  let ack;
  try{ack=await providerWork(()=>haCallService(args.domain,args.service))}
  catch(e){decideApproval(approval.id,"failed",{error:e.status?e.message:"Connection failed"});throw e}
  transaction(d=>{d.prefs[ack.pref]=ack.value});
  const done=decideApproval(approval.id,"approved",ack);
  res.json({ok:true,approval:done,result:ack});
 }));
 app.post("/api/approvals/:id/deny",(req,res)=>{
  expireApprovals();
  const approval=getApproval(req.params.id);
  if(!approval)throw error("Approval not found",404);
  if(approval.status!=="pending")throw error(`Approval is ${approval.status}`,409);
  res.json({ok:true,approval:decideApproval(approval.id,"denied",null)});
 });

 app.post("/api/command",asyncRoute(async(req,res)=>{
  const body=object(req.body),text=str(body.text,2000),lang=body.lang||getPrefs().lang;
  if(!LANGS.includes(lang))throw error("Invalid language");
  const scratch=db();
  let out=runCommand(text,scratch,lang);
  if(out.ha){
   const {domain,service}=out.ha,risk=riskFor(domain,service);
   if(!haAllowed(domain,service))throw error("Home Assistant action is not allowed");
   if(approvalRequired(risk)){
    const pending=approvalBody(req,domain,service);
    out={...out,intent:"DEVICE_APPROVAL_REQUIRED",mood:"thinking",expression:"q",
     reply:({ml:"ഈ ഉപകരണ നടപടിക്ക് നിങ്ങളുടെ സമ്മതം വേണം: ",manglish:"Ee upakarana nadapathinu ningalude sammatham venam: ",en:"This device action needs your approval: "})[lang]+`${domain}.${service}`,ha:null,approval:pending};
   }else try{throttle(req,"ha",15);const ack=await providerWork(()=>haCallService(domain,service));out={...out,reply:({ml:"ഹോം അസിസ്റ്റന്റ് അഭ്യർത്ഥന സ്വീകരിച്ചു.",manglish:"Home Assistant request sweekarichu.",en:"Home Assistant accepted the service request."})[lang],ha:ack}}
   catch(e){out={...out,intent:"DEVICE_ERROR",mood:"thinking",expression:"q",reply:({ml:"ഉപകരണ അഭ്യർത്ഥന പരാജയപ്പെട്ടു: ",manglish:"Device request paraajayappettu: ",en:"Device request failed: "})[lang]+(e.status?e.message:"Connection failed"),ha:null}}
  }else if(out.intent==="UNKNOWN"&&getPrefs().llmEnabled&&getPrefs().llmWhere!=="browser"){
   try{throttle(req,"llm",20);out={...out,reply:await providerWork(()=>chatCompletion(text,lang,getPrefs().mood)),intent:"LLM",mood:"calm",expression:"front"}}
   catch(e){out={...out,reply:out.reply+" (LLM unavailable: "+(e.status?e.message:"connection failed")+")",intent:"LLM_ERROR"}}
  }
  const messages=transaction(d=>{
   for(const [name,key] of [["tasks","task"],["reminders","reminder"],["notes","note"]])if(out[key])d[name].push(out[key]);
   if(out.ha?.accepted)d.prefs[out.ha.pref]=out.ha.value;
   if(out.intent!=="DEVICE_APPROVAL_REQUIRED")Object.assign(d.prefs,{mood:out.mood,expression:out.expression});
   const at=new Date().toISOString(),user={id:id(),role:"user",text,at},assistant={id:id(),role:"ragavan",text:out.reply,intent:out.intent,at};
   d.messages.push(user,assistant);
   if(d.prefs.voiceLogEnabled)d.voiceLog.push({id:id(),heard:text,intent:out.intent,at});
   d.moodHistory.push({id:id(),mood:out.mood,expression:out.expression,reason:"Command: \""+out.intent+"\"",at});
   return [user,assistant];
  });
  if(out.reminder)queueDueReminders();
  res.json({...out,messages});
 }));
 // Browser-generated answers are a user-authored reply, not a server inference.
 app.post("/api/browser-reply", (req,res)=>{
  const body=object(req.body),messageId=str(body.messageId,100),text=str(body.text,2000);
  const msg=transaction(d=>{
   if(!d.prefs.llmEnabled||d.prefs.llmWhere!=="browser")throw error("Browser model is not enabled",409);
   const m=d.messages.slice(-20).find(x=>x.id===messageId);
   if(!m||m.role!=="ragavan"||m.intent!=="UNKNOWN")throw error("No matching unmatched response",409);
   Object.assign(m,{text,intent:"BROWSER_LLM"});return m;
  });res.json(msg);
 });
 app.get("/api/report",(req,res)=>{const lang=req.query.lang||getPrefs().lang;if(!LANGS.includes(lang))throw error("Invalid language");res.json({text:buildReport(db(),lang)})});
 app.post("/api/report/now",(_,res)=>res.json(recordReport()));
 app.get("/api/push/key",(_,res)=>res.json({publicKey:pushPublicKey()}));
 app.post("/api/push/subscribe",(req,res)=>{throttle(req,"push",10);res.json(subscribePush(object(req.body)))});
 app.post("/api/push/unsubscribe",(req,res)=>res.json(unsubscribePush(object(req.body).endpoint)));
 app.post("/api/push/status",(req,res)=>res.json(pushStatus(object(req.body).endpoint)));
 app.post("/api/push/test",asyncRoute(async(req,res)=>{throttle(req,"push",10);res.json(await providerWork(()=>testPush(object(req.body).endpoint)))}));
 app.post("/api/stt/sarvam",express.raw({type:"audio/*",limit:STT_MAX_BYTES,inflate:false}),asyncRoute(async(req,res)=>{
  throttle(req,"stt",15);res.json(await providerWork(()=>sarvamSTT(req.body,req.get("content-type"),req.query.lang)));
 }));
 app.post("/api/stt/test",asyncRoute(async(req,res)=>{throttle(req,"stt",15);res.json(await providerWork(speechRoundTrip))}));
 app.post("/api/ai/test",asyncRoute(async(req,res)=>{throttle(req,"llm",20);const start=Date.now();const reply=await providerWork(()=>chatCompletion("മഴവില്ലിൽ ഏഴ് നിറങ്ങൾ ഉണ്ടാകുന്നത് എന്തുകൊണ്ട്? ഒരു ചെറിയ മലയാളം വാചകത്തിൽ വിശദീകരിക്കുക.","ml","calm"));res.json({...llmInfo(),reply,elapsedMs:Date.now()-start})}));
 app.post("/api/tts/sarvam",asyncRoute(async(req,res)=>{throttle(req,"tts",30);const audio=await providerWork(()=>sarvamTTS(object(req.body)));res.type("audio/mpeg").send(audio)}));
 app.post("/api/ha/call-service",asyncRoute(async(req,res)=>{
  throttle(req,"ha",15);const {domain,service}=object(req.body);
  if(!haAllowed(domain,service))throw error("Home Assistant action is not allowed");
  const risk=riskFor(domain,service);
  if(approvalRequired(risk)){res.status(202).json({approvalRequired:true,...approvalBody(req,domain,service)});return}
  const ack=await providerWork(()=>haCallService(domain,service));transaction(d=>{d.prefs[ack.pref]=ack.value});res.json(ack);
 }));
 app.get("/api/events/stream",sseHandler);
 app.use("/api",(_,res)=>res.status(404).json({error:"Unknown API route"}));
 const dist=path.join(root,"client","dist");
 if(fs.existsSync(dist)){app.use(express.static(dist));app.get("/",(_,res)=>res.sendFile(path.join(dist,"index.html")))}
 app.use((e,req,res,next)=>{
  if(res.headersSent)return next(e);
  const status=Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:500;
  if(status===500)console.error("Request failed:",e.name);
  if(status===429)res.set("Retry-After","60");
  const message=e.type==="entity.parse.failed"?"Malformed JSON":e.type==="entity.too.large"?"Request body too large":status===500?"Internal server error":e.message;
  res.status(status).json({error:message});
 });
 return app;
}
export function startServer(){
 const app=createApp(),server=app.listen(config.port,config.host,()=>console.log("Ragavan listening on "+config.host+":"+config.port));
 const stop=startScheduler();
 for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>{stop();closeStreams();server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),5000).unref()});
 return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)startServer();
