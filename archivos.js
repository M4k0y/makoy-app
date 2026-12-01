/* Makoy Estudio: archivos que te han compartido. */
const fiHref = (p, fmt = "orig", dl = 0) => "/files-dl/" + p.split("/").map(encodeURIComponent).join("/") + `?fmt=${fmt}&dl=${dl}`;

const FICON = {dir: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  audio: svg('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  file: svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>')};
const ficon = e => e.dir ? FICON.dir : e.audio ? FICON.audio : FICON.file;

function crumbs(path, rootName) {
  const parts = path ? path.split("/") : [];
  return `<div class="crumbs"><button data-c="">${rootName}</button>${parts.map((p, i) => `<span>›</span><button data-c="${esc(parts.slice(0, i + 1).join("/"))}">${esc(p)}</button>`).join("")}</div>`;
}

function fileRows(items) {
  return items.length ? `<div class="list files">${items.map((e, i) => `<div class="lrow frow" data-i="${i}">
    <span class="ficon ${e.dir ? "d" : e.audio ? "a" : ""}">${ficon(e)}</span>
    <span class="grow"><b style="font-weight:500;word-break:break-word">${esc(e.name)}</b><br><small>${e.dir ? `${e.count} elemento${e.count === 1 ? "" : "s"}` : fmtSize(e.size)} · ${e.mtime.replace("T", " ")}</small></span>
    ${e.audio ? `<button class="x" data-play="${i}" title="Reproducir" style="font-size:18px">▶︎</button>` : ""}
    ${!e.dir ? `<a href="${fiHref(e.path, "orig", 1)}" class="x" title="Descargar" style="text-decoration:none">⬇︎</a>` : ""}
  </div>`).join("")}</div>` : `<div class="card"><p class="meta" style="margin:0">Todavía no te han compartido nada.</p></div>`;
}
function wireRows(el, items, onOpen) {
  const audios = items.filter(e => e.audio);
  const q = audios.map(e => ({pid: null, name: e.path, title: e.name.replace(/\.[^.]+$/, ""), sub: e.path.split("/").slice(0, -1).pop() || "Archivos", href: fiHref(e.path)}));
  el.querySelectorAll(".frow").forEach(r => r.onclick = ev => {
    if (ev.target.closest("[data-play],a")) return;
    const e = items[r.dataset.i];
    if (e.dir) onOpen(e.path); else if (e.audio) Player2.play(q, audios.indexOf(e));
  });
  el.querySelectorAll("[data-play]").forEach(b => b.onclick = () => Player2.play(q, audios.indexOf(items[b.dataset.play])));
  pistas(el, ".frow", r => { const e = items[r.dataset.i]; return e?.audio ? q[audios.indexOf(e)] : null; });
}

/* ---------- Compartido contigo (amigos) ---------- */
MODULES.compartidos = async el => {
  const path = el.dataset.path || "";
  const r = await esApi("/api/files/shared?path=" + encodeURIComponent(path));
  el.innerHTML = `<div class="card">${crumbs(path, "Compartido contigo")}
    <div id="shList" style="margin-top:12px">${fileRows(r.items)}</div></div>
    <p class="hint">Toca una pista para escucharla o ⬇︎ para descargarla tal cual.</p>`;
  el.querySelectorAll(".crumbs [data-c]").forEach(b => b.onclick = () => { el.dataset.path = b.dataset.c; MODULES.compartidos(el); });
  wireRows(el.querySelector("#shList"), r.items, p => { el.dataset.path = p; MODULES.compartidos(el); });
};
