// App «Clientes»: agenda de llamadas, embudo, buscador de negocios y servicios (captacion.py + necesidades.py + demo_web.py).
// Nada se envía solo: los botones abren el teléfono, WhatsApp o el correo con el texto listo.
import {$, esc, api, status, problem} from "/app/assets/apps_sueltas.js";

const euros = n => `${Number(n || 0).toLocaleString("es-ES")} €`;
const hoyISO = () => new Date().toLocaleDateString("sv-SE");
const fecha = s => s ? new Date(s.length > 10 ? s : s + "T12:00").toLocaleString("es-ES", s.length > 10
  ? {weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"} : {weekday: "short", day: "numeric", month: "short"}) : "";
const COLORES = {barberia: "linear-gradient(135deg,#c8a36a,#8a6a3c)", hosteleria: "linear-gradient(135deg,#f59e0b,#b45309)",
  belleza: "linear-gradient(135deg,#f0a6ca,#b8578a)", talleres: "linear-gradient(135deg,#60a5fa,#2563eb)", comercio: "linear-gradient(135deg,#34d399,#0f766e)"};
const iniciales = n => (n || "?").replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(w => w.length > 1 || /\d/.test(w)).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "·";
const ICO = {
  tel: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
  wa: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z"/></svg>',
  mail: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  web: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/></svg>',
  baja: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M5 21h14"/></svg>',
  lupa: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
};
let catalogo = null, agendaDatos = null, embudoDatos = null;

function tab(nombre) {
  document.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tab === nombre)));
  ["hoy", "embudo", "buscar", "oportunidades", "precios"].forEach(t => $(`#tab-${t}`).hidden = t !== nombre);
  history.replaceState(null, "", "#" + nombre);
  window.scrollTo({top: 0});
  if (nombre === "precios") pintarPrecios();
  if (nombre === "embudo") cargarEmbudo();
  if (nombre === "oportunidades") cargarOportunidades();
  if (nombre === "buscar" && !$("#resultados").innerHTML.trim() && catalogo) buscar();
}

const chip = (texto, clase = "") => `<span class="chip ${esc(clase)}">${esc(texto)}</span>`;
const avatar = c => `<div class="av" style="--av:${COLORES[c.tipo] || "var(--grad)"}">${esc(iniciales(c.nombre))}</div>`;
const necesidades = d => d?.necesidades?.length ? `<ul class="nec">${d.necesidades.map(n => `<li>${esc(n.texto)}</li>`).join("")}</ul>` : "";

function mailto(c) {
  const co = c.correo || {};
  return `mailto:${encodeURIComponent(c.email || "")}?subject=${encodeURIComponent(co.asunto || "")}&body=${encodeURIComponent(co.cuerpo || "")}`;
}

function ficha(c, {fechaEnMeta = false} = {}) {
  const tel = (c.telefono || "").replace(/\s/g, "");
  const demo = c.demo ? `/demos/${encodeURIComponent(c.demo)}/` : "";
  const d = c.diagnostico || {}, p = d.propuesta, senales = d.potencial?.senales || [];
  return `<article class="ficha" data-id="${esc(c.id)}">
    <div class="fila">${avatar(c)}
      <div class="tit"><h3>${esc(c.nombre)}</h3>
        <div class="meta">${fechaEnMeta && c.proxima ? `<span>${esc(fecha(c.proxima))}</span>` : ""}<span>${esc(c.zona || "")}</span>${c.telefono ? `<span>${esc(c.telefono)}</span>` : ""}${c.cita ? `<span>Cita ${esc(fecha(c.cita))}</span>` : ""}</div></div>
      <div class="importe"><b>${c.presupuesto ? euros(c.presupuesto) : "—"}</b><small class="muted">propuesta</small></div></div>
    <div class="chips">${chip(c.estado, (c.estado || "").split(" ")[0])}${c.potencial ? chip("Potencial " + c.potencial.toLowerCase(), c.potencial) : ""}${catalogo?.tipos?.[c.tipo] ? chip(catalogo.tipos[c.tipo], "plain") : ""}</div>
    ${c.siguiente ? `<p class="sig">${esc(c.siguiente)}</p>` : ""}
    ${necesidades(d)}
    <div class="acciones">
      ${tel ? `<a class="button principal" href="tel:${esc(tel)}">${ICO.tel}Llamar</a>` : ""}
      ${c.whatsapp ? `<a class="button" href="${esc(c.whatsapp)}" target="_blank" rel="noopener">${ICO.wa}WhatsApp</a>` : ""}
      ${c.correo ? `<a class="button" href="${esc(mailto(c))}">${ICO.mail}${c.email ? "Correo" : "Correo (sin dirección)"}</a>` : ""}
      ${demo ? `<a class="button" href="${demo}" target="_blank" rel="noopener">${ICO.web}Ver demo</a>
        <a class="button" href="/api/captacion/${encodeURIComponent(c.id)}/demo.html">${ICO.baja}Descargar</a>`
        : `<button data-demo="${esc(c.id)}">${ICO.web}Crear demo</button>`}
      ${c.google ? `<a class="button" href="${esc(c.google)}" target="_blank" rel="noopener">${ICO.lupa}¿Tiene web?</a>` : ""}
    </div>
    <div class="pliegues">
      ${c.guion?.length ? `<details><summary>Guion de la llamada</summary><ol>${c.guion.map(x => `<li>${esc(x)}</li>`).join("")}</ol>
        ${senales.length ? `<p class="muted" style="font-size:.84rem;margin:0 0 12px">Por qué tiene potencial: ${esc(senales.join(", "))}.</p>` : ""}</details>` : ""}
      ${p ? `<details><summary>Propuesta · ${euros(p.pack)}</summary>
        ${p.lineas.map(l => `<div class="linea"><span>${esc(l.nombre)}</span><b>${euros(l.precio)}</b></div>`).join("")}
        <p class="muted" style="font-size:.84rem;margin:10px 0 12px">Por separado ${euros(p.suma)} · mínimo para empezar ${euros(p.minimo)} · mantenimiento ${euros(p.mantenimiento)}/mes, opcional.</p></details>` : ""}
      ${c.mensaje ? `<details><summary>Mensaje de WhatsApp</summary><pre>${esc(c.mensaje)}</pre><button data-copiar="${esc(c.id)}" style="margin-bottom:12px">Copiar</button></details>` : ""}
    </div>
    <div class="resultado">
      ${c.estado === "En cola" ? `<button data-est="Empezar" data-id="${esc(c.id)}" class="ok">Empezar ya</button>` : `<button data-est="En cola" data-id="${esc(c.id)}">A la cola</button>`}
      <button data-est="Llamar luego" data-id="${esc(c.id)}">No lo cogen</button>
      <button data-est="Contactado" data-id="${esc(c.id)}">Mensaje enviado</button>
      <button data-est="Interesado" data-id="${esc(c.id)}" class="ok">Interesado</button>
      <input type="datetime-local" aria-label="Día y hora de la cita" data-cita="${esc(c.id)}" min="${hoyISO()}T00:00">
      <button data-est="Cita" data-id="${esc(c.id)}">Agendar cita</button>
      <button data-est="Aceptado" data-id="${esc(c.id)}" class="ok">¡Aceptado!</button>
      <button data-est="Descartado" data-id="${esc(c.id)}" class="no">Descartar</button>
    </div>
  </article>`;
}

const vacio = (titulo, texto) => `<div class="vacio"><b>${esc(titulo)}</b>${esc(texto)}</div>`;

async function cargarAgenda() {
  try { agendaDatos = await api("/api/captacion/agenda"); } catch (e) { $("#hoy").innerHTML = problem(e); return; }
  const d = agendaDatos, todos = [...d.hoy, ...d.proximos];
  const citas = todos.filter(c => c.estado === "Cita").length;
  const enJuego = todos.reduce((s, c) => s + (c.presupuesto || 0), 0);
  $("#kpis").innerHTML = [["Para hoy", d.hoy.length, "var(--accent)"], ["Citas", citas, "var(--info)"],
    ["En propuestas", euros(enJuego), "var(--warn)"], ["Aceptado", euros(d.ganado), "var(--ok)"]]
    .map(([t, v, c]) => `<div class="kpi" style="--c:${c}"><small class="muted"><span class="punto" style="background:${c};box-shadow:none"></span>${t}</small><strong>${v}</strong></div>`).join("");
  $("#n-hoy").textContent = d.hoy.length || "";
  $("#c-hoy").textContent = d.hoy.length ? `${d.hoy.length} negocios` : "";
  $("#c-prox").textContent = d.proximos.length ? `${d.proximos.length} programados` : "";
  $("#hoy").innerHTML = d.hoy.length ? d.hoy.map(c => ficha(c)).join("")
    : vacio("Todo al día", "Busca negocios nuevos o espera a la ronda de las 9:30.");
  $("#proximos").innerHTML = d.proximos.length ? d.proximos.map(c => ficha(c, {fechaEnMeta: true})).join("") : vacio("Nada programado", "Lo que apuntes para otro día aparecerá aquí.");
}

async function cargarEmbudo() {
  try { embudoDatos = await api("/api/captacion/embudo"); } catch (e) { $("#tablero").innerHTML = problem(e); return; }
  const activos = embudoDatos.fases.filter(f => f.fase !== "Descartado").reduce((s, f) => s + f.total, 0);
  $("#n-embudo").textContent = activos || "";
  $("#tablero").innerHTML = embudoDatos.fases.map(f => `<div class="col"><header>${chip(f.fase, f.fase.split(" ")[0])}<small class="muted">${f.total} · ${euros(f.importe)}</small></header>
    ${f.negocios.map(c => `<button class="mini" data-ver="${esc(c.id)}"><b>${esc(c.nombre)}</b><small class="muted">${esc(c.zona || "")}</small>
      <span class="pie">${c.potencial ? chip(c.potencial, c.potencial) : "<span></span>"}<b style="font-variant-numeric:tabular-nums">${c.presupuesto ? euros(c.presupuesto) : ""}</b></span></button>`).join("") || '<p class="muted" style="font-size:.84rem;padding:0 4px">Vacío</p>'}</div>`).join("");
}

async function marcar(id, estado) {
  const body = {estado};
  if (estado === "Cita") {
    body.fecha = document.querySelector(`[data-cita="${CSS.escape(id)}"]`)?.value || "";
    if (!body.fecha) return aviso("Elige primero el día y la hora de la cita.", true);
  }
  try {
    await api(`/api/captacion/${encodeURIComponent(id)}/contacto`, body);
    aviso({"Llamar luego": "Vuelve a salir el próximo día laborable.", Contactado: "Apuntado: vuelve en 3 días si no contesta.", Interesado: "Mañana toca enseñar la demo.",
      Cita: "Cita agendada.", "En cola": "A la cola.", Empezar: "Empezamos: sale en Hoy.", Aceptado: "¡Cliente nuevo! Pide textos, fotos y logo.", Descartado: "Descartado."}[estado] || "Guardado.");
    cargarAgenda();
    if (!$("#tab-embudo").hidden) { $("#detalle").innerHTML = ""; cargarEmbudo(); }
  } catch (e) { aviso(e.message, true); }
}

let avisoT;
function aviso(texto, error = false) {
  status(texto, error);
  clearTimeout(avisoT);
  avisoT = setTimeout(() => status(""), 3500);
}

/* ---------- buscar ---------- */
function fichaBusqueda(f, puesto = 0, total = 0) {
  vistos.set(f.id, f);
  const d = f.diagnostico || {}, p = d.propuesta || {}, pot = d.potencial || {};
  // degradado: el n.º 1 en verde intenso y, hacia abajo, cada vez más apagado
  const t = total > 1 ? (puesto - 1) / (total - 1) : 0;
  const borde = puesto ? `border-left:4px solid hsl(${150 - t * 150} ${70 - t * 55}% ${55 - t * 20}%)` : "";
  return `<article class="ficha" style="${borde}">${puesto ? `<span class="chip plain" style="justify-self:start;font-variant-numeric:tabular-nums">#${puesto}</span>` : ""}
    <div class="fila">${avatar(f)}
      <div class="tit"><h3>${esc(f.nombre)}</h3><div class="meta"><span>${esc(f.zona)}</span><span>${f.telefono ? esc(f.telefono) : "sin teléfono"}</span>${f.instagram ? `<span>IG ${esc(f.instagram)}</span>` : ""}</div></div>
      <div class="importe"><b>${euros(p.pack)}</b><small class="muted">propuesta</small></div></div>
    <div class="chips">${chip(`Potencial ${(pot.nivel || "").toLowerCase()} · ${pot.puntos ?? 0}`, pot.nivel)}${chip(catalogo?.tipos?.[f.tipo] || f.tipo, "plain")}</div>
    ${necesidades(d)}
    ${pot.senales?.length ? `<p class="muted" style="font-size:.84rem;margin:0">Señales: ${esc(pot.senales.join(", "))}</p>` : ""}
    <div class="acciones">
      <button class="principal" data-vista="${esc(f.id)}">Vista previa</button>
      <button data-decidir="ya" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}">Empezar ya</button>
      <button data-decidir="cola" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}">A la cola</button>
      <button data-decidir="no" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}" style="color:var(--bad)">No</button>
      <button data-web="${esc(f.nombre)}">${ICO.web}¿Tiene web?</button>
      <a class="button" href="${esc(f.google)}" target="_blank" rel="noopener">${ICO.lupa}Google</a>
      <a class="button" href="${esc(f.mapa)}" target="_blank" rel="noopener">Mapa</a>
    </div><p class="muted" data-res-web style="margin:0;font-size:.86rem"></p>
  </article>`;
}

const vistos = new Map();  // id → ficha del buscador, para la vista previa
function abrirVista(id) {
  const f = vistos.get(id);
  if (!f) return;
  const p = f.diagnostico?.propuesta || {};
  if (!f.street_view && f.lat != null) f.street_view = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${f.lat},${f.lon}`;
  $("#vtit").textContent = f.nombre;
  $("#vlado").innerHTML = `${f.foto ? `<img class="vfoto" src="${esc(f.foto)}" alt="Foto de ${esc(f.nombre)}">`
      : `<div class="sinfoto">OpenStreetMap no tiene foto de este local. Míralo en Street View o en Google.</div>`}
    <div class="acciones">
      ${f.street_view ? `<a class="button" href="${esc(f.street_view)}" target="_blank" rel="noopener">Street View</a>` : ""}
      <a class="button" href="${esc(f.google)}" target="_blank" rel="noopener">Fotos en Google</a>
      ${f.instagram ? `<a class="button" href="https://instagram.com/${esc(String(f.instagram).replace(/^.*instagram\.com\//, "").replace("@", ""))}" target="_blank" rel="noopener">Instagram</a>` : ""}
    </div>
    <small class="muted">${esc(f.zona)}${f.telefono ? " · " + esc(f.telefono) : ""}</small>
    ${necesidades(f.diagnostico)}
    <div class="linea" style="display:flex;justify-content:space-between"><span>Propuesta</span><b>${euros(p.pack)}</b></div>
    <p class="muted" style="font-size:.82rem;margin:0">A la derecha, la web de ejemplo que le enseñarías. Aún no se guarda nada.</p>
    <div class="acciones">
      <button class="principal" data-decidir="ya" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}">Empezar ya</button>
      <button data-decidir="cola" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}">A la cola</button>
      <button data-decidir="no" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}" style="color:var(--bad)">No</button>
    </div>`;
  $("#vframe").src = `/api/captacion/vista?${new URLSearchParams({id: f.id, zona: f.zona_id || $("#zona").value, tipo: f.tipo})}`;
  $("#vista").showModal();
}

let sondeo;
async function rankingEspana() {
  clearTimeout(sondeo);
  try {
    const d = await api("/api/captacion/ranking"), pr = d.progreso;
    const cabecera = `<p class="muted" style="margin:6px 0 0">${d.total} barberías y restaurantes sin web en ${d.buscadas} de ${d.ciudades} ciudades de España, de mejor a peor propuesta.
      ${pr.en_marcha ? `Buscando el resto en segundo plano (${pr.hechas}/${pr.total})…` : ""}${pr.fallos?.length ? ` Sin respuesta: ${esc(pr.fallos.join(", "))}.` : ""}</p>`;
    $("#resultados").innerHTML = cabecera + (d.fichas.length ? d.fichas.map((f, i) => fichaBusqueda(f, i + 1, d.fichas.length)).join("")
      : vacio("Buscando en toda España…", "La primera vez tarda unos minutos: OpenStreetMap va ciudad por ciudad. Puedes seguir usando la app."));
    if (pr.en_marcha && !$("#tab-buscar").hidden && $("#zona").value === "espana") sondeo = setTimeout(rankingEspana, 15000);
  } catch (e) { $("#resultados").innerHTML = problem(e); }
}

async function buscar() {
  const zona = $("#zona").value, tipo = $("#tipo").value;
  if (zona === "espana") return rankingEspana();
  $("#resultados").innerHTML = vacio("Buscando en OpenStreetMap…", "La primera vez puede tardar un minuto.");
  try {
    const d = tipo === "todos" ? await api(`/api/captacion/todos?zona=${zona}`) : await api(`/api/captacion/buscar?zona=${zona}&tipo=${tipo}`);
    $("#resultados").innerHTML = d.fichas.length ? `<p class="muted" style="margin:6px 0 0">${d.total} negocios sin web que aún no están en tu agenda.</p>` + d.fichas.map(fichaBusqueda).join("")
      : vacio("Nada nuevo", "No queda ningún negocio de este tipo en esta zona que no tengas ya.");
  } catch (e) { $("#resultados").innerHTML = problem(e); }
}

async function decidirNegocio(boton) {
  if (boton.closest("#vista")) {  // decisión desde la vista previa: cierra y actúa sobre la ficha de la lista
    $("#vista").close();
    const enLista = document.querySelector(`#resultados [data-decidir="${boton.dataset.decidir}"][data-fid="${CSS.escape(boton.dataset.fid)}"]`);
    if (enLista) return decidirNegocio(enLista);
  }
  const art = boton.closest(".ficha"), d = boton.dataset.decidir;
  art.querySelectorAll("[data-decidir]").forEach(b => b.disabled = true);
  if (d !== "no") boton.textContent = "Creando demo…";
  try {
    const r = await api("/api/captacion/decidir", {id: boton.dataset.fid, zona: boton.dataset.zona || $("#zona").value, tipo: boton.dataset.tipo, decision: d});
    const n = r.nuevos[0];
    aviso(d === "no" ? "Descartado: no volverá a salir." : !n ? "Ya estaba en tu agenda."
      : d === "ya" ? `${n.nombre}: demo creada, a llamar hoy.` : `${n.nombre}: demo creada y en la cola.`);
    art.style.transition = "opacity .3s, transform .3s"; art.style.opacity = "0"; art.style.transform = "scale(.98)";
    setTimeout(() => art.remove(), 300);
    cargarAgenda();
  } catch (e) { art.querySelectorAll("[data-decidir]").forEach(b => b.disabled = false); aviso(e.message, true); }
}

/* ---------- oportunidades ---------- */
const DEC = {ya: "Empezar ya", cola: "En cola", no: "Descartada", "": "Sin decidir"};
async function cargarOportunidades() {
  let d;
  try { d = await api("/api/oportunidades"); } catch (e) { $("#oportunidades").innerHTML = problem(e); return; }
  $("#n-op").textContent = d.oportunidades.filter(o => !o.decision).length || "";
  $("#oportunidades").innerHTML = d.oportunidades.map(o => `<article class="ficha op" style="${o.decision === "no" ? "opacity:.55" : ""}">
    <div class="fila"><div class="tit"><h3>${esc(o.titulo)}</h3><div class="meta"><span>${esc(o.para)}</span></div></div>
      <div class="importe"><b style="font-size:1rem">${esc(o.precio)}</b><small class="muted">precio propuesto</small></div></div>
    <div class="chips">${chip(DEC[o.decision], o.decision || "plain")}${chip(o.esfuerzo, "plain")}</div>
    <dl><dt>Debilidad</dt><dd>${esc(o.debilidad)}</dd><dt>Qué ofreces</dt><dd>${esc(o.oferta)}</dd>
      <dt>Te cuesta</dt><dd>${esc(o.coste)}</dd><dt>Riesgo</dt><dd>${esc(o.riesgo)}</dd><dt>¿Listo?</dt><dd>${esc(o.listo)}</dd></dl>
    <div class="decidir">
      <button class="si" data-op="${esc(o.id)}" data-dec="ya" ${o.decision === "ya" ? 'aria-pressed="true"' : ""}>Empezar ya</button>
      <button data-op="${esc(o.id)}" data-dec="cola" ${o.decision === "cola" ? 'aria-pressed="true"' : ""}>A la cola</button>
      <button class="no" data-op="${esc(o.id)}" data-dec="no" ${o.decision === "no" ? 'aria-pressed="true"' : ""}>No</button>
      ${o.decision ? `<button data-op="${esc(o.id)}" data-dec="">Deshacer</button>` : ""}
    </div></article>`).join("");
}

async function tieneWeb(boton) {
  const out = boton.closest(".ficha").querySelector("[data-res-web]");
  boton.disabled = true; out.textContent = "Probando dominios…";
  try {
    const r = await api(`/api/captacion/web?nombre=${encodeURIComponent(boton.dataset.web)}`);
    out.innerHTML = r.sin_web ? `No responde ninguna web con su nombre (${r.probadas.length} probadas). Mira también Google Maps.`
      : `Puede que tenga web: ${r.posibles.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>`).join(", ")}. Ábrela y comprueba que es suya.`;
  } catch (e) { out.textContent = e.message; }
  boton.disabled = false;
}

/* ---------- servicios ---------- */
function pintarPrecios() {
  if (!catalogo) return;
  $("#precios").innerHTML = Object.values(catalogo.servicios).map(s => `<article class="ficha serv">
    <div class="chips">${chip(s.tipo, "plain")}${chip(`~${s.horas} h`, "plain")}</div>
    <h3 style="margin:0;font-size:1.1rem;letter-spacing:-.02em">${esc(s.nombre)}</h3>
    <div class="cifra">${euros(s.precio)}${s.tipo === "Mensual" ? "<small class='muted'> /mes</small>" : ""}</div>
    <dl><dt>Incluye</dt><dd>${esc(s.incluye)}</dd><dt>Te cuesta</dt><dd>${esc(s.coste)}</dd><dt>Mercado</dt><dd>${esc(s.mercado)}</dd></dl>
  </article>`).join("");
}

/* ---------- arranque ---------- */
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tab) tab(b.dataset.tab);
  else if (b.dataset.ir) tab(b.dataset.ir);
  else if (b.dataset.est) marcar(b.dataset.id, b.dataset.est);
  else if (b.dataset.decidir) decidirNegocio(b);
  else if (b.dataset.vista) abrirVista(b.dataset.vista);
  else if (b.id === "vcerrar") $("#vista").close();
  else if (b.dataset.op) api(`/api/oportunidades/${encodeURIComponent(b.dataset.op)}`, {decision: b.dataset.dec})
    .then(() => { aviso({ya: "Apuntado: empezamos con esto.", cola: "A la cola.", no: "Descartada.", "": "Sin decidir."}[b.dataset.dec]); cargarOportunidades(); }, e => aviso(e.message, true));
  else if (b.dataset.web) tieneWeb(b);
  else if (b.dataset.ver) {
    const c = embudoDatos.fases.flatMap(f => f.negocios).find(x => x.id === b.dataset.ver);
    $("#detalle").innerHTML = ficha(c, {fechaEnMeta: true});
    $("#detalle").scrollIntoView({behavior: "smooth", block: "start"});
  } else if (b.dataset.demo) api(`/api/captacion/${encodeURIComponent(b.dataset.demo)}/demo`, {}).then(() => { aviso("Demo creada."); cargarAgenda(); }, err => aviso(err.message, true));
  else if (b.dataset.copiar) {
    const c = [...(agendaDatos?.hoy || []), ...(agendaDatos?.proximos || []), ...(embudoDatos?.fases.flatMap(f => f.negocios) || [])].find(x => x.id === b.dataset.copiar);
    navigator.clipboard.writeText(c.mensaje).then(() => aviso("Mensaje copiado."));
  } else if (b.id === "btnBuscar") buscar();
});

(async () => {
  $("#fechaHoy").textContent = new Date().toLocaleDateString("es-ES", {weekday: "long", day: "numeric", month: "long"}).replace(/^./, m => m.toUpperCase());
  try {
    catalogo = await api("/api/necesidades");
    $("#zona").innerHTML = `<option value="espana">Toda España · ranking</option>` + Object.entries(catalogo.zonas).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
    $("#tipo").innerHTML = Object.entries(catalogo.tipos).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("") + `<option value="todos">Todos los tipos</option>`;
  } catch (e) { aviso(e.message, true); }
  tab(location.hash.slice(1) || "hoy");
  cargarAgenda();
  api("/api/oportunidades").then(d => { $("#n-op").textContent = d.oportunidades.filter(o => !o.decision).length || ""; }, () => {});
  api("/api/captacion/embudo").then(d => { embudoDatos = d; $("#n-embudo").textContent = d.fases.filter(f => f.fase !== "Descartado").reduce((s, f) => s + f.total, 0) || ""; }, () => {});
})();

// Paleta ⌘K del ecosistema: secciones de Clientes
(() => {
  const S = [["hoy", "Llamadas de hoy", "Agenda con guion y propuesta"], ["embudo", "Embudo", "Prospectos por fase"],
    ["buscar", "Buscar negocios", "Por zona y tipo"], ["oportunidades", "Oportunidades", "Ranking de toda España"], ["precios", "Precios", "Catálogo de servicios"]];
  const reg = () => window.MakoyEco?.add([...S.map(([id, t, d]) => ({t, d, run: () => tab(id)})),
    {t: "Ir a Caja", d: "Registrar un cobro", href: "/app/caja"}, {t: "Ver demos", d: "Webs de muestra", href: "/demos"}]);
  window.MakoyEco ? reg() : addEventListener("load", reg);
})();
