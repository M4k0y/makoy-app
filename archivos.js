/* Makoy Archivos: gestor de archivos con visibilidad (solo yo / todos mis amigos / elegir) */
const FI = {path: "", friends: []};
const fiHref = (p, fmt = "orig", dl = 0) => "/files-dl/" + p.split("/").map(encodeURIComponent).join("/") + `?fmt=${fmt}&dl=${dl}`;
const shareLabel = v => v === "todos" ? "Todos mis amigos" : Array.isArray(v) ? (v.map(id => FI.friends.find(f => f.id === id)?.name).filter(Boolean).join(", ") || "Nadie") : "Solo yo";
const shareBadge = (v, inh) => `<span class="badge ${v === "yo" ? "" : "on"}">${v === "yo" ? "" : ""}${esc(shareLabel(v))}${inh ? " · heredado" : ""}</span>`;
const FICON = {dir: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  audio: svg('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>')};
const ficon = e => e.dir ? FICON.dir : e.audio ? FICON.audio : FICON.file;

function crumbs(path, onGo, rootName) {
  const parts = path ? path.split("/") : [];
  return `<div class="crumbs"><button data-c="">${rootName}</button>${parts.map((p, i) => `<span>›</span><button data-c="${esc(parts.slice(0, i + 1).join("/"))}">${esc(p)}</button>`).join("")}</div>`;
}

function shareSheet(e, after) {
  const cur = e.share;
  const m = modal(`<h3 style="margin:0">¿Quién puede ver «${esc(e.name)}»?</h3>
    ${e.dir ? '<p class="meta" style="margin-top:6px">Se aplica a todo lo que hay dentro de la carpeta.</p>' : ""}
    <div class="sheetlist">
      <button data-s="yo">Solo yo ${cur === "yo" && !e.inherited ? "✓" : ""}</button>
      <button data-s="todos">Todos mis amigos ${cur === "todos" && !e.inherited ? "✓" : ""}</button>
      <button data-s="elegir">Elegir quién…</button>
      ${!e.inherited && e.path.includes("/") ? '<button data-s="heredar">Igual que su carpeta</button>' : ""}
    </div><div id="pick"></div>`);
  m.querySelectorAll("[data-s]").forEach(b => b.onclick = async () => {
    const s = b.dataset.s;
    if (s === "elegir") {
      if (!FI.friends.length) return toast("Primero da acceso a alguien en Inicio › Compartir");
      m.querySelector("#pick").innerHTML = `<div class="list" style="margin-top:12px">${FI.friends.map(f => `<label class="lrow"><input type="checkbox" value="${f.id}" ${Array.isArray(cur) && cur.includes(f.id) ? "checked" : ""}><span class="grow">${esc(f.name)}</span></label>`).join("")}</div>
        <div class="actions"><button id="pkSave">Guardar</button></div>`;
      m.querySelector("#pkSave").onclick = async () => { const ids = [...m.querySelectorAll("#pick input:checked")].map(c => c.value); await setShare(e.path, ids.length ? ids : "yo"); m.remove(); after(); };
      return;
    }
    await setShare(e.path, s === "heredar" ? null : s); m.remove(); after();
  });
}
async function setShare(path, share) {
  await esApi("/api/files/share", {method: "POST", body: {path, share}});
  toast(share === null ? "Ahora sigue a su carpeta" : `Visible para: ${shareLabel(share)}`);
}

function rowMenu(e, el) {
  const m = modal(`<h3 style="margin:0;word-break:break-all">${esc(e.name)}</h3><p class="meta">${shareLabel(e.share)}${e.size != null ? " · " + fmtSize(e.size) : ""}</p><div class="sheetlist">
    <button data-a="share">Quién puede verlo</button>
    ${e.dir ? "" : `<a href="${fiHref(e.path, "orig", 1)}"><button>Descargar</button></a>`}
    ${e.audio && !/\.mp3$/i.test(e.name) ? `<a href="${fiHref(e.path, "mp3", 1)}"><button>Descargar en MP3 (320 kbps)</button></a>` : ""}
    ${e.audio && !/\.wav$/i.test(e.name) ? `<a href="${fiHref(e.path, "wav", 1)}"><button>Descargar en WAV</button></a>` : ""}
    <button data-a="rename">Renombrar</button><button data-a="move">Mover a…</button><button data-a="reveal">Mostrar en Finder</button>
    <button data-a="trash" style="color:var(--err)">Mover a la Papelera</button></div>`);
  m.querySelectorAll("a").forEach(a => a.onclick = () => setTimeout(() => m.remove(), 300));
  const reload = () => MODULES.archivos(el);
  m.querySelectorAll("[data-a]").forEach(b => b.onclick = async () => {
    const a = b.dataset.a; m.remove();
    if (a === "share") return shareSheet(e, reload);
    if (a === "reveal") return esApi("/api/files/reveal", {method: "POST", body: {path: e.path}});
    if (a === "trash") { if (confirm(`¿Mover «${e.name}» a la Papelera del Mac?`)) { await esApi("/api/files/trash", {method: "POST", body: {path: e.path}}); toast("En la Papelera"); reload(); } return; }
    if (a === "rename") return formModal("Renombrar", [{k: "name", label: "Nombre", wide: true}], {name: e.name}, async o => { await esApi("/api/files/move", {method: "POST", body: {path: e.path, name: o.name}}); reload(); });
    if (a === "move") {
      const dirs = await allDirs("");
      const mm = modal(`<h3 style="margin:0">Mover «${esc(e.name)}» a…</h3><div class="sheetlist">${dirs.filter(d => d !== e.path && !d.startsWith(e.path + "/")).map(d => `<button data-d="${esc(d)}">${FICON.dir}${esc(d || "Archivos (inicio)")}</button>`).join("")}</div>`);
      mm.querySelectorAll("[data-d]").forEach(x => x.onclick = async () => { mm.remove(); await esApi("/api/files/move", {method: "POST", body: {path: e.path, to: x.dataset.d}}); toast("Movido"); reload(); });
    }
  });
}
async function allDirs(path, depth = 0) {
  const r = await esApi("/api/files?path=" + encodeURIComponent(path));
  let out = [path];
  if (depth < 3) for (const e of r.items.filter(x => x.dir)) out = out.concat(await allDirs(e.path, depth + 1));
  return out;
}

function fileRows(items, opts) {
  return items.length ? `<div class="list files">${items.map((e, i) => `<div class="lrow frow" data-i="${i}">
    <span class="ficon ${e.dir ? "d" : e.audio ? "a" : ""}">${ficon(e)}</span>
    <span class="grow"><b style="font-weight:500;word-break:break-word">${esc(e.name)}</b><br><small>${e.dir ? `${e.count} elemento${e.count === 1 ? "" : "s"}` : fmtSize(e.size)} · ${e.mtime.replace("T", " ")}</small>
      ${opts.badges ? "<br>" + shareBadge(e.share, e.inherited) : ""}</span>
    ${e.audio ? `<button class="x" data-play="${i}" title="Reproducir" style="font-size:18px">▶︎</button>` : ""}
    ${opts.menu ? `<button class="x more" data-m="${i}">⋯</button>` : !e.dir ? `<a href="${fiHref(e.path, "orig", 1)}" class="x" title="Descargar" style="text-decoration:none">⬇︎</a>` : ""}
  </div>`).join("")}</div>` : `<div class="card"><p class="meta" style="margin:0">${opts.empty}</p></div>`;
}
function wireRows(el, items, onOpen, withMenu) {
  const audios = items.filter(e => e.audio);
  const q = audios.map(e => ({pid: null, name: e.path, title: e.name.replace(/\.[^.]+$/, ""), sub: e.path.split("/").slice(0, -1).pop() || "Archivos", href: fiHref(e.path)}));
  el.querySelectorAll(".frow").forEach(r => r.onclick = ev => {
    if (ev.target.closest("[data-play],[data-m],a")) return;
    const e = items[r.dataset.i];
    if (e.dir) onOpen(e.path); else if (e.audio) Player2.play(q, audios.indexOf(e));
  });
  el.querySelectorAll("[data-play]").forEach(b => b.onclick = () => Player2.play(q, audios.indexOf(items[b.dataset.play])));
  pistas(el, ".frow", r => { const e = items[r.dataset.i]; return e?.audio ? q[audios.indexOf(e)] : null; });
  if (withMenu) el.querySelectorAll("[data-m]").forEach(b => b.onclick = () => rowMenu(items[b.dataset.m], el));
}

/* ---------- Archivos (Álvaro) ---------- */
MODULES.archivos = async el => {
  const [r, nuevos, fr] = await Promise.all([esApi("/api/files?path=" + encodeURIComponent(FI.path)).catch(() => (FI.path = "", esApi("/api/files"))),
    esApi("/api/files/nuevos"), esApi("/api/estudio/friends")]);
  FI.friends = fr;
  el.innerHTML = `
    ${nuevos.length && !FI.path ? `<div class="card" style="margin-bottom:14px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h3 style="margin:0">Nuevas exportaciones de FL</h3><button class="x" id="nvOk">Hecho</button></div>
      <p class="meta" style="margin:4px 0 10px">Se han guardado como «Solo yo». Decide quién las ve:</p>
      <div class="list">${nuevos.map((n, i) => `<div class="lrow"><span class="ficon a">${FICON.audio}</span><span class="grow"><b style="font-weight:500">${esc(n.name)}</b><br><small>${esc(n.path.split("/").slice(0, -1).join(" › "))}</small><br>${shareBadge(n.share, n.inherited)}</span>
        <button class="x" data-np="${i}" style="font-size:18px">▶︎</button><button class="ghost" data-ns="${i}" style="padding:6px 14px">Compartir</button></div>`).join("")}</div></div>` : ""}
    <div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">${crumbs(r.path, null, "Archivos")}
      <div class="actions" style="margin:0"><label class="ghost btnlike">Subir<input type="file" id="fiUp" multiple hidden></label><button class="ghost" id="fiDir">Nueva carpeta</button>
      ${r.path ? '<button class="ghost" id="fiShareHere">Compartir carpeta</button>' : ""}</div></div>
      <div class="bar" id="fiBar" hidden><i></i></div>
      <div id="fiList" style="margin-top:12px">${fileRows(r.items, {menu: true, badges: true, empty: r.path ? "Carpeta vacía. Arrastra archivos aquí." : "Aún no hay archivos. Exporta algo de FL a «Exportar aquí» o súbelo."})}</div></div>
    <p class="hint">Exporta desde FL Studio a <b>Música › Makoy Estudio › Exportar aquí</b> (FL recuerda la última carpeta): en unos segundos el archivo pasa a «Exportaciones FL» ordenado por mes y te aparece aquí. Todo lo nuevo empieza como «Solo yo».</p>`;
  const reload = () => MODULES.archivos(el);
  el.querySelectorAll(".crumbs [data-c]").forEach(b => b.onclick = () => { FI.path = b.dataset.c; reload(); });
  wireRows(el.querySelector("#fiList"), r.items, p => { FI.path = p; reload(); }, true);
  $("#nvOk")?.addEventListener("click", async () => { await esApi("/api/files/nuevos/vistos", {method: "POST"}); reload(); });
  el.querySelectorAll("[data-ns]").forEach(b => b.onclick = () => shareSheet(nuevos[b.dataset.ns], reload));
  const nq = nuevos.map(n => ({name: n.path, title: n.name.replace(/\.[^.]+$/, ""), sub: "Exportaciones FL", href: fiHref(n.path)}));
  el.querySelectorAll("[data-np]").forEach(b => b.onclick = () => Player2.play(nq, +b.dataset.np));
  $("#fiDir").onclick = () => formModal("Nueva carpeta", [{k: "name", label: "Nombre", wide: true}], {}, async o => { if (!o.name) return false; await esApi("/api/files/mkdir", {method: "POST", body: {path: FI.path, name: o.name}}); reload(); });
  $("#fiShareHere")?.addEventListener("click", async () => {
    const parent = r.path.split("/").slice(0, -1).join("/"), name = r.path.split("/").pop();
    const pr = await esApi("/api/files?path=" + encodeURIComponent(parent)); shareSheet(pr.items.find(x => x.name === name), reload);
  });
  const send = files => {
    if (!files.length) return;
    const fd = new FormData(); fd.append("path", FI.path); [...files].forEach(f => fd.append("files", f));
    const bar = $("#fiBar"); bar.hidden = false;
    const x = new XMLHttpRequest(); x.open("POST", "/api/files/upload");
    x.upload.onprogress = e => { if (e.lengthComputable) bar.firstElementChild.style.width = (e.loaded / e.total * 100) + "%"; };
    x.onload = () => { toast(x.status < 300 ? "Subido" : "No se pudo subir"); reload(); };
    x.send(fd);
  };
  $("#fiUp").onchange = e => send(e.target.files);
  const card = el.querySelector(".card:last-of-type");
  ["dragover", "dragenter"].forEach(ev => card.addEventListener(ev, e => { e.preventDefault(); card.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => card.addEventListener(ev, e => { e.preventDefault(); card.classList.remove("over"); }));
  card.addEventListener("drop", e => send(e.dataTransfer.files));
};

/* ---------- Compartido contigo (amigos) ---------- */
MODULES.compartidos = async el => {
  const path = el.dataset.path || "";
  const r = await esApi("/api/files/shared?path=" + encodeURIComponent(path));
  el.innerHTML = `<div class="card">${crumbs(path, null, "Compartido contigo")}
    <div id="shList" style="margin-top:12px">${fileRows(r.items, {menu: false, badges: false, empty: "Todavía no te han compartido nada."})}</div></div>
    <p class="hint">Toca una pista para escucharla o ⬇︎ para descargarla tal cual.</p>`;
  el.querySelectorAll(".crumbs [data-c]").forEach(b => b.onclick = () => { el.dataset.path = b.dataset.c; MODULES.compartidos(el); });
  wireRows(el.querySelector("#shList"), r.items, p => { el.dataset.path = p; MODULES.compartidos(el); }, false);
};
