/* Mis archivos: cualquier archivo, privado, para descargarlo cuando quieras */
const fmtB = n => !n ? "0 KB" : n < 1024 ** 2 ? Math.max(1, Math.round(n / 1024)) + " KB" : n < 1024 ** 3 ? (n / 1024 ** 2).toFixed(1).replace(".", ",") + " MB" : (n / 1024 ** 3).toFixed(2).replace(".", ",") + " GB";
const icoArch = n => { const e = (n.split(".").pop() || "").toLowerCase();
  return /^(wav|mp3|m4a|aif|aiff|flac|ogg)$/.test(e) ? "♪" : /^(png|jpe?g|gif|webp|heic)$/.test(e) ? "▣" : /^(mp4|mov|m4v)$/.test(e) ? "▶︎" : /^(zip|rar|7z)$/.test(e) ? "⧉" : /^(flp|als|mid|midi)$/.test(e) ? "♫" : "▤"; };

MODULES.consigna = async el => {
  const d = await esApi("/api/consigna");
  const pct = Math.min(100, d.uso / d.limite * 100);
  el.innerHTML = `<div class="card cs-top"><div><b>Mis archivos</b><p class="meta" style="margin:4px 0 0">Guarda lo que quieras: solo lo ves tú. Se guarda en el Mac y en iCloud.</p></div>
      <label class="btnlike cs-up">Subir archivos<input type="file" id="csF" multiple hidden></label>
      <div class="cs-uso"><div class="bar"><i style="width:${pct}%"></i></div><small class="meta">${fmtB(d.uso)} de ${fmtB(d.limite)}</small></div>
      <div class="bar" id="csBar" hidden><i></i></div></div>
    ${d.archivos.length ? `<div class="list cs-list">${d.archivos.map(f => `<div class="lrow"><span class="cs-ic">${icoArch(f.name)}</span>
        <span class="grow" style="min-width:0"><b class="cs-n">${esc(f.name)}</b><small class="meta">${fmtB(f.size)} · ${new Date(f.at * 1000).toLocaleDateString("es-ES")}${f.local ? "" : " · en iCloud, tarda un poco"}</small></span>
        <a class="ghost btnlike cs-dl" href="/consigna-files/${encodeURIComponent(f.name)}" download aria-label="Descargar ${esc(f.name)}">Descargar</a>
        <button class="x" data-del="${esc(f.name)}" aria-label="Borrar ${esc(f.name)}">✕</button></div>`).join("")}</div>`
      : `<div class="card" style="text-align:center;padding:30px"><p class="meta" style="margin:0">Aún no has guardado nada. Sube fotos, audios, PDFs, proyectos… lo que quieras.</p></div>`}
    ${d.papelera.length ? `<details class="cs-pap"><summary class="meta">Papelera (${d.papelera.length}) · se vacía sola a los 30 días</summary><div class="list">${d.papelera.map(f => `<div class="lrow"><span class="grow" style="min-width:0"><span class="cs-n">${esc(f.name)}</span><br><small class="meta">${fmtB(f.size)}</small></span><button class="ghost" data-rec="${esc(f.name)}">Recuperar</button></div>`).join("")}</div></details>` : ""}`;
  $("#csF").onchange = e => {
    const fs = [...e.target.files]; if (!fs.length) return;
    const fd = new FormData(); fs.forEach(f => fd.append("files", f));
    const x = new XMLHttpRequest(), bar = $("#csBar"); bar.hidden = false;
    x.upload.onprogress = ev => { if (ev.lengthComputable) bar.firstElementChild.style.width = (ev.loaded / ev.total * 100) + "%"; };
    x.onload = () => { let r = {}; try { r = JSON.parse(x.responseText); } catch {}
      if (x.status < 300) { toast(fs.length > 1 ? `${fs.length} archivos guardados` : "Archivo guardado"); MODULES.consigna(el); }
      else { toast("No se ha guardado: " + (r.detail || "error " + x.status), 6000); bar.hidden = true; } };
    x.onerror = () => { toast("No se ha guardado: sin conexión con Makoy", 6000); bar.hidden = true; };
    x.open("POST", "/api/consigna"); x.send(fd);
  };
  el.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    try { await esApi("/api/consigna/" + encodeURIComponent(b.dataset.del), {method: "DELETE"}); } catch (err) { return toast("No se ha borrado: " + err.message); }
    toast("Movido a la papelera"); MODULES.consigna(el); });
  el.querySelectorAll("[data-rec]").forEach(b => b.onclick = async () => {
    try { await esApi("/api/consigna/recuperar/" + encodeURIComponent(b.dataset.rec), {method: "POST"}); toast("Recuperado"); MODULES.consigna(el); } catch (err) { toast(err.message); } });
};
