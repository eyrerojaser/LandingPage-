// Cada 15 minutos: los correos programados que ya deben salir, y el trabajo del día (ventas, publicación de hoy, correo de buenos días). Para ti y para cada clienta activa.
import { getStore } from "@netlify/blobs";
import { listTenants, planState, platSettings } from "../lib/tenant.mjs";
import { localNow } from "../lib/avisos.mjs";

export default async () => {
  const site = (process.env.URL || process.env.DEPLOY_PRIME_URL || "").replace(/\/$/, "");
  if (!site) return;
  const plat = await platSettings().catch(() => ({}));
  const tick = async (t) => {
    const ps = getStore({ name: t ? "t-" + t + "-panel" : "panel", consistency: "strong" });
    const s = (await ps.get("settings", { type: "json" }).catch(() => null)) || {};
    if (!s.secret) return;
    const jobs = [];
    // Solo si hay algo esperando, para no despertar a todas las clientas cada vez
    const ob = (await ps.get("outbox", { type: "json" }).catch(() => null)) || {};
    if ((ob.items || []).some((x) => x.status === "queued" && x.sendAt <= Date.now()))
      jobs.push(fetch(site + "/api/cron-tick" + (t ? "?pbt=" + t : ""), { method: "POST", headers: { "x-cron": s.secret } }).catch(() => {}));
    // El trabajo del día
    const d = (await ps.get("daily", { type: "json" }).catch(() => null)) || {};
    const now = localNow(s.tz || "America/Chicago"), a = s.avisos || {};
    const sales = !!(s.salesKey || (!t && plat.stripeKey));
    const hoy = now.hour >= 4 && s.anthropicKey && d.hoyTry !== now.date;
    const digest = now.hour >= 7 && now.hour < 13 && d.digestDate !== now.date && a.digest !== false && ((s.brevoKey && s.senderEmail) || s.pushN);
    if (sales || hoy || digest || d.pruneDate !== now.date)
      jobs.push(fetch(site + "/api-bg/diario", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pbt: t, k: s.secret }) }).catch(() => {}));
    await Promise.all(jobs);
  };
  await tick("");
  const all = await listTenants().catch(() => []);
  const act = all.filter((t) => planState(t).ok);
  for (let i = 0; i < act.length; i += 10) await Promise.all(act.slice(i, i + 10).map((t) => tick(t.slug)));
};

export const config = { schedule: "*/15 * * * *" };
