"""Shared browser launcher for the browser tests.

RAGAVAN_BROWSER selects the engine: chromium (default), firefox or webkit.
CI runs all three; locally chromium is enough. RAGAVAN_CHROMIUM_PATH still
overrides the chromium binary.
"""
import os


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
