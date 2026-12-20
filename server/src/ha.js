// Optional Home Assistant proxy. Set HA_URL + HA_TOKEN in .env.
export const haConfigured = () => Boolean(process.env.HA_URL && process.env.HA_TOKEN);
export async function haCallService(domain, service, data = {}) {
  if (!haConfigured()) { const e = new Error("Home Assistant not configured (HA_URL/HA_TOKEN)"); e.status = 501; throw e; }
  const res = await fetch(`${process.env.HA_URL.replace(/\/$/, "")}/api/services/${domain}/${service}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.HA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  if (!res.ok) { const e = new Error(`HA ${res.status}`); e.status = res.status; throw e; }
  return res.json().catch(() => ({}));
}
