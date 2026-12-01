/* Vistas de mantenimiento de Bóveda. */
import {api, bytes, esc, percent, status} from "./apps_sueltas.js";

const macT = s => s == null ? "—" : s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
const macRing = (pct, label, sub, warn) => { const r = 26, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0));
  return `<div class="mc-ring"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" class="mc-tr"/>
    <circle cx="32" cy="32" r="${r}" class="mc-fg${warn ? " warn" : ""}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p / 100)}"/></svg>
    <b>${pct == null ? "—" : Math.round(p) + "%"}</b><span>${label}</span><small class="muted">${sub}</small></div>`; };
const macDiskRing = (t, d) => d ? macRing(d.usado / d.total * 100, t, `${bytes(d.libre)} libres`, d.libre / d.total < .1) : macRing(null, t, "No conectado");
let macPend;
let macUltimo;
let openView;

export function openMaintenance(view, root, navigate) {
  openView = navigate;
  if (view === "resumen") return resumen(root);
  if (view === "terminal") return terminal(root);
  return sistema(root);
}

function macIr(view, command) {
  if (view === "juegos") {
    location.href = "/app/juegos";
    return;
  }
  macPend = command;
  openView(view === "archivos" ? "ext" : view);
}
const macRecs = recs => recs.length ? `<div class="mc-recs">${recs.map((r, i) => `<div class="mc-rec ${r.nivel}">
    <span class="grow"><b>${esc(r.texto)}</b><br><small class="muted">${esc(r.detalle)}</small></span>
    ${r.tipo ? `<button class="ghost" data-rec="${i}">${r.tipo === "comando" ? "Ejecutar" : r.tipo === "vista" ? "Ir" : "Hacer"}</button>` : ""}</div>`).join("")}</div>` : "";
const macRecBind = (root, recs, after) => root.querySelectorAll("[data-rec]").forEach(b => b.onclick = async () => {
  const r = recs[+b.dataset.rec];
  if (r.tipo === "comando") return macIr("terminal", r.destino);
  if (r.tipo === "vista") return macIr(r.destino);
  b.disabled = true;
  try {
    if (r.destino === "modo_off") await api("/api/mac/modo-juego", {activar: false});
    else await api("/api/mac/accion", {accion: r.destino});
    status("Hecho");
  } catch (error) { status(error.message, true); }
  if (root.isConnected) after();
});

async function resumen(root) {
  const [d, commands, cleanup] = await Promise.all([
    api("/api/mac/resumen"),
    api("/api/mac/cmd").catch(() => ({recomendaciones: []})),
    api("/api/mac/limpieza").catch(error => ({items: [], error: error.message})),
  ]);
  if (!root.isConnected) return;
  const recs = commands.recomendaciones.filter(r => r.nivel !== "siguiente").slice(0, 3);
  const memory = d.memoria;
  root.innerHTML = `<div class="panel"><h2>Estado del Mac</h2>
    <div class="mc-rings">${macDiskRing("Mac", d.mac)}${macDiskRing("EXT", d.ext)}
    ${memory ? macRing((1 - memory.disponible / memory.total) * 100, "RAM", `${bytes(memory.disponible)} libres`, memory.disponible < 1024 ** 3 * .8) : ""}
    ${d.cpu ? macRing(d.cpu.pct, "CPU", `carga ${esc(String(d.cpu.carga).replace(".", ","))}`, d.cpu.pct > 90) : ""}</div>
    <p class="muted">${[
      d.bateria && `${d.bateria.corriente ? "Cargando" : "Batería"} ${d.bateria.pct}%`,
      d.arranque && `Encendido hace ${macT(Math.round(Date.now() / 1000 - d.arranque))}`,
      d.despierto && "Se mantiene despierto",
      d.moviendo && `${d.moviendo} moviéndose a Bandeja`,
    ].filter(Boolean).join(" · ")}</p></div>
    ${recs.length ? `<div class="panel"><h2>Recomendaciones</h2>${macRecs(recs)}</div>` : ""}
    <div class="panel"><h2>Limpieza de Documentos</h2>
      <p class="muted">${cleanup.error ? esc(cleanup.error) : cleanup.corriendo ? "En marcha" : cleanup.terminado ? "Terminada" : cleanup.items.length ? "Parada" : "Sin actividad de limpieza."}</p>
      ${cleanup.items.length ? `<ul>${cleanup.items.map(item => `<li>${esc(item.nombre)} · ${item.estado === "hecho" ? "Hecho" : item.estado === "fallo" ? "Error · no se borró nada" : "Pendiente"}</li>`).join("")}</ul>` : ""}
      ${cleanup.df ? `<pre>${esc(cleanup.df)}</pre>` : ""}</div>`;
  macRecBind(root, recs, () => resumen(root).catch(error => status(error.message, true)));
}

/* ---------- Terminal: comandos con botón, salida en directo y qué hacer después ---------- */
const terminal = async v => {
  const $ = selector => v.querySelector(selector);
  v.innerHTML = `<div class="panel" id="tmRecC"><b>Siguiente paso</b><div id="tmRec"><p class="muted">Cargando…</p></div></div>
    <div class="panel tm-con" id="tmCon" hidden><div class="tm-h"><b id="tmT"></b><small class="muted" id="tmS"></small><button class="ghost" id="tmStop" hidden>Parar</button><button class="ghost" id="tmX" aria-label="Cerrar consola">✕</button></div>
      <pre class="tm-out" id="tmOut"></pre></div>
    <div id="tmCmds"></div>`;
  let run = null, desde = 0, pTimer;
  const pending = macPend;
  macPend = null;
  const recs = async () => {
    try { const d = await api("/api/mac/cmd" + (macUltimo ? "?ultimo=" + encodeURIComponent(macUltimo) : ""));
      $("#tmRec").innerHTML = macRecs(d.recomendaciones) || `<p class="muted" style="margin:6px 0 0">Todo en orden. No hay nada urgente.</p>`;
      macRecBind($("#tmRec"), d.recomendaciones, recs);
      return d;
    } catch (e) { $("#tmRec").innerHTML = `<p class="muted">${esc(e.message)}</p>`; return {comandos: []}; }
  };
  const poll = async () => {
    clearTimeout(pTimer); if (!run || !v.isConnected || !$("#tmOut")) return;
    const runId = run;
    try { const r = await api(`/api/mac/cmd/run/${runId}?desde=${desde}`), out = $("#tmOut");
      if (!v.isConnected || run !== runId) return;
      const abajo = out.scrollTop + out.clientHeight >= out.scrollHeight - 30;
      if (r.salida.length) { out.textContent += (out.textContent ? "\n" : "") + r.salida.join("\n"); desde = r.total; }
      if (abajo) out.scrollTop = out.scrollHeight;
      const seg = (r.fin || Math.floor(Date.now() / 1000)) - r.inicio;
      $("#tmS").textContent = r.estado === "corriendo" ? `Ejecutando… ${macT(seg)}` : r.estado === "hecho" ? `✓ Terminado en ${macT(seg)}` : r.estado === "parado" ? "Parado" : `Terminó con error (${r.codigo})`;
      $("#tmS").className = "muted tm-" + r.estado; $("#tmStop").hidden = r.estado !== "corriendo";
      if (r.estado === "corriendo") pTimer = setTimeout(poll, 700); else { macUltimo = r.cid; recs(); }
    } catch (e) { if (v.isConnected && run === runId) $("#tmS").textContent = e.message; }
  };
  const lanzar = async (c) => {
    if (!v.isConnected) return;
    if (c.confirmar && !confirm(c.confirmar)) return;
    try { const r = await api("/api/mac/cmd/" + encodeURIComponent(c.id), {});
      if (!v.isConnected) return;
      run = r.id; desde = 0; $("#tmCon").hidden = false; $("#tmT").textContent = c.titulo; $("#tmOut").textContent = "";
      $("#tmCon").scrollIntoView({behavior: "smooth", block: "start"}); poll();
    } catch (e) { status(e.message, true); }
  };
  $("#tmX").onclick = () => { $("#tmCon").hidden = true; run = null; clearTimeout(pTimer); };
  $("#tmStop").onclick = () => run && api(`/api/mac/cmd/run/${run}/parar`, {}).catch(e => status(e.message, true));
  const d = await recs();
  if (!v.isConnected) return;
  const cats = [...new Set(d.comandos.map(c => c.categoria))];
  $("#tmCmds").innerHTML = cats.map(cat => `<div class="panel"><b>${esc(cat)}</b><div class="mc-acts" style="margin-top:10px">${d.comandos.filter(c => c.categoria === cat).map(c =>
    `<button class="ghost" data-cmd="${esc(c.id)}"><b>${esc(c.titulo)}</b><small>${esc(c.descripcion)}</small></button>`).join("")}</div></div>`).join("")
    + `<p class="muted" style="margin:0 4px 16px">Para añadir tus propios scripts, edítalos en el Mac en Documentos › Makoy › comandos.json. Desde la app solo se ejecutan, nunca se escriben.</p>`;
  v.querySelectorAll("[data-cmd]").forEach(b => b.onclick = () => lanzar(d.comandos.find(c => c.id === b.dataset.cmd)));
  if (pending) { const c = d.comandos.find(x => x.id === pending); if (c) lanzar(c); }
};

const sistema = v => {
  v.innerHTML = `<div class="panel"><b>Acciones rápidas</b><div class="mc-acts" id="mcA" style="margin-top:10px"><p class="muted">Cargando…</p></div></div>
    <div class="panel"><b>Apps abiertas</b><div id="mcApps" style="margin-top:8px"><p class="muted">Cargando…</p></div></div>
    <div class="panel"><b>Liberar espacio del Mac</b><p class="muted" style="margin:4px 0 8px">Quita la copia local de una carpeta de Documentos. No borra nada: sigue en iCloud y se baja al abrirla.</p>
      <button class="ghost" id="macEspB">Ver qué ocupa</button><div id="macEsp"></div></div>`;
  const $ = q => v.querySelector(q);
  const acc = (accion, valor) => api("/api/mac/accion", {accion, valor});
  const acciones = async () => {
    const d = await api("/api/mac/resumen").catch(() => ({}));
    $("#mcA").innerHTML = `<button class="ghost" data-a="pantalla_off"><b>Apagar pantalla</b><small>El Mac sigue trabajando</small></button>
      <button class="ghost${d.despierto ? " on" : ""}" data-a="despierto"><b>${d.despierto ? "Despierto ✓" : "Mantener despierto"}</b><small>${d.despierto ? "Toca para quitarlo" : "No se dormirá hasta quitarlo"}</small></button>
      <button class="ghost" data-a="abrir_bandeja"><b>Abrir la Bandeja</b><small>En el Finder del Mac</small></button>
      <button class="ghost" data-a="expulsar_ext"><b>Expulsar EXT</b><small>Solo si nada lo usa</small></button>`;
    v.querySelectorAll("[data-a]").forEach(b => b.onclick = async () => {
      const a = b.dataset.a;
      if (a === "expulsar_ext" && !confirm("¿Expulsar el disco EXT? Makoy dejará de verlo hasta que lo vuelvas a conectar.")) return;
      b.disabled = true;
      try { await acc(a); status({pantalla_off: "Pantalla apagada", despierto: "Hecho", abrir_bandeja: "Abierta en el Mac", expulsar_ext: "EXT expulsado: ya puedes desconectarlo"}[a]); acciones(); }
      catch (e) { status(e.message, true); b.disabled = false; } });
  };
  const apps = async () => {
    if (!v.isConnected) return;
    try { const as = await api("/api/mac/apps");
      $("#mcApps").innerHTML = as.map(a => `<div class="row"><span class="grow">${esc(a.nombre)}</span>${a.protegida ? `<small class="muted">Del sistema</small>` : `<button class="ghost" data-q="${esc(a.nombre)}">Cerrar</button>`}</div>`).join("") || `<p class="muted">Ninguna</p>`;
      v.querySelectorAll("[data-q]").forEach(b => b.onclick = async () => { b.disabled = true; b.textContent = "Cerrando…";
        try { await acc("cerrar_app", b.dataset.q); status(`${b.dataset.q} cerrada`); setTimeout(apps, 1200); } catch (e) { status(e.message, true); b.disabled = false; b.textContent = "Cerrar"; } });
    } catch (e) { $("#mcApps").innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  };
  const espacio = async () => {
    $("#macEsp").innerHTML = `<p class="muted">Midiendo… (puede tardar un poco)</p>`;
    try { const d = await api("/api/mac/espacio"), max = Math.max(1, ...d.carpetas.map(c => c.local || 0));
      $("#macEsp").innerHTML = (d.bloqueado ? `<p class="muted">Ahora corre ${esc(d.bloqueado)}: espera a que termine para liberar.</p>` : "")
        + d.carpetas.filter(c => c.local > 1024 ** 2).map(c => `<div class="row" style="flex-wrap:wrap"><span class="grow"><b>${esc(c.nombre)}</b></span><small class="muted">${bytes(c.local)}</small>
          ${c.local > 50 * 1024 ** 2 && !d.bloqueado && !c.protegida ? `<button class="ghost" data-ev="${esc(c.nombre)}">Liberar</button>` : c.protegida ? `<small class="muted">Protegida</small>` : ""}
          <progress style="width:100%" max="100" value="${percent(c.local, max)}" aria-label="Espacio de ${esc(c.nombre)}"></progress></div>`).join("");
      v.querySelectorAll("[data-ev]").forEach(b => b.onclick = async () => {
        if (!confirm(`¿Quitar la copia local de «${b.dataset.ev}»? Seguirá en iCloud.`)) return;
        b.disabled = true; b.textContent = "Liberando…";
        try { await api("/api/mac/liberar", {ruta: b.dataset.ev}); status("Liberado"); espacio(); }
        catch (e) { status("No se ha liberado: " + e.message, true); b.disabled = false; b.textContent = "Liberar"; } });
    } catch (e) { $("#macEsp").innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  };
  $("#macEspB").onclick = espacio;
  acciones(); apps();
};
