// Muestra tus páginas publicadas desde el panel (y sus fotos).
import { store, withTenant, getTenant, planState, platSettings, tenant } from "../lib/tenant.mjs";
const getStore = ({ name }) => store(name);

const NOT_FOUND = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Página no encontrada</title><link rel="icon" href="/favicon.png">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0D0B0C;color:#fff;font:16px/1.5 Georgia,serif;text-align:center;padding:24px}
h1{font-weight:400;font-size:2rem;margin:0 0 8px}p{color:#D8CCD1;margin:0}i{display:block;width:56px;height:56px;margin:0 auto 18px;border-radius:50%;background:#F4D3DE}</style></head>
<body><div><i></i><h1>Esta página todavía no existe</h1><p>Vuelve pronto.</p></div></body></html>`;

const SOON = (d) => {
  const en = d.lang === "en", when = new Date(Number(d.publishAt));
  const t = String(d.title || d.name || "").replace(/\*/g, "");
  return `<!doctype html><html lang="${en ? "en" : "es"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escH(t)}</title><link rel="icon" href="/favicon.png">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:${escH(d.paper || "#0D0B0C")};color:#fff;font:16px/1.5 Georgia,serif;text-align:center;padding:24px}
h1{font-weight:400;font-size:2rem;margin:0 0 8px;max-width:22ch}p{color:#D8CCD1;margin:0}i{display:block;width:56px;height:56px;margin:0 auto 18px;border-radius:50%;background:${escH(d.blush || "#F4D3DE")}}</style></head>
<body><div><i></i><h1>${escH(t)}</h1><p>${en ? "Coming very soon" : "Muy pronto"} · <span id="w"></span></p></div>
<script>try{document.getElementById("w").textContent=new Date(${when.getTime()}).toLocaleString(${en ? '"en"' : '"es"'},{day:"numeric",month:"long",hour:"numeric",minute:"2-digit"})}catch(e){}</script></body></html>`;
};
const escH = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
async function menuPage(live, base = "/") {
  const saved = (await getStore({ name: "panel", consistency: "strong" }).get("pages", { type: "json" }).catch(() => null)) || { pages: [] };
  const info = {};
  (saved.pages || []).forEach((p) => { if (p && p.data && p.data.fileName) info[p.data.fileName] = p.data; });
  // Páginas sin datos en el panel (por ejemplo, la antigua principal): sacamos título, foto y descripción de la propia página.
  const st = getStore({ name: "site", consistency: "strong" });
  for (const k of live) {
    if (info[k]) continue;
    const h = String((await st.get(k)) || ""), src = h.match(/<script type="application\/json" id="lp-src">([\s\S]*?)<\/script>/);
    if (src) { try { info[k] = JSON.parse(src[1]); continue; } catch (_) {} }
    const meta = (n) => ((h.match(new RegExp('<meta (?:property|name)="' + n + '" content="([^"]*)"')) || [])[1] || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    const img = meta("og:image");
    info[k] = { name: ((h.match(/<title>([^<]*)<\/title>/) || [])[1] || k).replace(/&amp;/g, "&"), sub: meta("description"), photo: img ? img.replace(/^https?:\/\/[^/]+/, "") : "", category: "Mis páginas", inMenu: "si" };
  }
  live = live.filter((k) => !info[k] || (info[k].inMenu !== "no" && !(Number(info[k].publishAt) > Date.now())));
  if (!live.length) return null;
  const first = info[live[0]] || {};
  // Portada del inicio (foto, nombre y frase): se edita en el panel, «Portada de tu web».
  const home = (await getStore({ name: "panel", consistency: "strong" }).get("home", { type: "json" }).catch(() => null)) || {};
  const hPhoto = /^\/img\/[a-z0-9]{4,40}$/.test(home.photo || "") ? home.photo : "";
  const brand0 = (Object.values(info).map((d) => d.brand).filter((b) => b && b !== "Tu marca")[0]) || "";
  const brand = String(home.name || "").trim() || brand0;
  const paper = first.paper || "#0D0B0C", accent = first.accent || "#D8A2B4", blush = first.blush || "#F4D3DE";
  const order = live.slice().sort((x, y) => String((info[x] || {}).name || x).localeCompare(String((info[y] || {}).name || y)));
  const intro = String(home.intro || "").trim(), introEn = String(home.introEn || "").trim();
  const catsEn = home.cats && typeof home.cats === "object" ? home.cats : {};
  const two = (es, en) => '<span class="es">' + escH(es) + '</span><span class="en">' + escH(en || es) + '</span>';
  const L = home.links && typeof home.links === "object" ? home.links : {};
  const NET = { whatsapp: ["WhatsApp", "https://wa.me/"], instagram: ["Instagram", "https://instagram.com/"], pinterest: ["Pinterest", "https://pinterest.com/"], youtube: ["YouTube", "https://youtube.com/@"], tiktok: ["TikTok", "https://www.tiktok.com/@"], facebook: ["Facebook", "https://facebook.com/"] };
  const toUrl = (k, v) => { v = String(v || "").trim(); if (!v) return ""; if (/^https?:\/\//i.test(v)) return v; if (k === "whatsapp") { const n = v.replace(/\D/g, ""); return n.length >= 8 ? "https://wa.me/" + (n.length === 10 ? "1" + n : n) : ""; } if (k === "website") return /^[\w.-]+\.[a-z]{2,}/i.test(v) ? "https://" + v : ""; if (/^[\w.-]+\.[a-z]{2,}\//i.test(v)) return "https://" + v; return NET[k][1] + v.replace(/^@/, ""); };
  const socials = (L.website && toUrl("website", L.website) ? '<a class="web" href="' + escH(toUrl("website", L.website)) + '" target="_blank" rel="noopener">' + '<span class="es">Mi website</span><span class="en">My website</span> →</a>' : '') +
    Object.keys(NET).filter((k) => L[k] && toUrl(k, L[k])).map((k) => '<a href="' + escH(toUrl(k, L[k])) + '" target="_blank" rel="noopener">' + NET[k][0] + '</a>').join("");
  const intro2 = intro || introEn ? two(intro || introEn, introEn || intro) : "";
  const card = (k) => {
    const d = info[k] || {}, href = base + k.replace(/\.html$/, "");
    const photo = d.photo === "sample" ? "/img/ejemplo.jpg" : (/^(\/img\/|https?:)/.test(d.photo || "") ? d.photo : "");
    const title = String(d.title || d.name || k).replace(/\*/g, "");
    const free = !d.price && /gratis|free|regalo/i.test(String(d.category || "") + " " + String(d.eyebrow || ""));
    const cta = free ? two("Lo quiero gratis", "Get it free") : two("Ver más", "See more");
    return '<a class="card" href="' + escH(href) + '">' + (photo ? '<span class="ph"><img src="' + escH(photo) + '" alt="" loading="lazy"></span>' : '<span class="ph"></span>') +
      '<span class="tx">' + (d.price ? '<small>' + escH(d.price) + '</small>' : (d.eyebrow ? '<small>' + escH(d.eyebrow) + '</small>' : '')) + '<b>' + escH(title) + '</b><em>' + cta + ' →</em></span></a>';
  };
  const groups = new Map();
  order.forEach((k) => { const c = String((info[k] || {}).category || "Mis páginas").trim() || "Mis páginas"; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(k); });
  const slugC = (c) => "c-" + c.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-");
  const chips = groups.size > 1 ? '<nav class="chips">' + [...groups.keys()].map((c) => '<a href="#' + slugC(c) + '">' + two(c, catsEn[c]) + '</a>').join("") + '</nav>' : "";
  const cards = [...groups.entries()].map(([c, ks]) => '<section id="' + slugC(c) + '">' + (groups.size > 1 ? '<h2>' + two(c, catsEn[c]) + '</h2>' : '') + '<div class="grid">' + ks.map(card).join("") + '</div></section>').join("");
  const hero = hPhoto || intro2 ?
    '<header class="hero">' + (hPhoto ? '<span class="me"><img src="' + escH(hPhoto) + '" alt="' + escH(brand) + '"></span>' : '') +
    '<h1>' + escH(brand || "Bienvenida") + '</h1>' + (intro2 ? '<p class="intro">' + intro2 + '</p>' : '') + '</header><p class="sub">' + two("Elige lo que buscas", "Choose what you need") + '</p>' :
    '<h1>' + escH(brand || "Bienvenida") + '</h1><p class="sub">' + two("Elige lo que buscas", "Choose what you need") + '</p>';
  return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escH(brand || "Mis páginas") + '</title><link rel="icon" href="/favicon.png">' +
    (intro ? '<meta name="description" content="' + escH(intro) + '">' : '') + (hPhoto ? '<meta property="og:image" content="' + escH(hPhoto) + '">' : '') +
    '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Jost:wght@300;400;500&display=swap">' +
    '<style>*{box-sizing:border-box}body{margin:0;background:' + paper + ';color:#fff;font:16px/1.5 Jost,Helvetica,Arial,sans-serif}' +
    '.wrap{max-width:1100px;margin:0 auto;padding:56px 22px 70px}h1{font:400 clamp(2.2rem,6vw,3.6rem)/1.05 "DM Serif Display",Georgia,serif;margin:0 0 8px;text-align:center}' +
    '.sub{text-align:center;color:' + accent + ';letter-spacing:.28em;text-transform:uppercase;font-size:12px;margin:0 0 36px}' +
    '.chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:0 0 34px}.chips a{color:#fff;text-decoration:none;border:1px solid ' + accent + ';border-radius:99px;padding:8px 16px;font-size:14px}.chips a:hover{background:' + accent + ';color:#1F161A}' +
    'section{margin:0 0 44px;scroll-margin-top:20px}h2{font:400 1.7rem/1.1 "DM Serif Display",Georgia,serif;margin:0 0 16px;color:' + accent + '}' +
    '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:22px}' +
    '.card{display:grid;grid-template-rows:auto 1fr;background:' + blush + ';color:#1F161A;border-radius:18px;overflow:hidden;text-decoration:none;transition:transform .2s,box-shadow .2s}' +
    '.card:hover{transform:translateY(-4px);box-shadow:0 24px 40px -24px rgba(0,0,0,.6)}.ph{display:block;aspect-ratio:4/3;background:' + accent + ';overflow:hidden}.ph img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}' +
    '.tx{display:grid;gap:6px;padding:16px 18px 20px;align-content:start}.tx small{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#8A5568}.tx b{font:400 1.35rem/1.15 "DM Serif Display",Georgia,serif}.tx i{font-style:normal;font-size:.92rem;color:#5E4A52}.tx em{font-style:normal;font-weight:500;color:#9C4462;margin-top:4px}' +
    '.hero{text-align:center;margin:0 0 30px}.me{display:block;width:148px;height:148px;margin:0 auto 22px;border-radius:50%;padding:5px;background:linear-gradient(140deg,' + accent + ',' + blush + ' 55%,' + accent + ');box-shadow:0 0 60px -6px ' + accent + '88}' +
    '.me img{width:100%;height:100%;border-radius:50%;object-fit:cover;object-position:top;display:block;border:4px solid ' + paper + '}' +
    '.hero h1{margin-bottom:12px}.intro{max-width:34rem;margin:0 auto;color:#E9DDE2;font-size:1.06rem;font-weight:300}.hero+.sub{margin-top:0}' +
    '.tx i{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}' +
    '.tx em{justify-self:start;background:#1F161A;color:#fff !important;border-radius:99px;padding:9px 18px;font-size:.92rem;margin-top:10px !important}.card:hover .tx em{background:#9C4462}' +
    'html.en .es,html:not(.en) .en{display:none}.wrap{position:relative}' +
    '.lang{position:absolute;top:16px;right:22px;display:flex;gap:6px}.lang button{font:500 13px Jost,sans-serif;color:#fff;background:none;border:1px solid ' + accent + '66;border-radius:8px;padding:6px 11px;cursor:pointer}.lang button[aria-pressed=true]{background:' + accent + ';border-color:' + accent + ';color:#1F161A}' +
    '.social{display:flex;flex-wrap:wrap;gap:10px;max-width:560px;margin:10px auto 0}.social a{flex:1 1 40%;display:block;text-align:center;color:#fff;text-decoration:none;border:1px solid ' + accent + ';border-radius:12px;padding:12px 10px;font-size:15px}.social a:hover{background:' + accent + ';color:#1F161A}' +
    '.social a.web{flex-basis:100%;background:' + accent + ';color:#1F161A;font-weight:500}' +
    'footer{text-align:center;margin-top:40px;font-size:13px}footer a{color:' + accent + '}</style></head><body><div class="wrap"><div class="lang" role="group" aria-label="Idioma / Language"><button type="button" data-l="es">ES</button><button type="button" data-l="en">EN</button></div>' +
    hero + chips + cards +
    '' + (socials ? '<nav class="social">' + socials + '</nav>' : '') + '<footer><a href="' + base + 'privacidad">' + two("Política de privacidad", "Privacy policy") + '</a></footer></div>' +
    '<script>(function(){var d=document.documentElement,b=document.querySelectorAll(".lang button"),l;try{l=localStorage.getItem("lang")}catch(e){}if(l!=="es"&&l!=="en")l=/^es/i.test(navigator.language||"")?"es":"en";' +
    'function set(x){d.lang=x;d.classList.toggle("en",x==="en");b.forEach(function(e){e.setAttribute("aria-pressed",e.dataset.l===x)});try{localStorage.setItem("lang",x)}catch(e){}}' +
    'b.forEach(function(e){e.onclick=function(){set(e.dataset.l)}});set(l)})()</script></body></html>';
}

const OFF = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Volvemos pronto</title><link rel="icon" href="/favicon.png">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0D0B0C;color:#fff;font:16px/1.5 Georgia,serif;text-align:center;padding:24px}
h1{font-weight:400;font-size:2rem;margin:0 0 8px}p{color:#D8CCD1;margin:0}i{display:block;width:56px;height:56px;margin:0 auto 18px;border-radius:50%;background:#F4D3DE}</style></head>
<body><div><i></i><h1>Volvemos muy pronto</h1><p>We'll be back very soon.</p></div></body></html>`;
// Para las páginas de una clienta: sus formularios y visitas llegan a su panel, y sus enlaces internos quedan dentro de su espacio.
const tenantHtml = (html, slug, base) => {
  const patch = '<script>(function(){var t=' + JSON.stringify(slug) + ',q=function(u){return typeof u==="string"&&/^\\/api\\//.test(u)?u+(u.indexOf("?")<0?"?":"&")+"pbt="+t:u};var f=window.fetch;if(f)window.fetch=function(u,o){return f.call(this,q(u),o)};var n=navigator,sb=n.sendBeacon&&n.sendBeacon.bind(n);if(sb)n.sendBeacon=function(u,d){return sb(q(u),d)}})()</script>';
  html = String(html).replace(/(href=["'])\/(?!\/|s\/|img\/|pdf\/|video\/|popup\/|api\/|favicon|icono|stickers\/)([a-z0-9-]*)(["'#?])/gi, (m0, a, k, z) => a + base + k + z);
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + patch) : patch + html;
};
export default async (req) => {
  const u = new URL(req.url), raw = decodeURIComponent(u.pathname);
  if (/^\/(img|pdf|video)\//.test(raw)) return serve(req, raw, "/");
  if (/^\/(registro|app|entrar)\/?$/.test(raw)) return Response.redirect(u.origin + "/registro.html" + (/entrar/.test(raw) ? "#entrar" : ""), 302);
  // Tu entrada de dueña: cierra la cuenta de clienta que haya abierta en ese navegador y abre tu panel con tu contraseña
  if (/^\/(duena|dueña|admin)\/?$/.test(raw)) return new Response('<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>PageBloom</title><script>try{localStorage.removeItem("lp-sess");localStorage.removeItem("lp-slug");localStorage.setItem("lp-owner","1")}catch(e){}location.replace("/panel.html")</script>', { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  // Espacio de una clienta: /s/su-negocio/… o, con tu dominio, su-negocio.tudominio.com
  let slug = "", path = raw, base = "/";
  const ps = await platSettings(), host = (req.headers.get("host") || u.host).toLowerCase().replace(/:\d+$/, "");
  const dom = String(ps.domain || "").toLowerCase().replace(/^\.+/, "");
  if (dom && (host === dom || host === "www." + dom) && raw === "/") return Response.redirect(u.origin + "/registro.html", 302);
  if (dom && host.endsWith("." + dom) && host !== "www." + dom) { slug = host.slice(0, -dom.length - 1); }
  else if (raw === "/s" || raw.indexOf("/s/") === 0) {
    const parts = raw.split("/"); slug = parts[2] || "";
    if (!slug) return new Response(NOT_FOUND, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
    if (raw === "/s/" + slug) return Response.redirect(u.origin + "/s/" + slug + "/", 301);
    path = "/" + parts.slice(3).join("/"); base = "/s/" + slug + "/";
  }
  if (!slug) return serve(req, path, "/");
  const t = await getTenant(slug);
  if (!t) return new Response(NOT_FOUND, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  if (!planState(t).ok) return new Response(OFF, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  const r = await withTenant(slug, () => serve(req, path, base));
  if (!/text\/html/.test(r.headers.get("content-type") || "")) return r;
  return new Response(tenantHtml(await r.text(), slug, base), { status: r.status, headers: r.headers });
};
async function serve(req, path, base) {

  if (path.startsWith("/img/")) {
    const id = path.slice(5);
    if (!/^[a-z0-9]{4,40}$/.test(id)) return new Response("No encontrado", { status: 404 });
    const r = await getStore({ name: "img", consistency: "strong" }).getWithMetadata(id, { type: "arrayBuffer" });
    if (!r) return new Response("No encontrado", { status: 404 });
    return new Response(r.data, { headers: { "content-type": (r.metadata && r.metadata.type) || "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
  }

  if (path.startsWith("/pdf/")) {
    const id = path.slice(5).replace(/\.pdf$/, "");
    if (!/^[a-z0-9-]{1,90}$/.test(id)) return new Response("No encontrado", { status: 404 });
    const r = await getStore({ name: "pdf", consistency: "strong" }).getWithMetadata(id, { type: "stream" });
    if (!r) return new Response("No encontrado", { status: 404 });
    const name = id.replace(/-[a-z0-9]{6,9}$/, "") + ".pdf";
    const dl = new URL(req.url).searchParams.get("dl") === "1";
    const h = { "content-type": "application/pdf", "content-disposition": (dl ? "attachment" : "inline") + '; filename="' + name + '"', "cache-control": "public, max-age=86400" };
    if (r.metadata && r.metadata.size) h["content-length"] = String(r.metadata.size);
    return new Response(r.data, { headers: h });
  }

  if (path.startsWith("/video/")) {
    const id = path.slice(7).replace(/\.(mp4|mov|webm|mp3|m4a|wav)$/, "");
    if (!/^[a-z0-9-]{1,90}$/.test(id)) return new Response("No encontrado", { status: 404 });
    const v = await getStore({ name: "video", consistency: "strong" }).getWithMetadata(id, { type: "arrayBuffer" });
    if (!v) return new Response("No encontrado", { status: 404 });
    const buf = new Uint8Array(v.data), size = buf.length, type = (v.metadata && v.metadata.type) || "video/mp4";
    const base = { "content-type": type, "accept-ranges": "bytes", "cache-control": "public, max-age=86400" };
    const range = req.headers.get("range");
    const m = range && range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      let start = m[1] === "" ? Math.max(0, size - Number(m[2])) : Number(m[1]);
      let end = m[1] !== "" && m[2] !== "" ? Number(m[2]) : size - 1;
      if (start >= size) return new Response(null, { status: 416, headers: { ...base, "content-range": "bytes */" + size } });
      end = Math.min(end, size - 1, start + 4_000_000 - 1);
      return new Response(buf.slice(start, end + 1), { status: 206, headers: { ...base, "content-range": "bytes " + start + "-" + end + "/" + size, "content-length": String(end - start + 1) } });
    }
    if (size > 5_500_000) {
      const end = Math.min(size, 4_000_000) - 1;
      return new Response(buf.slice(0, end + 1), { status: 206, headers: { ...base, "content-range": "bytes 0-" + end + "/" + size, "content-length": String(end + 1) } });
    }
    return new Response(buf, { headers: { ...base, "content-length": String(size) } });
  }

  let key = path === "/" ? "index.html" : path.slice(1);
  if (!/\.html$/.test(key)) key += ".html";
  const siteStore = getStore({ name: "site", consistency: "strong" });
  let html = null;
  if (path === "/") {
    // El inicio de tu web es siempre el menú con todas tus páginas, ordenadas por categoría.
    const { blobs } = await siteStore.list();
    const live = blobs.map((b) => b.key).filter((k) => /\.html$/.test(k) && !/^(privacidad|privacy|index)\.html$/.test(k));
    if (live.length) html = await menuPage(live, base);
  } else if (/^[a-z0-9][a-z0-9-]{0,60}\.html$/.test(key)) {
    html = await siteStore.get(key);
    // Página programada: hasta su fecha muestra «Muy pronto» (tú puedes verla añadiendo ?vista=previa).
    if (html != null && new URL(req.url).searchParams.get("vista") !== "previa") {
      const saved = (await getStore({ name: "panel", consistency: "strong" }).get("pages", { type: "json" }).catch(() => null)) || { pages: [] };
      const d = ((saved.pages || []).find((p) => p && p.data && p.data.fileName === key) || {}).data;
      if (d && Number(d.publishAt) > Date.now()) return new Response(SOON(d), { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
  }
  if (html == null && key === "index.html") html = await siteStore.get("index.html");
  if (html == null && key === "__nunca__") {
    // Si ninguna página es la principal (index.html), la dirección principal muestra un menú con todas tus páginas.
    const { blobs } = await siteStore.list();
    const live = blobs.map((b) => b.key).filter((k) => /\.html$/.test(k) && !/^(privacidad|privacy)\.html$/.test(k));
    if (live.length) html = await menuPage(live);
  }
  // Popups marcados «también en mis landing pages»: se añaden solos a cada página (no al menú de inicio).
  if (html != null && path !== "/") {
    const pops = ((await getStore({ name: "panel", consistency: "strong" }).get("popups", { type: "json" }).catch(() => null)) || {}).items || [];
    const tags = pops.filter((x) => x && x.active && x.data && x.data.onSite && /^[a-z0-9-]+$/.test(x.slug || "")).map((x) => '<script src="/popup/' + x.slug + '.js' + (tenant() ? "?pbt=" + tenant() : "") + '" async></script>').join("");
    const bot = (await getStore({ name: "panel", consistency: "strong" }).get("chatbot", { type: "json" }).catch(() => null)) || {};
    const all = tags + (bot.on && bot.onSite ? '<script src="/popup/w/__landing.js' + (tenant() ? "?pbt=" + tenant() : "") + '" async></script>' : "");
    if (all) html = String(html).replace(/<\/body>(?![\s\S]*<\/body>)/i, all + "</body>");
  }
  if (html == null) return new Response(NOT_FOUND, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate" } });
}

export const config = { path: ["/", "/:page", "/img/:id", "/pdf/:file", "/video/:file", "/s", "/s/*"], preferStatic: true };
