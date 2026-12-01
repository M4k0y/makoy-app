/* Lylium › Mapa: dónde está cada uno, solo si lo comparte. Se actualiza cada 2 min mientras la app está abierta. */
const MAPA = {map: null, marks: {}, watch: null, sendT: 0};
const ubiCfg = () => { try { return JSON.parse(localStorage.getItem("ubi") || "{}"); } catch { return {}; } };
const ubiSet = x => { try { localStorage.setItem("ubi", JSON.stringify({...ubiCfg(), ...x})); } catch {} };
const hace = t => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`; };

function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return new Promise((ok, ko) => {
    const c = document.createElement("link"); c.rel = "stylesheet"; c.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css"; document.head.appendChild(c);
    const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"; s.onload = ok; s.onerror = ko; document.head.appendChild(s);
  });
}

/* compartir: se manda al abrir la app y cada 2 minutos (el iPhone no deja hacerlo con la app cerrada) */
function ubiStart() {
  const c = ubiCfg(); if (!c.on || !navigator.geolocation || MAPA.watch != null) return;
  MAPA.watch = navigator.geolocation.watchPosition(p => {
    if (Date.now() - MAPA.sendT < 110000) return; MAPA.sendT = Date.now();
    esApi("/api/ubi", {method: "POST", body: {lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, modo: ubiCfg().modo || "aprox"}}).catch(() => {});
  }, () => {}, {enableHighAccuracy: false, maximumAge: 60000, timeout: 20000});
}
function ubiStop() { if (MAPA.watch != null) navigator.geolocation.clearWatch(MAPA.watch); MAPA.watch = null; MAPA.sendT = 0; }
document.addEventListener("visibilitychange", () => document.hidden ? ubiStop() : ubiStart());
setTimeout(ubiStart, 3000);

MODULES.mapa = async el => {
  const c = ubiCfg();
  el.innerHTML = `<div class="card map-cfg"><div class="row" style="justify-content:space-between;gap:12px"><span><b>Compartir mi ubicación</b><small class="meta" style="display:block">Solo la ve el grupo. Se borra sola a las 12 h sin actualizar.</small></span>
      <label class="tg"><input type="checkbox" id="ubOn" ${c.on ? "checked" : ""}><i></i></label></div>
    <div class="seg3" style="margin-top:12px"><button data-m="aprox" class="${(c.modo || "aprox") === "aprox" ? "on" : ""}">Aproximada (zona)</button><button data-m="exacta" class="${c.modo === "exacta" ? "on" : ""}">Exacta</button></div></div>
    <div id="mapBox" class="mapbox"><p class="meta" style="padding:20px;text-align:center">Cargando mapa…</p></div><div class="list" id="mapList"></div>
    <p class="hint">En el iPhone la ubicación se actualiza mientras tienes Makoy abierta (cada 2 min). Con la app cerrada se queda la última.</p>`;
  $("#ubOn").onchange = async e => {
    if (e.target.checked) {
      if (!navigator.geolocation) { e.target.checked = false; return toast("Este dispositivo no da ubicación"); }
      navigator.geolocation.getCurrentPosition(async p => { ubiSet({on: true}); MAPA.sendT = Date.now();
        await esApi("/api/ubi", {method: "POST", body: {lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, modo: ubiCfg().modo || "aprox"}}); ubiStart(); toast("Compartiendo con el grupo"); MODULES.mapa(el); },
        () => { e.target.checked = false; toast("Permite la ubicación para Makoy en Ajustes del iPhone"); }, {timeout: 20000});
    } else { ubiSet({on: false}); ubiStop(); await esApi("/api/ubi", {method: "DELETE"}); toast("Ya no compartes tu ubicación"); MODULES.mapa(el); }
  };
  el.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { ubiSet({modo: b.dataset.m}); MAPA.sendT = 0; ubiStop(); ubiStart(); MODULES.mapa(el); });
  const d = await esApi("/api/ubi").catch(() => ({gente: []}));
  $("#mapList").innerHTML = d.gente.length ? d.gente.map(g => `<button class="lrow" data-g="${g.id}">${avatar(g.name, 36, g.id)}<span class="grow" style="text-align:left"><b style="font-weight:600">${esc(typeof displayName === "function" && SOC.people[g.id] ? displayName(g.id) : g.name)}</b><br><small class="meta">${hace(g.t)} · ${g.modo === "aprox" ? "zona aproximada" : "exacta"}</small></span><span class="meta">›</span></button>`).join("")
    : `<p class="meta" style="padding:14px">Nadie está compartiendo ahora mismo.</p>`;
  try { await loadLeaflet(); } catch { $("#mapBox").innerHTML = '<p class="meta" style="padding:20px">No se pudo cargar el mapa.</p>'; return; }
  $("#mapBox").innerHTML = '<div id="mapC"></div>';
  const map = L.map("mapC", {zoomControl: false, attributionControl: true}).setView([42.26, -8.75], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom: 19, attribution: "© OpenStreetMap", className: document.documentElement.dataset.theme === "light" ? "" : "tiles-dark"}).addTo(map);
  const pts = [];
  d.gente.forEach(g => { const ll = [g.lat, g.lng]; pts.push(ll);
    const ic = L.divIcon({className: "map-av", html: `<div class="map-pin ${g.id === ME.id ? "me" : ""}">${avatar(g.name, 40, g.id)}</div>`, iconSize: [46, 46], iconAnchor: [23, 23]});
    const m = L.marker(ll, {icon: ic}).addTo(map).bindPopup(`<b>${esc(typeof displayName === "function" && SOC.people[g.id] ? displayName(g.id) : g.name)}</b><br>${hace(g.t)}`);
    if (g.modo === "aprox") L.circle(ll, {radius: 900, color: "#9fb3d9", weight: 1, fillOpacity: .08}).addTo(map);
    MAPA.marks[g.id] = m; });
  if (pts.length) map.fitBounds(pts, {padding: [50, 50], maxZoom: 14});
  el.querySelectorAll("[data-g]").forEach(b => b.onclick = () => { const m = MAPA.marks[b.dataset.g]; if (m) { map.setView(m.getLatLng(), 15); m.openPopup(); $("#mapBox").scrollIntoView({behavior: "smooth"}); } });
  clearTimeout(el._t); el._t = setTimeout(() => { if (!el.hidden && !document.hidden) MODULES.mapa(el); }, 120000);
};
