/* Música: teaser para redes y planificador de lanzamientos */
async function waitJob(id, onTick) {
  for (;;) {
    const j = await esApi("/api/jobs/" + encodeURIComponent(id));
    if (!j.status) throw new Error("No se pudo leer el estado del trabajo.");
    onTick && onTick(j);
    if (j.status === "done") return j;
    if (j.status === "error") throw new Error(j.error || "Error");
    await new Promise(r => setTimeout(r, 1200));
  }
}

MODULES.teaser = async el => {
  const lib = (await esApi("/api/library")).items.filter(i => i.files?.mix);
  if (!lib.length) { el.innerHTML = `<div class="card"><p class="meta">Primero baja un tema en «Links y stems».</p></div>`; return; }
  const sel = el.dataset.sel || lib[0].folder;
  el.innerHTML = `<div class="card">
    <p class="hint" style="margin-top:0">Busca el momento más fuerte del tema (drop o estribillo), arranca en un compás y monta un vídeo con portada, forma de onda y título.</p>
    <div class="form">
      <label class="wide">Tema<select id="tzT">${lib.map(i => `<option value="${esc(i.folder)}" ${i.folder === sel ? "selected" : ""}>${esc(i.meta?.title || i.folder)}</option>`).join("")}</select></label>
      <label>Formato<select id="tzF"><option value="9:16">Vertical 9:16 (TikTok, Reels, Shorts)</option><option value="1:1">Cuadrado 1:1</option><option value="16:9">Horizontal 16:9</option></select></label>
      <label>Duración<select id="tzS"><option>15</option><option selected>30</option><option>45</option><option>60</option></select></label>
      <label>Empezar en (segundos)<input id="tzStart" type="number" step="0.1" placeholder="automático"></label>
      <label>Título<input id="tzTitle" placeholder="el del vídeo"></label>
      <label>Subtítulo<input id="tzSub" placeholder="artista o canal"></label>
      <label>Portada propia (opcional)<input id="tzCover" type="file" accept="image/*"></label>
    </div>
    <div class="actions"><button id="tzGo">Crear teaser</button><span class="meta" id="tzMsg" role="status"></span></div>
  </div>
  <div id="tzList"></div>`;
  const tema = el.querySelector("#tzT"), lista = el.querySelector("#tzList"), mensaje = el.querySelector("#tzMsg");
  let peticion = 0;
  const listTeasers = async () => {
    const actual = ++peticion;
    lista.textContent = "Cargando teasers…";
    try {
      const vids = await esApi("/api/teasers/" + encodeURIComponent(tema.value));
      if (actual !== peticion) return;
      lista.innerHTML = vids.length ? `<h2>Teasers de este tema</h2><div class="grid2">${vids.slice().reverse().map(v => `<div class="card">
      <video src="${fileUrl(v)}" controls playsinline preload="none" style="width:100%;max-height:520px;border-radius:12px;background:#000"></video>
      <div class="meta" style="margin-top:8px">${esc(v.split("/").pop())}</div>
      <div class="actions"><a href="${fileUrl(v)}" download><button class="ghost">Descargar MP4</button></a></div></div>`).join("")}</div>` : "";
    } catch (e) {
      if (actual === peticion) lista.textContent = e.message;
    }
  };
  $("#tzT").onchange = () => { el.dataset.sel = $("#tzT").value; listTeasers(); };
  $("#tzGo").onclick = async () => {
    const f = tema.value, b = $("#tzGo");
    b.disabled = true;
    mensaje.textContent = "Preparando teaser…";
    try {
      const cov = $("#tzCover").files[0];
      const body = {folder: f, seconds: +$("#tzS").value, format: $("#tzF").value,
        start: $("#tzStart").value === "" ? null : +$("#tzStart").value,
        title: $("#tzTitle").value || null, subtitle: $("#tzSub").value === "" ? null : $("#tzSub").value};
      if (cov) {
        const fd = new FormData();
        fd.append("file", cov);
        await esApi("/api/cover/" + encodeURIComponent(f), {method: "POST", body: fd});
      }
      const j = await esApi("/api/teaser", {method: "POST", body});
      const done = await waitJob(j.id, s => mensaje.textContent = s.message || "Preparando teaser…");
      mensaje.textContent = `Listo. Empieza en ${fmtT(done.start)}.`;
      if (tema.value === f) listTeasers();
    } catch (e) { mensaje.textContent = e.message; }
    finally { b.disabled = false; }
  };
  listTeasers();
};

/* --- lanzamientos: checklist con fechas relativas al día de salida --- */
const RELEASE_TEMPLATE = [
  [-28, "Máster final (WAV 24 bits, 44,1 kHz) y versión instrumental"],
  [-28, "Portada lista (3000 × 3000 px, sin textos pequeños ni logos de tiendas)"],
  [-25, "Metadatos: título, artistas, compositores, productor, género y créditos"],
  [-21, "Subir a la distribuidora (muchas piden de 2 a 4 semanas de margen)"],
  [-14, "Plan de contenidos: 3–5 vídeos cortos y fechas de publicación"],
  [-10, "Crear los teasers (pestaña «Teaser para redes»)"],
  [-7, "Pitch en Spotify for Artists (como muy tarde 7 días antes para entrar en Radar de Novedades)"],
  [-7, "Enlace de pre-save o smart link en la bio"],
  [-3, "Publicar el primer teaser"],
  [0, "Día de salida: post, stories y mensaje a tu gente"],
  [2, "Escribir a playlists, blogs y radios pequeñas"],
  [7, "Revisar resultados (oyentes, guardados, de dónde vienen) y apuntar qué funcionó"],
];
MODULES.rel = async el => {
  const rels = (await DB.list("lanzamientos")).sort((a, b) => a.fecha.localeCompare(b.fecha));
  el.innerHTML = `<div class="card"><div class="actions" style="margin:0"><button id="rlAdd">Nuevo lanzamiento</button></div>
    <p class="hint">Pon la fecha de salida y te calculo cuándo toca cada paso. Puedes añadir o quitar tareas.</p></div>
    ${rels.map(r => {
      const done = (r.tareas || []).filter(t => t.hecha).length, total = (r.tareas || []).length;
      return `<div class="card" style="margin-top:12px" data-r="${r.id}">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline">
          <h3 style="margin:0">${esc(r.titulo)}</h3><span class="meta">Sale el ${new Date(r.fecha + "T12:00").toLocaleDateString("es-ES", {day: "numeric", month: "long", year: "numeric"})} · ${daysTo(r.fecha) > 0 ? `faltan ${daysTo(r.fecha)} días` : daysTo(r.fecha) === 0 ? "¡hoy!" : `hace ${-daysTo(r.fecha)} días`}</span></div>
        <div class="bar"><i style="width:${total ? done / total * 100 : 0}%"></i></div>
        <div class="list">${(r.tareas || []).map((t, i) => { const d = addDays(r.fecha, t.dias), n = daysTo(d);
          return `<label class="lrow" style="cursor:pointer"><input type="checkbox" data-i="${i}" ${t.hecha ? "checked" : ""}>
          <span class="grow" style="${t.hecha ? "text-decoration:line-through;color:var(--mute)" : ""}">${esc(t.t)}</span>
          <small class="${!t.hecha && n < 0 ? "due" : !t.hecha && n <= 3 ? "soon" : ""}">${fmtDate(d)}</small>
          <button class="x" data-del="${i}" title="Quitar">✕</button></label>`; }).join("")}</div>
        <div class="actions"><button class="ghost" data-add>Añadir tarea</button><button class="ghost" data-edit>Editar</button></div></div>`;
    }).join("")}`;
  const reload = () => MODULES.rel(el);
  const fields = [{k: "titulo", label: "Título del tema"}, {k: "fecha", label: "Fecha de salida", type: "date", def: addDays(today(), 35)}, {k: "notas", label: "Notas", type: "textarea"}];
  $("#rlAdd").onclick = () => formModal("Nuevo lanzamiento", fields, {}, async o => {
    if (!o.titulo || !o.fecha) return alert("Pon título y fecha"), false;
    await DB.add("lanzamientos", {...o, tareas: RELEASE_TEMPLATE.map(([dias, t]) => ({dias, t, hecha: false}))}); reload();
  });
  el.querySelectorAll("[data-r]").forEach(card => {
    const r = rels.find(x => x.id === card.dataset.r);
    const save = () => DB.put("lanzamientos", r.id, {tareas: r.tareas}).then(reload);
    card.querySelectorAll("input[data-i]").forEach(c => c.onchange = () => { r.tareas[c.dataset.i].hecha = c.checked; save(); });
    card.querySelectorAll("[data-del]").forEach(b => b.onclick = e => { e.preventDefault(); r.tareas.splice(b.dataset.del, 1); save(); });
    card.querySelector("[data-add]").onclick = () => formModal("Nueva tarea", [{k: "t", label: "Tarea", wide: true}, {k: "fecha", label: "Fecha", type: "date", def: today()}], {}, async o => {
      r.tareas.push({t: o.t, dias: daysTo(o.fecha) - daysTo(r.fecha), hecha: false}); r.tareas.sort((a, b) => a.dias - b.dias); await save();
    });
    card.querySelector("[data-edit]").onclick = () => formModal("Editar lanzamiento", fields, r, async o => { await DB.put("lanzamientos", r.id, o); reload(); },
      async () => { await DB.del("lanzamientos", r.id); reload(); });
  });
};
