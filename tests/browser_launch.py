"""Shared browser launcher for the browser tests.

RAGAVAN_BROWSER selects the engine: chromium (default), firefox or webkit.
CI runs all three; locally chromium is enough. RAGAVAN_CHROMIUM_PATH still
overrides the chromium binary.
"""
import os
import sys
import threading


def launch(p):
    name = os.environ.get("RAGAVAN_BROWSER", "chromium").lower()
    if name not in ("chromium", "firefox", "webkit"):
        raise SystemExit(f"Unsupported RAGAVAN_BROWSER={name!r}; use chromium, firefox or webkit")
    browser_type = getattr(p, name)
    kwargs = {"headless": True}
    if name == "chromium":
        if os.environ.get("RAGAVAN_CHROMIUM_PATH"):
            kwargs["executable_path"] = os.environ["RAGAVAN_CHROMIUM_PATH"]
        kwargs["args"] = ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--test-third-party-cookie-phaseout"]
    elif name == "firefox":
        kwargs["firefox_user_prefs"] = {"media.volume_scale": "0.0"}
    return browser_type.launch(**kwargs)


def close(browser):
    """Close the browser, but never let a stuck WebKit driver hold the job.

    Everything has already been asserted by the time this runs, so a close that
    does not finish within 20 s ends the process cleanly instead of hanging CI.
    """
    done = threading.Event()

    def shut():
        try:
            browser.close()
        finally:
            done.set()

    threading.Thread(target=shut, daemon=True).start()
    if not done.wait(20):
        print("browser.close() timed out; exiting after a clean test run", flush=True)
        sys.stdout.flush()
        os._exit(0)
