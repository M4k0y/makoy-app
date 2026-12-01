/* Service worker de Makoy: recibe las notificaciones push aunque la app esté cerrada */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {}; try { d = e.data.json(); } catch { d = {title: "Makoy", body: e.data && e.data.text()}; }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || "Makoy", {body: d.body || "", icon: "/icon.png", badge: "/icon.png",
      tag: d.tag, renotify: !!d.tag, data: {url: d.url || "/"}});
    if (self.navigator.setAppBadge) { const n = await self.registration.getNotifications(); self.navigator.setAppBadge(n.length).catch(() => {}); }
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type: "window", includeUncontrolled: true});
    for (const c of all) { if ("focus" in c) { c.postMessage({go: url}); return c.focus(); } }
    return self.clients.openWindow(url);
  })());
});

/* audio descargado para escuchar sin conexión (Safari pide trozos: respondemos 206 desde la caché) */
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !/fmt=(mp3|aac)/.test(u.search)) return;
  e.respondWith((async () => {
    const c = await caches.open("makoy-audio"), hit = await c.match(u.pathname + u.search) || await c.match(e.request.url);
    if (!hit) return fetch(e.request);
    const range = e.request.headers.get("range"); if (!range) return hit;
    const m = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
    if (!m || (!m[1] && !m[2])) return hit; // rango múltiple/no admitido: devolver el archivo completo
    const buf = await hit.arrayBuffer(), size = buf.byteLength;
    const suffix = !m[1], a = suffix ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    const b = suffix || !m[2] ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (!size || a >= size || b < a || (suffix && Number(m[2]) === 0)) {
      return new Response(null, {status: 416, headers: {"Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes"}});
    }
    return new Response(buf.slice(a, b + 1), {status: 206, headers: {"Content-Type": hit.headers.get("Content-Type") || "audio/mp4", "Content-Range": `bytes ${a}-${b}/${size}`, "Content-Length": String(b - a + 1), "Accept-Ranges": "bytes"}});
  })());
});

/* sin conexión: la app y los últimos datos vistos se guardan; con red siempre se pide lo nuevo primero */
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.search.includes("fmt=")) return;
  if (u.pathname === "/enlaces") return;
  const shell = r.mode === "navigate" || /\.(js|png|json)$/.test(u.pathname) || /^\/api\/(me|estudio\/projects|lylium\/feed|perfil|playlists)/.test(u.pathname);
  if (!shell) return;
  e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open("makoy-shell").then(c => c.put(r.mode === "navigate" ? "/" : r, cp)); } return res; })
    .catch(async () => (await caches.match(r.mode === "navigate" ? "/" : r, {ignoreSearch: r.mode === "navigate"})) || Response.error()));
});
