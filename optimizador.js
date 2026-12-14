const $ = (id) => document.getElementById(id);
const gb = (b) => (b == null ? "…" : b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.round(b / 1e6) + " MB");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let ocupado = false;

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.detail || `Error ${r.status}`);
  return d;
}

function aviso(texto, error = false) {
  $("notice").textContent = texto;
  $("notice").className = error ? "error" : "";
}

function pintar(d) {
  const g = d.diagnostico;
  const carga = g.nucleos && g.carga != null ? Math.round((g.carga / g.nucleos) * 100) : null;
  const used = disk => disk?.total ? 100 * disk.usado / disk.total : null;
  const stats = [
    ["Carga de CPU", carga == null ? "—" : carga + " %", carga > 60, carga],
    ["Swap usado", g.swap_mb == null ? "—" : gb(g.swap_mb * 1e6), g.swap_mb > 1000],
    ["Memoria libre", g.memoria_libre_pct == null ? "—" : g.memoria_libre_pct + " %", g.memoria_libre_pct != null && g.memoria_libre_pct < 25, g.memoria_libre_pct],
    ["Temperatura", g.termico === "normal" ? "Normal" : "Limitando", g.termico !== "normal"],
    ["Libre en el Mac", g.disco ? gb(g.disco.libre) : "—", g.disco && g.disco.libre < 30e9, used(g.disco)],
    ["Libre en EXT", g.ext ? gb(g.ext.libre) : "No conectado", !g.ext, used(g.ext)],
  ];
  $("stats").innerHTML = stats.map(([t, v, mal, pct]) => `<div class="mk-stat stat${mal ? " mal" : ""}">
    <span>${t}</span><b>${esc(v)}</b>${pct == null ? "" : `<progress max="100" value="${Math.max(0, Math.min(100, pct))}" aria-label="${t.startsWith("Libre") ? "Espacio usado" : t}"></progress>`}</div>`).join("");
  $("procs").innerHTML = g.top.slice(0, 6).map((p) =>
    `<tr><td>${esc(p.nombre)}</td><td class="n">${p.cpu.toFixed(0)} % CPU</td><td class="n">${gb(p.ram)}</td></tr>`).join("");
  $("ram").innerHTML = (g.apps || []).slice(0, 8).map((a) =>
    `<tr><td>${esc(a.nombre)} <span class="muted">· ${a.procesos} proc.</span></td><td class="n">${gb(a.ram)}</td><td class="n">${a.cpu.toFixed(0)} % CPU</td></tr>`).join("");
  $("frenados").innerHTML = d.frenados.length ? `<p><b>Frenados por el vigilante:</b></p>` + d.frenados.map((f) =>
    `<div class="bar"><span class="grow">${esc(f.nombre)} (${f.pid})</span><button data-soltar="${f.pid}">Soltar</button></div>`).join("") : "";

  const capas = {};
  for (const a of d.acciones) (capas[a.capa] ||= []).push(a);
  $("acciones").innerHTML = Object.entries(capas).map(([capa, lista]) => `<div class="capa"><h3>${esc(capa)}</h3>` + lista.map((a) => {
    let derecha;
    if (a.manual) derecha = "";
    else if (a.tarea && !a.tarea.fin) derecha = `<span class="muted">${esc(a.tarea.fase)}</span>`;
    else derecha = a.aplicada ? `<button class="ghost" data-deshacer="${esc(a.id)}">Deshacer</button>` : `<button class="ghost" data-aplicar="${esc(a.id)}">Aplicar</button>`;
    const tags = (a.aplicada ? '<span class="mk-chip tag ok">Aplicado</span>' : "") + (a.recomendado && !a.aplicada ? '<span class="mk-chip tag">Recomendado</span>' : "") +
      (a.tam ? `<span class="mk-chip tag">${gb(a.tam)}</span>` : "");
    const extra = a.manual ? `<br><code>${esc(a.comando)}</code><p>Para deshacer: ${esc(a.deshacer_cmd)}</p>` : "";
    const err = a.tarea && a.tarea.error ? `<p class="error">${esc(a.tarea.error)}</p>` : "";
    return `<div class="acc"><div class="grow"><b>${esc(a.titulo)}</b>${tags}<p>${esc(a.detalle)}</p>${extra}${err}</div>${derecha}</div>`;
  }).join("") + "</div>").join("") || '<p class="mk-empty">No hay ajustes disponibles. Revisa el diagnóstico para consultar el estado del Mac.</p>';
  $("registro").textContent = d.registro.join("\n") || "Sin cambios todavía.";
}

let limpioActivo = false;
async function cargarLimpio() {
  try {
    const p = await api("/api/optimizador/limpio?cerrar_ia=" + $("cerrar-ia").checked);
    limpioActivo = p.activo;
    $("limpio").textContent = p.activo ? "Salir y reabrir todo" : "Activar";
    const l = p.limpieza, u = p.ultima_limpieza;
    const lim = l && !l.fin ? ` · Limpieza: ${l.fase}…`
      : u ? ` · Última limpieza: ${u.basura.length + u.duplicados.length} archivos a la Papelera (${gb(u.liberado)}), ${u.vacias} carpetas vacías, ${Object.values(u.ordenados).reduce((a, b) => a + b, 0)} archivos ordenados.` : "";
    $("limpio-plan").textContent = (p.activo ? "Activo. Abre solo lo que vayas a usar."
      : `Se cerrarán ${p.cerrar.length}: ${p.cerrar.map((a) => a.nombre).join(", ") || "nada"}. Se quedan: ${p.quedan.join(", ")}.`) + lim;
  } catch (e) { $("limpio-plan").textContent = e.message; }
}

async function cargar() {
  if (ocupado) return;
  try { pintar(await api("/api/optimizador")); } catch (e) { aviso(e.message, true); }
}

async function accion(path, body, texto) {
  ocupado = true;
  aviso(texto);
  try {
    const r = await api(path, body);
    if (r.cerradas) aviso(`Cerradas ${r.cerradas.length} apps.` + (r.siguen.length ? ` Siguen abiertas (esperan tu respuesta): ${r.siguen.join(", ")}` : ""));
    else if (r.saltadas) aviso(`Hecho: ${r.hechas.length} cambios. Pendientes: ${r.saltadas.map((s) => s.motivo).join(" · ") || "ninguno"}`);
    else aviso("Hecho.");
  } catch (e) { aviso(e.message, true); }
  ocupado = false;
  cargar();
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b || b.disabled || ocupado) return;
  if (b.id === "limpio") {
    if (!limpioActivo && !confirm("¿Activar Modo limpio? Se cerrarán las apps indicadas. Guarda antes los cambios.")) return;
    accion("/api/optimizador/limpio", { activar: !limpioActivo, cerrar_ia: $("cerrar-ia").checked, limpiar: $("limpiar").checked },
      limpioActivo ? "Reabriendo tus apps…" : "Cerrando todo… (si una app pregunta por cambios sin guardar, contéstale)").then(cargarLimpio);
  } else if (b.id === "esenciales") {
    accion("/api/optimizador/esenciales", {}, "Abriendo la isla, la barra y los servicios…").then(cargarLimpio);
  } else if (b.id === "solo-limpiar") {
    if (!confirm("¿Limpiar y ordenar los archivos? Los restos de descargas y duplicados irán a la Papelera.")) return;
    accion("/api/optimizador/limpieza", {}, "Limpiando y ordenando en segundo plano…").then(cargarLimpio);
  } else if (b.id === "todo" && confirm("¿Aplicar todos los ajustes recomendados?")) accion("/api/optimizador/todo", {}, "Aplicando todo lo recomendado…");
  else if (b.dataset.aplicar && confirm("¿Aplicar este ajuste?")) accion("/api/optimizador/aplicar", { id: b.dataset.aplicar }, "Aplicando…");
  else if (b.dataset.deshacer && confirm("¿Deshacer este ajuste?")) accion("/api/optimizador/deshacer", { id: b.dataset.deshacer }, "Deshaciendo…");
  else if (b.dataset.soltar && confirm("¿Reanudar este proceso?")) accion("/api/optimizador/soltar", { pid: Number(b.dataset.soltar) }, "Soltando…");
});

$("cerrar-ia").addEventListener("change", cargarLimpio);
cargar();
cargarLimpio();
setInterval(() => { if (document.visibilityState === "visible") { cargar(); cargarLimpio(); } }, 8000);

document.addEventListener("DOMContentLoaded", () => {
  const enlaces = [...document.querySelectorAll(".marco-nav a")];
  function marcarSeccion() {
    const destino = enlaces.find(enlace => enlace.hash === location.hash) || enlaces[0];
    for (const enlace of enlaces) {
      if (enlace === destino) enlace.setAttribute("aria-current", "location");
      else enlace.removeAttribute("aria-current");
    }
  }
  window.addEventListener("hashchange", marcarSeccion);
  marcarSeccion();
  window.MakoyEco?.add([
    ...enlaces.map(enlace => ({t: enlace.textContent.trim(), g: "Optimizador", href: enlace.href})),
    {t: "Aplicar recomendaciones", run() { $("todo").click(); }},
  ]);
});
