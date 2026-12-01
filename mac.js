/* Mac: resumen, juegos, archivos del EXT y sistema (solo Álvaro) */
const macB = n => n == null ? "—" : n < 1024 ** 3 ? (n / 1024 ** 2).toFixed(n < 1024 ** 2 * 10 ? 1 : 0).replace(".", ",") + " MB" : (n / 1024 ** 3).toFixed(1).replace(".", ",") + " GB";
const macT = s => s == null ? "—" : s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
const macRing = (pct, label, sub, warn) => { const r = 26, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0));
  return `<div class="mc-ring"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" class="mc-tr"/>
    <circle cx="32" cy="32" r="${r}" class="mc-fg${warn ? " warn" : ""}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p / 100)}"/></svg>
    <b>${pct == null ? "—" : Math.round(p) + "%"}</b><span>${label}</span><small class="meta">${sub}</small></div>`; };
const macDiskRing = (t, d) => d ? macRing(d.usado / d.total * 100, t, `${macB(d.libre)} libres`, d.libre / d.total < .1) : macRing(null, t, "No conectado");
const macBuild = c => `<div class="mc-build">
    <div class="mc-bh"><b>${esc(c.juego)}</b><small class="meta">${c.paso ? `Paso ${c.paso} de ${c.pasos}` : "Empezando"}</small></div>
    <div class="mc-steps">${c.pasos ? Array.from({length: c.pasos}, (_, i) => `<i class="${i + 1 < c.paso ? "ok" : i + 1 === c.paso ? "on" : ""}"></i>`).join("") : ""}</div>
    <p class="mc-fase">${esc(c.fase || "Preparando")}${c.pct_paso != null ? ` · ${c.pct_paso}%` : ""}</p>
    <small class="meta">${c.eta_s != null ? `Quedan ~${macT(c.eta_s)} en este paso · ` : c.en_fase_s != null ? `${macT(c.en_fase_s)} en este paso · ` : ""}${macT(c.total_s)} en total</small>
    <details><summary class="meta">Detalle</summary><pre class="mc-pre">${esc(c.lineas.join("\n"))}</pre></details></div>`;
let macRuta = "", macVista = "resumen", macTimer;
try { macVista = localStorage.getItem("macVista") || "resumen"; if (macVista === "sistema") macVista = "terminal"; } catch {}
let macPend = null, macUltimo = null;
const macIr = (vista, cmd = null) => { macVista = vista; macPend = cmd; try { localStorage.setItem("macVista", vista); } catch {}
  const s = document.querySelector("#tab-mac"); if (!s || s.hidden) go("mac"); else MODULES.mac(s); };
const macRecs = recs => recs.length ? `<div class="mc-recs">${recs.map((r, i) => `<div class="mc-rec ${r.nivel}">
    <span class="grow"><b>${esc(r.texto)}</b><br><small class="meta">${esc(r.detalle)}</small></span>
    ${r.tipo ? `<button class="ghost" data-rec="${i}">${r.tipo === "comando" ? "Ejecutar" : r.tipo === "vista" ? "Ir" : "Hacer"}</button>` : ""}</div>`).join("")}</div>` : "";
const macRecBind = (root, recs, after) => root.querySelectorAll("[data-rec]").forEach(b => b.onclick = async ev => {
  ev.stopPropagation(); const r = recs[+b.dataset.rec];
  if (r.tipo === "comando") return macIr("terminal", r.destino);
  if (r.tipo === "vista") return macIr(r.destino);
  b.disabled = true;
  try { if (r.destino === "modo_off") await esApi("/api/mac/modo-juego", {method: "POST", body: {activar: false}});
    else await esApi("/api/mac/accion", {method: "POST", body: {accion: r.destino}}); toast("Hecho"); } catch (e) { toast(e.message, 6000); }
  after && after(); });

(() => { const st = document.createElement("style"); st.textContent = `
.mc-seg{display:flex;margin:0 0 14px;width:100%}.mc-seg button{flex:1}
.mc-rings{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;text-align:center}
.mc-ring{display:flex;flex-direction:column;align-items:center;gap:2px;position:relative;min-width:0}
.mc-ring svg{width:64px;height:64px;transform:rotate(-90deg)}.mc-ring circle{fill:none;stroke-width:6}
.mc-tr{stroke:var(--soft)}.mc-fg{stroke:var(--accent);stroke-linecap:round;transition:stroke-dashoffset .6s var(--ease,ease)}.mc-fg.warn{stroke:#ff453a}
.mc-ring b{position:absolute;top:22px;font-size:13px}.mc-ring span{font-size:13px;font-weight:600}.mc-ring small{font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.mc-hero{display:flex;align-items:center;gap:12px}.mc-hero .grow{flex:1;min-width:0}
.mc-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#30d158;margin-right:6px;box-shadow:0 0 0 4px rgba(48,209,88,.18)}
.mc-build{padding:12px 0;border-top:.5px solid var(--line)}.mc-build:first-of-type{border-top:0;padding-top:4px}
.mc-bh{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.mc-steps{display:flex;gap:4px;margin:10px 0 8px}.mc-steps i{flex:1;height:5px;border-radius:3px;background:var(--soft)}
.mc-steps i.ok{background:var(--accent)}.mc-steps i.on{background:linear-gradient(90deg,var(--accent),var(--soft));animation:mcp 1.6s ease-in-out infinite alternate}
@keyframes mcp{from{opacity:.55}to{opacity:1}}
.mc-fase{margin:0 0 2px;font-weight:600}.mc-pre{white-space:pre-wrap;font-size:11.5px;max-height:200px;overflow:auto;margin:6px 0 0}
.mc-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.mc-chips span{background:var(--soft);border-radius:20px;padding:5px 10px;font-size:12.5px}
.mc-games{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.mc-game{background:var(--soft);border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:10px;min-height:120px}
.mc-game b{font-size:14px;line-height:1.25;flex:1}.mc-game .acts{display:flex;gap:6px}.mc-game .acts button{flex:1;padding:8px 6px!important;font-size:13px!important}
.mc-acts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.mc-acts button{display:flex;flex-direction:column;align-items:flex-start;gap:3px;text-align:left;padding:12px!important;border-radius:12px!important;white-space:normal}
.mc-acts button small{color:var(--mute);font-weight:500;font-size:12px}
.mc-acts button.on{outline:2px solid var(--accent)}
.mc-recs{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.mc-rec{display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:12px;background:var(--soft);border-left:3px solid var(--mute)}
.mc-rec.alta{border-left-color:#ff453a}.mc-rec.media{border-left-color:#ff9f0a}.mc-rec.siguiente{border-left-color:var(--accent)}.mc-rec.info{border-left-color:#64d2ff}
.mc-rec .grow{flex:1;min-width:0}html body .mc-rec button{flex-shrink:0;background:var(--card)!important;border-radius:20px!important;padding:7px 14px!important;font-size:13px!important}
.tm-con{background:#0b0b0d!important;color:#e6e6e6}.tm-h{display:flex;align-items:center;gap:8px}.tm-h b{flex:1;min-width:0;color:#fff}html body .tm-h button{padding:6px 12px!important}
.tm-out{font:11.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre;overflow-x:auto;-webkit-overflow-scrolling:touch;max-height:340px;min-height:80px;overflow:auto;margin:10px 0 0;color:#d6d6d6}
.tm-hecho{color:#30d158!important}.tm-error{color:#ff453a!important}
.tm-more summary{cursor:pointer;list-style:none}.tm-more summary::-webkit-details-marker{display:none}.tm-more[open] summary{margin-bottom:10px}
.tm-more .card{box-shadow:none;padding:12px 0;margin:0;background:transparent}
@media (max-width:420px){.mc-rings{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:14px}}
`; document.head.appendChild(st); })();

MODULES.mac = async el => {
  const vistas = [["resumen", "Resumen"], ["juegos", "Juegos"], ["archivos", "Archivos"], ["terminal", "Terminal"]];
  el.innerHTML = `<div class="seg mc-seg" role="tablist">${vistas.map(([k, l]) => `<button role="tab" data-v="${k}" class="${k === macVista ? "on" : ""}">${l}</button>`).join("")}</div><div id="macV"></div>`;
  el.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { macVista = b.dataset.v; try { localStorage.setItem("macVista", macVista); } catch {}
    el.querySelectorAll("[data-v]").forEach(x => x.classList.toggle("on", x === b)); pintar(); });
  clearTimeout(macTimer);
  const viva = () => el.isConnected && !el.hidden;
  const pintar = () => { clearTimeout(macTimer); (({resumen, juegos, archivos, terminal})[macVista] || resumen)(); };

  /* ---------- Resumen ---------- */
  const resumen = async () => {
    const v = $("#macV"); if (macVista !== "resumen" || !v?.isConnected) return;
    if (!v.querySelector("#mcRes")) v.innerHTML = `<div id="mcRes"><div class="card"><p class="meta">Cargando…</p></div></div>`;
    try {
      const [d, m, g, cm, lp] = await Promise.all([esApi("/api/mac/resumen"), esApi("/api/mac/modo-juego"), esApi("/api/mac/estado"), esApi("/api/mac/cmd").catch(() => ({recomendaciones: []})), esApi("/api/mac/limpieza").catch(() => null)]);
      if (macVista !== "resumen") return;
      const recs = cm.recomendaciones.filter(r => r.nivel !== "siguiente").slice(0, 3);
      const mem = d.memoria, gs = g.gestor_estado || {}, otros = g.procesos.filter(p => p.nombre !== "build_ipa_from_nsp.py");
      $("#mcRes").innerHTML = `${recs.length ? `<div class="card"><b>Ahora te recomiendo</b>${macRecs(recs)}</div>` : ""}
      <div class="card"><div class="mc-hero"><span class="grow"><b>${m.activo ? `<span class="mc-dot"></span>Modo juego activo` : "Modo juego"}</b><br>
        <small class="meta">${m.activo ? `Cerradas: ${esc((m.cerradas || []).join(", ") || "ninguna")}${(m.pausados || []).length ? " · compilación en pausa" : ""}${m.descargas_pausadas ? " · descargas en pausa" : ""}` : "Ejecuta modo_juego.sh, pausa compilaciones y descargas y deja la RAM al juego"}</small></span>
        <button id="mcModo"${m.activo ? ' class="ghost"' : ""}>${m.activo ? "Salir" : "Activar"}</button></div>
        ${m.activo ? `<p class="hint" style="margin:10px 0 0">«Salir» lo reanuda todo: compilaciones, descargas y las apps cerradas.</p>` : ""}</div>
      <div class="card"><div class="mc-rings">${macDiskRing("Mac", d.mac)}${macDiskRing("EXT", d.ext)}
        ${mem ? macRing((1 - mem.disponible / mem.total) * 100, "RAM", `${macB(mem.disponible)} libres`, mem.disponible < 1024 ** 3 * .8) : ""}
        ${d.cpu ? macRing(d.cpu.pct, "CPU", `carga ${String(d.cpu.carga).replace(".", ",")}`, d.cpu.pct > 90) : ""}</div>
        <div class="mc-chips">${d.bateria ? `<span>${d.bateria.corriente ? "⚡︎" : "🔋"} ${d.bateria.pct}%</span>` : ""}${d.arranque ? `<span>Encendido hace ${macT(Math.round(Date.now() / 1000 - d.arranque))}</span>` : ""}
          ${d.despierto ? "<span>Se mantiene despierto</span>" : ""}${d.moviendo ? `<span>${d.moviendo} moviéndose</span>` : ""}</div></div>
      <div class="card"><b>Compilaciones</b>${d.compilaciones.length ? d.compilaciones.map(macBuild).join("") : `<p class="meta" style="margin:6px 0 0">Ninguna en marcha.</p>`}</div>
      ${lp && lp.items.length ? `<div class="card"><div class="mc-bh"><b>Limpieza de Documentos</b><small class="meta">${lp.corriendo ? "En marcha" : lp.terminado ? "✓ Terminada" : "Parada"}</small></div>
        <div class="mc-steps">${lp.items.map(i => `<i class="${i.estado === "hecho" ? "ok" : i.estado === "fallo" ? "bad" : lp.corriendo && i === lp.items.at(-1) ? "on" : ""}" title="${esc(i.nombre)}"></i>`).join("")}</div>
        <div class="mc-chips">${lp.items.map(i => `<span>${i.estado === "hecho" ? "✓" : i.estado === "fallo" ? "⚠︎" : "…"} ${esc(i.nombre)}${i.estado === "fallo" ? " · no se borró nada" : ""}</span>`).join("")}</div>
        ${lp.df ? `<small class="meta" style="display:block;margin-top:8px">${esc(lp.df.replace(/\s+/g, " "))}</small>` : ""}</div>` : ""}
      <div class="card"><b>Gestor de juegos</b>
        <div class="mc-chips"><span>${otros.some(p => p.nombre === "gestor_juegos.py") ? "● En marcha" : "○ Parado"}</span><span>Pendientes ${(gs.pendientes || []).length}</span><span>Hechos ${Object.keys(gs.hechos || {}).length}</span><span>Con problemas ${Object.keys(gs.malos || {}).length}</span>
          ${otros.filter(p => p.nombre !== "gestor_juegos.py").map(p => `<span>${esc(p.nombre)} · ${esc(p.tiempo)}</span>`).join("")}</div>
        <details style="margin-top:10px"><summary class="meta">Registro</summary><pre class="mc-pre">${esc(g.gestor_log.join("\n") || "Vacío")}</pre></details></div>`;
      macRecBind($("#mcRes"), recs, resumen);
      $("#mcModo").onclick = async ev => { ev.target.disabled = true; ev.target.textContent = m.activo ? "Saliendo…" : "Activando…";
        try { await esApi("/api/mac/modo-juego", {method: "POST", body: {activar: !m.activo, pausar: true}}); toast(m.activo ? "Modo juego desactivado" : "Modo juego activado"); }
        catch (e) { toast(e.message, 6000); } resumen(); };
    } catch (e) { $("#mcRes").innerHTML = `<div class="card"><p class="meta">No se ha podido leer el Mac: ${esc(e.message)}</p><button class="ghost" onclick="MODULES.mac(this.closest('section'))">Reintentar</button></div>`; }
    if (viva() && macVista === "resumen") macTimer = setTimeout(resumen, 15000);
  };

  /* ---------- Juegos: abrir/cerrar, FPS, ajustes, compilaciones y gestor ---------- */
  const jgHoras = s => { s = s || 0; if (s < 60) return "0 min"; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h} h ${m} min` : `${m} min`; };
  const juegos = async () => {
    const v = $("#macV"); if (macVista !== "juegos" || !v?.isConnected) return;
    if (!v.querySelector("#mcJ")) v.innerHTML = `<div class="card"><b>Juegos</b><div id="mcJ" style="margin-top:10px"><p class="meta">Cargando…</p></div></div>
      <div class="card" id="mcG"><b>Compilaciones y gestor</b><p class="meta">Cargando…</p></div>`;
    try {
      const [js, g] = await Promise.all([esApi("/api/mac/juegos2"), esApi("/api/mac/gestor")]);
      if (macVista !== "juegos" || !$("#mcJ")) return;
      const abiertos = new Set([...v.querySelectorAll("details.jg-aj[open]")].map(x => x.dataset.r));
      $("#mcJ").innerHTML = js.length ? `<div class="jg-list">${js.map(j => { const a = j.ajustes || {};
        return `<div class="jg ${j.abierto ? "on" : ""}">
          <div class="jg-top"><span class="grow"><b>${esc(j.nombre)}</b><br><small class="meta">⏱ ${jgHoras(j.segundos_jugados)} · ${j.abierto ? `<span class="mc-dot"></span>Abierto${j.tapada ? " · ventana tapada o pantalla apagada" : j.fps != null ? ` · <b class="jg-fps">${String(j.fps).replace(".", ",")} fps</b>` : " · arrancando"}` : j.compilando ? "Compilando…" : j.error ? "⚠︎ " + esc(j.error.slice(0, 80)) : j.log_at ? "Jugado " + new Date(j.log_at * 1000).toLocaleString("es-ES", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}) : "Sin jugar"}</small></span>
            ${j.abierto ? `<button class="ghost" data-jc="${esc(j.ruta)}" data-jid="${esc(j.id || "")}">Cerrar</button>` : j.compilando ? "" : `<button data-jp="${esc(j.ruta)}" data-jid="${esc(j.id || "")}" data-modo="1">Jugar</button><button class="ghost" data-jp="${esc(j.ruta)}" data-jid="${esc(j.id || "")}">Abrir</button>`}</div>
          ${j.id ? `<details class="jg-aj" data-r="${esc(j.ruta)}"${abiertos.has(j.ruta) ? " open" : ""}><summary class="meta">Ajustes · escala ${String(a.escala).replace(".", ",")} · ${a.fps} FPS · ${a.sobremesa ? "sobremesa" : "portátil"}${a.pantalla_completa ? " · pantalla completa" : ""}</summary>
            <div class="jg-form" data-r="${esc(j.ruta)}">
              <label>Escala <b data-ev>${String(a.escala).replace(".", ",")}</b><input type="range" min="0.5" max="1" step="0.05" value="${a.escala}" data-k="escala"></label>
              <div class="seg"><button data-k="fps" data-v="30" class="${a.fps === 30 ? "on" : ""}">30 FPS</button><button data-k="fps" data-v="60" class="${a.fps === 60 ? "on" : ""}">60 FPS</button></div>
              <div class="seg"><button data-k="sobremesa" data-v="0" class="${!a.sobremesa ? "on" : ""}">Portátil</button><button data-k="sobremesa" data-v="1" class="${a.sobremesa ? "on" : ""}">Sobremesa</button></div>
              <label class="jg-chk"><input type="checkbox" data-k="pantalla_completa"${a.pantalla_completa ? " checked" : ""}> Pantalla completa</label>
              <label class="jg-chk"><input type="checkbox" data-k="ver_fps"${a.ver_fps ? " checked" : ""}> Ver FPS en la isla del notch</label>
              <small class="meta">${j.abierto ? "Se aplica al volver a abrir el juego." : "Se guarda en su env.txt al momento."} Escala baja = más fluido; 1,0 = más nítido.</small></div></details>` : ""}</div>`; }).join("")}</div>
          <p class="hint">«Jugar» activa el modo juego (cierra apps de fondo y pausa compilaciones y descargas) y abre el juego.</p>`
        : `<p class="meta">No hay juegos compilados en ${esc("EXT/Juegos")}.</p>`;
      const comp = g.compilaciones;
      $("#mcG").innerHTML = `<div class="mc-bh"><b>Compilaciones y gestor</b><small class="meta">${g.corriendo ? "● Gestor en marcha" : "○ Gestor parado"}</small></div>
        ${comp.length ? comp.map(macBuild).join("") + `<div class="actions" style="margin-top:4px">${g.pausada ? `<button id="cpR">Reanudar compilación</button>` : `<button class="ghost" id="cpP">Pausar compilación</button>`}</div>${g.pausada ? `<p class="meta">⏸ En pausa: no gasta CPU. Nada se pierde.</p>` : ""}`
          : `<p class="meta" style="margin:6px 0 0">No se está compilando nada.</p>`}
        <div class="mc-chips">${g.pendientes.length ? `<span>En cola: ${g.pendientes.map(esc).join(", ")}</span>` : "<span>Cola vacía</span>"}${g.probar.length ? `<span>Por probar: ${g.probar.map(esc).join(", ")}</span>` : ""}${Object.keys(g.hechos).length ? `<span>Hechos: ${Object.keys(g.hechos).map(esc).join(", ")}</span>` : ""}</div>
        ${g.pruebas.length ? `<h4 class="org-h">Pruebas</h4><div class="list">${g.pruebas.slice(-4).reverse().map(l => `<div class="lrow"><small>${esc(l)}</small></div>`).join("")}</div>` : ""}
        ${g.avisos.length ? `<h4 class="org-h">Avisos</h4><div class="list">${g.avisos.slice(-5).reverse().map(l => `<div class="lrow"><small>${esc(l)}</small></div>`).join("")}</div>` : ""}
        <details style="margin-top:10px"><summary class="meta">Último estado de cada juego</summary><div class="list" style="margin-top:6px">${g.builds.map(b => `<div class="lrow"><span class="grow" style="min-width:0"><b>${esc(b.juego)}</b><br><small class="meta">${esc(b.ultima)}</small></span></div>`).join("")}</div></details>
        <details style="margin-top:6px"><summary class="meta">Registro del gestor</summary><pre class="mc-pre">${esc(g.log.join("\n"))}</pre></details>`;
      const post = (u, body) => esApi(u, {method: "POST", body});
      v.querySelectorAll("[data-jp]").forEach(b => b.onclick = async () => { const modo = !!b.dataset.modo; b.disabled = true; b.textContent = modo ? "Preparando…" : "Abriendo…";
        try { await post("/api/mac/abrir", {ruta: b.dataset.jp, id: b.dataset.jid || null, modo_juego: modo}); toast(modo ? "Modo juego activado. Abriendo…" : "Abriendo en el Mac…"); setTimeout(juegos, 2500); }
        catch (e) { toast("No se ha abierto: " + e.message, 6000); b.disabled = false; } });
      v.querySelectorAll("[data-jc]").forEach(b => b.onclick = async () => { if (!confirm("¿Cerrar el juego? Guarda antes la partida.")) return; b.disabled = true;
        try { await post("/api/mac/juego/cerrar", {ruta: b.dataset.jc, id: b.dataset.jid || null}); toast("Cerrando…"); setTimeout(juegos, 3000); } catch (e) { toast(e.message); b.disabled = false; } });
      v.querySelectorAll(".jg-form").forEach(f => { const r = f.dataset.r;
        const guardar = async body => { try { await post("/api/mac/juego/ajustes", {ruta: r, ...body}); toast("Ajuste guardado"); } catch (e) { toast(e.message, 6000); } };
        const rg = f.querySelector('[data-k="escala"]'); rg.oninput = () => f.querySelector("[data-ev]").textContent = String(rg.value).replace(".", ","); rg.onchange = () => guardar({escala: +rg.value});
        f.querySelectorAll(".seg button").forEach(b => b.onclick = () => { b.parentNode.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
          guardar(b.dataset.k === "fps" ? {fps: +b.dataset.v} : {sobremesa: b.dataset.v === "1"}); });
        f.querySelectorAll(".jg-chk input").forEach(c => c.onchange = () => guardar({[c.dataset.k]: c.checked})); });
      $("#cpP")?.addEventListener("click", async () => { try { await post("/api/mac/compilacion/pausar"); toast("Compilación en pausa"); } catch (e) { toast(e.message); } juegos(); });
      $("#cpR")?.addEventListener("click", async () => { try { await post("/api/mac/compilacion/reanudar"); toast("Compilación reanudada"); } catch (e) { toast(e.message); } juegos(); });
    } catch (e) { $("#mcJ").innerHTML = `<p class="meta">${esc(e.message)}</p>`; }
    if (viva() && macVista === "juegos" && !v.querySelector(".jg-form :focus")) macTimer = setTimeout(juegos, 5000);
  };

  /* ---------- Archivos del EXT ---------- */
  const archivos = () => {
    const v = $("#macV");
    v.innerHTML = `<div class="card" id="bjC"></div><div class="card" id="dlC"></div>
      <div class="card" id="macTarC" hidden><b>Moviendo a la Bandeja</b><div class="list" id="macTar" style="margin-top:8px"></div></div>
      <div class="card"><form id="macQ" style="display:flex;gap:8px"><input id="macQi" type="search" placeholder="Buscar en el EXT…" style="flex:1;min-width:0"><button>Buscar</button></form>
        <div id="macCrumb" class="meta" style="margin:12px 0 6px"></div><div class="list" id="macList"></div></div>
      <div class="card"><b>Traer del Mac</b><p class="meta" style="margin:4px 0 8px">Pega la ruta de un archivo de Descargas o del Escritorio y se mueve a la Bandeja con su progreso.</p>
        <div style="display:flex;gap:8px"><input id="macSrc" placeholder="~/Downloads/archivo.nsp" style="flex:1;min-width:0"><button id="macSrcB">Mover</button></div></div>
      <div class="card" id="orgC"></div>`;
    const fila = i => `<div class="lrow"><span class="grow" style="min-width:0">${i.dir ? `<a href="#" data-dir="${esc(i.ruta)}"><b>${esc(i.name)}</b></a>` : `<b>${esc(i.name)}</b>`}
        <br><small class="meta">${i.dir ? "Carpeta" : macB(i.size)}${macRuta === "" && !i.dir ? "" : " · " + esc(i.ruta)}</small></span>
        <button class="ghost" data-fi="${esc(i.ruta)}" title="Mostrar en Finder del Mac" aria-label="Mostrar ${esc(i.name)} en Finder">Finder</button>
        ${i.dir ? "" : `<button class="ghost" data-mv="${esc(i.ruta)}">A la Bandeja</button>`}</div>`;
    const pinta = (items, extra = "") => {
      $("#macList").innerHTML = (items.length ? items.map(fila).join("") : `<div class="lrow"><span class="meta">Nada por aquí</span></div>`) + extra;
      v.querySelectorAll("[data-dir]").forEach(a => a.onclick = ev => { ev.preventDefault(); abrir(a.dataset.dir); });
      v.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => mover(b.dataset.mv));
      v.querySelectorAll("[data-fi]").forEach(b => b.onclick = () => esApi("/api/mac/accion", {method: "POST", body: {accion: "finder", valor: b.dataset.fi}}).then(() => toast("Abierto en el Mac")).catch(e => toast(e.message)));
    };
    const abrir = async ruta => {
      $("#macList").innerHTML = `<p class="meta">Cargando…</p>`;
      try {
        const d = await esApi("/api/mac/archivos?ruta=" + encodeURIComponent(ruta)); macRuta = d.ruta;
        const parts = d.ruta ? d.ruta.split("/") : [];
        $("#macCrumb").innerHTML = [`<a href="#" data-c="">EXT</a>`, ...parts.map((p, i) => `<a href="#" data-c="${esc(parts.slice(0, i + 1).join("/"))}">${esc(p)}</a>`)].join(" › ");
        $("#macCrumb").querySelectorAll("[data-c]").forEach(a => a.onclick = ev => { ev.preventDefault(); abrir(a.dataset.c); });
        $("#macQi").placeholder = d.ruta ? `Buscar en ${parts.at(-1)}…` : "Buscar en el EXT…";
        pinta(d.items, d.total > d.items.length ? `<p class="meta">Mostrando ${d.items.length} de ${d.total}</p>` : "");
      } catch (e) { $("#macList").innerHTML = `<p class="meta">${esc(e.message)}</p>`; if (ruta) macRuta = ""; }
    };
    let tTimer;
    const tareas = async () => {
      clearTimeout(tTimer); if (!viva() || macVista !== "archivos") return;
      let ts = []; try { ts = await esApi("/api/mac/tareas"); } catch { return; }
      if (!$("#macTar")) return;
      $("#macTarC").hidden = !ts.length;
      $("#macTar").innerHTML = ts.map(t => { const pct = t.total ? Math.round(t.hecho / t.total * 100) : 0, s = Math.max(1, Date.now() / 1000 - t.inicio), vel = t.hecho / s;
        return `<div class="lrow" style="flex-wrap:wrap"><span class="grow" style="min-width:0"><b>${esc(t.nombre)}</b></span>
        <small class="meta">${t.estado === "hecho" ? "✓ En la Bandeja" : t.estado === "error" ? "Error: " + esc(t.error) : `${pct}% · ${macB(t.hecho)} de ${macB(t.total)} · ${macB(vel)}/s${vel > 0 ? ` · quedan ${macT(Math.round((t.total - t.hecho) / vel))}` : ""}`}</small>
        ${t.estado === "moviendo" ? `<div class="bar" style="flex-basis:100%;margin-top:4px"><i style="width:${pct}%"></i></div>` : ""}</div>`; }).join("");
      if (ts.some(t => t.estado === "moviendo")) tTimer = setTimeout(tareas, 1200);
    };
    const mover = async ruta => {
      if (!confirm(`¿Mover «${ruta.split("/").pop()}» a la Bandeja? El gestor lo ordenará solo.`)) return;
      try { await esApi("/api/mac/bandeja", {method: "POST", body: {ruta}}); toast("Moviendo a la Bandeja…"); tareas(); setTimeout(() => abrir(macRuta), 800); }
      catch (e) { toast("No se ha movido: " + e.message, 6000); }
    };
    $("#macSrcB").onclick = () => { const s = $("#macSrc").value.trim(); if (s) mover(s); };
    $("#macQ").onsubmit = async ev => {
      ev.preventDefault(); const q = $("#macQi").value.trim(); if (!q) return abrir(macRuta);
      $("#macList").innerHTML = `<p class="meta">Buscando… (el EXT va por USB 2.0, puede tardar)</p>`;
      try { const d = await esApi(`/api/mac/buscar?q=${encodeURIComponent(q)}&ruta=${encodeURIComponent(macRuta)}`);
        pinta(d.items, d.completo ? `<p class="meta">${d.items.length} resultados</p>` : `<p class="meta">Búsqueda cortada (6 s o 200 resultados): entra en una carpeta para afinar.</p>`); }
      catch (e) { $("#macList").innerHTML = `<p class="meta">${esc(e.message)}</p>`; }
    };
    abrir(macRuta); tareas(); macOrg($("#orgC")); macBandeja($("#bjC")); macDescargas($("#dlC"));
  };

  /* ---------- Terminal: comandos con botón, salida en directo y qué hacer después ---------- */
  const terminal = async () => {
    const v = $("#macV");
    v.innerHTML = `<div class="card" id="tmRecC"><b>Siguiente paso</b><div id="tmRec"><p class="meta">Cargando…</p></div></div>
      <div class="card tm-con" id="tmCon" hidden><div class="tm-h"><b id="tmT"></b><small class="meta" id="tmS"></small><button class="ghost" id="tmStop" hidden>Parar</button><button class="ghost" id="tmX" aria-label="Cerrar consola">✕</button></div>
        <pre class="tm-out" id="tmOut"></pre></div>
      <div id="tmCmds"></div>
      <details class="card tm-more"><summary><b>Más: acciones rápidas, apps abiertas y liberar espacio</b></summary><div id="tmSis"></div></details>`;
    let run = null, desde = 0, pTimer;
    const recs = async () => {
      try { const d = await esApi("/api/mac/cmd" + (macUltimo ? "?ultimo=" + encodeURIComponent(macUltimo) : ""));
        $("#tmRec").innerHTML = macRecs(d.recomendaciones) || `<p class="meta" style="margin:6px 0 0">Todo en orden. No hay nada urgente.</p>`;
        macRecBind($("#tmRec"), d.recomendaciones, recs);
        return d;
      } catch (e) { $("#tmRec").innerHTML = `<p class="meta">${esc(e.message)}</p>`; return {comandos: []}; }
    };
    const poll = async () => {
      clearTimeout(pTimer); if (!run || !$("#tmOut")) return;
      try { const r = await esApi(`/api/mac/cmd/run/${run}?desde=${desde}`), out = $("#tmOut");
        const abajo = out.scrollTop + out.clientHeight >= out.scrollHeight - 30;
        if (r.salida.length) { out.textContent += (out.textContent ? "\n" : "") + r.salida.join("\n"); desde = r.total; }
        if (abajo) out.scrollTop = out.scrollHeight;
        const seg = (r.fin || Math.floor(Date.now() / 1000)) - r.inicio;
        $("#tmS").textContent = r.estado === "corriendo" ? `Ejecutando… ${macT(seg)}` : r.estado === "hecho" ? `✓ Terminado en ${macT(seg)}` : r.estado === "parado" ? "Parado" : `Terminó con error (${r.codigo})`;
        $("#tmS").className = "meta tm-" + r.estado; $("#tmStop").hidden = r.estado !== "corriendo";
        if (r.estado === "corriendo") pTimer = setTimeout(poll, 700); else { macUltimo = r.cid; recs(); }
      } catch (e) { $("#tmS").textContent = e.message; }
    };
    const lanzar = async (c) => {
      if (c.confirmar && !confirm(c.confirmar)) return;
      try { const r = await esApi("/api/mac/cmd/" + encodeURIComponent(c.id), {method: "POST"});
        run = r.id; desde = 0; $("#tmCon").hidden = false; $("#tmT").textContent = c.titulo; $("#tmOut").textContent = "";
        $("#tmCon").scrollIntoView({behavior: "smooth", block: "start"}); poll();
      } catch (e) { toast(e.message, 6000); }
    };
    $("#tmX").onclick = () => { $("#tmCon").hidden = true; run = null; };
    $("#tmStop").onclick = () => run && esApi(`/api/mac/cmd/run/${run}/parar`, {method: "POST"}).catch(e => toast(e.message));
    const d = await recs();
    const cats = [...new Set(d.comandos.map(c => c.categoria))];
    $("#tmCmds").innerHTML = cats.map(cat => `<div class="card"><b>${esc(cat)}</b><div class="mc-acts" style="margin-top:10px">${d.comandos.filter(c => c.categoria === cat).map(c =>
      `<button class="ghost" data-cmd="${esc(c.id)}"><b>${esc(c.titulo)}</b><small>${esc(c.descripcion)}</small></button>`).join("")}</div></div>`).join("")
      + `<p class="hint" style="margin:0 4px 16px">Para añadir tus propios scripts, edítalos en el Mac en Documentos › Makoy › comandos.json. Desde la app solo se ejecutan, nunca se escriben.</p>`;
    v.querySelectorAll("[data-cmd]").forEach(b => b.onclick = () => lanzar(d.comandos.find(c => c.id === b.dataset.cmd)));
    if (macPend) { const c = d.comandos.find(x => x.id === macPend); macPend = null; if (c) lanzar(c); }
    sistema($("#tmSis"));
  };

  const sistema = async v => {
    v.innerHTML = `<div class="card"><b>Acciones rápidas</b><div class="mc-acts" id="mcA" style="margin-top:10px"><p class="meta">Cargando…</p></div></div>
      <div class="card"><b>Apps abiertas</b><div class="list" id="mcApps" style="margin-top:8px"><p class="meta">Cargando…</p></div></div>
      <div class="card"><b>Liberar espacio del Mac</b><p class="meta" style="margin:4px 0 8px">Quita la copia local de una carpeta de Documentos. No borra nada: sigue en iCloud y se baja al abrirla.</p>
        <button class="ghost" id="macEspB">Ver qué ocupa</button><div class="list" id="macEsp"></div></div>`;
    const $ = q => v.querySelector(q);
    const acc = (accion, valor) => esApi("/api/mac/accion", {method: "POST", body: {accion, valor}});
    const acciones = async () => {
      const d = await esApi("/api/mac/resumen").catch(() => ({}));
      $("#mcA").innerHTML = `<button class="ghost" data-a="pantalla_off"><b>Apagar pantalla</b><small>El Mac sigue trabajando</small></button>
        <button class="ghost${d.despierto ? " on" : ""}" data-a="despierto"><b>${d.despierto ? "Despierto ✓" : "Mantener despierto"}</b><small>${d.despierto ? "Toca para quitarlo" : "No se dormirá hasta quitarlo"}</small></button>
        <button class="ghost" data-a="abrir_bandeja"><b>Abrir la Bandeja</b><small>En el Finder del Mac</small></button>
        <button class="ghost" data-a="expulsar_ext"><b>Expulsar EXT</b><small>Solo si nada lo usa</small></button>`;
      v.querySelectorAll("[data-a]").forEach(b => b.onclick = async () => {
        const a = b.dataset.a;
        if (a === "expulsar_ext" && !confirm("¿Expulsar el disco EXT? Makoy dejará de verlo hasta que lo vuelvas a conectar.")) return;
        b.disabled = true;
        try { await acc(a); toast({pantalla_off: "Pantalla apagada", despierto: "Hecho", abrir_bandeja: "Abierta en el Mac", expulsar_ext: "EXT expulsado: ya puedes desconectarlo"}[a]); acciones(); }
        catch (e) { toast(e.message, 7000); b.disabled = false; } });
    };
    const apps = async () => {
      try { const as = await esApi("/api/mac/apps");
        $("#mcApps").innerHTML = as.map(a => `<div class="lrow"><span class="grow">${esc(a.nombre)}</span>${a.protegida ? `<small class="meta">Del sistema</small>` : `<button class="ghost" data-q="${esc(a.nombre)}">Cerrar</button>`}</div>`).join("") || `<p class="meta">Ninguna</p>`;
        v.querySelectorAll("[data-q]").forEach(b => b.onclick = async () => { b.disabled = true; b.textContent = "Cerrando…";
          try { await acc("cerrar_app", b.dataset.q); toast(`${b.dataset.q} cerrada`); setTimeout(apps, 1200); } catch (e) { toast(e.message); b.disabled = false; b.textContent = "Cerrar"; } });
      } catch (e) { $("#mcApps").innerHTML = `<p class="meta">${esc(e.message)}</p>`; }
    };
    const espacio = async () => {
      $("#macEsp").innerHTML = `<p class="meta">Midiendo… (puede tardar un poco)</p>`;
      try { const d = await esApi("/api/mac/espacio"), max = Math.max(1, ...d.carpetas.map(c => c.local || 0));
        $("#macEsp").innerHTML = (d.bloqueado ? `<p class="meta">Ahora corre ${esc(d.bloqueado)}: espera a que termine para liberar.</p>` : "")
          + d.carpetas.filter(c => c.local > 1024 ** 2).map(c => `<div class="lrow" style="flex-wrap:wrap"><span class="grow"><b>${esc(c.nombre)}</b></span><small class="meta">${macB(c.local)}</small>
            ${c.local > 50 * 1024 ** 2 && !d.bloqueado && !c.protegida ? `<button class="ghost" data-ev="${esc(c.nombre)}">Liberar</button>` : c.protegida ? `<small class="meta">Protegida</small>` : ""}
            <div class="bar" style="flex-basis:100%;margin-top:2px"><i style="width:${Math.round(c.local / max * 100)}%"></i></div></div>`).join("");
        v.querySelectorAll("[data-ev]").forEach(b => b.onclick = async () => {
          if (!confirm(`¿Quitar la copia local de «${b.dataset.ev}»? Seguirá en iCloud.`)) return;
          b.disabled = true; b.textContent = "Liberando…";
          try { await esApi("/api/mac/liberar", {method: "POST", body: {ruta: b.dataset.ev}}); toast("Liberado"); espacio(); }
          catch (e) { toast("No se ha liberado: " + e.message, 6000); b.disabled = false; b.textContent = "Liberar"; } });
      } catch (e) { $("#macEsp").innerHTML = `<p class="meta">${esc(e.message)}</p>`; }
    };
    $("#macEspB").onclick = espacio;
    acciones(); apps();
  };

  pintar();
};

/* Tarjeta compacta para Inicio: el Mac de un vistazo */
async function homeMac(root) {
  const box = root.querySelector("#homeMac"); if (!box || window.ME?.role === "friend") return;
  let d, recs = []; try { [d, recs] = await Promise.all([esApi("/api/mac/resumen"), esApi("/api/mac/cmd").then(x => x.recomendaciones.filter(r => r.nivel !== "siguiente").slice(0, 1)).catch(() => [])]); } catch { return; }
  const c = d.compilaciones[0], mem = d.memoria;
  box.innerHTML = `<div class="card hm-card" role="button" tabindex="0" data-go="mac">
    <div class="hm-head"><b>Tu Mac</b>${d.modo ? `<small><span class="mc-dot"></span>Modo juego</small>` : ""}<span class="meta" style="margin-left:auto">Abrir ›</span></div>
    <div class="mc-rings hm-rings">${macDiskRing("Mac", d.mac)}${macDiskRing("EXT", d.ext)}
      ${mem ? macRing((1 - mem.disponible / mem.total) * 100, "RAM", `${macB(mem.disponible)} libres`, mem.disponible < 1024 ** 3 * .8) : ""}
      ${d.cpu ? macRing(d.cpu.pct, "CPU", d.bateria ? `${d.bateria.corriente ? "⚡︎" : "🔋"} ${d.bateria.pct}%` : "", d.cpu.pct > 90) : ""}</div>
    ${c ? `<div class="hm-build"><div class="mc-bh"><span><b>${esc(c.juego)}</b> <small class="meta">· ${esc(c.fase || "compilando")}</small></span><small class="meta">${c.pct != null ? c.pct + "%" : ""}</small></div>
      <div class="mc-steps">${c.pasos ? Array.from({length: c.pasos}, (_, i) => `<i class="${i + 1 < c.paso ? "ok" : i + 1 === c.paso ? "on" : ""}"></i>`).join("") : ""}</div>
      <small class="meta">${c.paso ? `Paso ${c.paso} de ${c.pasos} · ` : ""}${macT(c.total_s)} compilando${d.compilaciones.length > 1 ? ` · +${d.compilaciones.length - 1} más` : ""}</small></div>` : ""}
    ${recs.length ? `<div class="hm-rec">${macRecs(recs)}</div>` : ""}
  </div>`;
  const card = box.firstElementChild;
  macRecBind(card, recs, () => homeMac(root));
  card.onclick = () => go("mac");
  card.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go("mac"); } };
}
(() => { const st = document.createElement("style"); st.textContent = `
.home-top{display:flex;align-items:center;gap:10px;margin:-6px 0 16px;flex-wrap:wrap}.home-top .sub{flex:1;min-width:0}
.home-links{display:flex;gap:6px}html body .home-links button{padding:6px 12px!important;font-size:13px!important;border-radius:20px!important}
.hm-card{cursor:pointer;margin-bottom:16px;transition:transform .15s var(--ease,ease)}.hm-card:active{transform:scale(.99)}
.hm-head{display:flex;align-items:center;gap:10px;margin-bottom:12px}.hm-head small{font-size:12.5px}
.hm-rings .mc-ring svg{width:56px;height:56px}.hm-rings .mc-ring b{top:19px;font-size:12px}
.hm-rec .mc-recs{margin-top:14px}
.hm-build{margin-top:14px;padding-top:12px;border-top:.5px solid var(--line)}
`; document.head.appendChild(st); })();


/* ---------- Organizar: analizar el disco entero y ordenar carpetas por tipo ---------- */
const ORG_COL = {"Música": "#bf5af2", "Vídeo": "#ff375f", "Imágenes": "#ff9f0a", "Documentos": "#0a84ff", "Proyectos": "#30d158",
  "Juegos": "#ffd60a", "Instaladores y comprimidos": "#64d2ff", "Otros": "#8e8e93"};
let orgDonde = "mac";
const orgCorta = r => r.replace(/^\/Users\/[^/]+/, "~").replace(/^\/Volumes\/EXT/, "EXT");
async function macOrg(box) {
  if (!box?.isConnected) return;
  let d; try { d = await esApi("/api/mac/org"); } catch (e) { box.innerHTML = `<b>Organizar</b><p class="meta">${esc(e.message)}</p>`; return; }
  const e = d.estado, r = d.resultados[orgDonde], an = e.estado === "analizando";
  const barra = r ? (() => { const t = r.categorias.reduce((a, c) => a + c.bytes, 0) || 1;
    return `<div class="org-bar">${r.categorias.map(c => `<i style="width:${c.bytes / t * 100}%;background:${ORG_COL[c.cat]}" title="${esc(c.cat)}"></i>`).join("")}</div>
      <div class="org-ley">${r.categorias.map(c => `<span><i style="background:${ORG_COL[c.cat]}"></i>${esc(c.cat)} <small class="meta">${macB(c.bytes)} · ${c.archivos.toLocaleString("es-ES")}</small></span>`).join("")}</div>`; })() : "";
  box.innerHTML = `<div class="mc-hero"><span class="grow"><b>Organizar</b><br><small class="meta">Analiza el disco entero y te propone ordenar cada carpeta en Música, Vídeo, Imágenes, Documentos…</small></span></div>
    <div class="seg" style="margin:12px 0 0"><button data-od="mac" class="${orgDonde === "mac" ? "on" : ""}">Mac</button><button data-od="ext" class="${orgDonde === "ext" ? "on" : ""}">EXT</button></div>
    ${an ? `<div style="margin-top:12px"><div class="bar indet"><i></i></div><p class="meta" style="margin:8px 0 0">Analizando ${e.donde === "ext" ? "el EXT" : "el Mac"}… ${e.carpetas.toLocaleString("es-ES")} carpetas · ${e.archivos.toLocaleString("es-ES")} archivos · ${macB(e.bytes)} · ${macT(e.seg)}</p>
        <small class="meta org-act">${esc(orgCorta(e.actual || ""))}</small><div><button class="ghost" id="orgCan" style="margin-top:8px">Cancelar</button></div></div>`
      : `<div style="display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap"><button id="orgGo">${r ? "Volver a analizar" : "Analizar " + (orgDonde === "ext" ? "el EXT" : "el Mac")}</button>
        ${r ? `<small class="meta">Último: ${new Date(r.fecha * 1000).toLocaleString("es-ES", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})} · ${r.archivos.toLocaleString("es-ES")} archivos en ${macT(r.seg)}</small>` : ""}
        ${d.deshacer.length ? `<button class="ghost" id="orgUndo">Deshacer el último orden (${d.deshacer[0].n})</button>` : ""}</div>`}
    ${r ? `${barra}
      <h4 class="org-h">Carpetas para ordenar · ${r.desordenadas.length}</h4>
      ${r.desordenadas.length ? `<div class="list">${r.desordenadas.slice(0, 25).map((c, i) => `<div class="lrow" style="flex-wrap:wrap"><span class="grow" style="min-width:0"><b class="org-n">${esc(orgCorta(c.ruta))}</b><br>
          <small class="meta">${c.sueltos} archivos sueltos · ${macB(c.bytes)}</small><span class="org-mini">${Object.entries(c.tipos).map(([k, n]) => `<i style="flex:${n};background:${ORG_COL[k]}" title="${esc(k)}: ${n}"></i>`).join("")}</span></span>
          <button class="ghost" data-plan="${i}">Ver plan</button></div>`).join("")}</div>`
        : `<p class="meta">Nada desordenado (las carpetas protegidas no salen: apps, juegos, proyectos de FL, kits y código).</p>`}
      ${r.grandes.length ? `<details style="margin-top:12px"><summary class="meta">Archivos más grandes (${r.grandes.length})</summary><div class="list" style="margin-top:8px">${r.grandes.slice(0, 20).map(g => `<div class="lrow"><span class="grow" style="min-width:0"><span class="org-n">${esc(orgCorta(g.ruta))}</span></span><small class="meta">${macB(g.size)}</small></div>`).join("")}</div></details>` : ""}
      ${r.duplicados.length ? `<details style="margin-top:8px"><summary class="meta">Posibles duplicados (${r.duplicados.length}) · mismo nombre y tamaño</summary><div class="list" style="margin-top:8px">${r.duplicados.map(x => `<div class="lrow"><span class="grow" style="min-width:0"><b>${esc(x.nombre)}</b> <small class="meta">${macB(x.size)} × ${x.rutas.length}</small><br><small class="meta">${x.rutas.map(p => esc(orgCorta(p))).join("<br>")}</small></span></div>`).join("")}</div></details>` : ""}` : ""}`;
  box.querySelectorAll("[data-od]").forEach(b => b.onclick = () => { orgDonde = b.dataset.od; macOrg(box); });
  box.querySelector("#orgGo")?.addEventListener("click", async () => { try { await esApi("/api/mac/org/analizar", {method: "POST", body: {donde: orgDonde}}); } catch (er) { toast(er.message, 6000); } macOrg(box); });
  box.querySelector("#orgCan")?.addEventListener("click", async () => { await esApi("/api/mac/org/cancelar", {method: "POST"}).catch(() => {}); macOrg(box); });
  box.querySelector("#orgUndo")?.addEventListener("click", async () => {
    if (!confirm("¿Devolver los archivos del último orden a donde estaban?")) return;
    try { const x = await esApi("/api/mac/org/deshacer", {method: "POST"}); toast(`Devueltos ${x.devueltos}${x.fallos.length ? ` · ${x.fallos.length} no se pudieron` : ""}`); } catch (er) { toast(er.message, 6000); } macOrg(box); });
  box.querySelectorAll("[data-plan]").forEach(b => b.onclick = () => orgPlan(r.desordenadas[+b.dataset.plan].ruta, () => macOrg(box)));
  if (an) setTimeout(() => macOrg(box), 1500);
}

async function orgPlan(carpeta, after) {
  let p; try { p = await esApi("/api/mac/org/plan?carpeta=" + encodeURIComponent(carpeta)); } catch (e) { return toast(e.message, 6000); }
  if (!p.movimientos.length) return toast("Esa carpeta ya está ordenada");
  const grupos = Object.keys(p.resumen);
  const m = modal(`<h3 style="margin:0">Ordenar ${esc(orgCorta(p.carpeta).split("/").pop())}</h3>
    <p class="meta" style="margin:6px 0 12px">${esc(orgCorta(p.carpeta))}<br>Se crean subcarpetas dentro y se mueven ahí los archivos sueltos. Las carpetas que ya hay no se tocan, nada se sobrescribe y puedes deshacerlo.</p>
    <div class="org-plan">${grupos.map(g => `<details open><summary><label><input type="checkbox" data-g="${esc(g)}" checked> <i class="org-dot" style="background:${ORG_COL[g]}"></i><b>${esc(g)}</b> <small class="meta">${p.resumen[g]} archivo${p.resumen[g] > 1 ? "s" : ""}${p.ya_existen.includes(g) ? " · la carpeta ya existe" : " · carpeta nueva"}</small></label></summary>
      <div class="org-files">${p.movimientos.filter(x => x.cat === g).map(x => `<label><input type="checkbox" data-f="${esc(x.nombre)}" data-fg="${esc(g)}" checked> <span>${esc(x.nombre)}</span> <small class="meta">${macB(x.size)}</small></label>`).join("")}</div></details>`).join("")}</div>
    <div class="actions" style="margin-top:14px"><button id="orgOk">Ordenar ${p.movimientos.length} archivos</button><button class="ghost" id="orgNo">Cancelar</button></div>`);
  const sel = () => [...m.querySelectorAll("[data-f]:checked")].map(x => x.dataset.f);
  const cuenta = () => { const n = sel().length; m.querySelector("#orgOk").textContent = n ? `Ordenar ${n} archivo${n > 1 ? "s" : ""}` : "Nada seleccionado"; m.querySelector("#orgOk").disabled = !n; };
  m.querySelectorAll("[data-g]").forEach(c => c.onchange = () => { m.querySelectorAll(`[data-fg="${CSS.escape(c.dataset.g)}"]`).forEach(f => f.checked = c.checked); cuenta(); });
  m.querySelectorAll("[data-f]").forEach(c => c.onchange = cuenta);
  m.querySelector("#orgNo").onclick = () => m.remove();
  m.querySelector("#orgOk").onclick = async ev => {
    ev.target.disabled = true; ev.target.textContent = "Ordenando…";
    try { const r = await esApi("/api/mac/org/ordenar", {method: "POST", body: {carpeta: p.carpeta, nombres: sel()}});
      toast(`Ordenados ${r.movidos}${r.saltados.length ? ` · ${r.saltados.length} saltados (abiertos o con error)` : ""}`, 6000); m.remove(); after && after(); }
    catch (e) { toast(e.message, 7000); cuenta(); }
  };
}
(() => { const st = document.createElement("style"); st.textContent = `
.org-bar{display:flex;height:12px;border-radius:6px;overflow:hidden;margin:16px 0 10px;background:var(--soft)}.org-bar i{display:block;height:100%;min-width:2px}
.org-ley{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px}.org-ley span{display:flex;align-items:center;gap:6px}.org-ley i,.org-dot{display:inline-block;width:9px;height:9px;border-radius:50%}
.org-h{margin:18px 0 8px;font-size:14px}.org-n{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.org-mini{display:flex;height:5px;border-radius:3px;overflow:hidden;margin-top:6px;max-width:220px}.org-mini i{display:block}
.org-act{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px}
.org-plan{max-height:55vh;overflow:auto;display:flex;flex-direction:column;gap:8px}.org-plan summary{cursor:pointer;list-style:none}.org-plan summary label{display:flex;align-items:center;gap:8px}
.org-files{display:flex;flex-direction:column;gap:4px;padding:8px 0 4px 26px}.org-files label{display:flex;gap:8px;align-items:center;font-size:13px;min-width:0}.org-files span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`; document.head.appendChild(st); })();


/* ---------- Bandeja: soltar archivos y se copian al EXT ---------- */
async function macBandeja(box) {
  if (!box?.isConnected) return;
  let b = []; try { b = await esApi("/api/mac/bandeja"); } catch {}
  box.innerHTML = `<div class="mc-bh"><b>Bandeja</b><button class="ghost" id="bjF">Abrir en Finder</button></div>
    <label class="bj-drop" id="bjD"><input type="file" multiple hidden id="bjI"><b>Suelta aquí archivos</b><small class="meta">o toca para elegirlos. Se copian a EXT › Bandeja y el gestor los ordena (o compila si es un juego).</small></label>
    <div class="list" id="bjUp"></div>
    <div class="list" style="margin-top:8px">${b.length ? b.slice(0, 12).map(i => `<div class="lrow"><span class="grow" style="min-width:0"><b class="org-n">${esc(i.name)}</b><small class="meta">${i.dir ? "Carpeta" : macB(i.size)} · ${new Date(i.at * 1000).toLocaleString("es-ES", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})}</small></span></div>`).join("") : `<div class="lrow"><span class="meta">Vacía: el gestor ya lo ha ordenado todo.</span></div>`}</div>`;
  box.querySelector("#bjF").onclick = () => esApi("/api/mac/accion", {method: "POST", body: {accion: "abrir_bandeja"}}).then(() => toast("Abierta en el Mac")).catch(e => toast(e.message));
  const d = box.querySelector("#bjD"), inp = box.querySelector("#bjI");
  const subir = files => { [...files].forEach(f => {
    const row = document.createElement("div"); row.className = "lrow"; row.style.flexWrap = "wrap";
    row.innerHTML = `<span class="grow" style="min-width:0"><b class="org-n">${esc(f.name)}</b></span><small class="meta">0%</small><div class="bar" style="flex-basis:100%;margin-top:4px"><i></i></div>`;
    box.querySelector("#bjUp").prepend(row);
    const x = new XMLHttpRequest(), t0 = Date.now();
    x.upload.onprogress = e => { if (!e.lengthComputable) return; const p = e.loaded / e.total, vel = e.loaded / Math.max(.5, (Date.now() - t0) / 1000);
      row.querySelector("i").style.width = p * 100 + "%"; row.querySelector("small").textContent = `${Math.round(p * 100)}% · ${macB(vel)}/s · quedan ${macT(Math.round((e.total - e.loaded) / vel))}`; };
    x.onload = () => { let r = {}; try { r = JSON.parse(x.responseText); } catch {}
      if (x.status < 300) { row.querySelector("small").textContent = "✓ En la Bandeja"; row.querySelector(".bar").remove(); }
      else { row.querySelector("small").textContent = "No se ha copiado: " + (r.detail || "error " + x.status); row.querySelector(".bar").remove(); } };
    x.onerror = () => { row.querySelector("small").textContent = "Sin conexión con Makoy"; };
    x.open("POST", "/api/mac/subir?nombre=" + encodeURIComponent(f.name)); x.send(f);
  }); };
  inp.onchange = () => { subir(inp.files); inp.value = ""; };
  ["dragenter", "dragover"].forEach(ev => d.addEventListener(ev, e => { e.preventDefault(); d.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => d.addEventListener(ev, e => { e.preventDefault(); d.classList.remove("over"); }));
  d.addEventListener("drop", e => subir(e.dataTransfer.files));
}

/* ---------- Descargas con aria2 ---------- */
async function macDescargas(box) {
  if (!box?.isConnected) return;
  let d; try { d = await esApi("/api/mac/descargas"); } catch (e) { box.innerHTML = `<b>Descargas</b><p class="meta">${esc(e.message)}</p>`; return; }
  const enCurso = d.items.filter(i => ["active", "waiting", "paused"].includes(i.estado));
  const st = {active: "Descargando", waiting: "En cola", paused: "En pausa", complete: "✓ Terminada (a la Bandeja)", error: "Error", removed: "Quitada"};
  const ta = box.querySelector("#dlT")?.value || "";
  box.innerHTML = `<div class="mc-bh"><b>Descargas</b><small class="meta">${d.activo ? (d.global.activas ? `${macB(d.global.velocidad)}/s · ${d.global.activas} activa${d.global.activas > 1 ? "s" : ""}` : "aria2 listo") : d.otro ? "Abiertas con Descargar.command" : "Paradas"}</small></div>
    <textarea id="dlT" rows="2" placeholder="Pega uno o varios enlaces (uno por línea)" style="width:100%;margin-top:10px;resize:vertical">${esc(ta)}</textarea>
    <div class="actions" style="margin-top:6px"><button id="dlA">Descargar</button>
      ${d.activo && enCurso.some(i => i.estado !== "paused") ? `<button class="ghost" id="dlP">Pausar todo</button>` : ""}
      ${enCurso.some(i => i.estado === "paused") || (!d.activo && !d.otro) ? `<button class="ghost" id="dlR">Reanudar todo</button>` : ""}
      ${d.items.some(i => ["complete", "error", "removed"].includes(i.estado)) ? `<button class="ghost" id="dlL">Limpiar terminadas</button>` : ""}</div>
    ${d.otro ? `<p class="meta">Hay una ventana de «Descargar enlaces.command» abierta. Makoy no la toca; ciérrala si quieres gestionarlas desde aquí (siguen donde iban).</p>` : ""}
    <div class="list" style="margin-top:8px">${d.items.map(i => { const p = i.total ? i.hecho / i.total * 100 : 0;
      return `<div class="lrow" style="flex-wrap:wrap"><span class="grow" style="min-width:0"><b class="org-n">${esc(i.nombre)}</b>
        <small class="meta">${st[i.estado] || i.estado}${i.total ? ` · ${macB(i.hecho)} de ${macB(i.total)} (${Math.round(p)}%)` : ""}${i.estado === "active" ? ` · ${macB(i.velocidad)}/s${i.eta != null ? " · quedan " + macT(i.eta) : ""}` : ""}${i.error ? " · " + esc(i.error) : ""}</small></span>
        ${i.estado === "active" || i.estado === "waiting" ? `<button class="ghost" data-dp="${i.gid}">Pausar</button>` : i.estado === "paused" ? `<button class="ghost" data-dr="${i.gid}">Seguir</button>` : ""}
        ${["active", "waiting", "paused"].includes(i.estado) ? `<div class="bar" style="flex-basis:100%;margin-top:4px"><i style="width:${p}%"></i></div>` : ""}</div>`; }).join("")}</div>
    ${d.log.length ? `<details style="margin-top:8px"><summary class="meta">Registro</summary><pre class="mc-pre">${esc(d.log.join("\n"))}</pre></details>` : ""}`;
  const post = (u, body = {}) => esApi(u, {method: "POST", body});
  const re = () => macDescargas(box);
  box.querySelector("#dlA").onclick = async ev => { const t = box.querySelector("#dlT").value.trim(); if (!t) return toast("Pega primero un enlace");
    ev.target.disabled = true; try { const r = await post("/api/mac/descargas", {enlaces: t}); box.querySelector("#dlT").value = ""; toast(`${r.anadidos} descarga${r.anadidos > 1 ? "s" : ""} añadida${r.anadidos > 1 ? "s" : ""}`); } catch (e) { toast(e.message, 7000); } re(); };
  box.querySelector("#dlP")?.addEventListener("click", () => post("/api/mac/descargas/pausar").then(re).catch(e => toast(e.message)));
  box.querySelector("#dlR")?.addEventListener("click", () => post("/api/mac/descargas/reanudar").then(re).catch(e => toast(e.message, 7000)));
  box.querySelector("#dlL")?.addEventListener("click", () => post("/api/mac/descargas/limpiar").then(re).catch(e => toast(e.message)));
  box.querySelectorAll("[data-dp]").forEach(b => b.onclick = () => post("/api/mac/descargas/pausar", {gid: b.dataset.dp}).then(re).catch(e => toast(e.message)));
  box.querySelectorAll("[data-dr]").forEach(b => b.onclick = () => post("/api/mac/descargas/reanudar", {gid: b.dataset.dr}).then(re).catch(e => toast(e.message)));
  if (d.activo && enCurso.length && document.activeElement?.id !== "dlT") setTimeout(re, 2000);
}
(() => { const st = document.createElement("style"); st.textContent = `
.jg-list{display:flex;flex-direction:column;gap:10px}.jg{background:var(--soft);border-radius:14px;padding:12px 14px}.jg.on{outline:1.5px solid #30d158}
.jg-top{display:flex;align-items:center;gap:8px}.jg-top .grow{flex:1;min-width:0}html body .jg-top button{padding:8px 14px!important}
.jg-fps{color:#30d158}.jg-aj{margin-top:8px}.jg-aj summary{cursor:pointer}
.jg-form{display:flex;flex-direction:column;gap:10px;padding:10px 0 2px}.jg-form label{display:flex;flex-direction:column;gap:6px;font-size:13px}.jg-form .seg{align-self:flex-start}
.jg-form .jg-chk{flex-direction:row;align-items:center;gap:8px}.mc-steps i.bad{background:#ff453a}
.bj-drop{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;border:1.5px dashed var(--line);border-radius:14px;padding:22px 14px;margin-top:10px;cursor:pointer;transition:background .15s,border-color .15s}
.bj-drop.over{background:var(--soft);border-color:var(--accent)}
`; document.head.appendChild(st); })();
