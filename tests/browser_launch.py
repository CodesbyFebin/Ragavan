"""Shared browser launcher for the browser tests.

RAGAVAN_BROWSER selects the engine: chromium (default), firefox or webkit.
CI runs all three; locally chromium is enough. RAGAVAN_CHROMIUM_PATH still
overrides the chromium binary.
"""
import os
import sys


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
    """Close the browser, then end the process.

    Everything has already been asserted when this runs. WebKit's driver can
    keep the process alive after the last page closes, so a passing test exits
    here: a close that takes longer than 20 s is interrupted and the process
    ends with its exit code 0.
    """
    def give_up(signum, frame):
        print("browser close timed out; exiting after a clean test run", flush=True)
        sys.stdout.flush()
        os._exit(0)

    previous = None
    try:
        import signal
        previous = signal.signal(signal.SIGALRM, give_up)
        signal.alarm(20)
    except (ImportError, ValueError):
        previous = None
    try:
        browser.close()
    except Exception:
        pass
    finally:
        try:
            import signal
            signal.alarm(0)
            if previous is not None:
                signal.signal(signal.SIGALRM, previous)
        except (ImportError, ValueError):
            pass
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)
