from playwright.sync_api import sync_playwright,expect
import os, subprocess, tempfile, time, urllib.request, socket
from pathlib import Path
def smoke(base):
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True, **({"executable_path":os.environ["RAGAVAN_CHROMIUM_PATH"]} if os.environ.get("RAGAVAN_CHROMIUM_PATH") else {}), args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"])
  page=browser.new_page(viewport={"width":1440,"height":900})
  errors=[]
  page.on("pageerror", lambda e: errors.append(str(e)))
  page.goto(base)
  expect(page.get_by_role("heading",name="Ragavan.")).to_be_visible()
  page.get_by_label("Access password").fill("browser-test-password-only")
  page.get_by_role("button",name="Sign in").click()
  expect(page.get_by_role("button",name="Settings")).to_be_visible()
  expect(page.get_by_text("Connected · Malayalam-first companion")).to_be_visible(timeout=10000)
  page.get_by_label("Message",exact=True).fill("add task verify Ragavan")
  page.get_by_role("button",name="Send",exact=True).click()
  expect(page.get_by_text("verify Ragavan",exact=False).last).to_be_visible(timeout=10000)
  page.get_by_role("button",name="Settings").click()
  page.get_by_role("button",name="manager",exact=True).click()
  expect(page.get_by_text("verify Ragavan",exact=True)).to_be_visible()
  page.get_by_label("Search organizer").fill("not found")
  expect(page.get_by_text("No matching tasks.")).to_be_visible()
  page.get_by_label("Search organizer").fill("verify")
  page.get_by_role("button",name="Edit verify Ragavan").click()
  page.get_by_role("region",name="tasks",exact=True).get_by_placeholder("Add task").fill("verify upgraded Ragavan")
  page.get_by_role("button",name="Save changes").click()
  expect(page.get_by_text("verify upgraded Ragavan",exact=True)).to_be_visible()
  page.get_by_label("Search organizer").fill("")
  page.get_by_text("verify upgraded Ragavan",exact=True).click()
  expect(page.get_by_text("verify upgraded Ragavan",exact=True)).to_have_class("done")
  page.get_by_role("button",name="look",exact=True).click()
  page.get_by_role("button",name="heart",exact=True).click()
  page.get_by_role("button",name="crown",exact=True).click()
  page.get_by_role("button",name="Close settings").click()
  expect(page.get_by_role("img",name="Ragavan the blue blob, Love, wearing crown")).to_be_visible()
  page.get_by_role("button",name="Settings").click()
  page.get_by_role("button",name="engine",exact=True).click()
  page.get_by_role("button",name="Apply mood").click()
  expect(page.get_by_role("status").get_by_text("Mood saved")).to_be_visible()
  page.get_by_role("button",name="Close settings").click()
  page.get_by_label("Message",exact=True).fill("remember browser verified")
  page.get_by_role("button",name="Send",exact=True).click()
  expect(page.get_by_text("browser verified",exact=False).last).to_be_visible(timeout=10000)
  page.get_by_label("Search conversation").fill("no matches 123")
  expect(page.get_by_text("No matching messages.")).to_be_visible()
  page.get_by_label("Search conversation").fill("")
  page.reload()
  expect(page.get_by_text("browser verified",exact=False).last).to_be_visible(timeout=10000)
 
  page.set_viewport_size({"width":390,"height":844})
 
  assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),"mobile horizontal overflow"
  page.get_by_role("button",name="Settings").click()
  page.get_by_role("button",name="data",exact=True).click()
  with page.expect_download() as download:
   page.get_by_role("button",name="Export all data").click()
  assert download.value.suggested_filename=="ragavan-data.json"
  page.keyboard.press("Escape")
  expect(page.get_by_role("dialog",name="Settings")).not_to_be_visible()
  page.get_by_role("button",name="Sign out").click()
  expect(page.get_by_label("Access password")).to_be_visible()
  assert not errors,errors
  print("Browser smoke PASS: login, authenticated SSE, command, persistent manager, appearance, mood, memory, reload, responsive layout, export, logout; zero page errors.")
  browser.close()
if __name__=="__main__":
    root=Path(__file__).resolve().parents[1]
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
    base=f"http://127.0.0.1:{port}"
    with tempfile.TemporaryDirectory(prefix="ragavan-e2e-") as data:
        env={**os.environ,"DATA_DIR":data,"PORT":str(port),"HOST":"127.0.0.1","RAGAVAN_PASSWORD":"browser-test-password-only","COOKIE_SECURE":"false","APP_ORIGIN":"","NODE_ENV":"test","RAGAVAN_SKIP_DOTENV":"1","SARVAM_API_KEY":"","HA_URL":"","HA_TOKEN":"","LLM_URL":"","LLM_MODEL":"","LLM_API_KEY":""}
        server=subprocess.Popen(["node","server/src/index.js"],cwd=root,env=env)
        try:
            for _ in range(60):
                try:
                    with urllib.request.urlopen(base+"/api/health",timeout=1) as res:
                        if res.status==200: break
                except OSError: time.sleep(.2)
            else: raise RuntimeError("Server failed to start")
            smoke(base)
        finally:
            server.terminate()
            server.wait(timeout=10)
