/* Perfiles de verdad: cabecera tipo Spotify para artistas y cuadrícula de publicaciones tipo Instagram */
const PF = {tab: {}};
const pfFmt = n => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(".", ",") + " mil" : String(n);

async function renderProfile(box, uid, inline) {
  await loadPeople();
  const p = SOC.people[uid];
  if (!p) { box.innerHTML = SOC.err ? `<div class="card"><p class="meta" style="margin:0 0 10px">No se ha podido cargar el perfil: ${esc(SOC.err)}</p><button id="spRe">Reintentar</button></div>` : '<p class="meta">Este perfil ya no existe.</p>';
    box.querySelector("#spRe")?.addEventListener("click", () => renderProfile(box, uid, inline)); return; }
  const [d, ps] = await Promise.all([esApi(`/api/perfil/${uid}/full`).catch(() => ({oyentes: 0, escuchas: 0, top: [], temas: 0, posts: []})),
    esApi("/api/estudio/projects?scope=all").catch(() => [])]);
  const artista = p.es_artista === "1", me = uid === ME.id, name = p.artista || p.name;
  const tab = PF.tab[uid] || (artista ? "musica" : "posts");
  const disc = ps.filter(x => x.owner === uid && (x.shared || me));
  const med = x => [...(x.fotos || []).map(f => ({f})), ...(x.videos || []).map(f => ({f, v: 1}))];
  const fotos = d.posts.filter(x => med(x).length), textos = d.posts.filter(x => !med(x).length);
  const color = /^#[0-9a-fA-F]{3,8}$/.test(p.color || "") ? p.color : "var(--accent)";
  const links = [["instagram", "Instagram", u => /^https?:\/\//i.test(u) ? u : `https://instagram.com/${encodeURIComponent(u.replace("@", ""))}`],
    ["spotify", "Spotify", u => u], ["soundcloud", "SoundCloud", u => u], ["youtube", "YouTube", u => u]].filter(([k]) => p[k]);
  box.innerHTML = `
    <div class="sp-head" style="--pc:${color}">${d.fondo ? `<img class="sp-cover" src="/perfil-fondo/${uid}?v=${PF.bgv || 0}" alt="">` : p.foto ? `<img class="sp-bg" src="/perfil-img/${uid}?v=${SOC.v || 0}" alt="">` : ""}<div class="sp-fade"></div>
      ${me ? `<label class="sp-bgbtn">${d.fondo ? "Cambiar fondo" : "Poner fondo"}<input type="file" id="spBg" accept="image/*" hidden></label>` : ""}
      ${inline ? "" : `<button class="sp-x" aria-label="Cerrar">‹</button>`}
      <div class="sp-id">${avatar(p.name, 112, uid)}<div>
        ${artista ? `<span class="sp-ver"><svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="m7 12.5 3 3 7-7" stroke="#000" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>Lylium Exclusive</span>` : ""}
        ${p.insignia ? `<span class="gold">${esc(p.insignia)}</span>` : ""}<h1 class="sp-name">${esc(name)}</h1>
        <div class="sp-sub">${artista ? `${pfFmt(d.oyentes)} ${d.oyentes === 1 ? "oyente" : "oyentes"} este mes` : esc(p.rol || "Miembro de Lylium")}</div></div></div></div>
    <div class="sp-body">
      <div class="sp-stats"><div><b>${d.posts.length}</b><small>publicaciones</small></div><div><b>${d.temas}</b><small>temas</small></div><div><b>${pfFmt(d.escuchas)}</b><small>escuchas</small></div></div>
      ${d.ahora ? `<button class="sp-now" id="spNow"><span class="eq"><i></i><i></i><i></i></span><span class="grow"><small>Escuchando ahora</small><b>${esc(d.ahora.title)}</b></span></button>` : ""}
      ${p.generos ? `<div class="sp-tags">${p.generos.split(",").map(g => g.trim()).filter(Boolean).slice(0, 6).map(g => `<span>${esc(g)}</span>`).join("")}</div>` : ""}
      ${p.estado ? `<p class="sp-estado">${esc(p.estado)}</p>` : ""}${p.bio ? `<p class="sp-bio">${esc(p.bio)}</p>` : ""}
      ${links.length ? `<div class="sp-links">${links.map(([k, l, f]) => `<a href="${esc(f(p[k]))}" target="_blank" rel="noopener">${l}</a>`).join("")}</div>` : ""}
      <div class="sp-act">${artista && d.top.length ? `<button class="sp-play" id="spPlay" aria-label="Reproducir"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></button>` : ""}
        ${me ? `<button class="ghost" id="spEdit">Editar perfil</button><button id="spNew">Publicar</button>` : `<button id="spMsg">Mensaje</button>`}</div>
      <div class="secnav sp-tabs">${artista ? `<button data-t="musica" class="${tab === "musica" ? "on" : ""}">Música</button>` : ""}<button data-t="posts" class="${tab === "posts" ? "on" : ""}">Publicaciones</button><button data-t="info" class="${tab === "info" ? "on" : ""}">Info</button></div>
      <div id="spTab"></div></div>`;
  const T = box.querySelector("#spTab");
  if (tab === "musica" && artista) {
    T.innerHTML = `${d.top.length ? `<h2>Populares</h2><div class="sp-top">${d.top.map((t, i) => `<button class="sp-tr" data-i="${i}"><span class="sp-n">${i + 1}</span>
        ${t.cover ? `<img src="${t.cover}" loading="lazy" alt="">` : `<span class="sp-ph"></span>`}<span class="grow"><b>${esc(t.title)}</b><small>${esc(t.sub)}</small></span><small>${pfFmt(t.plays)}</small></button>`).join("")}</div>` : ""}
      <h2>Discografía</h2>${disc.length ? `<div class="albs">${disc.map(x => `<button class="alb" data-p="${x.id}" data-mine="${x.owner === ME.id ? 1 : 0}">${coverHtml(x)}
        <b>${esc(x.title)}</b><small>${esc(x.tipo)}${x.fecha ? " · " + x.fecha.slice(0, 4) : ""}</small></button>`).join("")}</div>` : `<p class="meta">${me ? "Comparte un proyecto con el grupo y aparecerá aquí." : "Todavía no ha compartido música."}</p>`}`;
    T.querySelectorAll("[data-i]").forEach(b => b.onclick = () => Player2.play(d.top, +b.dataset.i));
    pistas(T, ".sp-tr[data-i]", b => d.top[+b.dataset.i]);
    T.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { const t = b.dataset.mine === "1" ? "estmine" : "estgroup"; closeProfile();
      go(t); setTimeout(() => { const s = $("#tab-" + t); s.dataset.open = b.dataset.p; esProject(s, b.dataset.p); }, 300); });
  } else if (tab === "info") {
    const collabs = [];
    ps.forEach(x => x.shared && Object.entries(x.credits || {}).forEach(([n, c]) => {
      const roles = [(c.feat || []).includes(uid) && "feat.", (c.prod || []).includes(uid) && "prod."].filter(Boolean);
      if (roles.length && x.files.some(f => f.name === n)) collabs.push({pid: x.id, name: n, title: n.replace(/\.[^.]+$/, ""), sub: `${roles.join(" y ")} · ${displayName(x.owner)}`, cover: x.cover ? fileHref(x.id, x.cover, "thumb") : null});
    }));
    const row = (ic, l, v) => v ? `<div class="sp-info"><span class="ficon">${ic}</span><span class="grow"><small>${l}</small><b>${esc(v)}</b></span></div>` : "";
    const I = (d2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d2}</svg>`;
    const info = [row(I('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'), "Ciudad", p.ciudad),
      row(I('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'), "Equipo y programas", p.equipo),
      row(I('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'), "Influencias", p.influencias),
      row(I('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>'), "Colaboraciones", p.colabora === "1" ? "Abierto a colaborar" : ""),
      row(I('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'), "En Lylium desde", d.alta ? new Date(d.alta).toLocaleDateString("es-ES", {month: "long", year: "numeric"}) : (uid === "admin" ? "el principio" : ""))].join("");
    T.innerHTML = `${info ? `<div class="card sp-card">${info}</div>` : `<p class="meta">${me ? "Completa tu perfil desde «Editar perfil»." : "Sin información todavía."}</p>`}
      ${collabs.length ? `<h2>Aparece en</h2><div class="sp-top">${collabs.map((t, i) => `<button class="sp-tr" data-c="${i}">${t.cover ? `<img src="${t.cover}" loading="lazy" alt="">` : `<span class="sp-ph"></span>`}<span class="grow"><b>${esc(t.title)}</b><small>${esc(t.sub)}</small></span></button>`).join("")}</div>` : ""}`;
    T.querySelectorAll("[data-c]").forEach(b => b.onclick = () => Player2.play(collabs, +b.dataset.c));
  } else {
    T.innerHTML = `${fotos.length ? `<div class="ig-grid">${fotos.map(x => `<button data-f="${x.id}">${med(x)[0].v ? `<video src="/post-img/${med(x)[0].f}#t=0.1" muted playsinline preload="metadata"></video><span class="ig-vid">▶</span>` : `<img src="/post-img/${med(x)[0].f}" loading="lazy" decoding="async" alt="">`}${med(x).length > 1 ? '<span class="ig-multi"></span>' : ""}</button>`).join("")}</div>` : ""}
      ${textos.map(x => `<div class="card" style="margin-top:10px"><p style="margin:0 0 6px;white-space:pre-wrap">${rich(x.text)}</p><small class="meta">${ago(x.at)}</small></div>`).join("")}
      ${!d.posts.length ? `<p class="meta" style="text-align:center;padding:30px 0">${me ? "Sube tu primera publicación." : "Aún no ha publicado nada."}</p>` : ""}`;
    T.querySelectorAll("[data-f]").forEach(b => b.onclick = () => pfView(d.posts.find(x => x.id === b.dataset.f), p));
  }
  box.querySelectorAll(".sp-tabs [data-t]").forEach(b => b.onclick = () => { PF.tab[uid] = b.dataset.t; renderProfile(box, uid, inline); });
  box.querySelector("#spNow")?.addEventListener("click", () => { const n = d.ahora; if (n.pid) Player2.play([{pid: n.pid, name: "", title: n.title, sub: n.sub}], 0); });
  box.querySelector("#spBg")?.addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append("file", f);
    toast("Subiendo fondo…"); try { await esApi("/api/perfil/fondo", {method: "POST", body: fd}); PF.bgv = Date.now(); renderProfile(box, uid, inline); } catch (err) { toast(err.message); } });
  /* historias destacadas (ce806967): solo las que el dueño eligió guardar */
  esApi(`/api/perfil/${uid}/destacadas`).then(ds => { if (!ds?.length) return;
    box.querySelector(".sp-act")?.insertAdjacentHTML("beforebegin", `<div class="dst-row">${ds.map((d, i) => `<button class="dst" data-dst="${i}" aria-label="Destacada ${esc(d.titulo || "")}">
      <span class="dst-c">${d.kind === "img" ? `<img src="${d.url}" loading="lazy" alt="">` : d.kind === "video" ? `<video src="${d.url}#t=0.1" muted playsinline preload="metadata"></video>` : "♪"}</span><small>${esc(d.titulo || "")}</small></button>`).join("")}</div>`);
    box.querySelectorAll("[data-dst]").forEach(b => b.onclick = () => { const d = ds[+b.dataset.dst];
      const m = modal(`<h3 style="margin:0 0 10px">${esc(d.titulo || "Destacada")}</h3><div class="dst-v">${d.kind === "img" ? `<img src="${d.url}" alt="">` : d.kind === "video" ? `<video src="${d.url}" controls playsinline autoplay></video>` : `<audio src="${d.url}" controls autoplay></audio>`}</div>
        ${me ? `<div class="actions"><button class="ghost" id="dstDel">Quitar de destacadas</button></div>` : ""}`);
      m.querySelector("#dstDel")?.addEventListener("click", async () => { if (!confirm("¿Quitar esta destacada de tu perfil?")) return;
        try { await esApi(`/api/perfil/${uid}/destacadas/${d.id}`, {method: "DELETE"}); m.remove(); toast("Quitada"); renderProfile(box, uid, inline); } catch (err) { toast(err.message); } }); }); }).catch(() => {});
  esApi("/api/ubi").then(r => { const g = r.gente.find(x => x.id === uid); if (!g) return;
    box.querySelector(".sp-act")?.insertAdjacentHTML("beforebegin", `<button class="sp-now" id="spUbi"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg><span class="grow"><small>En el mapa</small><b>${g.modo === "aprox" ? "Zona aproximada" : "Ubicación exacta"} · ${hace(g.t)}</b></span></button>`);
    box.querySelector("#spUbi").onclick = () => { closeProfile(); go("mapa"); setTimeout(() => document.querySelector(`[data-g="${uid}"]`)?.click(), 1800); }; }).catch(() => {});
  box.querySelector("#spPlay")?.addEventListener("click", () => Player2.play(d.top, 0));
  box.querySelector(".sp-x")?.addEventListener("click", closeProfile);
  box.querySelector("#spMsg")?.addEventListener("click", () => { closeProfile(); openChat(uid); });
  box.querySelector("#spEdit")?.addEventListener("click", () => { closeProfile(); const el = $("#tab-perfil"); el.dataset.edit = 1; go("perfil"); MODULES.perfil(el); });
  box.querySelector("#spNew")?.addEventListener("click", () => pfNew(() => renderProfile(box, uid, inline)));
  if (uid === ME.id && ME.role === "admin" && !box.querySelector("#spFam")) {
    box.querySelector(".sp-act")?.insertAdjacentHTML("afterend", `<button class="ghost sp-fam" id="spFam">Mi perfil para la familia</button>`);
    box.querySelector("#spFam")?.addEventListener("click", perfilFamilia);
  }
}

addEventListener("keydown", e => e.key === "Escape" && closeProfile());
function closeProfile() { document.querySelector(".artistpage")?.remove(); document.body.classList.remove("noscroll"); }
openProfile = async uid => {
  closeProfile();
  const v = document.createElement("div"); v.className = "artistpage"; v.innerHTML = '<div class="ap-in sp"></div>';
  document.body.appendChild(v); document.body.classList.add("noscroll");
  await renderProfile(v.firstChild, uid, false);
};

/* ver una publicación con fotos (deslizar entre fotos) */
function pfView(x, p) {
  const m = modal(`<div class="pv-head">${avatar(p.name, 32, p.id)}<b>${esc(p.artista || p.name)}</b><small class="meta">${ago(x.at)}</small></div>
    <div class="pv-imgs">${(x.fotos || []).map(f => `<img src="/post-img/${f}" alt="">`).join("")}${(x.videos || []).map(f => `<video src="/post-img/${f}#t=0.1" controls playsinline preload="metadata"></video>`).join("")}</div>
    ${(x.fotos || []).length + (x.videos || []).length > 1 ? `<div class="pv-dots">${[...(x.fotos || []), ...(x.videos || [])].map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</div>` : ""}
    ${x.text ? `<p style="margin:10px 0 0;white-space:pre-wrap">${rich(x.text)}</p>` : ""}
    ${x.user === ME.id || ME.role === "admin" ? `<button class="ghost" id="pvDel" style="margin-top:12px">Borrar publicación</button>` : ""}`);
  m.classList.add("pv");
  const sc = m.querySelector(".pv-imgs"), dots = m.querySelectorAll(".pv-dots i");
  sc.onscroll = () => { const i = Math.round(sc.scrollLeft / sc.clientWidth); dots.forEach((d, j) => d.classList.toggle("on", i === j)); };
  m.querySelector("#pvDel")?.addEventListener("click", async () => { if (!confirm("¿Borrar esta publicación?")) return;
    await esApi("/api/lylium/feed/" + x.id, {method: "DELETE"}); m.remove(); toast("Publicación borrada"); const pg = document.querySelector(".artistpage .ap-in"); pg ? renderProfile(pg, p.id) : MODULES.perfil($("#tab-perfil")); });
}

/* Álvaro tiene otro perfil que solo ve la familia (abuelo, tío…) */
async function perfilFamilia() {
  let d; try { d = await esApi("/api/perfil/familia"); } catch (err) { return toast("No se ha podido abrir: " + err.message); }
  const m = modal(`<h3 style="margin:0 0 4px">Mi perfil para la familia</h3><p class="meta" style="margin:0 0 12px">Es lo que ven las cuentas en modo familia. El grupo sigue viendo tu perfil normal.</p>
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px"><img id="pfFI" alt="" style="width:64px;height:64px;border-radius:50%;object-fit:cover;background:var(--soft)" ${d.foto ? `src="/perfil-img/admin_fam?t=${Date.now()}"` : ""}>
      <label class="btnlike ghost">${d.foto ? "Cambiar foto" : "Poner foto"}<input type="file" id="pfFF" accept="image/*" hidden></label></div>
    <div class="form"><label class="wide">Nombre<input id="pfFN" maxlength="60" value="${esc(d.nombre || "")}" placeholder="Álvaro"></label>
      <label class="wide">Sobre mí<textarea id="pfFB" maxlength="280" rows="3" placeholder="Algo para la familia">${esc(d.bio || "")}</textarea></label>
      <label>Ciudad<input id="pfFC" maxlength="60" value="${esc(d.ciudad || "")}"></label><label>Estado<input id="pfFE" maxlength="60" value="${esc(d.estado || "")}" placeholder="ej. Trabajando"></label></div>
    <div class="actions"><button id="pfFOk">Guardar</button></div>`);
  m.querySelector("#pfFF").onchange = async e => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append("file", f);
    try { await esApi("/api/perfil/foto?esp=familia", {method: "POST", body: fd}); m.querySelector("#pfFI").src = `/perfil-img/admin_fam?t=${Date.now()}`; toast("Foto de la familia cambiada"); }
    catch (err) { toast("No se ha cambiado la foto: " + err.message); } };
  m.querySelector("#pfFOk").onclick = async e => { const b = e.currentTarget; b.disabled = true;
    try { await esApi("/api/perfil/familia", {method: "PUT", body: {nombre: m.querySelector("#pfFN").value.trim(), bio: m.querySelector("#pfFB").value.trim(), ciudad: m.querySelector("#pfFC").value.trim(), estado: m.querySelector("#pfFE").value.trim()}}); m.remove(); toast("Perfil para la familia guardado"); }
    catch (err) { b.disabled = false; toast("No se ha guardado: " + err.message); } };
}

/* nueva publicación con fotos */
function pfNew(done, esp = "") {
  const m = modal(`<h3 style="margin:0 0 12px">Nueva publicación</h3>
    <label class="pn-pick" id="pnPick"><input type="file" id="pnF" accept="image/*,video/*" multiple hidden><span>Elegir fotos o vídeos</span><small class="meta">Hasta 10 · vídeos de 60 s como máximo</small></label>
    <div class="pn-prev" id="pnPrev"></div>
    <textarea id="pnT" rows="3" placeholder="Escribe un pie de foto…" style="width:100%;margin-top:10px"></textarea>
    <div class="actions"><button id="pnGo" disabled>Publicar</button></div>`);
  let files = [];
  const dur = f => new Promise(r => { const v = document.createElement("video"), u = URL.createObjectURL(f); v.preload = "metadata";
    const fin = d => { URL.revokeObjectURL(u); v.removeAttribute("src"); v.load(); r(d); }; v.onloadedmetadata = () => fin(v.duration); v.onerror = () => fin(0); v.src = u; });
  let urls = [], sel = 0; const libera = () => { m.querySelectorAll("#pnPrev video").forEach(v => { v.pause(); v.removeAttribute("src"); v.load(); }); urls.forEach(URL.revokeObjectURL); urls = []; };
  new MutationObserver((_, o) => { if (!m.isConnected) { sel++; libera(); o.disconnect(); } }).observe(document.body, {childList: true});
  m.querySelector("#pnF").onchange = async e => { const yo = ++sel; let fs = [...e.target.files].slice(0, 10);
    for (const f of fs) if (f.type.startsWith("video/")) {
      if (f.size > 50e6) { toast(`«${f.name}» pesa más de 50 MB`); fs = []; break; }
      if (await dur(f) > 60.5) { toast(`«${f.name}» dura más de 60 s: recórtalo antes`); fs = []; break; } }
    if (yo !== sel || !m.isConnected) return; libera(); files = fs;
    const url = f => { const u = URL.createObjectURL(f); urls.push(u); return u; };
    m.querySelector("#pnPrev").innerHTML = files.map(f => f.type.startsWith("video/") ? `<video src="${url(f)}#t=0.1" muted playsinline preload="metadata"></video>` : `<img src="${url(f)}" alt="">`).join(""); m.querySelector("#pnGo").disabled = !files.length; };
  m.querySelector("#pnGo").onclick = async e => { const b = e.target; b.disabled = true; b.textContent = files.some(f => f.type.startsWith("video/")) ? "Subiendo y convirtiendo vídeo…" : "Subiendo…";
    const fd = new FormData(); files.forEach(f => fd.append("files", f)); fd.append("text", m.querySelector("#pnT").value); if (esp) fd.append("space", esp);
    try { await esApi("/api/lylium/foto", {method: "POST", body: fd}); m.remove(); toast("Publicado"); done && done(); }
    catch (err) { toast(err.message); b.disabled = false; b.textContent = "Publicar"; } };
}

/* Mi perfil: se ve como lo ven los demás; «Editar perfil» abre el editor */
const _pfEdit = MODULES.perfil;
MODULES.perfil = async el => {
  if (!el.dataset.edit) return renderProfile(el, ME.id, true);
  await _pfEdit(el);
  const p = SOC.people[ME.id] || {};
  el.insertAdjacentHTML("afterbegin", `<button class="ghost back" id="pfBack">‹ Mi perfil</button>`);
  el.querySelector("#pfBack").onclick = () => { delete el.dataset.edit; MODULES.perfil(el); };
  el.querySelector(".form")?.insertAdjacentHTML("afterbegin", `<label class="wide chk" style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="pfArt" ${p.es_artista === "1" ? "checked" : ""}>
    <span><b>Soy artista</b><br><small class="meta">Tu perfil mostrará tus temas más escuchados, oyentes y discografía.</small></span></label>`);
  el.querySelector(".form")?.insertAdjacentHTML("beforeend", `
    <label>Ciudad<input id="pfCi" maxlength="60" value="${esc(p.ciudad || "")}" placeholder="Vigo"></label>
    <label>Géneros (separados por comas)<input id="pfGe" maxlength="120" value="${esc(p.generos || "")}" placeholder="Trap, plugg, R&B"></label>
    <label class="wide">Equipo y programas<input id="pfEq" maxlength="160" value="${esc(p.equipo || "")}" placeholder="FL Studio, Audient iD4…"></label>
    <label class="wide">Influencias<input id="pfIn" maxlength="160" value="${esc(p.influencias || "")}" placeholder="Artistas que te inspiran"></label>
    <label class="wide chk" style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="pfCo" ${p.colabora === "1" ? "checked" : ""}><span><b>Abierto a colaborar</b></span></label>`);
  el.querySelector("#pfB")?.insertAdjacentHTML("afterend", iaBtn("pfBIa", "Escribir bio con IA"));
  el.querySelector("#pfBIa")?.addEventListener("click", () => iaSheet("Bio de artista", `Escríbeme una bio de artista corta (máx. 280 caracteres, sin hashtags) para ${p.artista || p.name}, ${el.querySelector("#pfR")?.value || "productor"} de ${$("#pfGe").value || "trap y plugg"} en ${$("#pfCi").value || "Galicia"}. Influencias: ${$("#pfIn").value || "—"}. Bio actual: ${$("#pfB").value || "—"}.`,
    {useLabel: "Usar como bio", onUse: t => { $("#pfB").value = t.replace(/\*\*/g, "").trim().slice(0, 280); }}));
  window.pfExtra = () => ({es_artista: el.querySelector("#pfArt").checked ? "1" : "",
    ciudad: $("#pfCi").value, generos: $("#pfGe").value, equipo: $("#pfEq").value, influencias: $("#pfIn").value, colabora: $("#pfCo").checked ? "1" : ""});
};
