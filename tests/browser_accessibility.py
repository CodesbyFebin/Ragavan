"""Automated WCAG A/AA checks in Chromium; not a substitute for manual AT testing."""
from playwright.sync_api import sync_playwright, expect
from browser_launch import launch, close
import os, subprocess, tempfile, time, urllib.request, socket
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
AXE=ROOT/"node_modules/axe-core/axe.min.js"
def audit(page,label):
 page.add_script_tag(path=str(AXE))
 result=page.evaluate("""async()=>await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})""")
 if result["violations"]:
  violations=[{"id":v["id"],"impact":v["impact"],"nodes":[{"target":n["target"],"reason":n.get("failureSummary","")} for n in v["nodes"]]} for v in result["violations"]]
  print(label,violations,flush=True)
  return False
 print(label+": no axe WCAG A/AA violations",flush=True)
 return True
def smoke(base):
 with sync_playwright() as p:
  browser=launch(p)
  context=browser.new_context(viewport={"width":1440,"height":900},reduced_motion="reduce",bypass_csp=True)
  page=context.new_page()
  errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
  page.goto(base);expect(page.get_by_label("Access password")).to_be_visible()
  good=audit(page,"Desktop sign-in")
  page.get_by_label("Access password").fill("browser-test-password-only")
  page.get_by_role("button",name="Sign in").click()
  expect(page.get_by_text("Connected · Malayalam-first companion")).to_be_visible(timeout=10000)
  page.get_by_label("Message",exact=True).fill("add task accessibility test")
  page.get_by_role("button",name="Send",exact=True).click()
  expect(page.get_by_text("accessibility test",exact=False).last).to_be_visible()
  good=audit(page,"Desktop app") and good
  for tab in ("voice","look","manager","engine","home","data"):
   if tab=="voice":page.get_by_role("button",name="Settings").click()
   page.get_by_role("button",name=tab,exact=True).click()
   good=audit(page,"Desktop "+tab) and good
  page.keyboard.press("Escape")
  expect(page.get_by_role("button",name="Settings")).to_be_focused()
  page.set_viewport_size({"width":390,"height":844})
  good=audit(page,"Mobile app") and good
  page.get_by_role("button",name="Settings").click()
  page.get_by_role("button",name="manager",exact=True).click()
  good=audit(page,"Mobile organizer") and good
  assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
  page.keyboard.press("Escape")
  # The app registers its service worker on load (offline shell). Wait for it,
  # then dispatch a local synthetic push event. Intercept the OS notification
  # call in the test, not in production source. This verifies routing/privacy
  # without requiring external push permissions.
  service=page.evaluate("""async()=>{const r=await navigator.serviceWorker.ready;return r.scope}""")
  assert service==base+"/"
  # Evaluating inside the worker (synthetic push event) is only exposed by
  # Playwright on Chromium; Firefox and WebKit still run the rest of the audit.
  if os.environ.get("RAGAVAN_BROWSER","chromium").lower()=="chromium":
   for _ in range(100):
    if context.service_workers: break
    page.wait_for_timeout(100)
   assert context.service_workers,"service worker not attached to the context"
   worker=context.service_workers[0]
   result=worker.evaluate("""async()=>{let call=null;const original=self.registration.showNotification;try{self.registration.showNotification=async(title,options)=>{call={title,body:options.body,tag:options.tag}};self.dispatchEvent(new PushEvent('push',{data:'{"tag":"ragavan-test","title":"Private text"}'}));await Promise.resolve();return call}finally{self.registration.showNotification=original}}""")
   assert result=={"title":"Ragavan notification test","body":"Open Ragavan to view your organizer.","tag":"ragavan-test"},result
   print("Service worker push handler requested generic notification (local injection, not external delivery)",flush=True)
  else:
   print("Service worker push injection skipped: Playwright exposes worker evaluation on Chromium only",flush=True)
  assert not errors,errors
  assert good,"Automated accessibility violations found"
  print("Keyboard focus return, mobile width, service-worker registration: PASS",flush=True)
  close(browser)
if __name__=="__main__":
 with socket.socket() as sock:sock.bind(("127.0.0.1",0));port=sock.getsockname()[1]
 base=f"http://127.0.0.1:{port}"
 with tempfile.TemporaryDirectory(prefix="ragavan-a11y-") as data:
  env={**os.environ,"DATA_DIR":data,"PORT":str(port),"HOST":"127.0.0.1","RAGAVAN_PASSWORD":"browser-test-password-only","COOKIE_SECURE":"false","APP_ORIGIN":"","NODE_ENV":"test","RAGAVAN_SKIP_DOTENV":"1","SARVAM_API_KEY":"","HA_URL":"","HA_TOKEN":"","LLM_URL":"","LLM_MODEL":"","LLM_API_KEY":""}
  server=subprocess.Popen(["node","server/src/index.js"],cwd=ROOT,env=env)
  try:
   for _ in range(60):
    try:
     with urllib.request.urlopen(base+"/api/health",timeout=1) as res:
      if res.status==200:break
    except OSError:time.sleep(.2)
   else:raise RuntimeError("Server failed to start")
   smoke(base)
  finally:server.terminate();server.wait(timeout=10)
