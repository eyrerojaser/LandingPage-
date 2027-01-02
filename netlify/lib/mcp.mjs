// El conector de PageBloom: deja que tus agentes (Lu en Meta Muse, Dot en ChatGPT, Claude…) usen tu material, tu calendario y tus números.
// Habla MCP (el estándar de conectores para agentes) y entra con permiso tuyo (OAuth) o con una clave de conexión que creas en el panel.
import { store, withTenant, getTenant, planState, platform, sha, hashPw } from "./tenant.mjs";
import { readFeed, notify, money } from "./avisos.mjs";

const OWNER = "@";
const j = (x, st = 200, h = {}) => new Response(JSON.stringify(x), { status: st, headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*", ...h } });
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (v, n = 200) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const rnd = (n = 32) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, n * 1.5); };
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const envPass = () => (globalThis.Netlify && Netlify.env.get("PANEL_PASSWORD")) || "";

/* ---------- Metadatos para que el agente sepa cómo pedir permiso ---------- */
export function wellKnown(req) {
  const u = new URL(req.url), o = u.origin;
  if (u.pathname.startsWith("/.well-known/oauth-protected-resource"))
    return j({ resource: o + "/api/mcp", authorization_servers: [o], bearer_methods_supported: ["header"], resource_name: "PageBloom" });
  if (u.pathname.startsWith("/.well-known/oauth-authorization-server") || u.pathname.startsWith("/.well-known/openid-configuration"))
    return j({ issuer: o, authorization_endpoint: o + "/api/oauth/authorize", token_endpoint: o + "/api/oauth/token", registration_endpoint: o + "/api/oauth/register",
      response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"], scopes_supported: ["pagebloom"] });
  return new Response("Not found", { status: 404 });
}

/* ---------- Quién es: la llave que trae el agente ---------- */
export async function whoFromBearer(req) {
  const h = req.headers.get("authorization") || "";
  const tok = (h.match(/^Bearer\s+(.+)$/i) || [])[1];
  if (!tok) return null;
  const ps = platform(), k = await sha(tok.trim());
  const rec = (await ps.get("oat:" + k, { type: "json" }).catch(() => null)) || (await ps.get("pbk:" + k, { type: "json" }).catch(() => null));
  if (!rec || (rec.exp && rec.exp < Date.now())) return null;
  if (rec.slug !== OWNER) { const t = await getTenant(rec.slug); if (!t || !planState(t).ok) return null; }
  if (rec.kid) { rec.used = Date.now(); await ps.setJSON("pbk:" + k, rec).catch(() => {}); }
  return rec.slug;
}
const unauth = (o) => j({ error: "unauthorized" }, 401, { "www-authenticate": 'Bearer resource_metadata="' + o + '/.well-known/oauth-protected-resource"' });

/* ---------- Claves de conexión (para Muse u otros que piden una clave) ---------- */
export async function keysRoute(route, m, req, slug) {
  const ps = store("panel"), d = (await ps.get("agentes", { type: "json" }).catch(() => null)) || { keys: [] };
  if (route === "agentes" && m === "GET") return j({ keys: d.keys.map((k) => ({ id: k.id, name: k.name, at: k.at, tail: k.tail })) });
  if (route === "agentes" && m === "POST") {
    const b = await req.json().catch(() => ({}));
    if (d.keys.length >= 10) return j({ error: "max" }, 400);
    const key = "pbk_" + rnd(30), h = await sha(key), id = "k" + Date.now().toString(36);
    await platform().setJSON("pbk:" + h, { slug: slug || OWNER, kid: id, at: Date.now() });
    d.keys.push({ id, name: clip(b.name, 40) || "Agente", at: Date.now(), tail: key.slice(-4), h });
    await ps.setJSON("agentes", d);
    return j({ ok: true, key, id });
  }
  if (route.startsWith("agentes/") && m === "DELETE") {
    const id = route.slice(8), k = d.keys.find((x) => x.id === id);
    if (k) { await platform().delete("pbk:" + k.h).catch(() => {}); d.keys = d.keys.filter((x) => x.id !== id); await ps.setJSON("agentes", d); }
    return j({ ok: true });
  }
  return null;
}

/* ---------- Permiso (OAuth) ---------- */
function page(title, body) {
  return new Response('<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(title) + '</title>' +
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F7EEF1;font-family:Jost,Helvetica,Arial,sans-serif;color:#2A2226;padding:16px;box-sizing:border-box}' +
    '.c{width:100%;max-width:420px;background:#fff;border:1px solid #F0DCE3;border-radius:18px;overflow:hidden}.h{background:#0D0B0C;color:#F4D3DE;padding:14px 22px;font:20px Georgia,serif}' +
    '.b{padding:22px;display:grid;gap:14px}h1{margin:0;font:400 24px Georgia,serif}p{margin:0;line-height:1.5;color:#5E5057}ul{margin:0;padding-left:20px;line-height:1.6;color:#5E5057}' +
    'label{display:grid;gap:6px;font-size:14px;font-weight:600}input{font:inherit;padding:11px 12px;border:1px solid #E5D3DA;border-radius:10px}' +
    'button{font:inherit;font-weight:600;padding:12px 18px;border-radius:999px;border:0;background:#D8A2B4;color:#0D0B0C;cursor:pointer}.x{background:none;color:#5E5057;text-decoration:underline}' +
    '.e{color:#B4233F;font-weight:600}small{color:#8A7A80}</style></head><body><div class="c"><div class="h">PageBloom</div><div class="b">' + body + '</div></div></body></html>',
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY" } });
}
async function checkLogin(email, pw) {
  email = clip(email, 200).toLowerCase();
  if (!email) {
    if (!pw) return null;
    if (envPass()) return pw === envPass() ? OWNER : null;
    const rec = await withTenant("", () => store("panel").get("auth", { type: "json" }));
    return rec && (await sha(rec.salt + pw)) === rec.hash ? OWNER : null;
  }
  const slug = await platform().get("e:" + email).catch(() => null);
  const t = slug ? await getTenant(slug) : null;
  if (!t || (await hashPw(String(pw || ""), t.salt)) !== t.ph || !planState(t).ok) return null;
  return t.slug;
}
export async function oauthRoute(req, route) {
  const u = new URL(req.url), m = req.method, ps = platform();
  if (m === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type, authorization, mcp-protocol-version" } });

  // Registro automático del agente (cada agente se presenta solo)
  if (route === "oauth/register" && m === "POST") {
    const b = await req.json().catch(() => ({}));
    const uris = (Array.isArray(b.redirect_uris) ? b.redirect_uris : []).map(String).filter((x) => /^https:\/\//.test(x) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(x)).slice(0, 10);
    if (!uris.length) return j({ error: "invalid_redirect_uri" }, 400);
    const id = "pbc_" + rnd(18);
    const rec = { client_id: id, client_name: clip(b.client_name, 80) || "Agente", redirect_uris: uris, at: Date.now() };
    await ps.setJSON("oc:" + id, rec);
    return j({ ...rec, client_id_issued_at: Math.floor(rec.at / 1000), token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, 201);
  }

  // La pantalla donde tú das permiso
  if (route === "oauth/authorize") {
    const q = m === "POST" ? Object.fromEntries(new URLSearchParams(await req.text())) : Object.fromEntries(u.searchParams);
    const { client_id = "", redirect_uri = "", state = "", code_challenge = "", code_challenge_method = "S256" } = q;
    const cl = client_id ? await ps.get("oc:" + client_id, { type: "json" }).catch(() => null) : null;
    let rhost = ""; try { const r = new URL(redirect_uri); if (r.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(r.hostname)) rhost = r.hostname; } catch (_) {}
    if (!rhost || (cl && !cl.redirect_uris.includes(redirect_uri))) return page("PageBloom", "<h1>No se puede conectar</h1><p>La dirección de regreso del agente no es válida. Vuelve a intentarlo desde tu agente.</p>");
    if (!code_challenge || code_challenge_method !== "S256") return page("PageBloom", "<h1>No se puede conectar</h1><p>Este agente no usa una conexión segura (PKCE). Vuelve a intentarlo desde tu agente.</p>");
    const en = /^en/i.test(req.headers.get("accept-language") || "");
    const T = en ? { t1: " wants to access your PageBloom", can: "It will be able to:", l1: "See your businesses, your media, your calendar and your numbers.", l2: "Save posts to your calendar and new media.", l3: "Mark your media as used.", from: "Connecting from ", rev: ". You can remove access anytime in PageBloom → Account → Connections.", em: "Your email", emh: "(leave empty if you're the owner)", pw: "Your PageBloom password", ok: "Allow", no: "No, cancel", bad: "The email or password doesn't match.", many: "Too many attempts. Wait 15 minutes.", an: "An agent" }
      : { t1: " quiere entrar a tu PageBloom", can: "Va a poder:", l1: "Ver tus negocios, tu material, tu calendario y tus números.", l2: "Guardar publicaciones en tu calendario y material nuevo.", l3: "Marcar tu material como usado.", from: "Se conecta desde ", rev: ". Puedes quitarle el permiso cuando quieras en PageBloom → Cuenta → Conexiones.", em: "Tu correo", emh: "(déjalo vacío si eres la dueña)", pw: "Tu contraseña de PageBloom", ok: "Dar permiso", no: "No, cancelar", bad: "El correo o la contraseña no coinciden.", many: "Demasiados intentos. Espera 15 minutos.", an: "Un agente" };
    const name = (cl && cl.client_name) || T.an;
    const hidden = ["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope", "resource"].map((k) => '<input type="hidden" name="' + k + '" value="' + esc(q[k] || "") + '">').join("");
    const form = (err) => page("PageBloom", "<h1>" + esc(name) + T.t1 + "</h1><p>" + T.can + "</p><ul><li>" + T.l1 + "</li><li>" + T.l2 + "</li><li>" + T.l3 + "</li></ul><p><small>" + T.from + esc(rhost) + T.rev + "</small></p>" +
      (err ? '<p class="e">' + esc(err) + "</p>" : "") +
      '<form method="post" style="display:grid;gap:14px">' + hidden + '<label>' + T.em + ' <small>' + T.emh + '</small><input type="email" name="email" autocomplete="username"></label><label>' + T.pw + '<input type="password" name="password" required autocomplete="current-password"></label><button type="submit" name="ok" value="1">' + T.ok + '</button><button type="submit" name="no" value="1" class="x" formnovalidate>' + T.no + '</button></form>');
    if (m === "GET") return form("");
    const back = new URL(redirect_uri);
    if (q.no) { back.searchParams.set("error", "access_denied"); if (state) back.searchParams.set("state", state); return Response.redirect(back.href, 302); }
    // Freno contra intentos repetidos
    const ip = (req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "x").split(",")[0].trim();
    const rk = "rl:oauth:" + (await sha(ip)).slice(0, 24), rl = (await ps.get(rk, { type: "json" }).catch(() => null)) || { n: 0, t: Date.now() };
    if (Date.now() - rl.t > 15 * 60000) { rl.n = 0; rl.t = Date.now(); }
    if (rl.n >= 10) return form(T.many);
    const slug = await checkLogin(q.email, q.password);
    if (!slug) { rl.n++; await ps.setJSON(rk, rl); return form(T.bad); }
    const code = rnd(32);
    await ps.setJSON("ocode:" + (await sha(code)), { slug, client_id, redirect_uri, challenge: code_challenge, exp: Date.now() + 5 * 60000, name });
    back.searchParams.set("code", code); if (state) back.searchParams.set("state", state);
    return Response.redirect(back.href, 302);
  }

  // Cambia el permiso por la llave de acceso
  if (route === "oauth/token" && m === "POST") {
    const ct = req.headers.get("content-type") || "";
    const b = /json/.test(ct) ? await req.json().catch(() => ({})) : Object.fromEntries(new URLSearchParams(await req.text()));
    const issue = async (slug, client_id, name) => {
      const at = "pba_" + rnd(32), rt = "pbr_" + rnd(32);
      await ps.setJSON("oat:" + (await sha(at)), { slug, client_id, exp: Date.now() + 30 * 864e5 });
      await ps.setJSON("ort:" + (await sha(rt)), { slug, client_id, name, exp: Date.now() + 365 * 864e5 });
      return j({ access_token: at, token_type: "Bearer", expires_in: 30 * 86400, refresh_token: rt, scope: "pagebloom" });
    };
    if (b.grant_type === "authorization_code") {
      const k = "ocode:" + (await sha(String(b.code || ""))), rec = await ps.get(k, { type: "json" }).catch(() => null);
      if (rec) await ps.delete(k).catch(() => {});
      if (!rec || rec.exp < Date.now() || (b.redirect_uri && b.redirect_uri !== rec.redirect_uri) || (b.client_id && rec.client_id && b.client_id !== rec.client_id)) return j({ error: "invalid_grant" }, 400);
      const ch = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(b.code_verifier || ""))));
      if (ch !== rec.challenge) return j({ error: "invalid_grant", error_description: "PKCE" }, 400);
      return issue(rec.slug, rec.client_id, rec.name);
    }
    if (b.grant_type === "refresh_token") {
      const k = "ort:" + (await sha(String(b.refresh_token || ""))), rec = await ps.get(k, { type: "json" }).catch(() => null);
      if (!rec || rec.exp < Date.now()) return j({ error: "invalid_grant" }, 400);
      await ps.delete(k).catch(() => {});
      return issue(rec.slug, rec.client_id, rec.name);
    }
    return j({ error: "unsupported_grant_type" }, 400);
  }
  return null;
}

/* ---------- Las herramientas que ven tus agentes ---------- */
const TIPOS = ["reel", "video", "post", "story", "pin", "live", "email", "landing", "task"];
const TOOLS = [
  { name: "negocios_listar", title: "Ver mis negocios", description: "Lista los negocios de la dueña (nombre, página web, enlaces, prioridad y lo que vende). Úsalo para saber a qué negocio pertenece cada material o publicación.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "material_listar", title: "Ver mi material", description: "Lista las fotos y videos que la dueña subió a PageBloom, con su negocio, su nota (para qué es) y su estado (nuevo o usado). Cada uno trae una dirección pública para descargarlo. Por defecto muestra solo el material nuevo.", inputSchema: { type: "object", properties: { negocio: { type: "string", description: "id o nombre del negocio (opcional)" }, estado: { type: "string", enum: ["nuevo", "usado", "todos"], description: "por defecto: nuevo" }, limite: { type: "integer", minimum: 1, maximum: 100 } } }, annotations: { readOnlyHint: true } },
  { name: "material_marcar", title: "Marcar material", description: "Marca una foto o video como usado (ya publicado) o como nuevo.", inputSchema: { type: "object", properties: { id: { type: "string" }, estado: { type: "string", enum: ["nuevo", "usado"] } }, required: ["id", "estado"] }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } },
  { name: "material_guardar", title: "Guardar material nuevo", description: "Guarda en PageBloom una imagen o video que preparaste (por ejemplo la foto con el fondo de la marca), desde una dirección https pública. Imágenes hasta 10 MB; videos MP4 o MOV hasta 30 MB.", inputSchema: { type: "object", properties: { url: { type: "string", description: "dirección https del archivo" }, negocio: { type: "string" }, nota: { type: "string", description: "para qué es" } }, required: ["url"] }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true } },
  { name: "calendario_ver", title: "Ver mi calendario", description: "Muestra las publicaciones y tareas del calendario de contenido de la dueña, desde una fecha y por varios días.", inputSchema: { type: "object", properties: { desde: { type: "string", description: "AAAA-MM-DD (por defecto hoy)" }, dias: { type: "integer", minimum: 1, maximum: 90, description: "por defecto 14" } } }, annotations: { readOnlyHint: true } },
  { name: "calendario_agregar", title: "Guardar publicación en el calendario", description: "Guarda una publicación o tarea en el calendario de PageBloom, con su texto listo. Tipos: " + TIPOS.join(", ") + ". Puede llevar los ids del material que usa.", inputSchema: { type: "object", properties: { fecha: { type: "string", description: "AAAA-MM-DD" }, hora: { type: "string", description: "HH:MM (opcional)" }, tipo: { type: "string", enum: TIPOS }, titulo: { type: "string" }, texto: { type: "string", description: "el texto o guion listo para publicar" }, negocio: { type: "string", description: "nombre del negocio (y su cuenta de Instagram) al que va esta publicación" }, material: { type: "array", items: { type: "string" }, description: "ids del material" }, redes: { type: "array", items: { type: "string" }, description: "dónde se publica, con el nombre del enlace del negocio: Instagram, Facebook, Pinterest…" }, enlace: { type: "string", description: "enlace que promociona (https), por ejemplo la web o una página del negocio" }, estado: { type: "string", enum: ["idea", "prep", "listo"], description: "por defecto: listo" } }, required: ["fecha", "tipo", "titulo"] }, annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: "promociones_guardar", title: "Guardar resultados de promociones", description: "Guarda en PageBloom los resultados actuales de las promociones o anuncios pagados de la dueña (Meta: Facebook e Instagram; también otras plataformas). Manda todas las promociones activas y las que terminaron hace poco, con sus números de hoy (acumulados). PageBloom las muestra por negocio y le avisa al teléfono.", inputSchema: { type: "object", properties: { promociones: { type: "array", items: { type: "object", properties: {
      id: { type: "string", description: "id de la campaña o anuncio en la plataforma (si lo tienes)" }, nombre: { type: "string" }, negocio: { type: "string", description: "nombre del negocio en PageBloom" }, plataforma: { type: "string", description: "facebook, instagram, meta, tiktok, google…" },
      estado: { type: "string", enum: ["activa", "pausada", "terminada", "en revisión"] }, moneda: { type: "string", description: "USD por defecto" }, gastado: { type: "number" }, presupuesto: { type: "number", description: "presupuesto total o diario" }, presupuesto_tipo: { type: "string", enum: ["total", "diario"] },
      alcance: { type: "number" }, impresiones: { type: "number" }, clics: { type: "number" }, resultados: { type: "number" }, tipo_resultado: { type: "string", description: "mensajes, visitas al perfil, compras, registros…" }, costo_por_resultado: { type: "number" },
      inicio: { type: "string", description: "AAAA-MM-DD" }, fin: { type: "string", description: "AAAA-MM-DD" }, nota: { type: "string", description: "una frase: cómo va y qué recomiendas" } }, required: ["nombre"] } } }, required: ["promociones"] }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } },
  { name: "promociones_ver", title: "Ver mis promociones", description: "Las promociones pagadas guardadas en PageBloom con sus últimos números.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "hoy_ver", title: "Ver mi día", description: "La publicación de hoy que PageBloom ya preparó y lo nuevo de los últimos días (registros, ventas, mensajes del chatbot).", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "numeros_ver", title: "Ver mis números", description: "Números de los últimos días: visitas a sus páginas, registros, clics en comprar, suscriptoras en la lista y ventas de Stripe.", inputSchema: { type: "object", properties: { dias: { type: "integer", minimum: 1, maximum: 90, description: "por defecto 30" } } }, annotations: { readOnlyHint: true } },
];
const today = () => new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);
const addD = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
async function negs() { return (((await store("panel").get("negocios", { type: "json" }).catch(() => null)) || {}).items || []).filter((n) => n.kind !== "agente"); }
function findNeg(list, q) { q = String(q || "").trim().toLowerCase(); if (!q) return null; return list.find((n) => n.id.toLowerCase() === q) || list.find((n) => n.name.toLowerCase() === q) || list.find((n) => n.name.toLowerCase().includes(q)) || null; }

async function callTool(name, a, origin) {
  const ps = store("panel");
  if (name === "negocios_listar") return { negocios: (await negs()).sort((x, y) => ["prio", "calentando", "", "pausa"].indexOf(x.nivel || "") - ["prio", "calentando", "", "pausa"].indexOf(y.nivel || "")).map((n) => ({ id: n.id, nombre: n.name, web: n.url, enlaces: n.links, prioridad: n.nivel === "prio" ? "💰 prioridad: genera ingresos ahora" : n.nivel === "calentando" ? "🌱 calentando: crecer la cuenta, sin vender todavía" : n.nivel === "pausa" ? "⏸️ en pausa: no proponer nada" : "sin definir", vende: n.vende || "" })) };
  if (name === "material_listar") {
    const list = await negs(), ng = a.negocio ? findNeg(list, a.negocio) : null;
    if (a.negocio && !ng) return { error: "No encontré ese negocio.", negocios: list.map((n) => n.name) };
    const est = a.estado || "nuevo";
    const items = (((await ps.get("material", { type: "json" })) || {}).items || []).filter((x) => (!ng || x.neg === ng.id) && (est === "todos" || x.status === est)).slice(0, Math.min(100, a.limite || 40));
    return { material: items.map((x) => ({ id: x.id, tipo: x.kind === "video" ? "video" : "foto", url: origin + x.url, negocio: (list.find((n) => n.id === x.neg) || {}).name || "", nota: x.note || "", estado: x.status, subido: new Date(x.at).toISOString().slice(0, 10), ...(x.subs ? { subtitulos: String(x.subs).slice(0, 6000), nota_subtitulos: "Lo que dice en el video (subtítulos). Úsalo para escribir la descripción." } : {}), ...(x.from ? { origen: x.from } : {}), ...(x.fmt ? { formato: x.fmt === "vertical" ? "vertical 9:16 (Reels, TikTok, Shorts, Historias)" : x.fmt === "horizontal" ? "horizontal 16:9 (YouTube, Facebook)" : "cuadrado" } : {}) })) };
  }
  if (name === "material_marcar") {
    const d = (await ps.get("material", { type: "json" })) || { items: [] }, it = d.items.find((x) => x.id === a.id);
    if (!it) return { error: "No encontré ese material." };
    it.status = a.estado === "nuevo" ? "nuevo" : "usado"; await ps.setJSON("material", d);
    return { ok: true, id: it.id, estado: it.status };
  }
  if (name === "material_guardar") {
    let src; try { src = new URL(String(a.url || "")); } catch (_) { return { error: "La dirección no es válida." }; }
    if (src.protocol !== "https:") return { error: "La dirección debe empezar con https://" };
    const r = await fetch(src.href, { redirect: "follow" }).catch(() => null);
    if (!r || !r.ok) return { error: "No pude descargar el archivo (" + (r ? r.status : "sin respuesta") + ")." };
    const ct = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const isV = /^video\/(mp4|quicktime)$/.test(ct), isI = /^image\/(jpeg|png|webp|gif)$/.test(ct);
    if (!isV && !isI) return { error: "Solo acepto imágenes (JPG, PNG, WEBP, GIF) o videos MP4/MOV. Este archivo es " + (ct || "desconocido") + "." };
    const buf = await r.arrayBuffer();
    if (buf.byteLength > (isV ? 30e6 : 10e6)) return { error: "El archivo es demasiado grande." };
    const id = "ag" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    let path;
    if (isV) { await store("video").set(id, buf, { metadata: { type: ct, size: buf.byteLength } }); path = "/video/" + id + (ct === "video/quicktime" ? ".mov" : ".mp4"); }
    else { await store("img").set(id, buf, { metadata: { type: ct } }); path = "/img/" + id; }
    const ng = findNeg(await negs(), a.negocio);
    const d = (await ps.get("material", { type: "json" })) || { items: [] };
    const it = { id: "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), url: path, kind: isV ? "video" : "img", neg: ng ? ng.id : "", name: clip(src.pathname.split("/").pop(), 120), note: clip(a.nota, 500) || "De tu agente", status: "nuevo", at: Date.now(), by: "agente" };
    d.items = [it].concat(d.items || []).slice(0, 1000); await ps.setJSON("material", d);
    return { ok: true, id: it.id, url: origin + path };
  }
  if (name === "calendario_ver") {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(a.desde || "") ? a.desde : today(), to = addD(from, Math.min(90, a.dias || 14) - 1);
    const items = (((await ps.get("plan", { type: "json" })) || {}).items || []).filter((x) => x.date >= from && x.date <= to).sort((x, y) => (x.date + (x.time || "")).localeCompare(y.date + (y.time || "")));
    return { desde: from, hasta: to, publicaciones: items.map((x) => ({ id: x.id, fecha: x.date, hora: x.time || "", tipo: x.type, titulo: x.title, texto: x.script || "", estado: x.status || (x.done ? "hecho" : "idea"), negocio: x.neg || "", redes: x.redes || [], enlace: x.link || "" })) };
  }
  if (name === "calendario_agregar") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.fecha || "")) return { error: "La fecha debe ser AAAA-MM-DD." };
    if (!TIPOS.includes(a.tipo)) return { error: "Tipo no válido. Usa: " + TIPOS.join(", ") };
    const ng = findNeg(await negs(), a.negocio);
    const d = (await ps.get("plan", { type: "json" })) || { items: [] };
    const it = { id: "ag" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: a.fecha, time: /^\d{2}:\d{2}$/.test(a.hora || "") ? a.hora : "", type: a.tipo, title: clip(a.titulo, 200), script: String(a.texto || "").slice(0, 6000), status: ["idea", "prep", "listo"].includes(a.estado) ? a.estado : "listo", neg: ng ? ng.name : "", redes: (Array.isArray(a.redes) ? a.redes : []).map((x) => clip(x, 40)).slice(0, 8), link: /^https:\/\//.test(a.enlace || "") ? clip(a.enlace, 500) : "", media: (Array.isArray(a.material) ? a.material : []).map((x) => clip(x, 40)).slice(0, 20), by: "agente" };
    d.items = (d.items || []).concat([it]); await ps.setJSON("plan", d);
    return { ok: true, id: it.id, fecha: it.date, titulo: it.title };
  }
  if (name === "promociones_ver") return (await ps.get("promos", { type: "json" }).catch(() => null)) || { items: [] };
  if (name === "promociones_guardar") {
    const list = Array.isArray(a.promociones) ? a.promociones.slice(0, 50) : [];
    if (!list.length) return { error: "No recibí promociones." };
    const d = (await ps.get("promos", { type: "json" })) || { items: [] }, ngs = await negs();
    const num = (v) => (typeof v === "number" && isFinite(v) ? Math.round(v * 100) / 100 : (isFinite(parseFloat(v)) ? Math.round(parseFloat(v) * 100) / 100 : null));
    const alerts = []; let spentDelta = 0, clicksDelta = 0, resDelta = 0;
    for (const p of list) {
      const ng = findNeg(ngs, p.negocio);
      const key = clip(p.id, 80) || (clip(p.nombre, 120) + "|" + (ng ? ng.id : clip(p.negocio, 60))).toLowerCase();
      const old = d.items.find((x) => x.key === key) || null;
      const it = { ...(old || { id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), first: Date.now() }), key,
        nombre: clip(p.nombre, 120), neg: ng ? ng.id : "", negName: ng ? ng.name : clip(p.negocio, 60), plataforma: clip(p.plataforma, 30) || "meta", estado: clip(p.estado, 20) || "activa", moneda: clip(p.moneda, 5).toUpperCase() || "USD",
        gastado: num(p.gastado), presupuesto: num(p.presupuesto), presupuesto_tipo: p.presupuesto_tipo === "diario" ? "diario" : "total", alcance: num(p.alcance), impresiones: num(p.impresiones), clics: num(p.clics), resultados: num(p.resultados),
        tipo_resultado: clip(p.tipo_resultado, 40), costo_por_resultado: num(p.costo_por_resultado), inicio: clip(p.inicio, 10), fin: clip(p.fin, 10), nota: clip(p.nota, 300), upd: Date.now() };
      if (old) { spentDelta += (it.gastado || 0) - (old.gastado || 0); clicksDelta += (it.clics || 0) - (old.clics || 0); resDelta += (it.resultados || 0) - (old.resultados || 0); }
      else { spentDelta += it.gastado || 0; clicksDelta += it.clics || 0; resDelta += it.resultados || 0; }
      if (old && old.estado !== "terminada" && it.estado === "terminada") alerts.push("terminó «" + it.nombre + "»" + (it.negName ? " (" + it.negName + ")" : "") + ": gastó " + (it.gastado != null ? money(it.gastado, it.moneda) : "?") + (it.resultados != null ? ", " + it.resultados + " " + (it.tipo_resultado || "resultados") : ""));
      if (it.presupuesto_tipo === "total" && it.presupuesto && it.gastado != null && it.gastado >= it.presupuesto * 0.9 && !(old && old.gastado >= (old.presupuesto || 0) * 0.9)) alerts.push("«" + it.nombre + "» ya gastó el 90% de su presupuesto");
      if (old) Object.assign(old, it); else d.items.unshift(it);
    }
    d.items = d.items.slice(0, 200); d.upd = Date.now();
    await ps.setJSON("promos", d);
    const s = (await ps.get("settings", { type: "json" })) || {};
    const act = d.items.filter((x) => x.estado === "activa");
    const text = alerts.length ? alerts.join(" · ") : (spentDelta > 0 || clicksDelta > 0 || resDelta > 0 ? "Desde la última vez: +" + money(Math.round(spentDelta * 100) / 100, (act[0] || d.items[0] || {}).moneda || "USD") + " gastado, +" + clicksDelta + " clics" + (resDelta ? ", +" + resDelta + " resultados" : "") + ". " : "") + act.length + " promociones activas.";
    await notify(s, { k: "promo", title: alerts.length ? "📣 Aviso de tus promociones" : "📣 Tus promociones al día", text }, origin).catch(() => {});
    return { ok: true, guardadas: list.length, activas: act.length };
  }
  if (name === "hoy_ver") {
    const hoy = await ps.get("hoy", { type: "json" }).catch(() => null);
    const feed = await readFeed(Date.now() - 3 * 864e5, 30).catch(() => []);
    return { publicacion_de_hoy: hoy && hoy.post ? { fecha: hoy.date, titulo: hoy.post.titulo, tipo: hoy.post.tipo, texto: hoy.post.texto, hashtags: hoy.post.hashtags, mejor_hora: hoy.post.hora, imagen: hoy.post.img ? origin + hoy.post.img : "", publicada: !!hoy.post.done } : null,
      lo_nuevo: feed.map((e) => ({ tipo: e.k === "lead" ? "registro" : e.k === "sale" ? "venta" : "chatbot", cuando: new Date(e.at).toISOString(), nombre: e.name || "", pagina: e.page || "", monto: e.amount, producto: e.item || "", mensaje: e.text || "" })) };
  }
  if (name === "numeros_ver") {
    const n = Math.min(90, a.dias || 30), from = Date.now() - n * 864e5;
    const tot = { visitas: 0, registros: 0, clics_comprar: 0 }, st = store("stats");
    for (let i = 0; i < n; i++) {
      const k = "d-" + new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), d = await st.get(k, { type: "json" }).catch(() => null);
      if (d) for (const [p, v] of Object.entries(d)) { if (p.indexOf("popup-") !== 0) tot.visitas += v.view || 0; tot.registros += v.lead || 0; tot.clics_comprar += v.click || 0; }
    }
    const { blobs } = await store("leads").list().catch(() => ({ blobs: [] }));
    const sales = (await readFeed(from, 2000).catch(() => [])).filter((e) => e.k === "sale");
    return { dias: n, ...tot, suscriptoras_en_la_lista: blobs.length, ventas: sales.length, total_vendido: Math.round(sales.reduce((s, e) => s + (e.amount || 0), 0) * 100) / 100 };
  }
  return { error: "Herramienta desconocida." };
}

export async function mcpRoute(req) {
  const o = new URL(req.url).origin, m = req.method;
  if (m === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "POST, GET, DELETE, OPTIONS", "access-control-allow-headers": "content-type, authorization, mcp-protocol-version, mcp-session-id", "access-control-expose-headers": "www-authenticate, mcp-session-id" } });
  const slug = await whoFromBearer(req);
  if (!slug) return unauth(o);
  if (m !== "POST") return j({ error: "method" }, 405, { allow: "POST" });
  const msg = await req.json().catch(() => null);
  if (!msg) return j({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  const one = async (x) => {
    if (x.id === undefined || x.id === null) return null;   // avisos: no llevan respuesta
    const ok = (result) => ({ jsonrpc: "2.0", id: x.id, result });
    if (x.method === "initialize") {
      const want = x.params && x.params.protocolVersion, sup = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
      return ok({ protocolVersion: sup.includes(want) ? want : "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "pagebloom", title: "PageBloom", version: "1.0.0" },
        instructions: "PageBloom es el panel de trabajo de la dueña: sus negocios, su material (fotos y videos), su calendario de contenido y sus números. Usa material_listar para tomar las fotos y videos nuevos que subió, prepara la publicación y guárdala con calendario_agregar; cuando la uses, márcala con material_marcar. Si te pide revisar sus promociones o anuncios pagados, guarda sus resultados con promociones_guardar (todas las activas, con sus números acumulados). Respeta la prioridad de cada negocio (negocios_listar): primero los de «prioridad», los que «calientan» 2-3 veces por semana y nada para los que están «en pausa». Las tareas o pendientes para la dueña guárdalas con calendario_agregar y tipo «task» (título corto, sin prefijos): salen en su sección «Mis tareas», aparte de las publicaciones. Cada negocio tiene sus enlaces (por ejemplo su Instagram): al guardar una publicación pon siempre en «negocio» el negocio al que va, y si el material tiene negocio, usa ese. Escribe en español salvo que ella pida otro idioma." });
    }
    if (x.method === "ping") return ok({});
    if (x.method === "tools/list") return ok({ tools: TOOLS });
    if (x.method === "tools/call") {
      const name = x.params && x.params.name, args = (x.params && x.params.arguments) || {};
      if (!TOOLS.find((t) => t.name === name)) return { jsonrpc: "2.0", id: x.id, error: { code: -32602, message: "Unknown tool: " + name } };
      try {
        const out = await withTenant(slug === OWNER ? "" : slug, () => callTool(name, args, o));
        return ok({ content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out, isError: !!out.error });
      } catch (e) { return ok({ content: [{ type: "text", text: "Error: " + String(e.message || e).slice(0, 200) }], isError: true }); }
    }
    if (x.method === "resources/list") return ok({ resources: [] });
    if (x.method === "prompts/list") return ok({ prompts: [] });
    return { jsonrpc: "2.0", id: x.id, error: { code: -32601, message: "Method not found" } };
  };
  if (Array.isArray(msg)) { const r = (await Promise.all(msg.map(one))).filter(Boolean); return r.length ? j(r) : new Response(null, { status: 202 }); }
  const r = await one(msg);
  return r ? j(r) : new Response(null, { status: 202, headers: { "access-control-allow-origin": "*" } });
}

// Quitar todos los permisos dados con OAuth a los agentes de esta cuenta
export async function revokeAll(slug) {
  const ps = platform(), { blobs } = await ps.list({ prefix: "o" });
  let n = 0;
  for (const b of blobs) if (/^(oat|ort):/.test(b.key)) { const r = await ps.get(b.key, { type: "json" }).catch(() => null); if (r && r.slug === (slug || OWNER)) { await ps.delete(b.key); n++; } }
  return n;
}
