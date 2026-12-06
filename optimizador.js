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
  const carga = g.nucleos ? Math.round((g.carga / g.nucleos) * 100) : null;
  const stats = [
    ["Carga de CPU", carga == null ? "—" : carga + " %", carga > 60],
    ["Swap usado", g.swap_mb == null ? "—" : gb(g.swap_mb * 1e6), g.swap_mb > 1000],
    ["Memoria libre", (g.memoria_libre_pct ?? "—") + " %", g.memoria_libre_pct < 25],
    ["Temperatura", g.termico === "normal" ? "Normal" : "Limitando", g.termico !== "normal"],
    ["Libre en el Mac", g.disco ? gb(g.disco.libre) : "—", g.disco && g.disco.libre < 30e9],
    ["Libre en EXT", g.ext ? gb(g.ext.libre) : "No conectado", !g.ext],
  ];
  $("stats").innerHTML = stats.map(([t, v, mal]) => `<div class="stat${mal ? " mal" : ""}"><span class="muted">${t}</span><b>${esc(v)}</b></div>`).join("");
  $("procs").innerHTML = g.top.slice(0, 6).map((p) =>
    `<tr><td>${esc(p.nombre)}</td><td class="n">${p.cpu.toFixed(0)} % CPU</td><td class="n">${gb(p.ram)}</td></tr>`).join("");
  $("frenados").innerHTML = d.frenados.length ? `<p><b>Frenados por el vigilante:</b></p>` + d.frenados.map((f) =>
    `<div class="bar"><span class="grow">${esc(f.nombre)} (${f.pid})</span><button data-soltar="${f.pid}">Soltar</button></div>`).join("") : "";

  const capas = {};
  for (const a of d.acciones) (capas[a.capa] ||= []).push(a);
  $("acciones").innerHTML = Object.entries(capas).map(([capa, lista]) => `<div class="capa"><h3>${esc(capa)}</h3>` + lista.map((a) => {
    let derecha;
    if (a.manual) derecha = "";
    else if (a.tarea && !a.tarea.fin) derecha = `<span class="muted">${esc(a.tarea.fase)}</span>`;
    else derecha = a.aplicada ? `<button data-deshacer="${esc(a.id)}">Deshacer</button>` : `<button data-aplicar="${esc(a.id)}">Aplicar</button>`;
    const tags = (a.aplicada ? '<span class="tag ok">Aplicado</span>' : "") + (a.recomendado && !a.aplicada ? '<span class="tag">Recomendado</span>' : "") +
      (a.tam ? `<span class="tag">${gb(a.tam)}</span>` : "");
    const extra = a.manual ? `<br><code>${esc(a.comando)}</code><p>Para deshacer: ${esc(a.deshacer_cmd)}</p>` : "";
    const err = a.tarea && a.tarea.error ? `<p class="error">${esc(a.tarea.error)}</p>` : "";
    return `<div class="acc"><div class="grow"><b>${esc(a.titulo)}</b>${tags}<p>${esc(a.detalle)}</p>${extra}${err}</div>${derecha}</div>`;
  }).join("") + "</div>").join("");
  $("registro").textContent = d.registro.join("\n") || "Sin cambios todavía.";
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
    if (r.saltadas) aviso(`Hecho: ${r.hechas.length} cambios. Pendientes: ${r.saltadas.map((s) => s.motivo).join(" · ") || "ninguno"}`);
    else aviso("Hecho.");
  } catch (e) { aviso(e.message, true); }
  ocupado = false;
  cargar();
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b || b.disabled) return;
  if (b.id === "todo") accion("/api/optimizador/todo", {}, "Aplicando todo lo recomendado…");
  else if (b.dataset.aplicar) accion("/api/optimizador/aplicar", { id: b.dataset.aplicar }, "Aplicando…");
  else if (b.dataset.deshacer) accion("/api/optimizador/deshacer", { id: b.dataset.deshacer }, "Deshaciendo…");
  else if (b.dataset.soltar) accion("/api/optimizador/soltar", { pid: Number(b.dataset.soltar) }, "Soltando…");
});

cargar();
setInterval(() => { if (document.visibilityState === "visible") cargar(); }, 8000);
