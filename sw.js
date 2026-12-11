// PageBloom: recibe las notificaciones y abre el panel al tocarlas.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "PageBloom", { body: d.body || "", icon: "/icono-192.png", badge: "/icono-192.png", tag: d.tag || undefined, data: { url: d.url || "/panel.html" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/panel.html", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.indexOf("/panel.html") >= 0 && "focus" in w) { w.postMessage({ pb: "hoy" }); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
