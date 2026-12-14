/* Makoy: navegación, base de datos local, formularios genéricos e Inicio */
const SECTIONS = [
  {k: "inicio", label: "Inicio", tabs: [["inicio", "Inicio"], ["notas", "Notas"], ["compartir", "Compartir"]]},
  {k: "lylium", label: "Lylium", tabs: [["muro", "Muro"], ["ia", "IA"], ["lanzamientos", "Lanzamientos"], ["contador", "Contador"], ["mapa", "Mapa"], ["playlists", "Playlists"], ["mensajes", "Mensajes"], ["encargos", "Encargos"], ["propuestas", "Propuestas"], ["miembros", "Miembros"], ["perfil", "Mi perfil"]]},
  {k: "musica", label: "Música", tabs: [["dl", "Links y stems"], ["mix", "Mezcla vs referencia"], ["comp", "Compositor MIDI"], ["teaser", "Teaser para redes"], ["rel", "Lanzamientos"], ["presets", "Presets"], ["herr", "Herramientas"]]},
  {k: "contenido", label: "Contenido", tabs: [["subs", "Subtítulos"], ["voz", "Voz en off"]]},
  {k: "casa", label: "Casa", tabs: [["gastos", "Gastos"], ["menu", "Menú y compra"], ["cocina", "Cocina"], ["turnos", "Turnos"], ["progreso", "Progreso"]]},
  {k: "estudio", label: "Estudio", tabs: [["estmine", "Proyectos"], ["consigna", "Mis archivos"], ["estgroup", "Del grupo"], ["compartidos", "Compartido contigo"]]},
  {k: "familia", label: "Familia", tabs: [["fam", "Inicio"], ["agenda", "Agenda"], ["medicinas", "Medicinas"], ["compra", "Compra"], ["tablon", "Tablón"], ["famfotos", "Fotos"], ["telefonos", "Teléfonos"], ["recetasfam", "Recetas"]]},
];
const MODULES = {};          // MODULES[tab] = async (sectionEl) => {...}
let ALL_TABS = SECTIONS.flatMap(s => s.tabs.map(t => t[0]));
function go(tab) {
  if (!ALL_TABS.includes(tab)) tab = ALL_TABS.includes("inicio") ? "inicio" : ALL_TABS[0];  // pestaña guardada que ya no existe para esta persona
  const sec = SECTIONS.find(s => s.tabs.some(t => t[0] === tab));
  $("#secnav").innerHTML = SECTIONS.map(s => `<button data-s="${s.k}" class="${s === sec ? "on" : ""}">${s.label}</button>`).join("");
  $("#tabbar").innerHTML = SECTIONS.map(s => `<button data-s="${s.k}" class="${s === sec ? "on" : ""}">${ICONS[s.k]}<span>${s.label}</span></button>`).join("");
  const pick = e => { const b = e.target.closest("[data-s]"); const s = b && SECTIONS.find(x => x.k === b.dataset.s);
    if (!s) return; if (s === sec && s.tabs.length > 1) return go(s.tabs[0][0]); const last = localStorage.getItem("last-" + s.k); go(s.tabs.some(t => t[0] === last) ? last : s.tabs[0][0]); };  // la pestaña recordada puede ya no existir
  $("#secnav").onclick = pick; $("#tabbar").onclick = pick;
  const eb = $("#peyebrow"); if (eb) eb.textContent = sec.k === "inicio" && tab === "inicio" ? "" : sec.label;
  $("#ptitle").textContent = sec.k === "inicio" && tab === "inicio" ? "Inicio" : (sec.tabs.find(t => t[0] === tab)?.[1] || sec.label);
  document.title = sec.k === "inicio" ? "Makoy" : `${sec.tabs.find(t => t[0] === tab)[1]} · Makoy`;
  $("#subnav").innerHTML = sec.tabs.length > 1 ? sec.tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join("") : "";
  $("#subnav").onclick = e => e.target.dataset.tab && go(e.target.dataset.tab);
  ALL_TABS.forEach(t => { const el = $("#tab-" + t); if (el) el.hidden = t !== tab; });
  document.documentElement.dataset.sec = sec.k;
  try { localStorage.setItem("tab2", tab); localStorage.setItem("last-" + sec.k, tab); } catch {}
  document.dispatchEvent(new CustomEvent("tab", {detail: tab}));
  if (MODULES[tab]) { const el = $("#tab-" + tab);
    if (!el.innerHTML.trim()) el.innerHTML = '<div class="skel" aria-busy="true" aria-label="Cargando"><i></i><i></i><i></i></div>';   // primera carga: esqueleto en vez de pantalla vacía
    Promise.resolve(MODULES[tab](el)).catch(err => { el.innerHTML = `<div class="card err" role="alert"><b>No se ha podido cargar</b><p class="meta" style="margin:6px 0 12px">${esc(err.message)}</p><button class="ghost" data-retry>Reintentar</button></div>`;
      el.querySelector("[data-retry]").onclick = () => { el.innerHTML = ""; go(tab); }; }); }
  window.scrollTo({top: 0});
  $("#subnav").querySelector(".on")?.scrollIntoView({inline: "center", block: "nearest"});
}

/* ---------- Inicio ---------- */
MODULES.inicio = async el => {
  const [lib, cli, cand, rel, gastos, peso, st] = await Promise.all([
    fetch("/api/library").then(r => r.json()), DB.list("clientes"), DB.list("candidaturas"), DB.list("lanzamientos"),
    DB.list("gastos"), DB.list("peso"), settings()]);
  const agenda = [];
  cli.filter(c => c.proxima && !["Cliente", "Pagado", "En pausa", "Descartado"].includes(c.estado)).forEach(c => agenda.push({d: c.proxima, t: `${c.nombre}: ${c.siguiente || "seguimiento"}`, tab: "clientes", tag: "Cliente"}));
  cand.filter(c => c.seguimiento && ["Enviada", "Entrevista"].includes(c.estado)).forEach(c => agenda.push({d: c.seguimiento, t: `${c.empresa}: volver a escribir`, tab: "empleo", tag: "Empleo"}));
  rel.forEach(r => (r.tareas || []).filter(t => !t.hecha).forEach(t => agenda.push({d: addDays(r.fecha, t.dias), t: `${r.titulo}: ${t.t}`, tab: "rel", tag: "Lanzamiento"})));
  const allSoon = agenda.filter(a => daysTo(a.d) <= 7).sort((a, b) => a.d.localeCompare(b.d));
  const HQ_IC = {estmine: ICONS.estudio, playlists: ICONS.musica, mensajes: svg('<path d="M4 5h16v11H8l-4 4z"/>'), consigna: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    presets: svg('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'), herr: ICONS.contenido};
  const quick = [["estmine", "Abrir Estudio"], ["playlists", "Escuchar música"], ["mensajes", "Mensajes"],
                 ["consigna", "Mis archivos"], ["presets", "Crear un preset"], ["herr", "Editar un vídeo"]]
    .filter(([tab]) => ALL_TABS.includes(tab));
  const agendaRows = expanded => (expanded ? allSoon : allSoon.slice(0, 4)).map(a => `<div class="lrow" role="button" tabindex="0" style="cursor:pointer;min-width:0" data-go="${a.tab}"><span class="pill ${daysTo(a.d) < 0 ? "due" : daysTo(a.d) === 0 ? "soon" : ""}">${daysTo(a.d) < 0 ? "Atrasado" : daysTo(a.d) === 0 ? "Hoy" : fmtDate(a.d)}</span><span class="grow" title="${esc(a.t)}" style="min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.t)}</span><small>${a.tag}</small></div>`).join("");
  const people = st.compis.split(",").map(x => x.trim()).filter(Boolean);
  const bal = balances(gastos, people);
  const me = people[0];
  const lastW = peso.sort((a, b) => a.fecha.localeCompare(b.fecha)).at(-1);
  const h = new Date().getHours();
  const fecha = (d => d[0].toUpperCase() + d.slice(1))(new Date().toLocaleDateString("es-ES", {weekday: "long", day: "numeric", month: "long"}));
  const saludo = h >= 6 && h < 13 ? "Buenos días" : h >= 13 && h < 21 ? "Buenas tardes" : "Buenas noches";
  const kpis = [["clientes", "Clientes activos", cli.filter(c => !["Descartado"].includes(c.estado)).length, "Negocio"],
    ["empleo", "Candidaturas abiertas", cand.filter(c => ["Enviada", "Entrevista"].includes(c.estado)).length, "Empleo"],
    ["dl", "Temas en la biblioteca", lib.items.length, "Música"],
    ["rel", "Lanzamientos en marcha", rel.filter(r => daysTo(r.fecha) >= -7).length, "Música"],
    ["progreso", "Último peso", lastW ? `${lastW.kg} kg` : "—", lastW ? fmtDate(lastW.fecha) : "Apúntalo"]];
  el.innerHTML = `<div class="hv2">
  <div class="hv2-hero">
    <svg class="ria" viewBox="0 0 760 240" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="cieloRia" x2="0" y2="1">
          <stop stop-color="#343552"/><stop offset=".36" stop-color="#b96772"/><stop offset=".64" stop-color="#ffac69"/><stop offset="1" stop-color="#433147"/>
        </linearGradient>
        <radialGradient id="solRia"><stop stop-color="#ffde88"/><stop offset="1" stop-color="#ff8550" stop-opacity="0"/></radialGradient>
      </defs>
      <path fill="url(#cieloRia)" d="M0 0H760V240H0z"/>
      <circle cx="548" cy="111" r="152" fill="url(#solRia)"/>
      <circle cx="548" cy="111" r="41" fill="#fff1bc"/>
      <path fill="#ffe2c2" opacity=".33" d="M339 81l120 -3 32 2zm248 -14 86 -4 42 2zm-80 51 84 -3 32 2z"/>
      <path fill="#af5961" d="M0 120L360 85l52 24 33 4 52 21 24 -3 23 5 38 -9 36 2 72 -38 70 9v49H0Z"/>
      <path fill="#713f56" d="M0 90L311 65l76 49 58 7 39 15 38 9H0ZM566 146l59 -20 21 -1 49 -20 65 -9v50Z"/>
      <path fill="#342a42" d="M0 79L310 91l106 47 76 12H0ZM581 153l88 -22 31 -15 60 -34v71Z"/>
      <g fill="#ffe1a3">${Array.from({length:26},(_,i) => {
        const w = 12 + (i*37)%57;
        return `<rect x="${548-w/2+Math.sin(i*7)*i}" y="${150+i*3}" width="${w}" height="1" opacity="${.95-i*.032}"/>`;
      }).join("")}</g>
      <path fill="#201e30" d="M0 112L310 128l75 29 86 13 -125 6L0 202ZM760 122l-58 16 -45 22 -61 11 164 5Z"/>
      <path fill="#10111c" d="M0 125l346 44 71 26 97 14 67 31H0ZM760 148l-57 26 -41 6 -29 14 -56 12 -46 34h229Z"/>
      <path fill="none" stroke="#362536" stroke-width="1.6" d="M616 72q6 -1 9 4 3 -6 11 -7m-28 15q4 -1 6 2 2 -4 7 -4"/>
    </svg>
    <div><time>${fecha}</time><h2>${saludo}${window.ME?.name ? ", " + esc(ME.name.split(" ")[0]) : ""}</h2>
    <p>${allSoon.length ? `${allSoon.length} ${allSoon.length === 1 ? "evento" : "eventos"} en tu agenda esta semana` : "Agenda despejada"}</p></div>
    <span class="acc home-links"><button class="ghost" onclick="location.href='/bienvenida'">Tu perfil</button><button class="ghost" id="setBtn">Ajustes</button><button class="ghost" id="lanBtn">Abrir en iPhone</button></span></div>
  <div class="hv2-kpis">${kpis.map(([go, l, n, e]) => `<button class="ghost hv2-k" data-go="${go}"><span>${l}</span><b>${n}</b><em>${e}</em></button>`).join("")}</div>
  <div class="hv2-sec"><h2>Accesos rápidos</h2></div>
  <div class="hv2-quick home-quick">${quick.map(([tab, label]) => `<button class="ghost hq" data-go="${tab}">${HQ_IC[tab] || ""}<span>${label}</span></button>`).join("")}</div>
  <div id="homeRec"></div><div id="homeProj"></div>
  <div class="hv2-sec"><h2>Tu día</h2><small>Agenda, casa, música y negocio</small></div>
  <div class="grid2">
    <div class="card" id="homeHoy" hidden></div>
    <div class="card" id="homeMac" hidden></div>
    <div class="card" id="homeJuego" hidden></div>
    <div class="card" id="homeInst"></div>
    <div class="card" id="homeCapt" hidden></div>
    <div class="card"><h3 style="margin:0 0 8px">Tu agenda · ${allSoon.length}</h3>
      ${allSoon.length ? `<div class="list" id="homeAgenda" style="grid-template-columns:minmax(0,1fr)">${agendaRows(false)}</div>${allSoon.length > 4 ? `<button class="ghost" id="homeAgendaMore" aria-expanded="false" style="margin-top:10px">Ver los ${allSoon.length} pendientes</button>` : ""}`
        : `<p class="meta">Nada pendiente. Añade próximos pasos en Clientes, Candidaturas o Lanzamientos.</p>`}
    </div>
    <div class="card"><h3 style="margin:0 0 8px">Cuentas de casa</h3>
      ${Object.values(bal).every(v => Math.abs(v) < 0.01) ? '<p class="meta">Todo saldado.</p>' :
        `<div class="list">${settle(bal).map(t => `<div class="lrow"><span class="grow">${esc(t.from)} → ${esc(t.to)}</span><b>${eur(t.amount)}</b></div>`).join("")}</div>`}
      <div class="actions"><button class="ghost" data-go="gastos">Añadir gasto</button><button class="ghost" data-go="menu">Menú de la semana</button></div>
    </div>
    <div class="card"><h3 style="margin:0 0 8px">Música</h3>
      <div class="kpi"><div><small>Temas en la biblioteca</small><strong>${lib.items.length}</strong></div>
      <div><small>Lanzamientos en marcha</small><strong>${rel.filter(r => daysTo(r.fecha) >= -7).length}</strong></div></div>
      <div class="actions"><button class="ghost" data-go="dl">Bajar un tema</button><button class="ghost" data-go="comp">Componer</button><button class="ghost" data-go="teaser">Hacer un teaser</button></div>
    </div>
    <div class="card"><h3 style="margin:0 0 8px">Progreso</h3>
      ${lastW ? `<div class="kpi"><div><small>Último peso (${fmtDate(lastW.fecha)})</small><strong>${lastW.kg} kg</strong></div>
        <div><small>Proteína orientativa al día</small><strong>${Math.round(lastW.kg * 1.6)}–${Math.round(lastW.kg * 2)} g</strong></div></div>`
        : '<p class="meta">Apunta tu peso para ver la evolución.</p>'}
      <div class="actions"><button class="ghost" data-go="progreso">Abrir progreso</button><button class="ghost" id="protBtn" hidden>Proteína de un alimento</button></div>
    </div>
    <div class="card"><h3 style="margin:0 0 8px">Negocio y empleo</h3>
      <div class="kpi"><div><small>Clientes activos</small><strong>${cli.filter(c => !["Descartado"].includes(c.estado)).length}</strong></div>
      <div><small>Candidaturas abiertas</small><strong>${cand.filter(c => ["Enviada", "Entrevista"].includes(c.estado)).length}</strong></div></div>
      <div class="actions"><a class="ghost" href="/app/caja#clientes">Clientes</a><a class="ghost" href="/sede#empleo/candidaturas">Candidaturas</a><a class="ghost" href="/app/caja#presu">Presupuesto</a></div>
    </div>
    <div class="card"><h3 style="margin:0 0 8px">iCloud de Makoy</h3><div id="nubeBox" class="meta">Calculando…</div></div>
  </div></div>`;
  homeMusica(el);
  const openTab = tab => {
    if (tab === "clientes") location.href = "/app/caja#clientes";
    else if (tab === "empleo") location.href = "/sede#empleo/candidaturas";
    else go(tab);
  };
  const bindGo = () => el.querySelectorAll("[data-go]").forEach(b => {
    b.onclick = () => openTab(b.dataset.go);
    if (b.getAttribute("role") === "button") b.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openTab(b.dataset.go); } };
  });
  bindGo();
  el.querySelector("#homeAgendaMore")?.addEventListener("click", e => {
    const button = e.currentTarget, expanded = button.getAttribute("aria-expanded") !== "true";
    el.querySelector("#homeAgenda").innerHTML = agendaRows(expanded);
    button.setAttribute("aria-expanded", String(expanded));
    button.textContent = expanded ? "Ver menos" : `Ver los ${allSoon.length} pendientes`;
    bindGo();
  });
  const nubeShow = n => { const gb = b => b > 1e9 ? (b / 1e9).toFixed(2) + " GB" : Math.round(b / 1e6) + " MB";
    $("#nubeBox").innerHTML = `<div class="kpi"><div><small>En iCloud</small><strong>${gb(n.total)}</strong></div><div><small>Ocupando tu Mac</small><strong>${gb(n.local)}</strong></div></div>
      <p class="hint">La música, Estudio y Archivos viven en iCloud Drive › Makoy. Lo grande que lleva 2 días sin abrirse se suelta del Mac solo; si alguien lo abre, se descarga.</p>
      <div class="actions"><button class="ghost" id="nubeFree">Liberar espacio ahora</button></div>`;
    $("#nubeFree").onclick = async () => { $("#nubeFree").disabled = true; $("#nubeFree").textContent = "Liberando…";
      const r = await (await fetch("/api/nube/liberar", {method: "POST"})).json(); toast(`Liberados ${gb(r.freed)}`); nubeShow(r); }; };
  fetch("/api/nube").then(r => r.ok && r.json()).then(n => n && nubeShow(n)).catch(() => {});
  homeHoy(el);
  const tiene = m => !Array.isArray(window.PERFIL?.modulos) || PERFIL.modulos.includes(m);
  if (window.ME?.role !== "friend") { if (tiene("mac")) homeMac(el); if (tiene("juegos")) homeJuego(el); }
  homeInstalador(el);
  if (!Array.isArray(window.PERFIL?.modulos) || PERFIL.modulos.includes("negocio")) homeCaptacion(el);
  el.querySelector("#lanBtn").onclick = async () => {
    const show = async info => {
      if (!info.enabled) return modal(`<h3 style="margin:0">Abrir en iPhone</h3>
        <p>Ahora Makoy solo se abre en este Mac. Para usarla en el iPhone con la wifi de casa:</p>
        <ol style="padding-left:18px"><li>Cierra la ventana de Terminal de Makoy.</li><li>Abre <b>Makoy iPhone.command</b> (en tu carpeta Makoy).</li><li>Si macOS pregunta si permites conexiones entrantes, dale a «Permitir».</li><li>Vuelve aquí y pulsa de nuevo «Abrir en iPhone».</li></ol>`);
      const m = modal(`<h3 style="margin:0">Escanéalo con la cámara del iPhone</h3>
        <div style="background:#fff;border-radius:14px;padding:12px;max-width:240px;margin:16px auto"><img src="/api/qr?data=${encodeURIComponent(info.url)}" style="width:100%;display:block"></div>
        <p class="meta">El iPhone tiene que estar en la misma wifi. Después, en Safari: Compartir › «Añadir a pantalla de inicio».</p>
        <p class="hint">Solo entra quien escanee este QR. Si alguien lo ha visto, genera una clave nueva. En el iPhone no funciona grabar la voz en off (el navegador solo da el micro en el propio Mac). Úsalo en redes de confianza: la conexión no va cifrada.</p>
        <div class="actions"><button class="ghost" id="lanReset">Generar clave nueva</button></div>`);
      m.querySelector("#lanReset").onclick = async () => { m.remove(); show(await (await fetch("/api/lan/reset", {method: "POST"})).json()); };
    };
    show(await (await fetch("/api/lan")).json());
  };
  el.querySelector("#setBtn").onclick = () => formModal("Ajustes", SETTINGS_FIELDS, st, async o => { await DB.add("ajustes", {...st, ...o, id: "yo"}); go("inicio"); });
};
/* Tarjetas que conectan el Inicio con Optimizador y Arena (mismos anillos y portadas que esas apps) */
const anillo = (pct, label, sub, mal) => { const r = 26, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0));
  return `<div class="hv2-ring${mal ? " mal" : ""}"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" class="tr"/><circle cx="32" cy="32" r="${r}" class="va" stroke-dasharray="${c * p / 100} ${c}"/></svg><b>${Math.round(p)}%</b><span>${label}</span><small>${sub}</small></div>`; };
async function homeMac(el) {
  const box = el.querySelector("#homeMac"); if (!box) return;
  try {
    const d = (await (await fetch("/api/optimizador")).json()).diagnostico;
    const cpu = Math.min(100, 100 * d.carga / (d.nucleos || 8)), ram = 100 - d.memoria_libre_pct, disco = d.disco ? 100 * (1 - d.disco.libre / d.disco.total) : 0;
    box.innerHTML = `<h3 style="margin:0 0 12px">Tu Mac</h3><div class="hv2-rings">${anillo(cpu, "CPU", `carga ${String(d.carga).replace(".", ",")}`, cpu > 85)}${anillo(ram, "Memoria", `${Math.round(d.swap_mb / 1024 * 10) / 10} GB swap`, ram > 85)}${anillo(disco, "Disco", d.disco ? `${Math.round(d.disco.libre / 1e9)} GB libres` : "", disco > 90)}</div>
      <p class="meta" style="margin:12px 0 0">Temperatura ${esc(d.termico || "—")}.</p>
      <div class="actions"><a class="ghost" href="/app/optimizador">Abrir Optimizador</a><a class="ghost" href="/app/archivos">Bóveda</a></div>`;
    box.hidden = false;
  } catch {}
}
async function homeJuego(el) {
  const box = el.querySelector("#homeJuego"); if (!box) return;
  try {
    const js = (await (await fetch("/api/mac/juegos2")).json()).filter(j => j.ultima_partida).sort((a, b) => b.ultima_partida - a.ultima_partida);
    if (!js.length) return;
    const j = js[0], h = s => `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
    box.innerHTML = `<h3 style="margin:0 0 12px">Sigue jugando</h3><a class="hv2-game" href="/app/juegos">${j.portada ? `<img src="${esc(j.portada)}" alt="" loading="lazy">` : ""}<span><b>${esc(j.nombre)}</b><small>${h(j.segundos_jugados || 0)} en total · ${h(j.segundos_semana || 0)} esta semana</small></span></a>
      ${js.slice(1, 4).map(x => `<div class="lrow" style="margin-top:6px"><span class="grow">${esc(x.nombre)}</span><small>${new Date(x.ultima_partida * 1000).toLocaleDateString("es-ES", {day: "numeric", month: "short"})}</small></div>`).join("")}
      <div class="actions"><a class="ghost" href="/app/juegos">Abrir Arena</a><a class="ghost" href="/app/optimizador">Preparar el Mac</a></div>`;
    box.hidden = false;
  } catch {}
}

/* Tarjeta «Clientes para hoy»: captacion.py mete cada día negocios sin web en Caja; aquí se contactan en un toque. */
async function homeCaptacion(el) {
  const box = el.querySelector("#homeCapt");
  let d;
  try { const r = await fetch("/api/captacion/estado"); if (!r.ok) return; d = await r.json(); } catch { return; }
  if (!box.isConnected) return;
  const n = d.por_estado || {};
  const fila = c => `<div class="lrow" style="flex-wrap:wrap;gap:6px"><span class="grow" style="min-width:0">${esc(c.nombre)}<br><small class="meta">${esc(c.zona || "")}${c.telefono ? " · " + esc(c.telefono) : ""}</small></span>
    <a class="ghost" href="${esc(c.google)}" target="_blank" rel="noopener">¿Tiene web?</a>
    ${c.whatsapp ? `<a class="ghost" href="${esc(c.whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>` : c.telefono ? `<a class="ghost" href="tel:${esc(c.telefono.replace(/\s/g, ""))}">Llamar</a>` : ""}
    <button class="ghost" data-copy="${esc(c.id)}">Copiar mensaje</button>
    <button class="ghost" data-est="Contactado" data-id="${esc(c.id)}">Hecho</button>
    <button class="ghost" data-est="Descartado" data-id="${esc(c.id)}">Descartar</button></div>`;
  box.innerHTML = `<h3 style="margin:0 0 4px">Clientes para hoy · ${d.hoy.length}</h3>
    <p class="meta" style="margin:0 0 10px">Negocios de ${esc(window.PERFIL?.zona || "tu zona")} sin web en OpenStreetMap. Mira primero si tienen web; el mensaje lo envías tú.</p>
    ${d.hoy.length ? `<div class="list" style="grid-template-columns:minmax(0,1fr)">${d.hoy.map(fila).join("")}</div>` : '<p class="meta">Nada para hoy. Cada día laborable a las 9:30 entran nuevos.</p>'}
    <div class="kpi" style="margin-top:10px"><div><small>Contactados</small><strong>${n.Contactado || 0}</strong></div><div><small>Interesados</small><strong>${n.Interesado || 0}</strong></div></div>
    <div class="actions"><button class="ghost" id="captMas">Traer 3 más ahora</button><a class="ghost" href="/app/clientes">Abrir Clientes</a></div>`;
  box.hidden = false;
  box.querySelectorAll("[data-copy]").forEach(b => b.onclick = async () => {
    await navigator.clipboard.writeText(d.hoy.find(c => c.id === b.dataset.copy).mensaje); toast("Mensaje copiado");
  });
  box.querySelectorAll("[data-est]").forEach(b => b.onclick = async () => {
    b.disabled = true;
    const r = await fetch(`/api/captacion/${encodeURIComponent(b.dataset.id)}/contacto`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({estado: b.dataset.est})});
    toast(r.ok ? (b.dataset.est === "Contactado" ? "Apuntado: vuelve a la agenda en 3 días si no contesta" : "Descartado") : "No se ha podido guardar");
    homeCaptacion(el);
  });
  box.querySelector("#captMas").onclick = async e => {
    e.target.disabled = true; e.target.textContent = "Buscando en OpenStreetMap…";
    const zona = ["vigo", "cangas"][Math.floor(Math.random() * 2)], tipo = ["barberia", "hosteleria", "belleza"][Math.floor(Math.random() * 3)];
    const r = await fetch("/api/captacion/importar", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({zona, tipo, auto: 3})});
    const j = await r.json().catch(() => ({}));
    toast(r.ok ? `${j.nuevos.length} negocios nuevos añadidos` : (j.detail || "OpenStreetMap no responde; prueba en un rato"));
    homeCaptacion(el);
  };
}
/* Tarjeta «Hoy»: APIs gratuitas (apis_gratis.py). Solo Álvaro: a los amigos la ruta les da 403 y la tarjeta no aparece. */
/* Cuadro «Instalar»: sueltas dmg, pkg, zip o rar y van a la cola del Instalador (instalador.py), uno detrás de otro. */
async function homeInstalador(el) {
  const box = el.querySelector("#homeInst");
  if (!box) return;
  box.innerHTML = `<div class="lrow" style="gap:8px"><h3 class="grow" style="margin:0">Instalar</h3><a class="ghost" href="/app/instalador">Abrir Instalador</a></div>
    <label id="instZona" style="display:block;margin-top:10px;padding:18px;border:1.5px dashed var(--line, #333);border-radius:14px;text-align:center;cursor:pointer">
      <input type="file" multiple hidden><b>Suelta aquí dmg, pkg, zip o rar</b><br><small class="meta">Se instala solo en su sitio del EXT, de uno en uno.</small></label>
    <p class="meta" id="instEstado" style="margin:8px 0 0"></p>`;
  const zona = box.querySelector("#instZona"), estado = box.querySelector("#instEstado"), cola = [];
  const refrescar = async () => {
    try {
      const d = await (await fetch("/api/instalador")).json();
      const partes = [d.en_curso && `Instalando ${esc(d.en_curso)}`, d.cola?.length && `${d.cola.length} en cola`,
        d.esperan?.length && `<a href="/app/instalador">${d.esperan.length} necesitan contraseña</a>`].filter(Boolean);
      if (!cola.length) estado.innerHTML = partes.join(" · ");
    } catch { /* sin conexión */ }
  };
  const siguiente = async () => {
    const f = cola[0];
    if (!f) return refrescar();
    estado.textContent = `Subiendo ${f.name}${cola.length > 1 ? ` (quedan ${cola.length - 1})` : ""}…`;
    try {
      const r = await fetch(`/api/instalador/subir?nombre=${encodeURIComponent(f.name)}`, {method: "POST", body: f});
      if (!r.ok) toast(`${f.name}: ${(await r.json().catch(() => ({}))).detail || "no se ha podido subir"}`);
    } catch { toast(`${f.name}: no se ha podido subir`); }
    cola.shift(); siguiente();
  };
  const meter = fs => { const vacia = !cola.length; cola.push(...fs); if (vacia) siguiente(); };
  for (const ev of ["dragenter", "dragover"]) zona.addEventListener(ev, e => { e.preventDefault(); zona.style.borderColor = "var(--text, #fff)"; });
  for (const ev of ["dragleave", "drop"]) zona.addEventListener(ev, () => { zona.style.borderColor = ""; });
  zona.addEventListener("drop", e => {
    e.preventDefault();
    const fs = [...e.dataTransfer.files], sueltos = fs.filter(f => /\.(app|vst3|component|vst|clap)$/i.test(f.name));
    if (sueltos.length) toast("Las apps y plugins sin comprimir suéltalos en la app Instalador");
    meter(fs.filter(f => !sueltos.includes(f)));
  });
  zona.querySelector("input").onchange = e => meter([...e.target.files]);
  refrescar();
  const t = setInterval(() => box.isConnected ? refrescar() : clearInterval(t), 4000);
}
async function homeHoy(el) {
  const box = el.querySelector("#homeHoy");
  let d;
  try { const r = await fetch("/api/gratis/hoy"); if (!r.ok) return; d = await r.json(); } catch { return; }
  if (!box.isConnected || (!d.tiempo && !d.festivo)) return;
  const t = d.tiempo, n = v => v == null ? "—" : Math.round(v);
  const dias = (t?.dias || []).slice(1, 3).map(x => `<div><small>${esc((w => w[0].toUpperCase() + w.slice(1))(new Date(x.fecha + "T12:00").toLocaleDateString("es-ES", {weekday: "long"})))}</small><strong>${n(x.max)}° / ${n(x.min)}°</strong><small>${esc(x.cielo)}${x.lluvia_pct ? ` · ${x.lluvia_pct}% lluvia` : ""}</small></div>`).join("");
  const f = d.festivo;
  const fest = f ? `<p class="meta" style="margin:10px 0 0">${f.dias === 0 ? "Hoy es festivo" : f.dias === 1 ? "Mañana es festivo" : `Próximo festivo en ${f.dias} días`}: <b>${esc(f.nombre)}</b>${f.dias > 1 ? ` (${fmtDate(f.fecha)})` : ""}</p>` : "";
  const extra = [d.aire && `Aire ${esc((d.aire.calidad || "").toLowerCase())}`, d.aire?.uv != null && `UV ${n(d.aire.uv)}`,
                 d.mar && `Olas ${d.mar.olas_m ?? "—"} m · agua ${n(d.mar.agua_c)}°`].filter(Boolean).join(" · ");
  box.innerHTML = `<h3 style="margin:0 0 8px">Hoy en ${esc(d.lugar)}</h3>
    ${t ? `<div class="kpi"><div><small>Ahora · ${esc(t.ahora.cielo)}</small><strong>${n(t.ahora.temp)}°</strong><small>Sensación ${n(t.ahora.sensacion)}° · viento ${n(t.ahora.viento_kmh)} km/h</small></div>${dias}</div>` : ""}
    ${extra ? `<p class="meta" style="margin:10px 0 0">${extra}${t?.dias?.[0] ? ` · Anochece a las ${esc(t.dias[0].anochecer)}` : ""}</p>` : ""}${fest}`;
  box.hidden = false;
  const pb = el.querySelector("#protBtn");
  if (!pb) return;
  pb.hidden = false;
  pb.onclick = () => {
    const m = modal(`<h3 style="margin:0 0 10px">Proteína de un alimento</h3>
      <form id="protF" style="display:flex;gap:8px"><input id="protQ" placeholder="pechuga de pollo, atún, yogur…" maxlength="60" style="flex:1" required><button>Buscar</button></form>
      <div id="protR" class="list" style="margin-top:12px"></div>
      <p class="hint">Datos de Open Food Facts (los suben usuarios): mira la etiqueta si algo no cuadra.</p>`);
    const out = m.querySelector("#protR");
    m.querySelector("#protQ").focus();
    m.querySelector("#protF").onsubmit = async e => {
      e.preventDefault();
      out.innerHTML = '<p class="meta">Buscando…</p>';
      try {
        const r = await fetch("/api/gratis/alimento?limite=6&q=" + encodeURIComponent(m.querySelector("#protQ").value));
        const j = await r.json();
        if (!r.ok) throw new Error(j.detail || "Error");
        out.innerHTML = j.resumen.length ? j.resumen.map(a => `<div class="lrow"><span class="grow" style="min-width:0">${esc(a.nombre || "Sin nombre")}<br><small class="meta">${esc(a.marca || "")}${a.cantidad ? " · " + esc(a.cantidad) : ""}</small></span><b>${a.proteina_100g == null ? "—" : Math.round(a.proteina_100g * 10) / 10 + " g"}</b></div>`).join("")
          + '<p class="hint">Proteína por cada 100 g.</p>' : '<p class="meta">Sin resultados. Prueba con otra palabra.</p>';
      } catch (err) { out.innerHTML = `<p class="meta">${esc(err.message)}</p>`; }
    };
  };
}
const SETTINGS_FIELDS = [
  {k: "compis", label: "Personas de la casa (la primera eres tú)", wide: true},
  {k: "presupuesto", label: "Presupuesto semanal de compra (€)", type: "number"},
  {k: "comensales", label: "Comensales habituales", type: "number"},
  {k: "email", label: "Email de contacto", type: "email"},
  {k: "telefono", label: "Teléfono", type: "tel"},
  {k: "web", label: "Web o Instagram"},
  {k: "voz_baja", label: "Tu nota más grave cómoda (ej. A2)", ph: "A2"},
  {k: "voz_alta", label: "Tu nota más aguda cómoda (ej. E4)", ph: "E4"},
];

/* reparto de gastos: saldo de cada persona y transferencias mínimas */
function balances(gastos, people) {
  const b = Object.fromEntries(people.map(p => [p, 0]));
  for (const g of gastos) {
    const parts = (g.para && g.para.length ? g.para : people).filter(p => p in b);
    if (!(g.pagador in b) || !parts.length) continue;
    b[g.pagador] += +g.importe;
    parts.forEach(p => b[p] -= +g.importe / parts.length);
  }
  return b;
}
function settle(b) {
  const deb = Object.entries(b).filter(([, v]) => v < -0.005).map(([k, v]) => [k, -v]).sort((a, c) => c[1] - a[1]);
  const cre = Object.entries(b).filter(([, v]) => v > 0.005).sort((a, c) => c[1] - a[1]);
  const out = [];
  while (deb.length && cre.length) {
    const x = Math.min(deb[0][1], cre[0][1]);
    out.push({from: deb[0][0], to: cre[0][0], amount: Math.round(x * 100) / 100});
    deb[0][1] -= x; cre[0][1] -= x;
    if (deb[0][1] < 0.005) deb.shift();
    if (cre[0][1] < 0.005) cre.shift();
  }
  return out;
}
const NOTE_IDX = {C: 0, "C#": 1, DB: 1, D: 2, "D#": 3, EB: 3, E: 4, F: 5, "F#": 6, GB: 6, G: 7, "G#": 8, AB: 8, A: 9, "A#": 10, BB: 10, B: 11};
function noteToMidi(s) {
  const m = /^([A-Ga-g][#b]?)(-?\d)$/.exec((s || "").trim());
  if (!m) return null;
  const k = m[1][0].toUpperCase() + (m[1][1] || "").replace("b", "B").toUpperCase();
  return NOTE_IDX[k] == null ? null : NOTE_IDX[k] + 12 * (+m[2] + 1);
}


/* ---------- iconos (trazo fino, estilo SF Symbols) ---------- */
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  inicio: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/>'),
  musica: svg('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  contenido: svg('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>'),
  casa: svg('<path d="M6 7h15l-1.5 8.5a2 2 0 0 1-2 1.5H8.6a2 2 0 0 1-2-1.6L4.5 3H2"/><circle cx="9" cy="21" r="1"/><circle cx="18" cy="21" r="1"/>'),
  lylium: svg('<circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9.5" r="2.5"/><path d="M3 19.5a6 6 0 0 1 12 0M14.5 19.5a4.5 4.5 0 0 1 7 -3.7"/>'),
  estudio: svg('<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6"/>'),
  familia: svg('<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M12 18s-3-1.8-3-3.6a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 1.8-3 3.6-3 3.6z"/>'),
  euro: svg('<path d="M18 6.5A7 7 0 1 0 18 17.5M4 10h10M4 14h10"/>'),
  peso: svg('<path d="M6.5 6.5h11M6.5 17.5h11M4 9v6M20 9v6M2 11v2M22 11v2"/>'),
  enlace: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  pesa: svg('<path d="M14.4 14.4 9.6 9.6M18.7 21.2l2.5-2.5M2.8 5.3l2.5-2.5M17.3 19.8l2.5-2.5M4.2 6.7l2.5-2.5M6 20l-2-2M20 6l-2-2"/>'),
};

/* ---------- avisos (en lugar de las alertas del navegador) ---------- */
function toast(msg, ms = 2600) {
  const t = document.createElement("div"); t.className = "toast"; t.textContent = msg;
  $("#toasts").appendChild(t);
  setTimeout(() => { t.style.transition = "opacity .3s"; t.style.opacity = 0; setTimeout(() => t.remove(), 320); }, ms);
}
window.alert = msg => toast(String(msg));

/* ---------- añadir rápido ---------- */
const QUICK = [
  ["euro", "Gasto de casa", () => go("gastos")],
  ["peso", "Apuntar peso", () => formModal("Apuntar peso", [{k: "fecha", label: "Fecha", type: "date", def: today()}, {k: "kg", label: "Peso (kg)", type: "number"}], {},
    async o => { if (!(o.kg > 30 && o.kg < 250)) return toast("Pon un peso válido en kg"), false; await DB.add("peso", o); toast("Peso apuntado"); refresh(); })],
  ["pesa", "Apuntar entreno", () => formModal("Apuntar entreno", [{k: "fecha", label: "Fecha", type: "date", def: today()},
    {k: "tipo", label: "Tipo", type: "select", options: ["Empuje (pecho, hombro, tríceps)", "Tirón (espalda, bíceps)", "Pierna", "Cuerpo completo", "Cardio", "Otro"]},
    {k: "notas", label: "Notas", type: "textarea"}], {}, async o => { await DB.add("entrenos", o); toast("Entreno apuntado"); refresh(); })],
  ["euro", "Clientes", () => { location.href = "/app/caja#clientes"; }],
  ["euro", "Candidaturas", () => { location.href = "/sede#empleo/candidaturas"; }],
  ["enlace", "Bajar tema de YouTube", () => { go("dl"); setTimeout(() => $("#url")?.focus(), 350); }],
];
function refresh() { const t = localStorage.getItem("tab2") || "inicio"; if (MODULES[t]) MODULES[t]($("#tab-" + t)); }
$("#fab").onclick = () => {
  const m = modal(`<h3 style="margin:0">Añadir</h3><div class="sheetlist">${QUICK.map(([ic, l], i) => `<button data-q="${i}">${ICONS[ic]}${l}</button>`).join("")}</div>`);
  m.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { m.remove(); QUICK[b.dataset.q][2](); });
};
document.addEventListener("keydown", e => {
  if (e.defaultPrevented || e.repeat || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.code !== "KeyN") return;
  if (document.querySelector(".modal") || e.target.closest?.("input,textarea,select,[contenteditable=true]")) return;
  const fab = $("#fab");
  if (!fab.getClientRects().length) return;
  e.preventDefault();
  fab.click();
});
addEventListener("scroll", () => $("#top").classList.toggle("scrolled", scrollY > 4), {passive: true});

/* Arranque según quién entra: Álvaro ve todo; un amigo solo su Estudio */
async function boot() {
  try { window.ME = await (await fetch("/api/me")).json(); } catch { window.ME = {role: "admin"}; }
  if (ME.role !== "friend" && Array.isArray(window.PERFIL?.modulos)) {   // módulos elegidos en la bienvenida
    const MOD_SEC = {musica: "musica", estudio: "musica", contenido: "contenido", casa: "casa", lylium: "grupo", familia: "familia"};
    for (let i = SECTIONS.length - 1; i >= 0; i--) { const m = MOD_SEC[SECTIONS[i].k]; if (m && !PERFIL.modulos.includes(m)) SECTIONS.splice(i, 1); }
    ALL_TABS = SECTIONS.flatMap(s => s.tabs.map(t => t[0]));
  }
  if (ME.role !== "friend") { const est = SECTIONS.find(s => s.k === "estudio"); est.tabs = est.tabs.filter(t => t[0] !== "compartidos"); ALL_TABS = SECTIONS.flatMap(s => s.tabs.map(t => t[0])); }
  if (ME.role === "friend") {
    // que la dirección lleve su clave: así «Añadir a pantalla de inicio» guarda una app que le reconoce
    if (ME.key && !location.search.includes("u=")) history.replaceState(null, "", "/?u=" + encodeURIComponent(ME.key));
    const keep = [];
    const est = SECTIONS.find(s => s.k === "estudio"), casa = SECTIONS.find(s => s.k === "casa"), ly = SECTIONS.find(s => s.k === "lylium"), mu = SECTIONS.find(s => s.k === "musica");
    if (ME.perms.includes("estudio")) { keep.push(ly); est.tabs = est.tabs.filter(t => ["estmine", "estgroup", "compartidos", "consigna"].includes(t[0])); keep.push(est); }
    if (ME.perms.includes("musica")) { mu.tabs = mu.tabs.filter(t => ["dl", "mix", "comp", "teaser", "presets", "herr"].includes(t[0])); keep.push(mu); }
    if (ME.perms.includes("casa")) { casa.tabs = casa.tabs.filter(t => ["gastos", "menu", "cocina", "turnos"].includes(t[0])); keep.push(casa); }
    if (ME.perms.includes("familia")) { document.body.classList.add("familia");   // abuelo, tío…: su sección primero; nada de contador, propuestas ni historias
      keep.forEach(sec => sec.tabs = sec.tabs.filter(t => !["contador", "propuestas", "mapa"].includes(t[0])));
      keep.unshift(SECTIONS.find(s => s.k === "familia")); }
    SECTIONS.splice(0, SECTIONS.length, ...keep);
    ALL_TABS = SECTIONS.flatMap(s => s.tabs.map(t => t[0]));
    if (SECTIONS.length > 1) document.body.classList.add("multi");
    document.body.classList.add("friend");
    $("#fab").hidden = true;
    document.title = "Makoy";
  }
  ["estmine", "estgroup", "compartidos", "compartir", "herr", "cocina", "notas", "muro", "miembros", "propuestas", "mensajes", "encargos", "perfil", "playlists", "ia", "lanzamientos", "turnos", "contador", "mapa", "consigna", "presets", "fam", "agenda", "medicinas", "compra", "tablon", "famfotos", "telefonos", "recetasfam"].forEach(t => { if (!$("#tab-" + t)) { const s = document.createElement("section"); s.id = "tab-" + t; s.hidden = true; $(".wrap").appendChild(s); } });
  if (ME.role === "friend") {
    const out = document.createElement("a"); out.href = "/salir"; out.className = "logout"; out.textContent = "Salir"; $(".topin").appendChild(out);
    const pi = await fetch("/api/me/pin").then(r => r.json()).catch(() => ({has_pin: true}));
    if (!pi.has_pin) askPin(true);
  }
  const sb = document.createElement("button"); sb.className = "searchbtn"; sb.title = "Buscar (⌘K)";
  sb.innerHTML = svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>') + '<span>Buscar</span><kbd>⌘K</kbd>'; sb.onclick = palette;
  $(".topin").appendChild(sb);
  $("#app-links").hidden = ME.role !== "admin";
  vigilaConexion();
  const h = location.hash.slice(1); if (h) history.replaceState(null, "", location.pathname + location.search);   // abierto desde un aviso
  go((h && ALL_TABS.includes(h)) ? h : (localStorage.getItem("tab2") || ALL_TABS[0]));
}

/* PIN para entrar desde cualquier dispositivo (miembros) */
function askPin(forced) {
  const m = modal(`<h3 style="margin:0">${forced ? "Crea tu PIN" : "Cambiar PIN"}</h3>
    <p class="meta">${forced ? `Con tu nombre (<b>${esc(ME.name)}</b>) y este PIN podrás entrar en Makoy desde cualquier móvil u ordenador.` : "Elige uno nuevo."}</p>
    <div class="form"><label>PIN (4 a 6 números)<input id="pn1" type="password" inputmode="numeric" maxlength="6" style="letter-spacing:.4em;font-size:22px!important;text-align:center"></label>
    <label>Repítelo<input id="pn2" type="password" inputmode="numeric" maxlength="6" style="letter-spacing:.4em;font-size:22px!important;text-align:center"></label></div>
    <div class="actions"><button id="pnOk">Guardar PIN</button></div>`);
  if (forced) m.onclick = null;
  m.querySelector("#pn1").focus();
  m.querySelector("#pnOk").onclick = async () => {
    const a = m.querySelector("#pn1").value, b = m.querySelector("#pn2").value;
    if (a !== b) return toast("Los PIN no coinciden");
    const r = await fetch("/api/me/pin", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({pin: a})});
    if (!r.ok) return toast((await r.json()).detail || "No vale ese PIN");
    m.remove(); toast("PIN guardado. Entra desde cualquier sitio en /entrar");
  };
}

/* aviso discreto cuando se pierde la conexión con Makoy (red del móvil o el Mac apagado) */
function vigilaConexion() {
  if ($("#netPill")) return;
  const pill = document.createElement("div"); pill.id = "netPill"; pill.setAttribute("role", "status"); pill.hidden = true; document.body.appendChild(pill);
  let caido = false, t;
  const pon = off => {
    if (off === caido) return; caido = off; clearTimeout(t);
    pill.className = off ? "off" : "on"; pill.hidden = false;
    pill.textContent = off ? (navigator.onLine ? "Makoy no responde · lo descargado sigue sonando" : "Sin conexión · lo descargado sigue sonando") : "Conectado de nuevo";
    if (!off) t = setTimeout(() => pill.hidden = true, 2500);
  };
  const ping = () => { if (document.hidden) return;
    if (!navigator.onLine) return pon(true);
    const c = new AbortController(), to = setTimeout(() => c.abort(), 6000);
    fetch("/api/escucha/now", {cache: "no-store", signal: c.signal}).then(r => pon(r.status >= 500)).catch(() => pon(true)).finally(() => clearTimeout(to)); };
  addEventListener("offline", () => pon(true)); addEventListener("online", ping);
  document.addEventListener("visibilitychange", ping);
  setInterval(() => caido && ping(), 15000);
  ping();
}

/* Inicio: «Seguir escuchando» (lo último que sonó en este dispositivo) y tus proyectos con portada */
function homeMusica(el) {
  const rec = el.querySelector("#homeRec"), pr = el.querySelector("#homeProj"); if (!rec || !pr) return;
  let r = []; try { r = JSON.parse(localStorage.getItem("recientes") || "[]"); } catch {}
  const ph = s => `<div class="alb-cover alb-ph" style="--h:${[...(s || "?")].reduce((a, c) => a + c.charCodeAt(0), 0) % 360}"><span>${esc((s || "?").slice(0, 2).toUpperCase())}</span></div>`;
  if (r.length) {
    rec.innerHTML = `<div class="hrow-h"><h3>Seguir escuchando</h3></div><div class="hrow">${r.map((t, k) => `<button class="ghost htile" data-rk="${k}" aria-label="Reproducir ${esc(t.title)}">
      ${t.cover ? `<img class="alb-cover" src="${esc(t.cover.replace("fmt=orig", "fmt=thumb"))}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'alb-cover alb-ph'}))">` : ph(t.title)}
      <span class="htile-play" aria-hidden="true">▶︎</span><b>${esc(t.title)}</b><small>${esc(t.sub || "")}</small></button>`).join("")}</div>`;
    rec.querySelectorAll("[data-rk]").forEach(b => b.onclick = () => Player2.play(r, +b.dataset.rk));
    pistas(rec, "[data-rk]", b => r[+b.dataset.rk]);
  }
  if (typeof esApi !== "function") return;
  esApi("/api/estudio/projects?scope=all").then(ps => {
    if (!el.isConnected || !ps?.length) return;
    ps = [...ps].sort((a, b) => (b.mine - a.mine) || String(b.updated || "").localeCompare(String(a.updated || ""))).slice(0, 10);
    pr.innerHTML = `<div class="hrow-h"><h3>Tus proyectos</h3><button class="ghost sm" data-go="estmine">Ver todos</button></div><div class="hrow">${ps.map(p => `<button class="ghost htile" data-pid="${esc(p.id)}" data-mine="${p.mine ? 1 : 0}">
      ${typeof coverHtml === "function" ? coverHtml(p) : ph(p.title)}<b>${esc(p.title)}</b><small>${esc(p.tipo || "")}${p.mine ? "" : " · " + esc(p.owner_name || "")}</small></button>`).join("")}</div>`;
    pr.querySelector("[data-go]").onclick = () => go("estmine");
    pr.querySelectorAll("[data-pid]").forEach(b => b.onclick = () => { const tab = b.dataset.mine === "1" ? "estmine" : "estgroup"; go(tab);
      setTimeout(() => { const t = $("#tab-" + tab); if (t) { t.dataset.open = b.dataset.pid; esProject(t, b.dataset.pid); } }, 300); });
  }).catch(() => {});
}
