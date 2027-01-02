// El trabajo de cada día, en segundo plano: revisa tus ventas en Stripe, te prepara la publicación de hoy y te manda el correo de buenos días.
import { store, tenant, withTenant, getTenant, planState, platSettings, EN_RULE } from "../lib/tenant.mjs";
import { pushAll } from "../lib/push.mjs";
import { notify, readFeed, pruneFeed, brevoMail, boxHtml, alertTo, panelLink, money, localNow } from "../lib/avisos.mjs";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const clip = (v, n = 200) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async (req) => {
  const b = await req.json().catch(() => ({}));
  const t = b.pbt ? await getTenant(b.pbt) : null;
  if (b.pbt && (!t || !planState(t).ok)) return;
  return withTenant(t ? t.slug : "", () => run(b, t), b.lang === "en" ? "en" : "");
};

async function run(b, t) {
  const ps = store("panel");
  const s = (await ps.get("settings", { type: "json" })) || {};
  if (!s.secret || b.k !== s.secret) return;
  const origin = (process.env.URL || "").replace(/\/$/, "");
  const tz = s.tz || clip(b.tz, 60) || "America/Chicago";
  const now = localNow(tz);
  const d = (await ps.get("daily", { type: "json" })) || {};
  const save = async (patch) => { const cur = (await ps.get("daily", { type: "json" })) || {}; Object.assign(cur, patch); await ps.setJSON("daily", cur); };

  // 1) Ventas nuevas en Stripe
  try { await checkSales(s, d, save, origin); } catch (_) {}

  // 2) La publicación de hoy (de madrugada, o cuando la pides)
  const hoy = await ps.get("hoy", { type: "json" });
  if (b.force === "hoy" || (now.hour >= 4 && (!hoy || hoy.date !== now.date) && s.anthropicKey && d.hoyTry !== now.date)) {
    await save({ making: Date.now(), hoyTry: now.date, err: "" });
    try { await makeHoy(s, now, t, b.noimg); await save({ making: 0, err: "" }); }
    catch (e) { await save({ making: 0, err: String(e.code || e.message || "fail").slice(0, 120) }); }
  }

  // 3) Correo de buenos días (a partir de las 7)
  const a = s.avisos || {};
  if (now.hour >= 7 && now.hour < 13 && d.digestDate !== now.date && a.digest !== false && ((s.brevoKey && s.senderEmail) || s.pushN) && b.force !== "hoy") {
    await save({ digestDate: now.date });
    if (s.brevoKey && s.senderEmail) { try { await sendDigest(s, now, tz, origin, t); } catch (e) { await save({ digestErr: String(e.message).slice(0, 200) }); } }
    if (s.pushN) {
      const en = s.lang === "en", h = await ps.get("hoy", { type: "json" }), post = h && h.date === now.date ? h.post : null;
      await pushAll({ title: en ? "☀️ Good morning! Your day is ready" : "☀️ ¡Buenos días! Tu día ya está listo", body: post ? (en ? "Today's post: " : "Publicación de hoy: ") + post.titulo : (en ? "Open PageBloom to see what's new." : "Abre PageBloom para ver lo nuevo."), tag: "dia-" + now.date }).catch(() => {});
    }
  }

  // 4) Limpieza una vez al día
  if (d.pruneDate !== now.date) { await save({ pruneDate: now.date }); await pruneFeed().catch(() => {}); }
}

/* ---------- Ventas: Stripe ---------- */
async function salesKey(s) {
  if (s.salesKey) return s.salesKey;
  if (!tenant()) { const p = await platSettings(); return p.stripeKey || ""; }   // tú (la dueña): tu misma cuenta de Stripe
  return "";
}
export async function checkSales(s, d, save, origin) {
  const key = await salesKey(s); if (!key) return;
  const since = Number(d.salesAt) || 0, nowS = Math.floor(Date.now() / 1000);
  if (!since) { await save({ salesAt: nowS }); return; }   // empezamos a contar desde hoy
  const q = "https://api.stripe.com/v1/checkout/sessions?limit=25&status=complete&created[gt]=" + since;
  let r = await fetch(q + "&expand[]=data.line_items", { headers: { authorization: "Bearer " + key } });
  if (!r.ok && r.status === 400) r = await fetch(q, { headers: { authorization: "Bearer " + key } });
  if (!r.ok) { await save({ salesErr: r.status }); return; }
  const list = ((await r.json()).data || []).filter((x) => x.payment_status === "paid" || x.payment_status === "no_payment_required").sort((x, y) => x.created - y.created);
  let last = since;
  for (const x of list) {
    last = Math.max(last, x.created);
    const cd = x.customer_details || {}, li = (x.line_items && x.line_items.data) || [];
    const item = li.map((l) => l.description).filter(Boolean).join(", ") || (x.metadata && x.metadata.slug ? "PageBloom" : "");
    await notify(s, { k: "sale", at: x.created * 1000, amount: (x.amount_total || 0) / 100, cur: x.currency || "usd", name: clip(cd.name, 80), email: clip(cd.email, 200).toLowerCase(), item: clip(item, 120), sid: x.id }, origin);
  }
  await save({ salesAt: Math.max(last, since), salesErr: 0 });
}

/* ---------- La publicación de hoy ---------- */
const SOCIAL = { reel: "Reel / TikTok", video: "YouTube", post: "Post", story: "Historias", pin: "Pinterest", live: "En vivo" };
async function askHaiku(s, system, prompt, en) {
  if (en) system += EN_RULE;
  const tries = [{ model: "claude-haiku-5-5", max_tokens: 1800, thinking: { type: "disabled" } }, { model: "claude-sonnet-5-5", max_tokens: 8000, output_config: { effort: "low" } }];
  let last = "";
  for (const t of tries) {
    let body = Object.assign({ system, messages: [{ role: "user", content: prompt }] }, t);
    for (let round = 0; round < 2; round++) {
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": s.anthropicKey, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) { const j = await r.json(); const text = (j.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join(""); if (text.trim()) return text; last = "vacío"; break; }
      last = r.status + " " + (await r.text()).slice(0, 200);
      if (r.status === 400 && /thinking|output_config|effort/i.test(last)) { body = { ...body }; delete body.thinking; delete body.output_config; continue; }
      if (r.status === 401 || r.status === 403) { const e = new Error("aikey"); e.code = "aikey"; throw e; }
      if (/credit balance|billing/i.test(last)) { const e = new Error("aicredit"); e.code = "aicredit"; throw e; }
      break;
    }
  }
  const e = new Error("ai " + last); e.code = "aifail"; throw e;
}
function parseJSON(text) {
  let t = String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const a = t.indexOf("{"), z = t.lastIndexOf("}");
  if (a >= 0 && z > a) t = t.slice(a, z + 1);
  try { return JSON.parse(t); } catch (_) { return JSON.parse(t.replace(/\n/g, "\\n").replace(/,(\s*[}\]])/g, "$1")); }
}
export async function makeHoy(s, now, t, noimg) {
  const ps = store("panel"), en = s.lang === "en";
  const [planD, pagesD, home, hist, negD, matD] = await Promise.all([ps.get("plan", { type: "json" }), ps.get("pages", { type: "json" }), ps.get("home", { type: "json" }), ps.get("hoy-hist", { type: "json" }), ps.get("negocios", { type: "json" }), ps.get("material", { type: "json" })]);
  const plan = (planD && planD.items) || [];
  const item = plan.filter((x) => x.date === now.date && SOCIAL[x.type] && x.status !== "hecho" && !x.done).sort((a, b) => String(a.time || "99").localeCompare(String(b.time || "99")))[0];
  // ¿Para qué negocio es hoy? Los de prioridad se turnan; los que «calientan» salen martes, jueves y sábado; los que están en pausa, nunca.
  const bizs = ((negD && negD.items) || []).filter((n) => n.kind !== "agente");
  const prio = bizs.filter((n) => n.nivel === "prio"), warm = bizs.filter((n) => n.nivel === "calentando");
  const dn = Math.floor(Date.parse(now.date + "T12:00:00Z") / 864e5), wd = new Date(now.date + "T12:00:00Z").getUTCDay();
  let biz = null;
  if (item && item.neg) biz = bizs.find((n) => n.name === item.neg) || null;
  if (!biz && !item) { if (warm.length && [2, 4, 6].includes(wd)) biz = warm[Math.floor(dn / 7) % warm.length]; else if (prio.length) biz = prio[dn % prio.length]; }
  // Tu material real primero: el del calendario; si no, tu foto o video nuevo más reciente de ese negocio. Solo si no hay nada, la imagen con IA.
  const mats = (matD && matD.items) || [];
  let mat = item && Array.isArray(item.media) ? mats.find((x) => item.media.includes(x.id)) : null;
  if (!mat && biz) mat = mats.find((x) => x.neg === biz.id && x.status !== "usado") || null;
  const bizIg = biz ? ((biz.links || []).find((l) => /instagram/i.test(l.label + " " + l.url)) || {}).url || (/instagram\.com/i.test(biz.url || "") ? biz.url : "") : "";
  const pages = ((pagesD && pagesD.pages) || []).filter((p) => p.data && p.data.fileName && p.publishedFile !== false).map((p) => ({ file: p.data.fileName, name: p.data.name || p.data.title || p.data.fileName, tpl: p.data.template || p.template || "" })).slice(0, 25);
  const prof = s.profile || {};
  const past = ((hist && hist.items) || []).slice(-14).map((x) => "- " + x).join("\n");
  const prompt = "Prepara la publicación de HOY (" + now.date + ") para sus redes, lista para copiar y publicar en 2 minutos.\n\n" +
    "SU NEGOCIO\n" + (Object.keys(prof).length ? Object.entries(prof).map(([k, v]) => k + ": " + clip(v, 600)).join("\n") : "(no llenó su perfil; deduce el negocio por sus páginas)") +
    "\nNombre: " + clip((home && home.name) || s.senderName || (t && t.name) || "", 80) +
    "\n\nSUS PÁGINAS PUBLICADAS (archivo | nombre)\n" + (pages.map((p) => p.file + " | " + p.name).join("\n") || "(ninguna)") +
    (item ? "\n\nLO QUE TIENE EN SU CALENDARIO PARA HOY\nTipo: " + SOCIAL[item.type] + "\nTítulo: " + clip(item.title, 200) + (item.script ? "\nGuion o notas: " + clip(item.script, 1500) : "") + (item.page ? "\nPágina que promociona: " + item.page : "") + "\nUsa esto como base: respeta el tema y el tipo." : "\n\nHoy no tiene nada en su calendario: elige tú la mejor publicación para hoy (alterna entre enseñar algo útil, contar algo personal, mostrar un producto o freebie, y responder una duda de sus clientas).") +
    (biz ? "\n\nHOY LA PUBLICACIÓN ES PARA ESTE NEGOCIO (solo de este negocio, para su cuenta)\nNegocio: " + biz.name + (biz.vende ? "\nLo que vende: " + clip(biz.vende, 400) : "") + (biz.url ? "\nSu web: " + biz.url : "") + (bizIg ? "\nSu Instagram: " + bizIg : "") + (biz.nivel === "prio" ? "\nEs uno de sus negocios de ingreso: que la publicación acerque a vender uno de sus productos (sin sonar a anuncio)." : biz.nivel === "calentando" ? "\nEsta cuenta se está calentando: busca alcance y comunidad (proceso, inspiración, detrás de cámaras), sin vender todavía." : "") : "") +
    (mat ? "\n\nLA PUBLICACIÓN USA ESTE MATERIAL REAL SUYO (" + (mat.kind === "video" ? "un video" + (mat.fmt ? " " + mat.fmt : "") : "una foto") + "). El texto tiene que hablar de esto, no inventes otra cosa." + (mat.note ? "\nSu nota: " + clip(mat.note, 300) : "") + (mat.subs ? "\nLo que dice en el video: " + clip(mat.subs, 1500) : "") : "") +
    (past ? "\n\nYA PUBLICÓ ESTOS DÍAS (no repitas tema ni gancho)\n" + past : "") +
    "\n\nResponde SOLO con este JSON:\n{\"titulo\":\"tema en 4-8 palabras\",\"tipo\":\"post|reel|story|pin\",\"gancho\":\"primera frase que engancha, máx. 12 palabras\",\"texto\":\"el texto completo para publicar: gancho, 3-6 frases cortas con saltos de línea, y una llamada a la acción clara\",\"hashtags\":\"5-8 hashtags\",\"visual\":\"qué mostrar en la imagen o qué grabar, en 1-2 frases\",\"imagen\":\"descripción EN INGLÉS para un generador de imágenes: foto realista y estética, sin texto ni letras ni logos, colores suaves\",\"pagina\":\"archivo de la página que promociona o vacío\",\"hora\":\"mejor hora para publicar, HH:MM\"}";
  const sys = "Eres la community manager de una emprendedora que vende productos digitales. Escribes como habla ella: cálida, cercana, frases cortas, primera persona, sin clichés de marketing ni promesas exageradas. Todo concreto y listo para publicar tal cual. Respondes SOLO con JSON válido, sin markdown.";
  const out = parseJSON(await askHaiku(s, sys, prompt, en));
  const pg = pages.find((p) => p.file === out.pagina);
  const post = { titulo: clip(out.titulo, 120), tipo: ["post", "reel", "story", "pin"].includes(out.tipo) ? out.tipo : (item && ["reel", "story", "pin"].includes(item.type) ? item.type : "post"), gancho: clip(out.gancho, 200), texto: String(out.texto || "").slice(0, 3000), hashtags: clip(out.hashtags, 300), visual: clip(out.visual, 400), hora: /^\d{2}:\d{2}$/.test(out.hora || "") ? out.hora : "", pagina: pg ? pg.file : "", paginaNombre: pg ? pg.name : "", itemId: item ? item.id : "", img: "", neg: biz ? biz.name : (item && item.neg) || "", negIg: bizIg, matId: mat ? mat.id : "", video: mat && mat.kind === "video" ? mat.url : "" };
  if (mat && mat.kind !== "video") post.img = mat.url;
  // La imagen con IA solo si tú la activas en Avisos (cuesta créditos de Runway)
  const aiImg = !mat && !noimg && s.runwayKey && (s.avisos || {}).img === true && out.imagen;
  if (aiImg) post.imgPending = true;
  const hoy = { date: now.date, made: Date.now(), post };
  await ps.setJSON("hoy", hoy);
  const h = (hist && hist.items) || []; h.push((post.neg ? post.neg + ": " : "") + post.titulo); await ps.setJSON("hoy-hist", { items: h.slice(-30) });
  // La imagen, con Runway (si está conectado y no lo apagaste)
  if (aiImg) {
    try {
      const img = await runwayImage(s.runwayKey, clip(out.imagen, 900), post.tipo === "reel" || post.tipo === "story" ? "1080:1920" : post.tipo === "pin" ? "1080:1440" : "1080:1440");
      const cur = await ps.get("hoy", { type: "json" }); if (cur && cur.made === hoy.made) { if (img) cur.post.img = img; cur.post.imgPending = false; await ps.setJSON("hoy", cur); }
    } catch (_) { const cur = await ps.get("hoy", { type: "json" }).catch(() => null); if (cur && cur.made === hoy.made) { cur.post.imgPending = false; await ps.setJSON("hoy", cur).catch(() => {}); } }
  }
  return hoy;
}
async function runwayImage(key, promptText, ratio) {
  const H = { Authorization: "Bearer " + key, "X-Runway-Version": "2024-11-06", "content-type": "application/json" };
  let r = await fetch("https://api.dev.runwayml.com/v1/text_to_image", { method: "POST", headers: H, body: JSON.stringify({ model: "gen4_image", promptText, ratio }) });
  if (!r.ok && r.status === 400) r = await fetch("https://api.dev.runwayml.com/v1/text_to_image", { method: "POST", headers: H, body: JSON.stringify({ model: "gen4_image", promptText, ratio: "1024:1024" }) });
  if (!r.ok) return "";
  const id = (await r.json()).id; if (!id) return "";
  for (let i = 0; i < 60; i++) {
    await sleep(5000);
    const q = await fetch("https://api.dev.runwayml.com/v1/tasks/" + id, { headers: H }); if (!q.ok) continue;
    const tk = await q.json();
    if (tk.status === "FAILED" || tk.status === "CANCELLED") return "";
    if (tk.status === "SUCCEEDED" && tk.output && tk.output[0]) {
      const v = await fetch(tk.output[0]); if (!v.ok) return "";
      const ct = (v.headers.get("content-type") || "image/png").split(";")[0];
      const iid = "ia" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await store("img").set(iid, await v.arrayBuffer(), { metadata: { type: /^image\//.test(ct) ? ct : "image/png" } });
      return "/img/" + iid;
    }
  }
  return "";
}

/* ---------- Correo de buenos días ---------- */
async function sendDigest(s, now, tz, origin, t) {
  const ps = store("panel"), en = s.lang === "en";
  const to = await alertTo(s); if (!to) return;
  // Ayer, en su hora
  const start = Date.now() - ((now.hour * 60 + now.min) * 60000) - 864e5, end = start + 864e5;
  const yd = localNow(tz, start + 3600e3).date;
  const feed = (await readFeed(start - 1, 500)).filter((x) => x.at >= start && x.at < end);
  const sales = feed.filter((x) => x.k === "sale"), chats = feed.filter((x) => x.k === "chat");
  const ls = store("leads"), { blobs } = await ls.list();
  const fresh = blobs.filter((b) => { const n = Number(b.key.split("-")[1]); return n >= start && n < end; }).length;
  const st = (await store("stats").get("d-" + yd, { type: "json" })) || {};
  let views = 0; for (const [k, v] of Object.entries(st)) if (k.indexOf("popup-") !== 0) views += (v && v.view) || 0;
  const total = sales.reduce((a, x) => a + (x.amount || 0), 0), cur = (sales[0] || {}).cur || "usd";
  const hoy = await ps.get("hoy", { type: "json" });
  const post = hoy && hoy.date === now.date ? hoy.post : null;
  const plan = ((await ps.get("plan", { type: "json" })) || {}).items || [];
  const tasks = plan.filter((x) => !x.done && x.status !== "hecho" && x.date <= now.date && x.id !== (post && post.itemId)).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 3);
  const home = (await ps.get("home", { type: "json" })) || {};
  const first = String(home.name || s.senderName || (t && t.name) || "").trim().split(/\s+/)[0];
  const num = (n, l) => '<td width="25%" style="padding:10px 4px;text-align:center;background:#FBF4F6;border-radius:10px"><div style="font-size:22px;font-weight:bold;color:#0D0B0C">' + n + '</div><div style="font-size:12px;color:#6E5F66">' + l + "</div></td>";
  let inner = "<p style='margin:0 0 4px;font-family:Georgia,serif;font-size:24px'>" + (en ? "Good morning" : "Buenos días") + (first ? ", " + esc(first) : "") + " ☀️</p>" +
    "<p style='margin:0 0 16px;color:#6E5F66'>" + (en ? "Here's how yesterday went and what's ready for today." : "Así te fue ayer y esto es lo que ya tienes listo para hoy.") + "</p>" +
    "<table role='presentation' width='100%' cellspacing='6' style='border-collapse:separate;table-layout:fixed'><tr>" +
    num(views, en ? "visits" : "visitas") + num(fresh, en ? "new subscribers" : "suscriptoras nuevas") + num(sales.length ? esc(money(total, cur)) : "0", en ? "sales" : "ventas") + num(chats.length, en ? "chatbot chats" : "chats") + "</tr></table>";
  if (post) {
    inner += "<h3 style='margin:22px 0 8px;font-family:Georgia,serif;font-weight:400;font-size:19px'>" + (en ? "Today's post is ready" : "Tu publicación de hoy ya está lista") + "</h3>" +
      (post.video ? "<p style='margin:0 0 10px'><a href='" + esc(origin + post.video) + "' style='display:inline-block;padding:10px 16px;border-radius:999px;background:#F4D3DE;color:#0D0B0C;text-decoration:none;font-weight:bold'>🎬 " + (en ? "Watch your video" : "Ver tu video") + "</a></p>" : "") +
      (post.img ? "<img src='" + esc(origin + post.img) + "' alt='' width='516' style='display:block;width:100%;max-width:516px;border-radius:12px;margin:0 0 10px'>" : "") +
      "<p style='margin:0 0 4px'><b>" + esc(post.titulo) + "</b>" + (post.hora ? " · " + (en ? "best time " : "mejor hora ") + esc(post.hora) : "") + "</p><p style='margin:0;color:#6E5F66'>«" + esc(post.gancho) + "»</p>";
  }
  if (tasks.length) inner += "<h3 style='margin:22px 0 8px;font-family:Georgia,serif;font-weight:400;font-size:19px'>" + (en ? "Also on your list" : "También en tu lista") + "</h3>" + tasks.map((x) => "<p style='margin:0 0 6px'>☐ " + esc(x.title) + (x.date < now.date ? " <span style='color:#B4233F;font-size:12px'>(" + (en ? "pending" : "pendiente") + ")</span>" : "") + "</p>").join("");
  if (sales.length) inner += "<h3 style='margin:22px 0 8px;font-family:Georgia,serif;font-weight:400;font-size:19px'>" + (en ? "Yesterday's sales" : "Ventas de ayer") + "</h3>" + sales.slice(0, 6).map((x) => "<p style='margin:0 0 6px'>💰 " + esc(money(x.amount, x.cur)) + (x.item ? " · " + esc(x.item) : "") + (x.name ? " · " + esc(x.name) : "") + "</p>").join("");
  const subj = (en ? "☀️ Your day is ready" : "☀️ Tu día ya está listo") + (post ? ": " + post.titulo : "");
  await brevoMail(s, to, subj, boxHtml(inner, en ? "Open my day" : "Abrir mi día", panelLink(origin), en ? "Your morning email from PageBloom. Turn it off in Today → Alerts." : "Tu correo de buenos días de PageBloom. Puedes apagarlo en Hoy → Avisos."));
}

export const config = { path: "/api-bg/diario", background: true };
