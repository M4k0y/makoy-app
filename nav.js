/* Makoy: navegación, base de datos local, formularios genéricos e Inicio */
const SECTIONS = [
  {k: "inicio", label: "Inicio", tabs: [["inicio", "Inicio"], ["notas", "Notas"], ["compartir", "Compartir"]]},
  {k: "lylium", label: "Lylium", tabs: [["muro", "Muro"], ["ia", "IA"], ["lanzamientos", "Lanzamientos"], ["contador", "Contador"], ["mapa", "Mapa"], ["playlists", "Playlists"], ["mensajes", "Mensajes"], ["encargos", "Encargos"], ["propuestas", "Propuestas"], ["miembros", "Miembros"], ["perfil", "Mi perfil"]]},
  {k: "musica", label: "Música", tabs: [["dl", "Links y stems"], ["mix", "Mezcla vs referencia"], ["comp", "Compositor MIDI"], ["teaser", "Teaser para redes"], ["rel", "Lanzamientos"], ["presets", "Presets"], ["herr", "Herramientas"]]},
  {k: "contenido", label: "Contenido", tabs: [["subs", "Subtítulos"], ["voz", "Voz en off"]]},
  {k: "casa", label: "Casa", tabs: [["gastos", "Gastos"], ["menu", "Menú y compra"], ["cocina", "Cocina"], ["turnos", "Turnos"], ["progreso", "Progreso"]]},
  {k: "estudio", label: "Estudio", tabs: [["estmine", "Proyectos"], ["consigna", "Mis archivos"], ["archivos", "Archivos"], ["estgroup", "Del grupo"], ["compartidos", "Compartido contigo"]]},
  {k: "familia", label: "Familia", tabs: [["fam", "Inicio"], ["agenda", "Agenda"], ["medicinas", "Medicinas"], ["compra", "Compra"], ["tablon", "Tablón"], ["famfotos", "Fotos"], ["telefonos", "Teléfonos"], ["recetasfam", "Recetas"]]},
  {k: "negocio", label: "Negocio", tabs: [["clientes", "Clientes"], ["presu", "Presupuestos"], ["qr", "QR y NFC"], ["empleo", "Candidaturas"], ["ruta", "Ruta CV"]]},
  {k: "mac", label: "Mac", tabs: [["mac", "Mac"]]},
];
const MODULES = {};          // MODULES[tab] = async (sectionEl) => {...}
let ALL_TABS = SECTIONS.flatMap(s => s.tabs.map(t => t[0]));
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const fmtDate = d => d ? new Date(d + "T12:00").toLocaleDateString("es-ES", {day: "numeric", month: "short"}) : "";
const daysTo = d => Math.round((new Date(d + "T12:00") - new Date(today() + "T12:00")) / 864e5);
const eur = n => (Math.round((+n || 0) * 100) / 100).toLocaleString("es-ES", {style: "currency", currency: "EUR"});

async function dbRequest(url, options) {
  let response;
  try { response = await fetch(url, options); }
  catch { throw new Error("No hay conexión con Makoy. Vuelve a intentarlo."); }
  let data;
  try { data = await response.json(); }
  catch { throw new Error("No se ha podido leer la respuesta de Makoy. Vuelve a intentarlo."); }
  if (!response.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "No se ha podido completar la operación.");
  return data;
}
const DB = {
  list: c => dbRequest(`/api/db/${c}`),
  add: (c, o) => dbRequest(`/api/db/${c}`, {method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(o)}),
  put: (c, id, o) => dbRequest(`/api/db/${c}/${id}`, {method: "PUT", headers: {"Content-Type":"application/json"}, body: JSON.stringify(o)}),
  del: (c, id) => dbRequest(`/api/db/${c}/${id}`, {method: "DELETE"}),
};
const DEFAULT_SETTINGS = {id: "yo", compis: "Persona 1, Persona 2, Persona 3", presupuesto: 100, comensales: 3, proteina: 1.8,
  negocio: "", email: "", telefono: "", web: "", voz_baja: "", voz_alta: ""};
async function settings() {
  if (window.ME?.role === "friend") return {...DEFAULT_SETTINGS, ...(await (await fetch("/api/casa/ajustes")).json())};
  const s = (await DB.list("ajustes")).find(x => x.id === "yo");
  return {...DEFAULT_SETTINGS, ...(s || {})};
}

function go(tab) {
  if (!ALL_TABS.includes(tab)) tab = ALL_TABS.includes("inicio") ? "inicio" : ALL_TABS[0];  // pestaña guardada que ya no existe para esta persona
  const sec = SECTIONS.find(s => s.tabs.some(t => t[0] === tab));
  $("#secnav").innerHTML = SECTIONS.map(s => `<button data-s="${s.k}" class="${s === sec ? "on" : ""}">${s.label}</button>`).join("");
  $("#tabbar").innerHTML = SECTIONS.map(s => `<button data-s="${s.k}" class="${s === sec ? "on" : ""}">${ICONS[s.k]}<span>${s.label}</span></button>`).join("");
  const pick = e => { const b = e.target.closest("[data-s]"); const s = b && SECTIONS.find(x => x.k === b.dataset.s);
    if (!s) return; if (s === sec && s.tabs.length > 1) return go(s.tabs[0][0]); const last = localStorage.getItem("last-" + s.k); go(s.tabs.some(t => t[0] === last) ? last : s.tabs[0][0]); };  // la pestaña recordada puede ya no existir
  $("#secnav").onclick = pick; $("#tabbar").onclick = pick;
  $("#ptitle").textContent = sec.k === "inicio" ? "Makoy" : sec.label;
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

/* ---------- formularios y listas genéricos ---------- */
function fieldHtml(f, v) {
  const val = v ?? f.def ?? "";
  const wide = f.type === "textarea" || f.wide ? "wide" : "";
  if (f.type === "select") return `<label class="${wide}">${f.label}<select name="${f.k}">${f.options.map(o => `<option ${o === val ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
  if (f.type === "textarea") return `<label class="wide">${f.label}<textarea name="${f.k}">${esc(val)}</textarea></label>`;
  return `<label class="${wide}">${f.label}<input name="${f.k}" type="${f.type || "text"}" value="${esc(val)}" ${f.type === "number" ? 'step="any"' : ""} ${f.ph ? `placeholder="${esc(f.ph)}"` : ""}></label>`;
}
function readForm(el, fields) {
  const o = {};
  fields.forEach(f => { const i = el.querySelector(`[name="${f.k}"]`); if (i) o[f.k] = f.type === "number" ? (i.value === "" ? null : +i.value) : i.value.trim(); });
  return o;
}
function modal(html) {
  const previousFocus = document.activeElement;
  const m = document.createElement("div"); m.className = "modal fade";
  m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.tabIndex = -1;
  m.innerHTML = `<div class="card">${html}</div>`;
  m.setAttribute("aria-label", m.querySelector("h2,h3")?.textContent || "Ventana de Makoy");
  const focusable = () => [...m.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(node => node.getClientRects().length > 0);
  const remove = m.remove.bind(m);
  m.remove = () => { remove(); if (previousFocus?.isConnected) previousFocus.focus({preventScroll:true}); };
  m.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); m.remove(); }
    if (e.key === "Tab") {
      const nodes = focusable(), first = nodes[0], last = nodes.at(-1);
      if (!first) { e.preventDefault(); m.focus(); }
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === m)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  m.onclick = e => { if (e.target === m) m.remove(); };
  document.body.appendChild(m);
  requestAnimationFrame(() => { if (m.isConnected) (focusable()[0] || m).focus(); });
  return m;
}
function formModal(title, fields, item, onSave, onDelete) {
  const m = modal(`<h3 style="margin:0">${esc(title)}</h3><div class="form">${fields.map(f => fieldHtml(f, item?.[f.k])).join("")}</div>
    <p id="fmError" class="err" role="alert" hidden></p>
    <div class="actions" style="margin-top:16px"><button id="fmSave">Guardar</button><button class="ghost" id="fmCancel">Cancelar</button>
    ${onDelete ? '<button class="ghost" id="fmDel" style="margin-left:auto;color:var(--err)">Borrar</button>' : ""}</div>`);
  const save = m.querySelector("#fmSave"), del = m.querySelector("#fmDel"), error = m.querySelector("#fmError");
  let busy = false;
  const run = async (button, label, action) => {
    if (busy) return;
    busy = true; save.disabled = true; if (del) del.disabled = true;
    const original = button.textContent; button.textContent = label; error.hidden = true;
    try { if (await action() !== false) m.remove(); }
    catch (err) { error.textContent = "No se ha podido guardar el cambio: " + (err.message || "Vuelve a intentarlo."); error.hidden = false; }
    finally { busy = false; save.disabled = false; if (del) del.disabled = false; button.textContent = original; }
  };
  m.querySelector("#fmCancel").onclick = () => m.remove();
  save.onclick = () => run(save, "Guardando…", () => onSave(readForm(m, fields)));
  if (onDelete) del.onclick = () => { if (!busy && confirm("¿Borrar? No se puede deshacer.")) return run(del, "Borrando…", onDelete); };
  m.querySelector("input,select,textarea")?.focus();
}
/* Vista CRUD agrupada por un campo de estado (estilo tablero) */
async function crudBoard(el, cfg) {
  const items = await DB.list(cfg.c);
  const q = el.dataset.q || "";
  const shown = items.filter(i => !q || JSON.stringify(i).toLowerCase().includes(q.toLowerCase()));
  el.innerHTML = `<div class="card">
    <div class="actions" style="margin:0;align-items:center"><button id="cbAdd">${esc(cfg.addLabel)}</button>
    <input id="cbQ" placeholder="Buscar…" value="${esc(q)}" style="font:inherit;font-size:14px;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);flex:1;min-width:140px">
    <span class="meta">${items.length} en total</span></div>
    ${cfg.intro ? `<p class="hint">${cfg.intro}</p>` : ""}
    <div class="cols">${cfg.groups.map(g => {
      const its = shown.filter(i => (i[cfg.groupBy] || cfg.groups[0]) === g).sort(cfg.sort || (() => 0));
      return `<div class="col"><h4>${esc(g)} · ${its.length}</h4>${its.map(i => `<div class="it" data-id="${i.id}">${cfg.card(i)}</div>`).join("") || '<div class="empty" style="font-size:13px">—</div>'}</div>`;
    }).join("")}</div></div>`;
  const reload = () => crudBoard(el, cfg);
  el.querySelector("#cbQ").oninput = e => { el.dataset.q = e.target.value; clearTimeout(el._t); el._t = setTimeout(() => { reload().then(() => { const i = el.querySelector("#cbQ"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 250); };
  el.querySelector("#cbAdd").onclick = () => formModal(cfg.addLabel, cfg.fields, cfg.defaults ? cfg.defaults() : {}, async o => { await DB.add(cfg.c, o); reload(); });
  el.querySelectorAll(".it").forEach(d => d.onclick = () => {
    const it = items.find(i => i.id === d.dataset.id);
    formModal("Editar", cfg.fields, it, async o => { await DB.put(cfg.c, it.id, o); reload(); }, async () => { await DB.del(cfg.c, it.id); reload(); });
  });
}

/* ---------- Inicio ---------- */
MODULES.inicio = async el => {
  const [lib, cli, cand, rel, gastos, peso, st] = await Promise.all([
    fetch("/api/library").then(r => r.json()), DB.list("clientes"), DB.list("candidaturas"), DB.list("lanzamientos"),
    DB.list("gastos"), DB.list("peso"), settings()]);
  const agenda = [];
  cli.filter(c => c.proxima && !["Cliente", "Descartado"].includes(c.estado)).forEach(c => agenda.push({d: c.proxima, t: `${c.nombre}: ${c.siguiente || "seguimiento"}`, tab: "clientes", tag: "Cliente"}));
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
  el.innerHTML = `
  <div class="home-top"><p class="sub" style="margin:0">${h >= 6 && h < 13 ? "Buenos días" : h >= 13 && h < 21 ? "Buenas tardes" : "Buenas noches"} · ${(d => d[0].toUpperCase() + d.slice(1))(new Date().toLocaleDateString("es-ES", {weekday: "long", day: "numeric", month: "long"}))}</p>
    <span class="home-links">${window.ME?.role==="admin"?'<a class="ghost" href="/sede">Sede</a>':""}<button class="ghost" id="setBtn">Ajustes</button><button class="ghost" id="lanBtn">En el iPhone</button></span></div>
  <div id="homeMac"></div>
  <div class="card home-quick" style="margin-bottom:16px"><h2 style="margin:0 0 6px">¿Qué quieres hacer hoy?</h2>
    <p class="meta" style="margin:0 0 12px">Tu música, tus proyectos y tus herramientas, a un toque.</p>
    <div class="hq-grid">${quick.map(([tab, label]) => `<button class="ghost hq" data-go="${tab}">${HQ_IC[tab] || ""}<span>${label}</span></button>`).join("")}</div></div>
  <div id="homeRec"></div><div id="homeProj"></div>
  <div class="grid2">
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
      <div class="actions"><button class="ghost" data-go="progreso">Abrir progreso</button></div>
    </div>
    <div class="card"><h3 style="margin:0 0 8px">Negocio y empleo</h3>
      <div class="kpi"><div><small>Clientes activos</small><strong>${cli.filter(c => !["Descartado"].includes(c.estado)).length}</strong></div>
      <div><small>Candidaturas abiertas</small><strong>${cand.filter(c => ["Enviada", "Entrevista"].includes(c.estado)).length}</strong></div></div>
      <div class="actions"><button class="ghost" data-go="clientes">Clientes</button><button class="ghost" data-go="empleo">Candidaturas</button><button class="ghost" data-go="presu">Presupuesto</button></div>
    </div>
    <div class="card"><h3 style="margin:0 0 8px">iCloud de Makoy</h3><div id="nubeBox" class="meta">Calculando…</div></div>
  </div>`;
  homeMusica(el);
  if (typeof homeMac === "function") homeMac(el);
  const bindGo = () => el.querySelectorAll("[data-go]").forEach(b => {
    b.onclick = () => go(b.dataset.go);
    if (b.getAttribute("role") === "button") b.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(b.dataset.go); } };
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
  el.querySelector("#lanBtn").onclick = async () => {
    const show = async info => {
      if (!info.enabled) return modal(`<h3 style="margin:0">Abrir en el iPhone</h3>
        <p>Ahora Makoy solo se abre en este Mac. Para usarla en el iPhone con la wifi de casa:</p>
        <ol style="padding-left:18px"><li>Cierra la ventana de Terminal de Makoy.</li><li>Abre <b>Makoy iPhone.command</b> (en tu carpeta Makoy).</li><li>Si macOS pregunta si permites conexiones entrantes, dale a «Permitir».</li><li>Vuelve aquí y pulsa de nuevo «Abrir en el iPhone».</li></ol>`);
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
const SETTINGS_FIELDS = [
  {k: "compis", label: "Personas de la casa (la primera eres tú)", wide: true},
  {k: "presupuesto", label: "Presupuesto semanal de compra (€)", type: "number"},
  {k: "comensales", label: "Comensales habituales", type: "number"},
  {k: "negocio", label: "Nombre comercial (para presupuestos)"},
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
  mac: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/>'),
  negocio: svg('<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7M3 13h18"/>'),
  euro: svg('<path d="M18 6.5A7 7 0 1 0 18 17.5M4 10h10M4 14h10"/>'),
  peso: svg('<path d="M6.5 6.5h11M6.5 17.5h11M4 9v6M20 9v6M2 11v2M22 11v2"/>'),
  persona: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  maletin: svg('<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7"/>'),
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
  ["persona", "Nuevo cliente", () => formModal("Nuevo negocio", [{k: "nombre", label: "Negocio"}, {k: "tipo", label: "Tipo"}, {k: "zona", label: "Zona"},
    {k: "siguiente", label: "Siguiente paso", wide: true}, {k: "proxima", label: "Fecha", type: "date", def: today()}], {},
    async o => { await DB.add("clientes", {...o, estado: "Por contactar"}); toast("Cliente añadido"); refresh(); })],
  ["maletin", "Nueva candidatura", () => formModal("Nueva candidatura", [{k: "empresa", label: "Empresa"}, {k: "puesto", label: "Puesto"}, {k: "lugar", label: "Lugar"},
    {k: "fecha", label: "Fecha de envío", type: "date", def: today()}], {},
    async o => { await DB.add("candidaturas", {...o, estado: "Enviada", seguimiento: addDays(o.fecha || today(), 7)}); toast("Candidatura añadida · seguimiento en 7 días"); refresh(); })],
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

/* Páginas para imprimir o guardar como PDF (presupuestos, tarjetas QR): se abren aparte */
async function openPrintable(html) {
  try {
    const {id} = await dbRequest("/api/printable", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({html})});
    if (!id) throw new Error("No se recibió el enlace para imprimir.");
    const url = `${location.origin}/print/${encodeURIComponent(id)}`;
    if (window.pywebview?.api?.open_external) {
      await window.pywebview.api.open_external(url);
      toast("Abierto en tu navegador. Desde ahí puedes guardarlo como PDF.");
    } else if (!window.open(url, "_blank")) location.href = url;
  } catch (error) {
    toast(`No se pudo abrir la página para imprimir. ${error.message}`, 5000);
  }
}

/* Arranque según quién entra: Álvaro ve todo; un amigo solo su Estudio */
async function boot() {
  try { window.ME = await (await fetch("/api/me")).json(); } catch { window.ME = {role: "admin"}; }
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
  ["estmine", "estgroup", "archivos", "compartidos", "compartir", "herr", "cocina", "notas", "muro", "miembros", "propuestas", "mensajes", "encargos", "perfil", "playlists", "ia", "lanzamientos", "retos", "turnos", "contador", "mapa", "consigna", "presets", "fam", "agenda", "medicinas", "compra", "tablon", "famfotos", "telefonos", "recetasfam", "mac"].forEach(t => { if (!$("#tab-" + t)) { const s = document.createElement("section"); s.id = "tab-" + t; s.hidden = true; $(".wrap").appendChild(s); } });
  if (ME.role === "friend") {
    const out = document.createElement("a"); out.href = "/salir"; out.className = "logout"; out.textContent = "Salir"; $(".topin").appendChild(out);
    const pi = await fetch("/api/me/pin").then(r => r.json()).catch(() => ({has_pin: true}));
    if (!pi.has_pin) askPin(true);
  }
  const sb = document.createElement("button"); sb.className = "searchbtn"; sb.title = "Buscar (⌘K)";
  sb.innerHTML = svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>') + '<span>Buscar</span><kbd>⌘K</kbd>'; sb.onclick = palette;
  $(".topin").appendChild(sb);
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
