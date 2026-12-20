"""Real cross-origin browser smoke against a GitHub Pages-style static build.

Run VITE_BASE=/Ragavan/ VITE_API_URL="" npm run build first.
The static site and API use distinct loopback hosts and fresh temporary data.
No production keys or external services are used.
"""
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os, socket, subprocess, tempfile, threading, time, urllib.request

def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1",0))
        return s.getsockname()[1]

def main():
    root=Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix="ragavan-online-") as temp:
        temp=Path(temp)
        (temp/"Ragavan").symlink_to(root/"client/dist",target_is_directory=True)
        static=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=temp))
        threading.Thread(target=static.serve_forever,daemon=True).start()
        origin=f"http://localhost:{static.server_port}"
        api_port=port()
        backend=f"http://127.0.0.1:{api_port}"
        env={**os.environ,"DATA_DIR":str(temp/"data"),"PORT":str(api_port),"HOST":"127.0.0.1",
             "RAGAVAN_PASSWORD":"browser-online-test-secret","COOKIE_SECURE":"false","APP_ORIGIN":origin,
             "NODE_ENV":"test","RAGAVAN_SKIP_DOTENV":"1","SARVAM_API_KEY":"","HA_URL":"","HA_TOKEN":"","LLM_URL":"","LLM_MODEL":"","LLM_API_KEY":""}
        server=subprocess.Popen(["node","server/src/index.js"],cwd=root,env=env)
        try:
            for _ in range(60):
                try:
                    with urllib.request.urlopen(backend+"/api/health",timeout=1) as r:
                        if r.status==200:break
                except OSError:time.sleep(.2)
            else:raise RuntimeError("API failed to boot")
            with sync_playwright() as p:
                browser=p.chromium.launch(headless=True,
                    **({"executable_path":os.environ["RAGAVAN_CHROMIUM_PATH"]} if os.environ.get("RAGAVAN_CHROMIUM_PATH") else {}),
                    args=["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--test-third-party-cookie-phaseout"])
                ctx=browser.new_context(viewport={"width":390,"height":844})
                page=ctx.new_page()
                errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.goto(origin+"/Ragavan/")
                expect(page.get_by_label("Backend HTTPS URL")).to_be_visible()
                page.get_by_label("Backend HTTPS URL").fill(backend)
                page.get_by_role("button",name="Connect backend").click()
                expect(page.get_by_label("Access password")).to_be_visible()
                expect(page.get_by_text("Backend: "+backend)).to_be_visible()
                page.get_by_label("Access password").fill("browser-online-test-secret")
                with page.expect_request(lambda r:r.url==backend+"/api/login" and r.method=="POST") as sent:
                    page.get_by_role("button",name="Sign in").click()
                headers=sent.value.all_headers()
                assert headers["origin"]==origin
                assert headers["sec-fetch-site"]=="cross-site",headers
                expect(page.get_by_text("Connected · Malayalam-first companion")).to_be_visible(timeout=15000)
                assert not ctx.cookies(backend),"Remote browser must not depend on third-party cookies"
                assert page.evaluate("Object.keys(sessionStorage)") == ["ragavan.backend.v2"]
                page.get_by_label("Message",exact=True).fill("add task live online check")
                page.get_by_role("button",name="Send",exact=True).click()
                expect(page.get_by_text("live online check",exact=False).last).to_be_visible(timeout=10000)
                page.get_by_role("button",name="Settings").click()
                page.get_by_role("button",name="voice",exact=True).click()
                page.get_by_role("button",name="Report now",exact=True).click()
                page.get_by_role("button",name="Close settings").click()
                expect(page.get_by_text("REPORT",exact=True).last).to_be_visible(timeout=10000)
                page.reload()
                expect(page.get_by_label("Access password")).to_be_visible()
                page.get_by_label("Access password").fill("browser-online-test-secret")
                page.get_by_role("button",name="Sign in").click()
                expect(page.get_by_text("live online check",exact=False).last).to_be_visible(timeout=15000)
                page.get_by_role("button",name="Sign out").click()
                expect(page.get_by_label("Access password")).to_be_visible()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                assert not errors, errors
                print("Pages-style cross-site browser PASS: endpoint screen, actual Sec-Fetch-Site cross-site, memory-only login, no cookies, tasks, live SSE, reload re-login, logout; zero page errors.")
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)
            static.shutdown()
            static.server_close()
if __name__=="__main__":
    main()
