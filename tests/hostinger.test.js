import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";

test("managed Node launcher imports entry and starts protected Ragavan API", {timeout:15000}, async()=>{
 const listener=net.createServer();
 listener.listen(0,"127.0.0.1"); await once(listener,"listening");
 const port=listener.address().port;
 await new Promise((resolve,reject)=>listener.close(err=>err?reject(err):resolve()));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ragavan-hostinger-test-"));
 const child=spawn(process.execPath,["--input-type=module","--eval","await import('./server/src/hostinger.js')"],{
  env:{...process.env,RAGAVAN_SKIP_DOTENV:"1",NODE_ENV:"production",HOST:"127.0.0.1",PORT:String(port),DATA_DIR:dir,RAGAVAN_PASSWORD:"test-only-password-long",APP_ORIGIN:"https://codesbyfebin.github.io",COOKIE_SECURE:"true",SARVAM_API_KEY:""},stdio:["ignore","pipe","pipe"]
 });
 let output="";
 child.stdout.on("data",b=>output+=b);
 child.stderr.on("data",b=>output+=b);
 const exit=once(child,"exit");
 try{
  const base="http://127.0.0.1:"+port;
  let health;
  const until=Date.now()+8000;
  while(Date.now()<until){
   if(child.exitCode!==null)assert.fail("Hosted server exited: "+output);
   try{health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(500)});break}catch{await delay(100)}
  }
  assert.equal(health?.status,200,output);
  assert.equal((await health.json()).app,"ragavan");
  const headers={Origin:"https://codesbyfebin.github.io","Sec-Fetch-Site":"cross-site"};
  const session=await fetch(base+"/api/session",{headers});
  assert.equal(session.headers.get("access-control-allow-origin"),headers.Origin);
  assert.deepEqual(await session.json(),{required:true,authenticated:false});
  assert.equal((await fetch(base+"/api/prefs",{headers})).status,401);
  assert.ok(fs.existsSync(path.join(dir,"db.sqlite")));
 } finally {
  if(child.exitCode===null)child.kill("SIGTERM");
  const force=setTimeout(()=>child.kill("SIGKILL"),2500);force.unref();
  await exit;clearTimeout(force);fs.rmSync(dir,{recursive:true,force:true});
 }
});
