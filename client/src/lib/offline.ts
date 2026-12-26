// Registers the service worker on app load so the built page is cached for
// offline use (the shell only — API responses are never cached, see sw.js).
// Push registration reuses the same worker and scope (see push.ts).
export function registerOffline(): void {
  if (!("serviceWorker" in navigator) || !isSecureContext) return;
  const scope = new URL(import.meta.env.BASE_URL, location.origin).href;
  const register = () => {
    navigator.serviceWorker.register(new URL("sw.js", scope), { scope }).catch(() => { /* offline support is optional */ });
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
