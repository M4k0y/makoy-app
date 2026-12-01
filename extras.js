/* Extras: votos de versiones, descargas sin conexión, comentarios con minuto y calendario de lanzamientos */

/* comentario: si está sonando una pista de este proyecto, se guarda el minuto exacto */
function pcBody(p, text) {
  const cur = Player2.q[Player2.i], sel = $("#pcT")?.value || null;
  if (cur && cur.pid === p.id && !Player2.a.paused && (!sel || sel === cur.name)) return {text, track: cur.name, t: Math.round(Player2.a.currentTime * 10) / 10};
  return {text, track: sel};
}

/* ---------- votos por versión + descarga sin conexión (se añaden a la página del proyecto) ---------- */
const OFF = "makoy-audio";
const _pcOrig = projectComments;
projectComments = function (el, p) {
  _pcOrig(el, p);
  const audio = p.files.filter(f => f.audio), votes = p.votes || {};
  const best = audio.length > 1 ? audio.reduce((b, f) => ((votes[f.name] || []).length > (votes[b.name] || []).length ? f : b), audio[0]) : null;
  el.querySelectorAll(".trk").forEach(r => {
    const n = r.dataset.n, v = votes[n] || [];
    if (audio.length > 1) {
      const b = document.createElement("button"); b.className = "vote" + (v.includes(ME.id) ? " on" : "");
      b.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="${v.includes(ME.id) ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>${v.length || ""}`;
      b.title = "Votar esta versión"; b.onclick = async e => { e.stopPropagation(); await esApi(`/api/estudio/projects/${p.id}/vote`, {method: "POST", body: {name: n}}); esProject(el, p.id); };
      r.insertBefore(b, r.querySelector(".dur"));
      if (best && best.name === n && v.length) r.querySelector(".grow b").insertAdjacentHTML("afterend", ' <span class="badge on">Favorita</span>');
    }
  });
  el.querySelectorAll(".trk").forEach(r => { const f = audio.find(x => x.name === r.dataset.n), sm = r.querySelector(".grow small");
    if (f && f.bpm && sm) sm.textContent += ` · ${f.bpm} BPM · ${f.key}`; });
  { const act = el.querySelector(".alb-info .actions"), t = audio.map(f => `${f.name}${f.bpm ? ` (${f.bpm} BPM, ${f.key})` : ""}`).join(", ");
    [["Feedback con IA", "Feedback del proyecto", `Dame feedback de productor sobre mi proyecto «${p.title}». Pistas: ${t}. Qué mejorarías en arreglo y mezcla, con pasos concretos en FL Studio.`],
     ["Nombres con IA", "Nombres para el proyecto", `Propón 10 nombres para el proyecto «${p.title}» (${p.tipo}). Pistas: ${t}. Cortos, con personalidad y estilo underground.`],
     ["Texto para redes con IA", "Texto para redes", `Escribe 3 opciones de post para Instagram anunciando «${p.title}». Corto, natural, sin sonar a anuncio.`]]
    .forEach(([l, ti, pr]) => { const b = document.createElement("button"); b.className = "ghost"; b.textContent = l; b.onclick = () => iaSheet(ti, pr, {pid: p.id}); act?.appendChild(b); }); }
  if (p.can_edit && audio.length) { const b = document.createElement("button"); b.className = "ghost"; b.textContent = "Créditos y feats";
    b.onclick = () => creditsModal(p, audio.map(f => f.name), () => esProject(el, p.id)); el.querySelector(".alb-info .actions")?.appendChild(b); }
  if (p.can_edit) extrasOwner(el, p).then(() => esMore(el)); else esMore(el);
  if (!audio.length || !("caches" in window)) return;
  const act = el.querySelector(".alb-info .actions"), b = document.createElement("button");
  b.className = "ghost"; b.dataset.keep = 1; b.textContent = "Sin conexión…"; act.appendChild(b);
  const urls = audio.map(f => fileHref(p.id, f.name, "aac"));
  caches.open(OFF).then(async c => { const ok = (await Promise.all(urls.map(u => c.match(u)))).every(Boolean);
    b.textContent = ok ? "Descargado ✓" : "Descargar para escuchar sin conexión";
    b.onclick = async () => {
      if (ok) { if (confirm("¿Quitar este proyecto del iPhone?")) { await Promise.all(urls.map(u => c.delete(u))); toast("Quitado del dispositivo"); esProject(el, p.id); } return; }
      b.disabled = true; let i = 0;
      try { for (const u of urls) { b.textContent = `Descargando ${++i}/${urls.length}…`; const r = await fetch(u, {credentials: "include"}); if (!r.ok) throw 0; await c.put(u, r); }
        toast("Listo: se puede escuchar sin internet"); }
      catch { toast("No se pudo descargar todo"); }
      esProject(el, p.id); };
  });
};

/* ---------- Lylium › Lanzamientos ---------- */
MODULES.lanzamientos = async el => {
  const {items, pasos} = await esApi("/api/releases"), mine = (await esApi("/api/estudio/projects?scope=mine").catch(() => [])), hoy = new Date().toISOString().slice(0, 10);
  const fecha = f => new Date(f + "T12:00").toLocaleDateString("es-ES", {weekday: "short", day: "numeric", month: "long"});
  const falta = f => { const d = Math.round((new Date(f + "T12:00") - new Date(hoy + "T12:00")) / 864e5); return d === 0 ? "Hoy" : d === 1 ? "Mañana" : d > 0 ? `En ${d} días` : "Publicado"; };
  const row = it => `<div class="card lz" data-id="${it.id}">
      <div class="row" style="justify-content:space-between;gap:10px"><div><b style="font-size:17px">${esc(it.title)}</b><div class="meta">${esc(it.artista)} · ${fecha(it.fecha)}${it.estreno ? " · estreno en directo a las " + it.estreno.slice(11) : ""}</div></div>
        <span class="badge${it.fecha >= hoy ? " on" : ""}">${falta(it.fecha)}</span></div>
      <div class="bar" style="margin:12px 0 8px"><i style="width:${Math.round(it.hecho.length / pasos.length * 100)}%"></i></div>
      <div class="lz-pasos">${pasos.map(s => `<label class="chk"><input type="checkbox" data-p="${esc(s)}" ${it.hecho.includes(s) ? "checked" : ""}> ${esc(s)}</label>`).join("")}</div>
      <div class="actions" style="margin-top:8px">${iaBtn("", "Plan con IA").replace('id=""', 'data-ia')}${it.by === ME.id || ME.role === "admin" ? `<button class="ghost" data-del>Borrar</button>` : ""}</div></div>`;
  const prox = items.filter(i => i.fecha >= hoy), pas = items.filter(i => i.fecha < hoy).reverse();
  el.innerHTML = `<div class="card"><h3 style="margin:0 0 10px">Nuevo lanzamiento</h3>
      <div class="cm-in" style="flex-wrap:wrap"><input id="lzT" placeholder="Título del tema" style="flex:2 1 160px"><input id="lzA" placeholder="Artista" value="${esc(ME.name || "")}" style="flex:1 1 110px">
      <input id="lzF" type="date" min="${hoy}" style="flex:1 1 140px"></div>
      <div class="cm-in" style="flex-wrap:wrap;margin-top:8px"><select id="lzP" style="flex:2 1 160px"><option value="">Proyecto (para el estreno en directo)</option>${mine.map(p => `<option value="${p.id}">${esc(p.title)}</option>`).join("")}</select>
      <input id="lzE" type="time" title="Hora del estreno en directo" style="flex:1 1 100px"><button id="lzGo">Añadir</button></div>
      <p class="hint" style="margin:6px 0 0">Si eliges proyecto y hora, ese día empieza sola una Jam con el tema y avisa a todos.</p></div>
    ${prox.length ? `<h2>Próximos</h2>${prox.map(row).join("")}` : '<p class="meta">No hay lanzamientos programados.</p>'}
    ${pas.length ? `<h2>Publicados</h2>${pas.map(row).join("")}` : ""}`;
  $("#lzGo").onclick = async () => { try { await esApi("/api/releases", {method: "POST", body: {title: $("#lzT").value, artista: $("#lzA").value, fecha: $("#lzF").value, pid: $("#lzP").value || null, estreno: $("#lzP").value && $("#lzE").value ? $("#lzF").value + "T" + $("#lzE").value : null}}); MODULES.lanzamientos(el); } catch (e) { toast(e.message); } };
  el.querySelectorAll(".lz").forEach(c => {
    c.querySelectorAll("[data-p]").forEach(x => x.onchange = async () => { await esApi("/api/releases/" + c.dataset.id, {method: "PUT", body: {paso: x.dataset.p}}); MODULES.lanzamientos(el); });
    c.querySelector("[data-ia]")?.addEventListener("click", () => { const it = items.find(x => x.id === c.dataset.id);
      iaSheet("Plan de lanzamiento", `Hazme un plan de lanzamiento día a día para «${it.title}» de ${it.artista}, que sale el ${it.fecha}. Hoy es ${hoy}. Ya está hecho: ${it.hecho.join(", ") || "nada"}. Prioriza lo que falta: ${pasos.filter(x => !it.hecho.includes(x)).join(", ")}. Recursos: móvil, redes propias, sin presupuesto.`, {pid: it.pid}); });
    c.querySelector("[data-del]")?.addEventListener("click", async () => { if (confirm("¿Borrar este lanzamiento?")) { await esApi("/api/releases/" + c.dataset.id, {method: "DELETE"}); MODULES.lanzamientos(el); } });
  });
};

/* ---------- dueño del proyecto: estadísticas y web pública ---------- */
async function extrasOwner(el, p) {
  const act = el.querySelector(".alb-info .actions"), b = document.createElement("button");
  b.className = "ghost"; b.textContent = p.publico ? "Quitar de la web del sello" : "Publicar en la web del sello";
  b.onclick = async () => { if (!p.publico && !confirm("Cualquiera con el enlace de la web del sello podrá escuchar este proyecto. ¿Publicarlo?")) return;
    const r = await esApi("/api/sello/" + p.id, {method: "POST"}); toast(r.publico ? "Publicado en la web del sello" : "Quitado de la web"); esProject(el, p.id); };
  act.appendChild(b);
  try { const s = await esApi("/api/stats/" + p.id); if (!s.total) return;
    const box = document.createElement("div");
    box.innerHTML = `<h2>Escuchas</h2><div class="card"><div class="kpi" style="margin:0 0 10px"><div><strong>${s.total}</strong><small>en total</small></div><div><strong>${s.semana}</strong><small>esta semana</small></div></div>
      ${Object.entries(s.personas).map(([n, c]) => `<div class="lrow"><span class="grow">${esc(n)}</span><small>${c}</small></div>`).join("")}</div>`;
    el.querySelector(".tracks")?.closest(".card").after(box);
  } catch {}
}

/* ---------- Lylium › Retos ---------- */
MODULES.retos = async el => {
  const [rs, mine] = await Promise.all([esApi("/api/retos"), esApi("/api/estudio/projects?scope=mine").catch(() => [])]), hoy = new Date().toISOString().slice(0, 10);
  const opts = mine.flatMap(p => p.files.filter(f => f.audio).map(f => `<option value="${p.id}|${esc(f.name)}">${esc(p.title)} · ${esc(f.name.replace(/\.[^.]+$/, ""))}</option>`)).join("");
  const card = r => { const abierto = r.fin >= hoy, best = Math.max(0, ...r.entries.map(e => e.votes.length));
    return `<div class="card" data-r="${r.id}"><div class="row" style="justify-content:space-between;gap:10px"><b style="font-size:17px">${esc(r.title)}</b><span class="badge${abierto ? " on" : ""}">${abierto ? "Hasta el " + r.fin.slice(8) + "/" + r.fin.slice(5, 7) : "Cerrado"}</span></div>
      ${r.desc ? `<p style="margin:6px 0 10px;white-space:pre-wrap">${esc(r.desc)}</p>` : ""}
      ${r.entries.map(e => `<div class="lrow"><button class="ghost" data-pl="${e.pid}|${esc(e.name)}" style="min-height:32px;padding:4px 10px">▶︎</button>
        <span class="grow">${esc(e.name_user)}<br><small>${esc(e.name.replace(/\.[^.]+$/, ""))}${!abierto && best && e.votes.length === best ? " · Ganador" : ""}</small></span>
        <button class="vote${e.votes.includes(ME.id) ? " on" : ""}" data-v="${e.user}" ${e.user === ME.id ? "disabled" : ""}>${e.votes.length} votos</button></div>`).join("") || '<p class="meta">Nadie se ha presentado aún.</p>'}
      ${abierto && opts ? `<div class="cm-in" style="margin-top:10px"><select data-e style="flex:1">${opts}</select><button data-go>Presentar</button></div>` : ""}</div>`; };
  el.innerHTML = `<div class="card"><h3 style="margin:0 0 10px">Nuevo reto</h3><div class="cm-in" style="flex-wrap:wrap"><input id="rtT" placeholder="Ej.: beat con este sample en 140 BPM" style="flex:2 1 200px"><input id="rtF" type="date" min="${hoy}" style="flex:1 1 140px"></div>
    <textarea id="rtD" rows="2" placeholder="Reglas, enlace al sample…" style="width:100%;margin-top:8px"></textarea><div class="actions"><button id="rtGo">Crear reto</button>${iaBtn("rtIa", "Idea con IA")}</div></div>${rs.map(card).join("")}`;
  $("#rtIa").onclick = () => iaSheet("Idea de reto", "Propón un reto semanal para un colectivo de productores de trap/plugg: título corto en la primera línea y debajo 3 reglas concretas (BPM, sample o limitación creativa).",
    {useLabel: "Usar este reto", onUse: t => { const [a, ...r] = t.replace(/\*\*/g, "").split("\n").filter(Boolean); $("#rtT").value = a.replace(/^#+\s*|^t[ií]tulo:\s*/i, "").slice(0, 80); $("#rtD").value = r.join("\n").slice(0, 600); }});
  $("#rtGo").onclick = async () => { try { await esApi("/api/retos", {method: "POST", body: {title: $("#rtT").value, fin: $("#rtF").value, desc: $("#rtD").value}}); MODULES.retos(el); } catch (e) { toast(e.message); } };
  el.querySelectorAll("[data-r]").forEach(c => { const id = c.dataset.r, act = b => esApi("/api/retos/" + id, {method: "POST", body: b}).then(() => MODULES.retos(el)).catch(e => toast(e.message));
    c.querySelector("[data-go]")?.addEventListener("click", () => { const [pid, name] = c.querySelector("[data-e]").value.split("|"); act({action: "entry", pid, name}); });
    c.querySelectorAll("[data-v]").forEach(b => b.onclick = () => act({action: "vote", user: b.dataset.v}));
    c.querySelectorAll("[data-pl]").forEach(b => b.onclick = () => { const [pid, name] = b.dataset.pl.split("|"); Player2.play([{pid, name, title: name.replace(/\.[^.]+$/, ""), sub: "Reto"}], 0); });
  });
};

/* ---------- Casa › Turnos ---------- */
MODULES.turnos = async el => {
  const d = await esApi("/api/casa/turnos");
  el.innerHTML = `<div class="card"><h3 style="margin:0 0 4px">Esta semana</h3><p class="meta" style="margin:0 0 10px">Las tareas rotan solas cada lunes.</p>
    ${d.asig.map(a => `<label class="lrow chk" style="gap:10px"><input type="checkbox" data-t="${esc(a.task)}" ${a.done ? "checked" : ""}><span class="grow">${esc(a.task)}</span><b>${esc(a.who)}</b></label>`).join("")}</div>
    <div class="card"><h3 style="margin:0 0 10px">Ajustes</h3><label>Personas (separadas por comas)<input id="tuP" value="${esc(d.people.join(", "))}"></label>
    <label style="margin-top:8px;display:block">Tareas (separadas por comas)<input id="tuT" value="${esc(d.tasks.join(", "))}"></label><button id="tuS" style="margin-top:10px">Guardar</button></div>`;
  el.querySelectorAll("[data-t]").forEach(x => x.onchange = () => esApi("/api/casa/turnos", {method: "PUT", body: {toggle: x.dataset.t}}));
  $("#tuS").onclick = async () => { const sp = v => v.split(",").map(s => s.trim()).filter(Boolean);
    await esApi("/api/casa/turnos", {method: "PUT", body: {people: sp($("#tuP").value), tasks: sp($("#tuT").value)}}); toast("Guardado"); MODULES.turnos(el); };
};

/* acciones del proyecto: «Reproducir» a la vista y el resto en «Más», como en Apple Music */
function esMore(el) {
  const act = el.querySelector(".alb-info .actions"); if (!act || act.querySelector(".esmore")) return;
  const items = [...act.children].filter(x => x.id !== "esPlayAll" && x.id !== "esShare");   // compartir queda a la vista: es lo que más se usa
  if (items.length < 2) return;
  items.forEach(x => x.hidden = true);
  const m = document.createElement("button"); m.className = "ghost esmore"; m.textContent = "Más";
  m.onclick = () => { const sh = modal(`<div class="sheetlist">${items.map((x, i) => `<button data-k="${i}">${esc((x.textContent || "").trim())}</button>`).join("")}</div>`);
    sh.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { sh.remove(); const x = items[+b.dataset.k]; (x.querySelector("button") || x).click(); }); };
  act.appendChild(m);
}

/* ---------- Lylium › Contador (solo quien se apunta; se puede salir y se borra todo) ---------- */
MODULES.contador = async el => {
  const d = await esApi("/api/contador");
  if (!d.apuntado) {
    el.innerHTML = `<div class="card"><h3 style="margin:0 0 6px">Contador</h3><p class="meta" style="margin:0 0 12px">Apunta baretas, blinkazos y bongazos y cada lunes sale el resumen de la semana del grupo. Solo lo ven quienes se apuntan, y si te sales se borra todo lo tuyo.</p>
      <button id="ctJ">Apuntarme</button></div>`;
    $("#ctJ").onclick = async () => { await esApi("/api/contador", {method: "POST", body: {a: "join"}}); MODULES.contador(el); };
    return;
  }
  const max = Math.max(1, ...d.dias), dn = ["L", "M", "X", "J", "V", "S", "D"], hoyIdx = (new Date().getDay() + 6) % 7;
  const g = d.gente.slice().sort((a, b) => (a.semana - a.pasada) - (b.semana - b.pasada));
  el.innerHTML = `<div class="card ct-racha"><span class="ct-fire">${d.racha}</span><span><b>${d.racha === 1 ? "día seguido" : "días seguidos"}</b><small class="meta">${d.racha ? "Días seguidos con algo apuntado." : "Sin racha ahora mismo."} ${d.comodin ? `Comodín: vuelve en ${d.comodin} ${d.comodin === 1 ? "día" : "días"}.` : "Tienes el comodín: si fallas un día, la racha sigue."}</small></span></div>
    <div class="card" style="text-align:center"><small class="meta">Hoy</small><div class="ct-n">${d.hoy}</div>
      <div class="ct-k">${[["bareta", "Bareta"], ["blinkazo", "Blinkazo"], ["bongazo", "Bongazo"]].map(([k, l]) => `<button data-k="${k}"><b>${d.hoy_tipos?.[k] || 0}</b><span>+1 ${l}</span></button>`).join("")}</div>
      <div class="actions" style="justify-content:center"><button class="ghost" id="ctU">Deshacer el último</button></div>
      <div class="ct-bars">${d.dias.map((n, i) => `<div><i style="height:${Math.round(n / max * 100)}%"></i><small>${dn[(hoyIdx - 6 + i + 7) % 7]}</small></div>`).join("")}</div></div>
    <h2>Esta semana</h2><div class="list">${g.map(x => { const dif = x.semana - x.pasada;
      return `<div class="lrow">${avatar(x.name, 32, x.id)}<span class="grow">${esc(typeof displayName === "function" && SOC.people[x.id] ? displayName(x.id) : x.name)}<br><small class="meta">${x.tipos.bareta} baretas · ${x.tipos.blinkazo} blinkazos · ${x.tipos.bongazo} bongazos · la pasada: ${x.pasada}</small></span>
        ${x.racha ? `<small class="ct-r">${x.racha} d seguidos</small>` : ""}<b style="font-size:18px">${x.semana}</b><small class="ct-d ${dif < 0 ? "down" : dif > 0 ? "up" : ""}">${dif > 0 ? "+" + dif : dif || "="}</small></div>`; }).join("")}</div>
    <p class="hint">El lunes empieza la semana de cero. Arriba sale quien más ha bajado respecto a la anterior.</p>
    <div class="actions"><button class="ghost" id="ctL">Salirme y borrar lo mío</button></div>`;
  el.querySelectorAll(".ct-k [data-k]").forEach(b => b.onclick = async () => { await esApi("/api/contador", {method: "POST", body: {a: "add", k: b.dataset.k}}); MODULES.contador(el); });
  $("#ctU").onclick = async () => { await esApi("/api/contador", {method: "POST", body: {a: "undo"}}); MODULES.contador(el); };
  $("#ctL").onclick = async () => { if (!confirm("¿Salirte del contador? Se borra todo lo tuyo.")) return; await esApi("/api/contador", {method: "POST", body: {a: "leave"}}); MODULES.contador(el); };
};
