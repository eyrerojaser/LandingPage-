// Notificaciones al teléfono (y a la computadora), como las de WhatsApp.
import webpush from "web-push";
import { store, platform } from "./tenant.mjs";

// Las llaves de PageBloom para mandar notificaciones: se crean una sola vez y sirven para todas.
export async function vapid() {
  const ps = platform();
  let v = await ps.get("vapid", { type: "json" }).catch(() => null);
  if (!v || !v.publicKey) { v = webpush.generateVAPIDKeys(); await ps.setJSON("vapid", v); }
  return v;
}
export async function pushSubs() { return ((await store("panel").get("push", { type: "json" }).catch(() => null)) || {}).subs || []; }
export async function saveSubs(subs) {
  const ps = store("panel");
  await ps.setJSON("push", { subs });
  const s = (await ps.get("settings", { type: "json" })) || {};
  if ((s.pushN || 0) !== subs.length) { s.pushN = subs.length; await ps.setJSON("settings", s); }
}
// Manda a todos los teléfonos y computadoras de esta cuenta. Borra los que ya no existen.
export async function pushAll(msg) {
  const subs = await pushSubs(); if (!subs.length) return 0;
  const v = await vapid();
  let site = (process.env.URL || "").replace(/\/$/, ""); if (!/^https:\/\//.test(site)) site = "https://pagebloom.netlify.app";
  const payload = JSON.stringify({ title: String(msg.title || "PageBloom").slice(0, 120), body: String(msg.body || "").slice(0, 300), url: msg.url || "/panel.html", tag: msg.tag || "" });
  let ok = 0, dead = [];
  await Promise.all(subs.map(async (sub) => {
    try { await webpush.sendNotification(sub, payload, { vapidDetails: { subject: site, publicKey: v.publicKey, privateKey: v.privateKey }, TTL: 86400, urgency: "high" }); ok++; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410 || e.statusCode === 403)) dead.push(sub.endpoint); }
  }));
  if (dead.length) await saveSubs(subs.filter((x) => !dead.includes(x.endpoint)));
  return ok;
}
