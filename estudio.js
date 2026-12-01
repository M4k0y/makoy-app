/* Makoy Estudio: proyectos compartidos con amigos (portadas, pistas, descargas, invitaciones y bandeja de FL) */
const ES = {me: null, projects: {}};
const fmtSize = b => b > 1e9 ? (b / 1e9).toFixed(1) + " GB" : b > 1e6 ? (b / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1e3)) + " KB";
const fileHref = (pid, n, fmt = "orig", dl = 0) => `/estudio-files/${pid}/${encodeURIComponent(n)}?fmt=${fmt}&dl=${dl}`;
const coverHtml = (p, size = "") => p.cover
  ? `<img class="alb-cover ${size}" src="${fileHref(p.id, p.cover, size ? "orig" : "thumb")}&v=${encodeURIComponent(p.updated)}" alt="" loading="lazy" decoding="async">`
  : `<div class="alb-cover ${size} alb-ph" style="--h:${[...p.title].reduce((a, c) => a + c.charCodeAt(0), 0) % 360}"><span>${esc(p.title.slice(0, 2).toUpperCase())}</span></div>`;

async function esApi(url, opts = {}) {
  const init = opts.body && !(opts.body instanceof FormData) ? {...opts, headers: {"Content-Type": "application/json"}, body: JSON.stringify(opts.body)} : opts;
  let r;
  for (let i = 0; ; i++) {   // si se corta la red un momento, las lecturas se reintentan solas
    try { r = await fetch(url, init); break; }
    catch { if (i >= 1 || (opts.method && opts.method !== "GET")) throw new Error("Sin conexión con Makoy. Revisa internet o si el Mac está encendido."); await new Promise(x => setTimeout(x, 800)); }
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(typeof d.detail === "string" ? d.detail
    : {401: "Tienes que volver a entrar", 403: "No tienes acceso a esto", 404: "Ya no existe", 413: "El archivo es demasiado grande", 429: "Demasiadas peticiones, espera un momento"}[r.status]
    || (r.status >= 500 ? "Fallo en el servidor. Prueba otra vez en un momento." : "No se ha podido completar")), {status: r.status});
  return d;
}

/* ---------- cuadrícula de proyectos ---------- */
async function esGrid(el, scope) {
  if (el.dataset.open) return esProject(el, el.dataset.open);
  const ps = await esApi("/api/estudio/projects?scope=" + scope);
  const mine = scope === "mine";
  el.innerHTML = `
    ${mine ? `<div class="actions" style="margin:0 0 16px"><button id="esNew">Nuevo proyecto</button>
      <span class="meta">Álbumes, EP, singles, ideas o beats: sube los WAV, el .flp o lo que quieras.</span></div>`
      : `<p class="meta" style="margin:0 0 16px">Lo que el resto ha compartido con el grupo. Puedes escucharlo y descargarlo.</p>`}
    ${ps.length ? `<div class="albs">${ps.map(p => `<button class="alb" data-p="${p.id}">${coverHtml(p)}
      <b>${esc(p.title)}</b><small>${esc(p.tipo)}${mine ? "" : " · " + esc(p.owner_name)} · ${p.files.filter(f => f.audio).length} pistas${p.shared && mine ? " · compartido" : ""}</small></button>`).join("")}</div>`
      : `<div class="card"><p class="meta" style="margin:0">${mine ? "Aún no tienes proyectos. Crea uno y sube tus temas." : "Nadie ha compartido nada todavía."}</p></div>`}`;
  el.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { el.dataset.open = b.dataset.p; esPush(); esProject(el, b.dataset.p); });
  const nb = el.querySelector("#esNew");
  if (nb) nb.onclick = () => formModal("Nuevo proyecto", [
    {k: "title", label: "Título", wide: true},
    {k: "tipo", label: "Tipo", type: "select", options: ["Idea", "Single", "EP", "Álbum", "Beat", "Otro"]},
    {k: "fecha", label: "Salida prevista (opcional)", type: "date"},
    {k: "desc", label: "Descripción o notas", type: "textarea"},
    {k: "vis", label: "¿Quién lo ve?", type: "select", options: ["Solo yo (privado)", "Todo el grupo"]},
  ], {}, async o => {
    if (!o.title) return toast("Ponle un título"), false;
    const {vis, ...datos} = o;
    const p = await esApi("/api/estudio/projects", {method: "POST", body: {...datos, fecha: o.fecha || null, shared: vis === "Todo el grupo"}});
    el.dataset.open = p.id; esPush(); esProject(el, p.id);
  });
}

/* ---------- vista de un proyecto ---------- */
async function esProject(el, pid) {
  let p;
  try { p = await esApi("/api/estudio/projects/" + pid); } catch { delete el.dataset.open; return esGrid(el, el.dataset.scope); }
  ES.projects[pid] = p;
  const audio = p.files.filter(f => f.audio), other = p.files.filter(f => !f.audio && f.name !== p.cover);
  const total = audio.reduce((s, f) => s + (f.duration || 0), 0);
  el.innerHTML = `
    <button class="ghost back" id="esBack">‹ ${el.dataset.scope === "mine" ? "Mis proyectos" : "Del grupo"}</button>
    <div class="alb-head">${coverHtml(p, "big")}
      <div class="alb-info"><small class="lbl">${esc(p.tipo)}${p.fecha ? " · sale el " + new Date(p.fecha + "T12:00").toLocaleDateString("es-ES", {day: "numeric", month: "long", year: "numeric"}) : ""}</small>
        <h2 style="margin:4px 0 4px;font-size:30px">${esc(p.title)}</h2>
        <div class="meta">${esc(p.owner_name)} · ${audio.length} pistas${total ? " · " + Math.round(total / 60) + " min" : ""}${p.shared ? " · compartido con el grupo" : " · privado"}</div>
        ${p.desc ? `<p style="white-space:pre-wrap;margin:10px 0 0">${esc(p.desc)}</p>` : ""}
        <div class="actions">${audio.length ? `<button id="esPlayAll">▶︎ Reproducir</button>` : ""}
          ${p.files.length ? `<a href="/estudio-files/${p.id}.zip" download><button class="ghost">Descargar todo (ZIP)</button></a>` : ""}
          ${p.can_edit ? `${audio.length ? `<button class="ghost" id="esSilAll">Quitar silencios a todo</button>` : ""}<button class="ghost" id="esShare">${p.shared ? "Hacer privado" : "Compartir con el grupo"}</button><button class="ghost" id="esEdit">Editar</button>` : ""}</div>
      </div></div>
    ${p.can_edit ? `<label class="drop-up" id="esDrop"><input type="file" id="esFiles" multiple hidden>
      <b>Subir archivos</b><span class="meta">Arrastra aquí WAV, MP3, .flp, stems, letras… o toca para elegir</span><div class="bar" id="esBar" hidden><i></i></div></label>` : ""}
    <div class="card" style="margin-top:14px;padding:6px 6px">
      ${audio.length ? `<div class="tracks">${audio.map((f, i) => `<div class="trk" data-n="${esc(f.name)}"${p.can_edit && audio.length > 1 ? ` draggable="true"` : ""}>
        ${p.can_edit && audio.length > 1 ? `<span class="trk-grip" title="Arrastra para reordenar" aria-hidden="true">⋮⋮</span>` : ""}
        <button class="trk-play" data-i="${i}" aria-label="Reproducir"><span class="num">${i + 1}</span><span class="pl">▶︎</span></button>
        <div class="grow"><b>${esc(f.name.replace(/\.[^.]+$/, ""))}</b><small>${f.name.split(".").pop().toUpperCase()} · ${fmtSize(f.size)}</small>${typeof creditsLine === "function" ? creditsLine(p, f.name) : ""}
          <canvas class="trk-wave" data-w="${esc(f.name)}" data-i="${i}" title="Toca para saltar a ese punto"></canvas></div>
        <small class="dur">${f.duration ? fmtT(f.duration) : ""}</small>
        <button class="x more" data-dl="${esc(f.name)}" title="Descargar">⋯</button></div>`).join("")}</div>`
        : `<p class="meta" style="padding:12px 14px;margin:0">Todavía no hay audio.</p>`}
    </div>
    ${other.length ? `<h2>Otros archivos</h2><div class="list">${other.map(f => `<div class="lrow"><span class="grow">${esc(f.name)}<br><small>${fmtSize(f.size)}</small></span>
      <a href="${fileHref(p.id, f.name, "orig", 1)}"><button class="ghost" style="min-height:34px;padding:6px 12px">Descargar</button></a>
      ${p.can_edit ? `<button class="x" data-del="${esc(f.name)}">✕</button>` : ""}</div>`).join("")}</div>` : ""}`;

  $("#esBack").onclick = () => { if (history.state?.esp) return history.back(); delete el.dataset.open; esGrid(el, el.dataset.scope); };
  if (typeof projectComments === "function") projectComments(el, p);
  const tracks = audio.map(f => ({pid: p.id, name: f.name, title: f.name.replace(/\.[^.]+$/, ""), sub: p.title, cover: p.cover ? fileHref(p.id, p.cover) : null}));
  el.querySelectorAll(".trk-play").forEach(b => b.onclick = () => Player2.play(tracks, +b.dataset.i));
  pistas(el, ".trk-play", b => tracks[+b.dataset.i]);
  esWaves(el, p, tracks);
  if (p.can_edit && audio.length > 1) esReorder(el, p, () => esProject(el, pid));
  $("#esPlayAll")?.addEventListener("click", () => Player2.play(tracks, 0));
  el.querySelectorAll("[data-dl]").forEach(b => b.onclick = () => {
    const n = b.dataset.dl, isWav = /\.wav$/i.test(n);
    const m = modal(`<h3 style="margin:0">${esc(n)}</h3><div class="sheetlist">
      <button id="dlNext">▶︎ Reproducir a continuación</button><button id="dlQueue">＋ Añadir a la cola</button>
      <a href="${fileHref(p.id, n, "orig", 1)}"><button>Descargar original${isWav ? " (WAV)" : ""}</button></a>
      ${isWav ? "" : `<a href="${fileHref(p.id, n, "wav", 1)}"><button>Descargar en WAV (24 bits)</button></a>`}
      <a href="${fileHref(p.id, n, "mp3", 1)}"><button>Descargar en MP3 (320 kbps)</button></a>
      ${p.can_edit && typeof creditsModal === "function" ? `<button id="dlCred">Créditos (con quién es)</button>` : ""}
      ${p.can_edit ? `<button id="dlSil">Quitar silencios del principio y del final</button><button id="dlCut">Recortar inicio y final…</button><button id="dlDel" style="color:var(--err)">Quitar del proyecto</button>` : ""}</div>`);
    const tq = tracks.find(t => t.name === n);
    m.querySelector("#dlNext").onclick = () => { m.remove(); Player2.encolar(tq, true); };
    m.querySelector("#dlQueue").onclick = () => { m.remove(); Player2.encolar(tq, false); };
    m.querySelector("#dlSil")?.addEventListener("click", () => { m.remove(); esSilence(el, p, [n]); });
    m.querySelector("#dlCut")?.addEventListener("click", () => { m.remove(); esCutSheet(el, p, n); });
    m.querySelector("#dlCred")?.addEventListener("click", () => { m.remove(); creditsModal(p, [n], () => esProject(el, pid)); });
    m.querySelectorAll("a").forEach(a => a.onclick = () => setTimeout(() => m.remove(), 300));
    m.querySelector("#dlDel")?.addEventListener("click", () => { m.remove(); esRemove(el, p, n); });
  });
  el.querySelectorAll("[data-del]").forEach(b => b.onclick = () => esRemove(el, p, b.dataset.del));
  if (!p.can_edit) return;
  $("#esSilAll")?.addEventListener("click", () => esSilence(el, p, []));
  $("#esShare").onclick = async () => { try { await esApi("/api/estudio/projects/" + pid, {method: "PUT", body: {shared: !p.shared}}); } catch (err) { return toast("No se ha cambiado: " + err.message); } toast(p.shared ? "Ahora es privado" : "Compartido con el grupo: ya sale en «Del grupo»"); esProject(el, pid); };
  $("#esEdit").onclick = () => {
    const m = formModal("Editar proyecto", [
      {k: "title", label: "Título", wide: true}, {k: "tipo", label: "Tipo", type: "select", options: ["Idea", "Single", "EP", "Álbum", "Beat", "Otro"]},
      {k: "fecha", label: "Salida prevista", type: "date"}, {k: "desc", label: "Descripción o notas", type: "textarea"},
    ], p, async o => { await esApi("/api/estudio/projects/" + pid, {method: "PUT", body: {...o, fecha: o.fecha || null}}); esProject(el, pid); },
    async () => { await esApi("/api/estudio/projects/" + pid, {method: "DELETE"}); toast("Proyecto movido a la Papelera del Mac"); delete el.dataset.open; esGrid(el, el.dataset.scope); });
    const sheet = document.querySelector(".modal:last-child .card");
    const cv = document.createElement("label"); cv.className = "ghost"; cv.style.cssText = "display:inline-block;margin-top:12px;padding:10px 14px;border-radius:12px;cursor:pointer;font-weight:590";
    cv.innerHTML = `Cambiar portada<input type="file" accept="image/*" hidden>`;
    sheet.querySelector(".form").after(cv);
    cv.querySelector("input").onchange = async e => {
      const fd = new FormData(); fd.append("file", e.target.files[0]);
      await esApi(`/api/estudio/projects/${pid}/cover`, {method: "POST", body: fd}); toast("Portada actualizada");
      document.querySelector(".modal")?.remove(); esProject(el, pid);
    };
  };
  const send = files => {
    if (!files.length) return;
    const fd = new FormData(); [...files].forEach(f => fd.append("files", f));
    const bar = $("#esBar"), lbl = $("#esDrop b"), n = files.length; bar.hidden = false; lbl.textContent = "Subiendo… 0 %";
    const fin = msg => { bar.hidden = true; lbl.textContent = "Subir archivos"; $("#esFiles").value = ""; if (msg) toast(msg); };
    const x = new XMLHttpRequest(); x.open("POST", `/api/estudio/projects/${pid}/files`);
    x.upload.onprogress = e => { if (e.lengthComputable) { const pc = Math.round(e.loaded / e.total * 100); bar.firstElementChild.style.width = pc + "%"; lbl.textContent = pc < 100 ? `Subiendo… ${pc} %` : "Guardando en el Mac…"; } };
    x.onload = () => { if (x.status < 300) { fin(`${n} archivo${n > 1 ? "s" : ""} subido${n > 1 ? "s" : ""}`); esProject(el, pid);
      try { const np = JSON.parse(x.responseText), had = new Set(p.files.map(f => f.name)), nuevos = np.files.filter(f => f.audio && !had.has(f.name)).map(f => f.name);
        if (nuevos.length && typeof creditsModal === "function") creditsModal(np, nuevos, () => esProject(el, pid));
        if (nuevos.length && !np.shared) toast("Subido. El proyecto es privado: toca «Compartir con el grupo» para que lo escuchen", 6000); } catch {} }
      else { let d = ""; try { d = JSON.parse(x.responseText).detail; } catch {} fin(d || (x.status === 413 ? "El archivo es demasiado grande" : `No se pudo subir (error ${x.status})`)); } };
    x.onerror = () => fin("Se cortó la conexión al subir. Si es muy grande, prueba con la wifi de casa y la pantalla encendida.");
    x.send(fd);
  };
  $("#esFiles").onchange = e => send(e.target.files);
  const dz = $("#esDrop");
  ["dragover", "dragenter"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove("over"); }));
  dz.addEventListener("drop", e => send(e.dataTransfer.files));
}

/* ---------- quitar un tema (hoja propia: confirm() no siempre funciona en la app ni en el móvil) ---------- */
function esRemove(el, p, n) {
  const m = modal(`<h3 style="margin:0">¿Quitar «${esc(n.replace(/\.[^.]+$/, ""))}»?</h3>
    <p class="meta">Sale del proyecto y va a la Papelera del Mac de Álvaro, por si hay que recuperarlo.</p>
    <div class="actions"><button class="ghost" id="rmNo">Cancelar</button><button id="rmYes" class="danger">Quitar</button></div>`);
  m.querySelector("#rmNo").onclick = () => m.remove();
  m.querySelector("#rmYes").onclick = async e => {
    e.target.disabled = true;
    try { await esApi(`/api/estudio/projects/${p.id}/files/${encodeURIComponent(n)}`, {method: "DELETE"}); m.remove(); toast("Quitado del proyecto"); esProject(el, p.id); }
    catch (err) { e.target.disabled = false; toast(err.message || "No se pudo quitar"); }
  };
}

/* ---------- recortes: silencios automáticos (uno o todos) y recorte manual sobre la onda ---------- */
async function esSilence(el, p, names) {
  const n = names.length || p.files.filter(f => f.audio).length;
  const m = modal(`<h3 style="margin:0">Quitando silencios…</h3><p class="meta">${n === 1 ? "1 tema" : n + " temas"}. El original queda copiado en la Papelera del Mac de Álvaro.</p><div class="bar"><i style="width:35%;animation:none"></i></div>`);
  m.onclick = null;
  try {
    const r = await esApi(`/api/estudio/projects/${p.id}/trim`, {method: "POST", body: {names, mode: "auto"}});
    const cut = Object.values(r.trimmed).filter(x => x > 0), sec = cut.reduce((a, b) => a + b, 0);
    m.remove();
    toast(cut.length ? `Recortados ${cut.length} tema${cut.length > 1 ? "s" : ""} (${sec.toFixed(1)} s de silencio fuera)` : "No había silencios que quitar");
    if (r.errors.length) toast(r.errors[0]);
    esProject(el, p.id);
  } catch (e) { m.remove(); toast(e.message); }
}

async function esCutSheet(el, p, name) {
  const f = p.files.find(x => x.name === name), dur = f?.duration || 0;
  if (!dur) return toast("No sé cuánto dura este tema");
  const m = modal(`<h3 style="margin:0">Recortar «${esc(name.replace(/\.[^.]+$/, ""))}»</h3>
    <p class="meta">Arrastra los dos tiradores: lo de fuera se quita. El original queda en la Papelera del Mac.</p>
    <div class="cutbox"><canvas id="cutW"></canvas><div class="cutsh l" id="cutL"></div><div class="cutsh r" id="cutR"></div></div>
    <div class="cutrng"><input type="range" id="cutA" min="0" max="1000" value="0" aria-label="Inicio"><input type="range" id="cutB" min="0" max="1000" value="1000" aria-label="Final"></div>
    <div class="kpi" style="margin-top:10px"><div><small>Inicio</small><strong id="cutTa">0:00.0</strong></div><div><small>Final</small><strong id="cutTb"></strong></div><div><small>Queda</small><strong id="cutTd"></strong></div></div>
    <div class="actions"><button class="ghost" id="cutPlay">Escuchar el recorte</button><button id="cutGo">Recortar</button></div>`);
  const au = new Audio(fileHref(p.id, name, "aac")); au.preload = "auto";
  let stopT;
  const remove = m.remove.bind(m);
  m.remove = () => { clearInterval(stopT); au.pause(); au.removeAttribute("src"); au.load(); remove(); };
  const A = m.querySelector("#cutA"), B = m.querySelector("#cutB");
  const t = v => v / 1000 * dur, fm = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
  const upd = () => {
    if (+A.value > +B.value - 5) A.value = +B.value - 5;
    m.querySelector("#cutL").style.width = A.value / 10 + "%"; m.querySelector("#cutR").style.width = (1000 - B.value) / 10 + "%";
    m.querySelector("#cutTa").textContent = fm(t(A.value)); m.querySelector("#cutTb").textContent = fm(t(B.value)); m.querySelector("#cutTd").textContent = fm(t(B.value - A.value));
  };
  A.oninput = B.oninput = () => { if (+B.value < +A.value + 5) B.value = +A.value + 5; upd(); };
  upd();
  esApi(`/api/estudio/projects/${p.id}/peaks/${encodeURIComponent(name)}?n=240`).then(pk => {
    if (m.isConnected) drawWave(m.querySelector("#cutW"), pk, 1);
  }).catch(() => {});
  m.querySelector("#cutPlay").onclick = async () => {
    if (!au.paused) { au.pause(); return; }
    Player2.a.pause();
    try { au.currentTime = t(A.value); await au.play(); }
    catch { if (m.isConnected) toast("No se pudo reproducir el recorte."); return; }
    if (!m.isConnected || au.paused) return;
    clearInterval(stopT);
    stopT = setInterval(() => { if (au.currentTime >= t(B.value)) au.pause(); }, 50);
  };
  au.onplay = au.onpause = au.onended = () => {
    if (au.paused) clearInterval(stopT);
    m.querySelector("#cutPlay").textContent = au.paused ? "Escuchar el recorte" : "Parar";
  };
  m.querySelector("#cutGo").onclick = async e => {
    e.target.disabled = true; e.target.textContent = "Recortando…";
    try { await esApi(`/api/estudio/projects/${p.id}/trim`, {method: "POST", body: {names: [name], mode: "manual", start: t(A.value), end: t(B.value)}});
      m.remove(); toast("Tema recortado"); esProject(el, p.id); }
    catch (err) { e.target.disabled = false; e.target.textContent = "Recortar"; toast(err.message); }
  };
}

/* ---------- navegación: Atrás del móvil y volver a tocar la pestaña cierran el proyecto ---------- */
function esPush() { try { history.pushState({esp: 1}, ""); } catch {} }
function esCloseOpen() {
  for (const t of ["estmine", "estgroup"]) { const el = $("#tab-" + t);
    if (el?.dataset.open) { delete el.dataset.open; if (!el.hidden) esGrid(el, el.dataset.scope); } }
}
addEventListener("popstate", () => esCloseOpen());
document.addEventListener("tab", e => { ES.prev = ES.cur; ES.cur = e.detail; });

/* ---------- forma de onda por pista (picos ligeros calculados en el Mac y cacheados) ---------- */
const WAVES = {};
function drawWave(cv, pk, frac = 0) {
  const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext("2d"); g.scale(dpr, dpr);
  const css = getComputedStyle(cv), on = css.getPropertyValue("--accent").trim() || "#ff375f", off = css.getPropertyValue("--line").trim() || "#444";
  const n = pk.length, bw = w / n;
  for (let i = 0; i < n; i++) {
    const v = Math.max(0.04, pk[i]) * (h - 2);
    g.fillStyle = i / n < frac ? on : off;
    g.fillRect(i * bw + bw * 0.15, (h - v) / 2, Math.max(1, bw * 0.7), v);
  }
}
async function esWaves(el, p, tracks) {
  const cvs = [...el.querySelectorAll(".trk-wave")];
  for (const cv of cvs) {
    const key = p.id + "/" + cv.dataset.w + "@" + p.updated;
    try {
      WAVES[key] ||= await esApi(`/api/estudio/projects/${p.id}/peaks/${encodeURIComponent(cv.dataset.w)}`);
      cv._pk = WAVES[key]; drawWave(cv, cv._pk, esFrac(p.id, cv.dataset.w));
    } catch { cv.hidden = true; }
    cv.onclick = e => {
      const r = cv.getBoundingClientRect(), frac = (e.clientX - r.left) / r.width, i = +cv.dataset.i, t = Player2.q[Player2.i];
      const seek = () => { if (Player2.a.duration) Player2.a.currentTime = frac * Player2.a.duration; };
      if (t && t.pid === p.id && t.name === cv.dataset.w) return seek();
      Player2.play(tracks, i); Player2.a.addEventListener("loadedmetadata", seek, {once: true});
    };
  }
}
const esFrac = (pid, name) => { const t = Player2.q[Player2.i]; return t && t.pid === pid && t.name === name && Player2.a.duration ? Player2.a.currentTime / Player2.a.duration : 0; };
function esWaveTick() {
  const t = Player2.q[Player2.i]; if (!t) return;
  document.querySelectorAll(".trk-wave").forEach(cv => { if (!cv._pk) return;
    const playing = cv.closest(".trk")?.dataset.n === t.name && document.querySelector(".alb-head");
    if (playing || cv._lit) { drawWave(cv, cv._pk, playing ? esFrac(t.pid, cv.dataset.w) : 0); cv._lit = !!playing; } });
}

/* ---------- reordenar pistas arrastrando (ratón o dedo) ---------- */
function esReorder(el, p, done) {
  const box = el.querySelector(".tracks"); if (!box) return;
  let drag = null;
  const save = async () => {
    const order = [...box.querySelectorAll(".trk")].map(r => r.dataset.n);
    const before = p.files.filter(f => f.audio).map(f => f.name);
    if (order.join("\n") === before.join("\n")) return;
    try { await esApi("/api/estudio/projects/" + p.id, {method: "PUT", body: {order}}); toast("Orden guardado"); } catch (e) { toast(e.message); }
    done();
  };
  const over = y => [...box.querySelectorAll(".trk:not(.dragging)")].find(r => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
  box.querySelectorAll(".trk").forEach(r => {
    r.addEventListener("dragstart", e => { drag = r; r.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.dataset.n); });
    r.addEventListener("dragend", () => { r.classList.remove("dragging"); drag = null; save(); });
    // en el móvil: mantener el asa y arrastrar
    const grip = r.querySelector(".trk-grip");
    grip?.addEventListener("touchstart", e => { drag = r; r.classList.add("dragging"); e.preventDefault(); }, {passive: false});
    grip?.addEventListener("touchmove", e => { if (!drag) return; e.preventDefault(); const nx = over(e.touches[0].clientY); nx ? box.insertBefore(drag, nx) : box.appendChild(drag); }, {passive: false});
    grip?.addEventListener("touchend", () => { if (!drag) return; drag.classList.remove("dragging"); drag = null; save(); });
  });
  box.addEventListener("dragover", e => { if (!drag) return; e.preventDefault(); const nx = over(e.clientY); nx ? box.insertBefore(drag, nx) : box.appendChild(drag); });
}

/* ---------- minirreproductor (estilo Apple Music) ---------- */
const Player2 = {
  q: [], i: 0, a: new Audio(),
  play(q, i) { this.q = q; this.go(i); },
  go(i) {
    if (i < 0 || i >= this.q.length) return;
    this.i = i; const t = this.q[i];
    this.a.src = t.href || fileHref(t.pid, t.name); this.a.play().catch(() => {});
    this.render();
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = new MediaMetadata({title: t.title, artist: t.sub, artwork: t.cover ? [{src: t.cover, sizes: "1200x1200"}] : []});
  },
  render() {
    let el = $("#mini");
    if (!el) { el = document.createElement("div"); el.id = "mini"; el.className = "mini"; document.body.appendChild(el); }
    const t = this.q[this.i];
    el.innerHTML = `${t.cover ? `<img src="${t.cover}">` : `<div class="mini-ph">♪</div>`}
      <div class="grow" style="min-width:0"><b>${esc(t.title)}</b><small>${esc(t.sub)}</small><div class="mini-bar"><i id="miniPos"></i></div></div>
      <button class="x" id="miniPrev">⏮</button><button class="x" id="miniPP" style="font-size:22px">${this.a.paused ? "▶︎" : "❚❚"}</button><button class="x" id="miniNext">⏭</button><button class="x" id="miniX">✕</button>`;
    $("#miniPP").onclick = () => this.a.paused ? this.a.play() : this.a.pause();
    $("#miniPrev").onclick = () => this.a.currentTime > 3 ? (this.a.currentTime = 0) : this.go(this.i - 1);
    $("#miniNext").onclick = () => this.go(this.i + 1);
    $("#miniX").onclick = () => { this.a.pause(); el.remove(); };
    el.querySelector(".mini-bar").onclick = e => { const r = e.currentTarget.getBoundingClientRect(); this.a.currentTime = (e.clientX - r.left) / r.width * this.a.duration; };
  },
};
Player2.a.ontimeupdate = () => { const b = $("#miniPos"); if (b && Player2.a.duration) b.style.width = (Player2.a.currentTime / Player2.a.duration * 100) + "%"; esWaveTick(); };
Player2.a.onplay = Player2.a.onpause = () => { const b = $("#miniPP"); if (b) b.textContent = Player2.a.paused ? "▶︎" : "❚❚"; };
Player2.a.onended = () => Player2.go(Player2.i + 1);

/* ---------- módulos ---------- */
const esReTap = (el, t) => { if (ES.prev === t && el.dataset.open) { delete el.dataset.open; if (history.state?.esp) try { history.back(); } catch {} } };
MODULES.estmine = el => { esReTap(el, "estmine"); el.dataset.scope = "mine"; return esGrid(el, "mine"); };
MODULES.estgroup = el => { esReTap(el, "estgroup"); el.dataset.scope = "shared"; return esGrid(el, "shared"); };

const PERM_LABEL = {estudio: "Estudio y Muro", musica: "Herramientas y Compositor", casa: "Casa (gastos y menú)", familia: "Modo familia: sin contador, historias ni nada de fumar, alcohol o tacos"};
MODULES.compartir = async el => {
  const fs = await esApi("/api/estudio/friends");
  const out = fs[0]?.link_out || null;
  el.innerHTML = `<div id="lyBox" style="margin-bottom:14px"></div><div class="card"><h3 style="margin:0">Dar acceso a una persona concreta</h3>
      <p class="meta" style="margin-top:6px">Cada persona tiene su QR. Lo escanea con el móvil y se instala Makoy (Compartir › «Añadir a pantalla de inicio»). Solo ve lo que marques: nunca tu progreso, tus clientes, candidaturas ni ajustes.</p>
      <div class="form"><label class="wide">Nombre (para la casa, igual que en Ajustes: tus compis…)<input id="frName"></label></div>
      <div class="actions" style="align-items:center;gap:16px">
        ${Object.entries(PERM_LABEL).map(([k, l]) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" class="frP" value="${k}" ${k === "familia" ? "" : "checked"}> ${l}</label>`).join("")}
        <button id="frAdd">Crear su QR</button></div></div>
    <h2>Personas con acceso</h2>
    <div class="list">${fs.map(f => `<div class="lrow"><span class="grow"><b style="font-weight:500">${esc(f.name)}</b><br><small>${(f.perms || ["estudio"]).map(p => PERM_LABEL[p]).join(" · ")} · ${f.has_pin ? "con PIN" : "sin PIN aún"}</small></span>
      <button class="ghost" data-qr="${f.id}" style="padding:6px 14px">QR</button><button class="x" data-menu="${f.id}" aria-label="Opciones de ${esc(f.name)}">⋯</button>
      <span hidden><button data-pr="${f.id}"></button><button data-ed="${f.id}"></button><button data-rm="${f.id}"></button></span></div>`).join("") || '<div class="lrow"><span class="meta">Todavía no has dado acceso a nadie.</span></div>'}</div>
    <div class="card" style="margin-top:14px"><h3 style="margin:0">Desde fuera de casa</h3>
      ${out ? `<p class="meta">Tailscale está conectado en tu Mac, así que los QR funcionan desde cualquier sitio. Cada persona tiene que:</p>
        <ol style="margin:6px 0 0;padding-left:20px;line-height:1.6"><li>Instalar <b>Tailscale</b> en el móvil (gratis) y crear su cuenta.</li><li>Aceptar la invitación a tu Mac que le mandes con el botón de abajo.</li><li>Con Tailscale activado, escanear su QR.</li></ol>
        <div class="actions"><button id="tsShare">Invitar a mi Mac en Tailscale</button></div>
        <p class="hint">Se abre tu panel de Tailscale: en tu Mac pulsa ⋯ › Share y copia el enlace de invitación. Solo podrán entrar a tu Mac, nada más de tu red.</p>`
        : `<p class="meta">Tailscale no está conectado: ahora los QR solo funcionan en tu wifi. Abre Tailscale en la barra de menús y comprueba que estás conectado.</p>`}</div>`;
  const show = f => {
    const m = modal(`<h3 style="margin:0">Acceso de ${esc(f.name)}</h3>
      ${f.link_out ? `<div class="seg" style="margin-top:12px" id="frSeg"><button class="on" data-w="out">Desde cualquier sitio</button><button data-w="in">Solo en mi wifi</button></div>` : ""}
      <div style="background:#fff;border-radius:14px;padding:12px;max-width:230px;margin:16px auto"><img id="frQr" src="/api/qr?data=${encodeURIComponent(f.link_out || f.link)}" style="width:100%;display:block"></div>
      <p class="meta" style="word-break:break-all" id="frLink">${esc(f.link_out || f.link)}</p>
      <div class="actions"><button id="frCopy">Copiar enlace</button><button class="ghost" id="frReset">Generar QR nuevo</button></div>
      <p class="hint">Solo para ${esc(f.name)}: quien tenga este enlace entra como esa persona. «Generar QR nuevo» invalida el anterior.${f.link_out ? " «Desde cualquier sitio» necesita Tailscale activado en su móvil." : ""}</p>`);
    let cur = f.link_out || f.link;
    m.querySelector("#frSeg")?.addEventListener("click", e => { const w = e.target.dataset.w; if (!w) return;
      m.querySelectorAll("#frSeg button").forEach(b => b.classList.toggle("on", b === e.target));
      cur = w === "out" ? f.link_out : f.link; m.querySelector("#frQr").src = "/api/qr?data=" + encodeURIComponent(cur); m.querySelector("#frLink").textContent = cur; });
    m.querySelector("#frCopy").onclick = () => navigator.clipboard.writeText(cur).then(() => toast("Enlace copiado"));
    m.querySelector("#frReset").onclick = async () => { m.remove(); show(await esApi(`/api/estudio/friends/${f.id}/reset`, {method: "POST"})); };
  };
  lyliumCard($("#lyBox"));
  $("#frAdd").onclick = async () => {
    const n = $("#frName").value.trim(), perms = [...el.querySelectorAll(".frP:checked")].map(c => c.value);
    if (!n) return toast("Pon un nombre"); if (!perms.length) return toast("Marca al menos una cosa");
    const f = await esApi("/api/estudio/friends", {method: "POST", body: {name: n, perms}}); MODULES.compartir(el).then(() => show(f));
  };
  $("#tsShare")?.addEventListener("click", () => { const u = "https://login.tailscale.com/admin/machines";
    if (window.pywebview?.api?.open_external) window.pywebview.api.open_external(u); else window.open(u, "_blank"); });
  el.querySelectorAll("[data-qr]").forEach(b => b.onclick = () => show(fs.find(f => f.id === b.dataset.qr)));
  el.querySelectorAll("[data-menu]").forEach(b => b.onclick = () => { const f = fs.find(x => x.id === b.dataset.menu), row = b.closest(".lrow");
    const m = modal(`<h3 style="margin:0">${esc(f.name)}</h3><div class="sheetlist">
      <button data-a="ed">Qué puede ver</button>${f.has_pin ? `<button data-a="pr">Resetear PIN</button>` : ""}<button data-a="rm" style="color:var(--err)">Quitar acceso</button></div>
      <div class="actions"><button class="ghost" style="width:100%" data-a="x">Cancelar</button></div>`);
    m.onclick = e => { const a = e.target.closest("[data-a]")?.dataset.a; if (e.target === m || a === "x") return m.remove(); if (!a) return;
      m.remove(); row.querySelector(`[data-${a}]`).click(); }; });
  el.querySelectorAll("[data-pr]").forEach(b => b.onclick = async () => { const f = fs.find(x => x.id === b.dataset.pr);
    if (confirm(`¿Resetear el PIN de ${f.name}? La próxima vez que abra la app con su enlace o QR tendrá que crear uno nuevo.`)) {
      await esApi(`/api/estudio/friends/${f.id}/pinreset`, {method: "POST"}); toast("PIN reseteado"); MODULES.compartir(el); } });
  el.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => { const f = fs.find(x => x.id === b.dataset.ed), cur = f.perms || ["estudio"];
    const m = modal(`<h3 style="margin:0">Qué ve ${esc(f.name)}</h3><div class="list" style="margin-top:12px">${Object.entries(PERM_LABEL).map(([k, l]) => `<label class="lrow"><input type="checkbox" class="eP" value="${k}" ${cur.includes(k) ? "checked" : ""}><span class="grow">${l}</span></label>`).join("")}</div>
      <div class="actions"><button id="eSave">Guardar</button></div>`);
    m.querySelector("#eSave").onclick = async () => { const perms = [...m.querySelectorAll(".eP:checked")].map(c => c.value); if (!perms.length) return toast("Marca al menos una");
      await esApi("/api/estudio/friends/" + f.id, {method: "PUT", body: {perms}}); m.remove(); MODULES.compartir(el); }; });
  el.querySelectorAll("[data-rm]").forEach(b => b.onclick = async () => { const f = fs.find(x => x.id === b.dataset.rm);
    if (confirm(`¿Quitar el acceso a ${f.name}? Sus proyectos se quedan guardados en tu Mac.`)) { await esApi("/api/estudio/friends/" + f.id, {method: "DELETE"}); MODULES.compartir(el); } });
};

MODULES.estbandeja = async el => {
  const [ib, ps] = await Promise.all([esApi("/api/estudio/inbox"), esApi("/api/estudio/projects?scope=mine")]);
  el.innerHTML = `<div class="card"><h3 style="margin:0">Exportaciones de FL Studio</h3>
    <p class="meta">En FL Studio, al exportar (Archivo › Exportar › WAV), elige la carpeta <b>Música › Makoy Estudio › Exportar aquí</b>. Lo que exportes aparece aquí y lo mandas al proyecto que quieras.</p>
    <div class="actions"><button class="ghost" id="ibOpen">Abrir la carpeta en Finder</button><button class="ghost" id="ibRe">Actualizar</button></div>
    ${ib.files.length ? `<div class="list" style="margin-top:12px">${ib.files.map(f => `<label class="lrow" style="cursor:pointer"><input type="checkbox" value="${esc(f.name)}" checked>
      <span class="grow">${esc(f.name)}<br><small>${fmtSize(f.size)} · ${f.modified.replace("T", " ")}</small></span></label>`).join("")}</div>
      <div class="form"><label class="wide">Mandar a<select id="ibTo">${ps.map(p => `<option value="${p.id}">${esc(p.title)} (${esc(p.tipo)})</option>`).join("")}</select></label></div>
      <div class="actions"><button id="ibMove" ${ps.length ? "" : "disabled"}>Mover al proyecto</button>${ps.length ? "" : '<span class="meta">Crea antes un proyecto en «Mi espacio».</span>'}</div>`
      : `<p class="meta" style="margin-top:12px">La bandeja está vacía.</p>`}</div>
    <div class="card" style="margin-top:14px"><h3 style="margin:0">Acceso de tus amigos</h3>
    <p class="meta">Los QR para tus amigos están en Inicio › Compartir. Los archivos viven en tu Mac: solo funciona mientras Makoy esté abierta.</p></div>`;
  $("#ibOpen").onclick = () => esApi("/api/estudio/inbox/reveal", {method: "POST"});
  $("#ibRe").onclick = () => MODULES.estbandeja(el);
  $("#ibMove")?.addEventListener("click", async () => {
    const names = [...el.querySelectorAll("input[type=checkbox]:checked")].map(c => c.value);
    if (!names.length) return toast("Marca algún archivo");
    const p = await esApi("/api/estudio/inbox/move", {method: "POST", body: {names, pid: $("#ibTo").value}});
    toast(`${names.length} archivo${names.length > 1 ? "s" : ""} en «${p.title}»`); MODULES.estbandeja(el);
  });
};
