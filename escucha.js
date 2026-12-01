/* Escucha en grupo: «escuchando ahora», barra para adelantar/atrasar y playlists de varios artistas */
const nowPost = t => fetch("/api/escucha/now", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(t || {})}).catch(() => {});

/* --- reproductor: avisar de lo que suena + barra de tiempo arrastrable --- */
(() => {
  const go0 = Player2.go.bind(Player2), render0 = Player2.render.bind(Player2);
  Player2.go = function (i) { go0(i); const t = this.q[this.i]; if (t) nowPost({title: t.title, sub: t.sub, pid: t.pid}); };
  Player2.render = function () {
    render0();
    const bar = document.querySelector("#mini .mini-bar"); if (!bar) return;
    bar.outerHTML = `<div class="seekrow"><span id="mT0">0:00</span><input type="range" id="mSeek" min="0" max="1000" value="0"><span id="mT1">0:00</span></div>`;
    const s = $("#mSeek"); let drag = false;
    s.oninput = () => { drag = true; $("#mT0").textContent = fmtT(s.value / 1000 * (this.a.duration || 0)); };
    s.onchange = () => { if (this.a.duration) this.a.currentTime = s.value / 1000 * this.a.duration; drag = false; };
    this._drag = () => drag;
  };
  Player2.a.addEventListener("timeupdate", () => {
    const s = $("#mSeek"), a = Player2.a; if (!s || !a.duration || Player2._drag?.()) return;
    s.value = a.currentTime / a.duration * 1000; $("#mT0").textContent = fmtT(a.currentTime); $("#mT1").textContent = fmtT(a.duration);
  });
  Player2.a.addEventListener("pause", () => nowPost(null));
  // historial para «Mix para ti»: un registro por tema que empieza a sonar (solo temas de Estudio)
  let lastLog = "";
  Player2.a.addEventListener("playing", () => { const t = Player2.q[Player2.i]; if (!t || !t.pid || !t.name || t.ext) return;
    const k = t.pid + "/" + t.name; if (k === lastLog) return; lastLog = k;
    fetch("/api/escucha/play", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({pid: t.pid, name: t.name})}).catch(() => {}); });
  Player2.a.addEventListener("play", () => { const t = Player2.q[Player2.i]; if (t) nowPost({title: t.title, sub: t.sub, pid: t.pid}); });
  setInterval(() => { const t = Player2.q[Player2.i]; if (t && !Player2.a.paused) nowPost({title: t.title, sub: t.sub, pid: t.pid}); }, 120000);
})();

/* --- «escuchando ahora» arriba del Muro y de Miembros --- */
async function nowStrip(el) {
  const ns = await fetch("/api/escucha/now").then(r => r.ok ? r.json() : []).catch(() => []);
  let box = el.querySelector(".nowstrip");
  if (!box) { box = document.createElement("div"); box.className = "nowstrip"; el.prepend(box); }
  box.innerHTML = ns.length ? `<small class="lbl">Escuchando ahora</small><div class="nowlist">${ns.map(n => `<div class="nowit">${avatar(n.name, 30, n.user)}<span><b>${esc(typeof displayName === "function" && SOC.people[n.user] ? displayName(n.user) : n.name)}</b><small>${esc(n.title)}${n.sub ? " · " + esc(n.sub) : ""}</small></span></div>`).join("")}</div>` : "";
}
document.addEventListener("tab", e => { if (["muro", "miembros"].includes(e.detail)) setTimeout(() => nowStrip($("#tab-" + e.detail)), 600); });
setInterval(() => { const t = localStorage.getItem("tab2"); if (!document.hidden && ["muro", "miembros"].includes(t) && !$("#tab-" + t).hidden) nowStrip($("#tab-" + t)); }, 20000);

/* --- playlists --- */
MODULES.playlists = async el => {
  if (el.dataset.open) return plView(el, el.dataset.open);
  const pls = await esApi("/api/escucha/playlists");
  el.innerHTML = `<div class="actions" style="margin:0 0 14px"><button id="plNew">Nueva playlist</button><button class="ghost" id="plRadio">Radio Lylium</button><button class="ghost" id="plLink">Escuchar un enlace</button><span class="meta">Junta temas del grupo y de YouTube o SoundCloud.</span></div>
    <div id="mixBox"></div><h2 class="mixh">Playlists</h2>
    <div class="albs">${pls.map(p => `<button class="alb" data-p="${p.id}"><div class="alb-cover alb-ph" style="--h:${[...p.name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360}"><span>♫</span></div>
      <b>${esc(p.name)}</b><small>${esc(p.owner_name)} · ${p.items.length} temas${p.shared ? "" : " · privada"}</small></button>`).join("") || '<p class="meta">Aún no hay playlists.</p>'}</div>`;
  el.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { el.dataset.open = b.dataset.p; plView(el, b.dataset.p); });
  mixesInto($("#mixBox"));
  $("#plRadio").onclick = () => radioLylium();
  $("#plLink").onclick = () => formModal("Escuchar un enlace", [{k: "url", label: "Enlace de YouTube, SoundCloud…", wide: true, ph: "https://"}], {}, async o => { playLink(o.url); });
  $("#plNew").onclick = () => formModal("Nueva playlist", [{k: "name", label: "Nombre", wide: true}, {k: "desc", label: "Descripción", type: "textarea"},
    {k: "shared", label: "Quién la ve", type: "select", options: ["Todo el grupo", "Solo yo"]}], {},
    async o => { if (!o.name) return toast("Ponle nombre"), false; const p = await esApi("/api/escucha/playlists", {method: "POST", body: {name: o.name, desc: o.desc, shared: o.shared !== "Solo yo"}}); el.dataset.open = p.id; plView(el, p.id); });
};
/* mixes automáticos: Novedades, Mix para ti y Mix de cada artista. Se reproducen sin fundidos. */
const MIX_GRAD = {nuevo: [200, 260], parati: [320, 20]};
async function mixesInto(box) {
  if (!box) return;
  const ms = await esApi("/api/escucha/mixes").catch(() => []);
  if (!ms.length) { box.innerHTML = ""; return; }
  const toQ = m => m.items.map(t => ({pid: t.pid, name: t.name, title: t.title, sub: t.sub, cover: t.cover ? fileHref(t.pid, t.cover) : ""}));
  box.innerHTML = `<h2 class="mixh" style="margin-top:0">Hechos para ti</h2><div class="mixrow">${ms.map((m, i) => {
    const h = MIX_GRAD[m.id] || [[...m.name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360, 0]; const h2 = h[1] || (h[0] + 50) % 360;
    const cov = m.items.find(t => t.cover);
    return `<button class="mixcard" data-m="${i}"><div class="mixart" style="--h1:${h[0]};--h2:${h2}">${cov ? `<img loading="lazy" decoding="async" src="${fileHref(cov.pid, cov.cover)}" alt="">` : ""}<span>${esc(m.name.replace(/^Mix de /, ""))}</span></div>
      <b>${esc(m.name)}</b><small>${esc(m.desc)}</small></button>`; }).join("")}</div>`;
  box.querySelectorAll("[data-m]").forEach(b => b.onclick = () => {
    const m = ms[+b.dataset.m], q = toQ(m);
    const sh = modal(`<h3 style="margin:0">${esc(m.name)}</h3><p class="meta" style="margin:4px 0 0">${esc(m.desc)}</p>
      <div class="actions"><button id="mxPlay">${IC.play} Reproducir</button><button class="ghost" id="mxShuf">${IC.shuffle} Aleatorio</button></div>
      <div class="sheetlist" style="max-height:50vh;overflow:auto">${m.items.map((t, k) => `<button data-k="${k}"><span class="grow" style="text-align:left;min-width:0"><b style="font-weight:500;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.title)}</b><small style="color:var(--mute)">${esc(t.sub)}</small></span></button>`).join("")}</div>`);
    const play = (qq, i) => { sh.remove(); if (typeof JAM !== "undefined" && JAM.id) return toast("Estás en una Jam: sal antes para poner un mix");
      Player2.play(qq, i); Player2.openFull?.(); };
    sh.querySelector("#mxPlay").onclick = () => play(q, 0);
    sh.querySelector("#mxShuf").onclick = () => play(q.slice().sort(() => Math.random() - .5), 0);
    sh.querySelectorAll("[data-k]").forEach(x => x.onclick = () => play(q, +x.dataset.k));
  });
}

async function plView(el, id) {
  const p = (await esApi("/api/escucha/playlists")).find(x => x.id === id);
  if (!p) { delete el.dataset.open; return MODULES.playlists(el); }
  const mine = p.owner === ME.id || ME.role === "admin";
  const q = p.items.map(i => ({pid: i.pid, name: i.name, title: i.title, sub: i.sub, ext: i.ext || "", cover: i.cover || ""}));
  el.innerHTML = `<button class="ghost back" id="plBack">‹ Playlists</button>
    <div class="alb-head"><div class="alb-cover big alb-ph" style="--h:${[...p.name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360}"><span>♫</span></div>
      <div class="alb-info"><small class="lbl">Playlist${p.shared ? "" : " privada"}</small><h2 style="margin:4px 0;font-size:30px">${esc(p.name)}</h2>
      <div class="meta">${esc(p.owner_name)} · ${p.items.length} temas</div>${p.desc ? `<p style="margin:8px 0 0">${esc(p.desc)}</p>` : ""}
      <div class="actions">${q.length ? `<button id="plPlay">▶︎ Reproducir</button><button class="ghost" id="plShuf">Aleatorio</button>` : ""}${mine ? `<button class="ghost" id="plAdd">Añadir temas</button><button class="ghost" id="plDel">Borrar</button>` : ""}</div></div></div>
    ${p.items.length > 8 ? `<input id="plF" type="search" placeholder="Filtrar en esta playlist…" autocomplete="off" style="width:100%;margin:0 0 10px;font:inherit;font-size:16px;padding:10px 14px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">` : ""}
    <div class="card" style="padding:6px"><div class="tracks">${p.items.map((i, k) => `<div class="trk" data-f="${esc((i.title + " " + (i.sub || "") + " " + (i.by || "")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""))}"><button class="trk-play" data-k="${k}"><span class="num">${k + 1}</span><span class="pl">▶︎</span></button>
      <div class="grow"><b>${esc(i.title)}</b><small>${esc(i.sub)} · añadido por ${esc(i.by || "")}</small></div><button class="x" data-cola="${k}" aria-label="Añadir «${esc(i.title)}» a la cola" title="Añadir a la cola">＋</button>${mine ? `<button class="x" data-rm="${k}">✕</button>` : ""}</div>`).join("") || '<p class="meta" style="padding:12px">Vacía. Pulsa «Añadir temas».</p>'}</div></div>`;
  $("#plBack").onclick = () => { delete el.dataset.open; MODULES.playlists(el); };
  const plF = el.querySelector("#plF");
  if (plF) { const nada = document.createElement("p"); nada.className = "meta"; nada.style.padding = "12px"; nada.hidden = true; el.querySelector(".tracks").after(nada);
    plF.oninput = () => { const w = plF.value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().split(/\s+/).filter(Boolean); let n = 0;
      el.querySelectorAll(".trk[data-f]").forEach(r => { const ok = w.every(x => r.dataset.f.includes(x)); r.style.display = ok ? "" : "none"; n += ok; });
      nada.hidden = !!n; nada.textContent = `Ningún tema con «${plF.value}».`; }; }
  el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => Player2.play(q, +b.dataset.k));
  pistas(el, ".trk-play[data-k]", b => q[+b.dataset.k]);
  el.querySelectorAll("[data-cola]").forEach(b => b.onclick = () => Player2.encolar(q[+b.dataset.cola], false));
  $("#plPlay")?.addEventListener("click", () => Player2.play(q, 0));
  $("#plShuf")?.addEventListener("click", () => Player2.play(q.slice().sort(() => Math.random() - .5), 0));
  el.querySelectorAll("[data-rm]").forEach(b => b.onclick = async () => { await esApi("/api/escucha/playlists/" + id, {method: "PUT", body: {remove: +b.dataset.rm}}); plView(el, id); });
  $("#plDel")?.addEventListener("click", async () => { if (confirm("¿Borrar la playlist? Los temas no se borran.")) { await esApi("/api/escucha/playlists/" + id, {method: "DELETE"}); delete el.dataset.open; MODULES.playlists(el); } });
  $("#plAdd")?.addEventListener("click", async () => {
    const ps = await esApi("/api/estudio/projects?scope=all");
    const tracks = ps.flatMap(pr => pr.files.filter(f => f.audio).map(f => ({pid: pr.id, name: f.name, title: f.name.replace(/\.[^.]+$/, ""), sub: `${pr.owner_name} · ${pr.title}`})));
    const m = modal(`<h3 style="margin:0">Añadir temas</h3><input id="plQ" placeholder="Buscar…" style="width:100%;margin-top:12px;padding:10px 12px">
      <div class="sheetlist" id="plL" style="max-height:55vh;overflow:auto"></div>`);
    const draw = () => { const qq = m.querySelector("#plQ").value.toLowerCase();
      m.querySelector("#plL").innerHTML = tracks.filter(t => (t.title + t.sub).toLowerCase().includes(qq)).slice(0, 80).map((t, k) => `<button data-t="${tracks.indexOf(t)}"><span class="grow" style="text-align:left"><b style="font-weight:500">${esc(t.title)}</b><br><small style="color:var(--mute)">${esc(t.sub)}</small></span>+</button>`).join("") || '<div class="lrow"><span class="meta">No hay temas compartidos.</span></div>';
      m.querySelectorAll("[data-t]").forEach(b => b.onclick = async () => { await esApi("/api/escucha/playlists/" + id, {method: "PUT", body: {add: tracks[b.dataset.t]}}); b.style.opacity = .4; b.disabled = true; toast("Añadido"); }); };
    m.querySelector("#plQ").oninput = draw; draw();
    const obs = new MutationObserver(() => { if (!document.body.contains(m)) { obs.disconnect(); plView(el, id); } }); obs.observe(document.body, {childList: true});
  });
}
