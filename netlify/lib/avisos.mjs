// Lo que pasa en tu negocio (registros, ventas, mensajes del chatbot): se guarda en «Hoy» y, si quieres, te llega un correo al momento.
import { store, tenant, getTenant } from "./tenant.mjs";
import { pushAll } from "./push.mjs";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const money = (n, cur) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: String(cur || "usd").toUpperCase() }).format(n); } catch (_) { return "$" + n; } };

// Cada aviso es un archivo aparte (así dos avisos a la vez no se pisan).
export async function addFeed(ev) {
  const at = ev.at || Date.now();
  await store("feed").setJSON("e-" + at + "-" + Math.random().toString(36).slice(2, 7), { ...ev, at });
}
export async function readFeed(since, max = 60) {
  const fs = store("feed"), { blobs } = await fs.list({ prefix: "e-" });
  const keys = blobs.map((b) => b.key).filter((k) => Number(k.split("-")[1]) > since).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1])).slice(0, max);
  return (await Promise.all(keys.map((k) => fs.get(k, { type: "json" }).catch(() => null)))).filter(Boolean);
}
export async function pruneFeed(days = 45) {
  const fs = store("feed"), { blobs } = await fs.list({ prefix: "e-" }), lim = Date.now() - days * 864e5;
  for (const b of blobs) if (Number(b.key.split("-")[1]) < lim) await fs.delete(b.key).catch(() => {});
}

// A dónde llegan tus avisos: el correo que pusiste en «Avisos», si no el de tu cuenta, si no tu correo remitente.
export async function alertTo(s) {
  const a = s.avisos || {};
  if (a.email) return a.email;
  const t = tenant() ? await getTenant(tenant()) : null;
  return (t && t.email) || s.senderEmail || "";
}
export async function brevoMail(s, to, subject, html) {
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": s.brevoKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { name: "PageBloom", email: s.senderEmail }, to: [{ email: to }], subject, htmlContent: html }),
  });
  if (!r.ok) throw new Error("brevo " + r.status + " " + (await r.text()).slice(0, 200));
}
// Caja de correo con los colores de PageBloom
export function boxHtml(inner, btn, link, foot) {
  return '<!doctype html><html><body style="margin:0;background:#F7EEF1;padding:24px 12px;font-family:Helvetica,Arial,sans-serif;color:#2A2226">' +
    '<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #F0DCE3">' +
    '<div style="background:#0D0B0C;color:#F4D3DE;padding:14px 22px;font-family:Georgia,serif;font-size:18px;letter-spacing:.3px">PageBloom</div>' +
    '<div style="padding:22px;font-size:15px;line-height:1.55">' + inner +
    (btn ? '<p style="margin:22px 0 4px"><a href="' + esc(link) + '" style="display:inline-block;background:#D8A2B4;color:#0D0B0C;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">' + esc(btn) + "</a></p>" : "") +
    "</div></div>" + (foot ? '<p style="max-width:560px;margin:12px auto 0;text-align:center;font-size:12px;color:#8A7A80">' + esc(foot) + "</p>" : "") + "</body></html>";
}
export const panelLink = (origin) => origin + (tenant() ? "/app" : "/panel.html");

// Guarda el aviso y, si está activado, te manda el correo al momento (máximo 40 al día).
export async function notify(s, ev, origin) {
  await addFeed(ev).catch(() => {});
  const a = s.avisos || {};
  if (a[ev.k] === false) return;
  // Al teléfono
  if (s.pushN) {
    const en = s.lang === "en", who = ev.name || ev.email || "";
    const m = ev.k === "lead" ? { title: en ? "🌸 New subscriber" : "🌸 Nueva suscriptora", body: (who || (en ? "Someone" : "Alguien")) + (en ? " signed up" : " se registró") + (ev.page ? (en ? " on «" : " en «") + ev.page + "»" : "") }
      : ev.k === "sale" ? { title: (en ? "💰 New sale: " : "💰 Nueva venta: ") + money(ev.amount, ev.cur), body: [ev.item, who].filter(Boolean).join(" · ") }
      : ev.k === "promo" ? { title: ev.title || (en ? "📣 Your promotions" : "📣 Tus promociones"), body: String(ev.text || "").slice(0, 200) }
      : ev.k === "chat" ? { title: ev.handoff ? (en ? "💬 Wants to talk to you" : "💬 Quiere hablar contigo") : (en ? "💬 New chatbot message" : "💬 Mensaje en tu chatbot"), body: "«" + String(ev.text || "").slice(0, 160) + "»" } : null;
    if (m) await pushAll({ ...m, tag: ev.k + "-" + (ev.at || Date.now()) }).catch(() => {});
  }
  if (ev.k === "promo") return;   // las promociones avisan al teléfono y en «Hoy», no por correo
  try {
    if (!s.brevoKey || !s.senderEmail) return;
    const to = await alertTo(s); if (!to) return;
    const ps = store("panel"), day = new Date().toISOString().slice(0, 10);
    const cnt = (await ps.get("avisos-n", { type: "json" }).catch(() => null)) || {};
    if (cnt.day !== day) { cnt.day = day; cnt.n = 0; }
    if (cnt.n >= 40) return;
    cnt.n++; await ps.setJSON("avisos-n", cnt);
    const en = s.lang === "en", who = esc(ev.name || ev.email || (en ? "Someone" : "Alguien"));
    let subject, inner;
    if (ev.k === "lead") {
      subject = en ? "🌸 New subscriber: " + (ev.name || ev.email) : "🌸 Nueva suscriptora: " + (ev.name || ev.email);
      inner = "<p style='margin:0 0 8px;font-size:18px'><b>" + who + "</b> " + (en ? "just signed up" : "se acaba de registrar") + (ev.page ? (en ? " on " : " en ") + "<b>«" + esc(ev.page) + "»</b>" : "") + ".</p>" +
        (ev.email ? "<p style='margin:0;color:#6E5F66'>" + esc(ev.email) + "</p>" : "");
    } else if (ev.k === "sale") {
      subject = (en ? "💰 New sale: " : "💰 Nueva venta: ") + money(ev.amount, ev.cur) + (ev.item ? " · " + ev.item : "");
      inner = "<p style='margin:0 0 8px;font-size:22px'><b>" + esc(money(ev.amount, ev.cur)) + "</b></p><p style='margin:0'>" + (ev.item ? "<b>" + esc(ev.item) + "</b><br>" : "") + who + (ev.name && ev.email ? " · " + esc(ev.email) : "") + "</p>";
    } else if (ev.k === "chat") {
      subject = (en ? "💬 New chatbot message" : "💬 Mensaje nuevo en tu chatbot") + (ev.handoff ? (en ? " (wants to talk to you)" : " (quiere hablar contigo)") : "");
      inner = "<p style='margin:0 0 10px'>" + (en ? "Someone wrote to your chatbot" : "Alguien le escribió a tu chatbot") + (ev.site ? (en ? " on " : " en ") + "<b>" + esc(ev.site) + "</b>" : "") + ":</p><p style='margin:0;padding:12px 14px;background:#FBF4F6;border-radius:10px'>«" + esc(ev.text) + "»</p>";
    } else return;
    await brevoMail(s, to, subject, boxHtml(inner, en ? "Open PageBloom" : "Abrir PageBloom", panelLink(origin), en ? "You can turn these alerts off in PageBloom → Today → Alerts." : "Puedes apagar estos avisos en PageBloom → Hoy → Avisos."));
  } catch (_) { /* el aviso queda en «Hoy» aunque falle el correo */ }
}

// Fecha y hora de su zona horaria
export function localNow(tz, at = Date.now()) {
  let p;
  try { p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at)); }
  catch (_) { return localNow("America/Chicago", at); }
  const g = (t) => (p.find((x) => x.type === t) || {}).value;
  return { date: g("year") + "-" + g("month") + "-" + g("day"), hour: Number(g("hour")) % 24, min: Number(g("minute")) };
}

