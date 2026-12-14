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

const LOOKS = [["clasico", "Clásico editorial"], ["estudio", "Estudio negro"], ["nautico", "Náutico de la ría"], ["urbano", "Urbano"], ["salon", "Salón luminoso"]];
function marcaHTML(c, demo) {
  const m = c.marca;
  const sw = (m.colores || []).map(x => `<span style="display:inline-block;width:22px;height:22px;border-radius:6px;background:${esc(x)};border:1px solid rgba(255,255,255,.15);margin-right:4px;vertical-align:middle"></span>`).join("");
  return `<details><summary>Web y app de citas · ${esc(m.look_nombre)}</summary>
    <div class="linea"><span>Estilo</span><b>${sw} ${esc(m.look_nombre)}</b></div>
    <div class="linea"><span>Inspiración</span><b>${esc(m.inspira)}</b></div>
    <div class="linea"><span>Tipografía</span><b>${esc(m.fuentes)}</b></div>
    <div class="linea"><span>Fotos</span><b>${m.fotos === "propias" ? "Del propio negocio" : "De muestra (Unsplash)"}</b></div>
    <p class="muted" style="font-size:.84rem;margin:10px 0 6px">Para usar sus fotos: déjalas en «Agencia/Demo ${esc(c.demo)}/fotos/propias/» y pulsa «Regenerar».</p>
    ${m.pendiente?.length ? `<p style="font-size:.84rem;margin:10px 0 4px"><b>Falta para dejarla perfecta:</b></p><ul class="nec">${m.pendiente.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
    <div class="acciones" style="margin:12px 0">
      <a class="button" href="${demo}" target="_blank" rel="noopener">${ICO.web}Web</a>
      <a class="button" href="${demo}app.html" target="_blank" rel="noopener">${ICO.tel}App de citas</a>
      <a class="button" href="${demo}app.html#negocio" target="_blank" rel="noopener">Panel del negocio</a>
    </div>
    <div class="acciones" style="margin:0 0 12px"><select data-estilo="${esc(c.id)}">${LOOKS.map(([k, n]) => `<option value="${k}" ${k === m.look ? "selected" : ""}>${n}</option>`).join("")}</select>
      <button data-regenerar="${esc(c.id)}">Regenerar</button></div>
  </details>`;
}

function ficha(c, {fechaEnMeta = false} = {}) {
  const tel = (c.telefono || "").replace(/\s/g, "");
  const demo = c.demo ? `/demos/${encodeURIComponent(c.demo)}/` : "";
  const d = c.diagnostico || {}, p = d.propuesta, senales = d.potencial?.senales || [];
  return `<article class="ficha" data-id="${esc(c.id)}">
    <div class="fila">${avatar(c)}
      <div class="tit"><h3><button class="nombre" data-vcli="${esc(c.id)}" title="Vista previa">${esc(c.nombre)}</button></h3>
        <div class="meta">${fechaEnMeta && c.proxima ? `<span>${esc(fecha(c.proxima))}</span>` : ""}<span>${esc(c.zona || "")}</span>${c.telefono ? `<span>${esc(c.telefono)}</span>` : ""}${c.cita ? `<span>Cita ${esc(fecha(c.cita))}</span>` : ""}</div></div>
      <div class="importe"><b>${c.presupuesto ? euros(c.presupuesto) : "—"}</b><small class="muted">propuesta</small></div></div>
    <div class="chips">${chip(c.estado, (c.estado || "").split(" ")[0])}${c.potencial ? chip("Potencial " + c.potencial.toLowerCase(), c.potencial) : ""}${catalogo?.tipos?.[c.tipo] ? chip(catalogo.tipos[c.tipo], "plain") : ""}</div>
    ${c.siguiente ? `<p class="sig">${esc(c.siguiente)}</p>` : ""}
    ${necesidades(d)}
    <div class="acciones">
      ${tel ? `<a class="button principal" href="tel:${esc(tel)}">${ICO.tel}Llamar</a>` : ""}
      <button data-vcli="${esc(c.id)}">${ICO.lupa}Vista previa</button>
      ${c.whatsapp ? `<a class="button" href="${esc(c.whatsapp)}" target="_blank" rel="noopener">${ICO.wa}WhatsApp</a>` : ""}
      ${c.correo ? `<a class="button" href="${esc(mailto(c))}">${ICO.mail}${c.email ? "Correo" : "Correo (sin dirección)"}</a>` : ""}
      ${demo ? `<a class="button" href="${demo}" target="_blank" rel="noopener">${ICO.web}Ver demo</a>
        <a class="button" href="/api/captacion/${encodeURIComponent(c.id)}/demo.html">${ICO.baja}Descargar</a>`
        : `<button data-demo="${esc(c.id)}">${ICO.web}Crear demo</button>`}
      ${c.google ? `<a class="button" href="${esc(c.google)}" target="_blank" rel="noopener">${ICO.lupa}¿Tiene web?</a>` : ""}
    </div>
    <div class="pliegues">
      ${c.marca ? marcaHTML(c, demo) : ""}
      ${c.guion?.length ? `<details><summary>Guion de la llamada</summary><ol>${c.guion.map(x => `<li>${esc(x)}</li>`).join("")}</ol>
        ${senales.length ? `<p class="muted" style="font-size:.84rem;margin:0 0 12px">Por qué tiene potencial: ${esc(senales.join(", "))}.</p>` : ""}</details>` : ""}
      ${p ? `<details><summary>Propuesta · ${euros(p.pack)}</summary>
        ${p.lineas.map(l => `<div class="linea"><span>${esc(l.nombre)}</span><b>${euros(l.precio)}</b></div>`).join("")}
        <p class="muted" style="font-size:.84rem;margin:10px 0 12px">Por separado ${euros(p.suma)} · mínimo para empezar ${euros(p.minimo)} · mantenimiento ${euros(p.mantenimiento)}/mes, opcional.</p></details>` : ""}
      ${c.mensaje ? `<details><summary>1 · WhatsApp: pedir día para enseñarlo</summary><pre>${esc(c.mensaje)}</pre><button data-copiar="${esc(c.id)}" style="margin-bottom:12px">Copiar</button></details>` : ""}
      ${c.mensaje_si ? `<details><summary>2 · Si dice que sí: web + sistema</summary><p class="muted" style="font-size:.84rem;margin:0 0 8px">Adjunta la demo (botón «Descargar») y apunta la cita con «Agendar cita».</p><pre>${esc(c.mensaje_si)}</pre>
        <button data-copiar="${esc(c.id)}" data-cual="mensaje_si" style="margin-bottom:12px">Copiar</button>${c.whatsapp_si ? ` <a class="button" href="${esc(c.whatsapp_si)}" target="_blank" rel="noopener" style="margin-bottom:12px">${ICO.wa}Abrir en WhatsApp</a>` : ""}</details>` : ""}
    </div>
    <div class="resultado">${acciones(c)}</div>
    ${c.verificacion || c.motivo ? `<p class="muted hist">✓ ${esc(c.motivo || c.verificacion)}</p>` : ""}
    ${c.historial?.length ? `<p class="muted hist">${c.historial.slice(-4).reverse().map(h => `${esc(fecha(h.f))} · ${esc(ETIQ[h.e] || h.e)}`).join("  ·  ")}</p>` : ""}
  </article>`;
}

const ETIQ = {"En cola": "A sin revisar", "Me gusta": "Me gusta", Empezar: "Empezar ya", Prospecto: "Para llamar", "Llamar luego": "No lo cogió",
  Contactado: "Contactado", Interesado: "Interesado", Cita: "Cita", Aceptado: "Cliente", Descartado: "Descartado"};
const ETAPA = {"En cola": "revisar", "Me gusta": "gustan", Prospecto: "llamar", "Llamar luego": "llamar", Contactado: "contactados",
  Interesado: "interesados", Cita: "cita", Aceptado: "clientes", Descartado: "descartados"};
function acciones(c) {
  const id = esc(c.id), B = (est, txt, cls = "") => `<button data-est="${est}" data-id="${id}" class="${cls}">${txt}</button>`;
  const cita = `<input type="datetime-local" aria-label="Día y hora de la cita" data-cita="${id}" min="${hoyISO()}T00:00">${B("Cita", "Agendar cita")}`;
  const ver = `<button data-vcli="${id}">Vista previa</button>`;
  switch (ETAPA[c.estado] || "llamar") {
    case "revisar": return ver + B("Me gusta", "♥ Me gusta", "ok") + B("Empezar", "Empezar ya", "ok") + B("Descartado", "No", "no");
    case "gustan": return ver + B("Empezar", "Empezar ya", "ok") + B("En cola", "Quitar de me gusta") + B("Descartado", "No", "no");
    case "llamar": return `<span class="paso">${c.intentos ? `No lo cogió ${c.intentos}×` : "Llamada"}</span>` + B("Llamar luego", "No lo cogen") + B("Contactado", "He hablado / escrito") + B("Interesado", "Interesado", "ok") + cita + B("Descartado", "No le interesa", "no");
    case "contactados": return B("Llamar luego", "Insistir otro día") + B("Interesado", "Interesado", "ok") + cita + B("Descartado", "No le interesa", "no");
    case "interesados": return cita + B("Aceptado", "¡Aceptado!", "ok") + B("Descartado", "Al final no", "no");
    case "cita": return B("Aceptado", "¡Aceptado!", "ok") + B("Interesado", "Mover cita") + B("Descartado", "Al final no", "no");
    case "clientes": return `<span class="paso">Cliente</span>` + B("Interesado", "Volver a interesados");
    default: return B("En cola", "Recuperar") ;
  }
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

let etapaSel = "revisar";
async function cargarEmbudo() {
  try { embudoDatos = await api("/api/captacion/embudo"); } catch (e) { $("#tablero").innerHTML = problem(e); return; }
  const F = embudoDatos.fases, activos = F.filter(f => !["descartados", "clientes"].includes(f.clave)).reduce((s, f) => s + f.total, 0);
  $("#n-embudo").textContent = activos || "";
  if (!F.some(f => f.clave === etapaSel && f.total)) etapaSel = (F.find(f => f.total && f.clave !== "descartados") || F[0]).clave;
  $("#tablero").innerHTML = `<div class="etapas">${F.map((f, i) => `<button class="etapa ${f.clave === etapaSel ? "on" : ""} ${f.clave === "descartados" ? "gris" : ""}" data-etapa="${f.clave}">
      <span class="num">${i + 1}</span><b>${esc(f.fase)}</b><strong>${f.total}</strong>
      <small>${f.clave === "llamar" && f.hoy ? `${f.hoy} para hoy` : f.importe ? euros(f.importe) : "&nbsp;"}</small></button>`).join("")}</div>`;
  const f = F.find(x => x.clave === etapaSel);
  $("#detalle").innerHTML = `<div class="que"><b>${esc(f.fase)}</b> · ${esc(f.que)}</div>` +
    (f.negocios.length ? f.negocios.map(c => ficha(c, {fechaEnMeta: true})).join("") : vacio("Nada aquí", "Cuando un negocio llegue a esta fase aparecerá aquí."));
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
      Cita: "Cita agendada.", "En cola": "Vuelve a «Sin revisar».", "Me gusta": "Guardado en «Me gustan».", Empezar: "Empezamos: sale en Hoy.", Aceptado: "¡Cliente nuevo! Pide textos, fotos y logo.", Descartado: "Descartado."}[estado] || "Guardado.");
    cargarAgenda();
    if (!$("#tab-embudo").hidden) cargarEmbudo();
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
const mapaURL = f => "https://maps.google.com/maps?" + new URLSearchParams({q: `${f.nombre} ${f.direccion || f.zona || ""}`.trim(), hl: "es", z: "17", output: "embed"});
const mapsBuscar = f => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${f.nombre} ${f.direccion || f.zona || ""}`.trim());
const igURL = i => "https://instagram.com/" + String(i).replace(/^.*instagram\.com\//, "").replace("@", "").replace(/[/?].*$/, "");
let vistaActual = null;
function vistaTab(cual) {
  const f = vistaActual; if (!f) return;
  const src = {mapa: mapaURL(f), web: f._web, app: f._app}[cual];
  document.querySelectorAll("[data-vtab]").forEach(x => x.classList.toggle("on", x.dataset.vtab === cual));
  $("#vframe").src = src || "about:blank";
}
function abrirVista(id, cliente = null) {
  const f = cliente || vistos.get(id);
  if (!f) return;
  const p = f.diagnostico?.propuesta || {};
  if (!f.street_view && f.lat != null) f.street_view = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${f.lat},${f.lon}`;
  const demo = cliente && f.demo ? `/demos/${encodeURIComponent(f.demo)}/` : "";
  f._web = demo || (cliente ? "" : `/api/captacion/vista?${new URLSearchParams({id: f.id, zona: f.zona_id || $("#zona").value, tipo: f.tipo})}`);
  f._app = demo && f.marca ? demo + "app.html" : "";
  vistaActual = f;
  $("#vtit").textContent = f.nombre;
  const botones = cliente ? `
      ${f.estado === "En cola" ? `<button class="principal" data-est="Empezar" data-id="${esc(f.id)}">Empezar ya</button>` : `<button data-est="En cola" data-id="${esc(f.id)}">A la cola</button>`}
      <button data-est="Descartado" data-id="${esc(f.id)}" style="color:var(--bad)">No</button>` : `
      <button class="principal" data-decidir="ya" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}">Empezar ya</button>
      <button data-decidir="cola" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}">A la cola</button>
      <button data-decidir="no" data-zona="${esc(f.zona_id || "")}" data-fid="${esc(f.id)}" data-tipo="${esc(f.tipo)}" style="color:var(--bad)">No</button>`;
  $("#vlado").innerHTML = `${f.foto ? `<img class="vfoto" src="${esc(f.foto)}" alt="Foto de ${esc(f.nombre)}">` : ""}
    <small class="muted">${esc(f.direccion || f.zona || "")}${f.telefono ? " · " + esc(f.telefono) : ""}</small>
    <div class="acciones">
      <a class="button" href="${esc(mapsBuscar(f))}" target="_blank" rel="noopener">Fotos y reseñas en Google</a>
      ${f.street_view ? `<a class="button" href="${esc(f.street_view)}" target="_blank" rel="noopener">Street View</a>` : ""}
      ${f.instagram ? `<a class="button" href="${esc(igURL(f.instagram))}" target="_blank" rel="noopener">Instagram</a>` : ""}
      ${f.telefono ? `<a class="button" href="tel:${esc(String(f.telefono).replace(/\s/g, ""))}">Llamar</a>` : ""}
    </div>
    ${f.potencial ? `<div class="chips">${typeof f.potencial === "string" ? `<span class="chip">Potencial ${esc(f.potencial.toLowerCase())}</span>` : ""}${f.estado ? `<span class="chip">${esc(f.estado)}</span>` : ""}</div>` : ""}
    ${necesidades(f.diagnostico)}
    <div class="linea" style="display:flex;justify-content:space-between"><span>Propuesta</span><b>${euros(p.pack || f.presupuesto)}</b></div>
    <p class="muted" style="font-size:.82rem;margin:0">Arriba a la derecha: su ficha de Google Maps (fotos, reseñas, horario), la web que le enseñarías${f._app ? " y su app de citas" : ""}.</p>
    <div class="acciones">${botones}</div>`;
  $("#vtabs").innerHTML = [["mapa", "Google Maps"], ["web", "Su web"], ["app", "App de citas"]].filter(([k]) => k === "mapa" || f["_" + k])
    .map(([k, n]) => `<button data-vtab="${k}">${n}</button>`).join("");
  vistaTab("mapa");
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
    <div class="chips">${chip(DEC[o.decision], o.decision || "plain")}${o.encargo ? chip(`Agencia: ${o.estado_encargo || "en cola"}`, /hech|termin/i.test(o.estado_encargo) ? "ya" : "cola") : ""}${chip(o.esfuerzo, "plain")}</div>
    ${o.decision === "ya" && o.error ? `<p class="sig" style="color:var(--bad)">No se pudo poner en marcha: ${esc(o.error)}. Pulsa «Empezar ya» otra vez para reintentar.</p>` : ""}
    ${o.encargo ? `<p class="muted" style="margin:0;font-size:.84rem">En marcha en la Sede (encargo ${esc(o.encargo)}): <a href="/sede">ver en la Sede</a>.</p>` : ""}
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
  else if (b.dataset.est) { if (b.closest("#vista")) $("#vista").close(); marcar(b.dataset.id, b.dataset.est); }
  else if (b.dataset.decidir) decidirNegocio(b);
  else if (b.dataset.vista) abrirVista(b.dataset.vista);
  else if (b.id === "vcerrar") $("#vista").close();
  else if (b.dataset.op) api(`/api/oportunidades/${encodeURIComponent(b.dataset.op)}`, {decision: b.dataset.dec})
    .then(() => { aviso({ya: "En marcha: encargo enviado a la Agencia de la Sede.", cola: "A la cola.", no: "Descartada.", "": "Sin decidir."}[b.dataset.dec]); cargarOportunidades(); }, e => aviso(e.message, true));
  else if (b.dataset.web) tieneWeb(b);
  else if (b.dataset.etapa) { etapaSel = b.dataset.etapa; cargarEmbudo(); }
  else if (b.dataset.ver) {
    const c = embudoDatos.fases.flatMap(f => f.negocios).find(x => x.id === b.dataset.ver);
    $("#detalle").innerHTML = ficha(c, {fechaEnMeta: true});
    abrirVista(c.id, c);
  }
  else if (b.dataset.vcli) {
    const c = [...(agendaDatos?.hoy || []), ...(agendaDatos?.proximos || []), ...(embudoDatos?.fases.flatMap(f => f.negocios) || [])].find(x => x.id === b.dataset.vcli);
    if (c) abrirVista(c.id, c);
  }
  else if (b.dataset.vtab) vistaTab(b.dataset.vtab); else if (b.dataset.demo) api(`/api/captacion/${encodeURIComponent(b.dataset.demo)}/demo`, {}).then(() => { aviso("Demo creada."); cargarAgenda(); }, err => aviso(err.message, true));
  else if (b.dataset.regenerar) {
    const estilo = document.querySelector(`[data-estilo="${CSS.escape(b.dataset.regenerar)}"]`)?.value;
    b.disabled = true;
    api(`/api/captacion/${encodeURIComponent(b.dataset.regenerar)}/estilo`, {estilo}).then(() => { aviso("Web y app regeneradas."); cargarAgenda(); }, err => { b.disabled = false; aviso(err.message, true); });
  }
  else if (b.dataset.copiar) {
    const c = [...(agendaDatos?.hoy || []), ...(agendaDatos?.proximos || []), ...(embudoDatos?.fases.flatMap(f => f.negocios) || [])].find(x => x.id === b.dataset.copiar);
    navigator.clipboard.writeText(c[b.dataset.cual || "mensaje"]).then(() => aviso("Mensaje copiado."));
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

document.querySelectorAll("[data-perfil]").forEach(el => { const v = window.PERFIL?.[el.dataset.perfil]; if (v) el.textContent = v; });
