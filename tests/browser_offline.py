"""Offline-first check for the built client (service worker app shell).

Run the Pages-style build first (same as browser_online.py):
    VITE_BASE=/Ragavan/ VITE_API_URL="" npm run build
then:  python tests/browser_offline.py

Verifies that the shell is cached and the app still opens with the network
off, and that API responses are never cached.
"""
from playwright.sync_api import sync_playwright, expect
from browser_launch import launch, close
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import tempfile, threading


def main():
    root = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix="ragavan-offline-") as temp:
        temp = Path(temp)
        (temp / "Ragavan").symlink_to(root / "client/dist", target_is_directory=True)
        static = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=temp))
        threading.Thread(target=static.serve_forever, daemon=True).start()
        origin = f"http://localhost:{static.server_port}"
        try:
            with sync_playwright() as p:
                browser = launch(p)
                ctx = browser.new_context(viewport={"width": 390, "height": 844})
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(origin + "/Ragavan/")
                expect(page.get_by_label("Backend HTTPS URL")).to_be_visible()

                # the service worker takes control and caches the app shell
                active = page.evaluate("navigator.serviceWorker.ready.then(r => Boolean(r.active))")
                assert active, "service worker did not activate"
                cached = page.evaluate("""async () => {
                    const keys = await caches.keys();
                    const shell = keys.find(k => k.startsWith("ragavan-shell-"));
                    if (!shell) return { shell: null, urls: [] };
                    const c = await caches.open(shell);
                    return { shell, urls: (await c.keys()).map(r => new URL(r.url).pathname) };
                }""")
                assert cached["shell"], f"no shell cache: {cached}"
                assert any(u.endswith("/Ragavan/") or u.endswith("index.html") for u in cached["urls"]), cached["urls"]
                assert any(u.endswith(".js") for u in cached["urls"]), cached["urls"]
                assert any(u.endswith(".css") for u in cached["urls"]), cached["urls"]

                # API responses must never enter the cache
                page.evaluate("fetch('/Ragavan/api/prefs').catch(() => null)")
                page.wait_for_timeout(400)
                api_cached = page.evaluate("""async () => {
                    for (const k of await caches.keys()) {
                        const c = await caches.open(k);
                        for (const r of await c.keys()) if (new URL(r.url).pathname.includes("/api/")) return r.url;
                    }
                    return null;
                }""")
                assert api_cached is None, f"API response cached: {api_cached}"

                # network off: the app still opens from the cached shell
                ctx.set_offline(True)
                page.reload()
                expect(page.get_by_label("Backend HTTPS URL")).to_be_visible(timeout=10000)
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                assert not errors, errors
                print("Offline shell PASS: service worker active, shell cached, no API cached, app opens with the network off; zero page errors.")
                close(browser)
        finally:
            static.shutdown()
            static.server_close()


if __name__ == "__main__":
    main()
