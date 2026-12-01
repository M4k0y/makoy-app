/* Lylium social: perfiles, mensajes privados, encargos y reacciones */
const SOC = {people: {}, opts: null};
async function loadPeople() {
  try { (await esApi("/api/perfil")).forEach(p => SOC.people[p.id] = p); SOC.err = null; } catch (e) { SOC.err = e.message; }
  try { SOC.opts = SOC.opts || await esApi("/api/perfil/opciones"); } catch {}
}
/* avatar con foto, emoji o inicial (sustituye al de lylium.js) */
avatar = (name, size = 38, uid) => {
  const p = uid ? SOC.people[uid] : Object.values(SOC.people).find(x => x.name === name);
  const st = `width:${size}px;height:${size}px;font-size:${size * .42}px`;
  if (p?.foto) return `<img class="av" loading="lazy" decoding="async" src="/perfil-img/${p.id}?v=${SOC.v || 0}&s=${Math.ceil(size * 2)}" style="${st};object-fit:cover" alt="">`;
  const h = [...(name || "?")].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const bg = p?.color && /^#[0-9a-fA-F]{3,8}$/.test(p.color) ? `background:${p.color}` : `background:linear-gradient(135deg,hsl(${h} 70% 55%),hsl(${h + 40} 70% 40%))`;
  return `<span class="av" style="${st};${bg}">${p?.emoji ? esc(p.emoji) : esc((name || "?").trim().slice(0, 1).toUpperCase())}</span>`;
};
const displayName = uid => { const p = SOC.people[uid]; return p ? (p.artista || p.name) : "?"; };

/* ---------- perfil ---------- */
function profileCard(p) {
  const links = [["instagram", "Instagram", u => /^https?:\/\//i.test(u) ? u : `https://instagram.com/${encodeURIComponent(u.replace("@", ""))}`],
    ["spotify", "Spotify", u => u], ["soundcloud", "SoundCloud", u => u], ["youtube", "YouTube", u => u]].filter(([k]) => p[k] && /^(https?:\/\/|[\w.@-]+$)/i.test(p[k]));
  return `<div class="prof" style="--pc:${/^#[0-9a-fA-F]{3,8}$/.test(p.color || "") ? p.color : "var(--accent)"}"><div class="prof-bg"></div>${avatar(p.name, 96, p.id)}
    <h3 style="margin:10px 0 0">${esc(p.artista || p.name)}</h3>${p.artista && p.artista !== p.name ? `<small>${esc(p.name)}</small>` : ""}
    ${p.rol ? `<span class="badge on" style="margin-top:6px">${esc(p.rol)}</span>` : ""}
    ${p.estado ? `<p class="meta" style="margin:8px 0 0">${esc(p.estado)}</p>` : ""}
    ${p.bio ? `<p style="margin:10px 0 0;white-space:pre-wrap">${esc(p.bio)}</p>` : ""}
    ${links.length ? `<div class="chordrow" style="justify-content:center">${links.map(([k, l, f]) => `<a href="${esc(f(p[k]))}" target="_blank" rel="noopener" class="ghost" style="padding:6px 12px;border-radius:999px;text-decoration:none;font-weight:590">${l}</a>`).join("")}</div>` : ""}</div>`;
}
/* página de artista: cabecera, discografía (proyectos compartidos), colaboraciones por créditos y botón de mensaje */
async function openProfile(uid) {
  await loadPeople();
  const p = SOC.people[uid]; if (!p) return;
  document.querySelector(".artistpage")?.remove();
  const v = document.createElement("div"); v.className = "artistpage";
  v.innerHTML = `<div class="ap-in"><button class="sv-x ap-x" aria-label="Cerrar">‹</button>${profileCard(p)}
    <div class="actions" style="justify-content:center">${uid !== ME.id ? `<button id="apMsg">Enviar mensaje</button>` : `<button class="ghost" id="apEdit">Editar mi perfil</button>`}</div>
    <div id="apBody"><p class="meta" style="text-align:center">Cargando…</p></div></div>`;
  document.body.appendChild(v); document.body.classList.add("noscroll");
  const close = () => { v.remove(); document.body.classList.remove("noscroll"); };
  v.querySelector(".ap-x").onclick = close;
  v.querySelector("#apMsg")?.addEventListener("click", () => { close(); openChat(uid); });
  v.querySelector("#apEdit")?.addEventListener("click", () => { close(); go("perfil"); });
  let ps = []; try { ps = await esApi("/api/estudio/projects?scope=all"); } catch {}
  ps = ps.filter(x => x.shared || (x.owner === ME.id && uid === ME.id));
  const disc = ps.filter(x => x.owner === uid), collabs = [];
  ps.forEach(x => Object.entries(x.credits || {}).forEach(([n, c]) => {
    const roles = [(c.feat || []).includes(uid) && "feat.", (c.prod || []).includes(uid) && "prod."].filter(Boolean);
    if (roles.length && x.files.some(f => f.name === n)) collabs.push({p: x, n, roles});
  }));
  const cover = x => typeof coverHtml === "function" ? coverHtml(x) : "";
  v.querySelector("#apBody").innerHTML = `
    <h2>Discografía</h2>${disc.length ? `<div class="albs">${disc.map(x => `<button class="alb" data-p="${x.id}" data-mine="${x.owner === ME.id ? 1 : 0}">${cover(x)}
      <b>${esc(x.title)}</b><small>${esc(x.tipo)} · ${x.files.filter(f => f.audio).length} pistas${x.shared ? "" : " · privado"}</small></button>`).join("")}</div>`
      : `<p class="meta">${uid === ME.id ? "Comparte un proyecto con el grupo y aparecerá aquí." : "Todavía no ha compartido proyectos."}</p>`}
    ${collabs.length ? `<h2>Colaboraciones</h2><div class="list">${collabs.map((c, i) => `<button class="lrow" data-c="${i}" style="color:var(--ink)"><span class="ficon a">▶︎</span>
      <span class="grow" style="text-align:left;min-width:0"><b style="font-weight:500">${esc(c.n.replace(/\.[^.]+$/, ""))}</b><br><small>${c.roles.join(" y ")} · de ${esc(displayName(c.p.owner))} · ${esc(c.p.title)}</small></span></button>`).join("")}</div>` : ""}
    <p class="hint">Los temas más escuchados saldrán aquí cuando Makoy cuente las escuchas (ahora no se registran).</p>`;
  v.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { const tab = b.dataset.mine === "1" ? "estmine" : "estgroup"; close();
    go(tab); setTimeout(() => { const s = $("#tab-" + tab); s.dataset.open = b.dataset.p; esProject(s, b.dataset.p); }, 300); });
  v.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { const c = collabs[+b.dataset.c];
    Player2.play([{pid: c.p.id, name: c.n, title: c.n.replace(/\.[^.]+$/, ""), sub: c.p.title, cover: c.p.cover ? fileHref(c.p.id, c.p.cover) : null}], 0); });
}

/* ---------- créditos de cada tema («con quién es») ---------- */
function creditsLine(p, name) {
  const c = p.credits?.[name]; if (!c) return "";
  const nm = id => esc(SOC.people[id] ? displayName(id) : "?");
  const F = [...(c.feat || []).map(nm), ...(c.ext_feat || []).map(esc)], P = [...(c.prod || []).map(nm), ...(c.ext_prod || []).map(esc)];
  const parts = [F.length && "feat. " + F.join(", "), P.length && "prod. " + P.join(", ")].filter(Boolean);
  return parts.length ? `<small class="cred">${parts.join(" · ")}</small>` : "";
}
async function creditsModal(p, names, done) {
  await loadPeople();
  const ps = Object.values(SOC.people), cr = JSON.parse(JSON.stringify(p.credits || {}));
  const chips = (n, k) => `<div class="chips" data-n="${esc(n)}" data-k="${k}">${ps.map(x => `<button data-u="${x.id}" class="${(cr[n]?.[k] || []).includes(x.id) ? "on" : ""}">${esc(x.artista || x.name)}</button>`).join("")}</div>`;
  const m = modal(`<h3 style="margin:0">Créditos</h3><p class="meta" style="margin:4px 0 0">Marca quién sale en cada tema. Aparecerá también en su perfil de artista.</p>
    ${names.map(n => `<div style="margin-top:14px"><b>${esc(n.replace(/\.[^.]+$/, ""))}</b>
      <small class="lbl" style="display:block;margin-top:8px">Featuring (con quién canta o rapea)</small>${chips(n, "feat")}
      <input class="crx" data-n="${esc(n)}" data-k="ext_feat" placeholder="Feats de fuera del grupo (separados por comas)" value="${esc((cr[n]?.ext_feat || []).join(", "))}" style="width:100%;margin-top:6px">
      <small class="lbl" style="display:block;margin-top:8px">Producción</small>${chips(n, "prod")}
      <input class="crx" data-n="${esc(n)}" data-k="ext_prod" placeholder="Productores de fuera (separados por comas)" value="${esc((cr[n]?.ext_prod || []).join(", "))}" style="width:100%;margin-top:6px"></div>`).join("")}
    <div class="actions"><button id="crSave">Guardar créditos</button><button class="ghost" id="crNo">Ahora no</button></div>`);
  m.querySelectorAll(".chips button").forEach(b => b.onclick = () => b.classList.toggle("on"));
  m.querySelector("#crNo").onclick = () => m.remove();
  m.querySelector("#crSave").onclick = async () => {
    m.querySelectorAll(".chips").forEach(c => { const n = c.dataset.n; cr[n] = cr[n] || {}; cr[n][c.dataset.k] = [...c.querySelectorAll("button.on")].map(b => b.dataset.u); });
    m.querySelectorAll(".crx").forEach(i => { const n = i.dataset.n; cr[n] = cr[n] || {}; cr[n][i.dataset.k] = i.value.split(",").map(x => x.trim()).filter(Boolean).slice(0, 12); });
    try { await esApi("/api/estudio/projects/" + p.id, {method: "PUT", body: {credits: cr}}); toast("Créditos guardados"); m.remove(); done?.(); }
    catch (err) { toast(err.message); }
  };
}
async function editProfile(el) {
  await loadPeople();
  const p = SOC.people[ME.id] || {id: ME.id, name: ME.name};
  const colors = ["#bf5af2", "#ff375f", "#ff9f0a", "#30d158", "#0a84ff", "#64d2ff", "#ff6ad5", "#8e8e93"];
  const emojis = ["🎧", "🎹", "🎤", "🥁", "🎸", "🎛️", "🔥", "🌙", "👽", "🦋", "💿", "🖤", "⚡️", "🌊", "🐍", "👑"];
  el.innerHTML = `<div class="grid2"><div class="card">${profileCard(p)}</div>
    <div class="card"><h3 style="margin:0">Editar mi perfil</h3>
      <div class="actions" style="align-items:center"><label class="ghost btnlike">Subir foto<input type="file" id="pfFoto" accept="image/*" hidden></label>${p.foto ? '<button class="ghost" id="pfNoFoto">Quitar foto</button>' : ""}</div>
      <small class="lbl" style="margin-top:12px">Emoji (si no hay foto)</small><div class="chips" id="pfEm">${emojis.map(e => `<button data-e="${e}" class="${p.emoji === e ? "on" : ""}" style="font-size:20px;padding:6px 10px">${e}</button>`).join("")}<button data-e="" style="font-size:13px">Ninguno</button></div>
      <small class="lbl" style="margin-top:12px">Color</small><div class="chips" id="pfCol">${colors.map(c => `<button data-c="${c}" style="width:34px;height:34px;padding:0;border-radius:50%;background:${c}!important;outline:${p.color === c ? "3px solid var(--ink)" : "none"};outline-offset:2px"></button>`).join("")}</div>
      <div class="form">
        <label>Nombre artístico<input id="pfA" value="${esc(p.artista || "")}" placeholder="${esc(p.name)}"></label>
        <label>Rol<select id="pfR"><option value="">—</option>${(SOC.opts?.roles || []).map(r => `<option ${p.rol === r ? "selected" : ""}>${r}</option>`).join("")}</select></label>
        <label class="wide">Estado (qué estás haciendo)<input id="pfE" maxlength="80" value="${esc(p.estado || "")}" placeholder="Terminando un EP 🎛️"></label>
        <label class="wide">Bio<textarea id="pfB" maxlength="280">${esc(p.bio || "")}</textarea></label>
        <label>Instagram<input id="pfI" value="${esc(p.instagram || "")}" placeholder="@usuario"></label>
        <label>Spotify (enlace)<input id="pfS" value="${esc(p.spotify || "")}"></label>
        <label>SoundCloud (enlace)<input id="pfSC" value="${esc(p.soundcloud || "")}"></label>
        <label>YouTube (enlace)<input id="pfY" value="${esc(p.youtube || "")}"></label>
      </div>
      <div class="actions"><button id="pfSave">Guardar perfil</button>${ME.role === "friend" ? '<button class="ghost" id="pfPin">Cambiar PIN</button>' : ""}</div></div></div>`;
  let emoji = p.emoji || "", color = p.color || "";
  el.querySelectorAll("#pfEm [data-e]").forEach(b => b.onclick = () => { emoji = b.dataset.e; el.querySelectorAll("#pfEm button").forEach(x => x.classList.toggle("on", x === b)); });
  el.querySelectorAll("#pfCol [data-c]").forEach(b => b.onclick = () => { color = b.dataset.c; el.querySelectorAll("#pfCol button").forEach(x => x.style.outline = x === b ? "3px solid var(--ink)" : "none"); });
  $("#pfSave").onclick = async e => {
    const b = e.currentTarget; b.disabled = true; b.textContent = "Guardando…";
    try {   // un solo envío con todo; si el servidor falla (p. ej. 503), se dice y no se da por guardado
      await esApi("/api/perfil", {method: "PUT", body: {...(window.pfExtra?.() || {}), emoji, color, artista: $("#pfA").value, rol: $("#pfR").value, estado: $("#pfE").value, bio: $("#pfB").value,
        instagram: $("#pfI").value, spotify: $("#pfS").value, soundcloud: $("#pfSC").value, youtube: $("#pfY").value}});
      toast("Perfil guardado"); MODULES.perfil(el);
    } catch (err) { toast("No se ha guardado: " + err.message, 5000); b.disabled = false; b.textContent = "Guardar perfil"; }
  };
  $("#pfFoto").onchange = async e => { const fd = new FormData(); fd.append("file", e.target.files[0]);
    try { await esApi("/api/perfil/foto", {method: "POST", body: fd}); SOC.v = Date.now(); toast("Foto actualizada"); MODULES.perfil(el); }
    catch (err) { toast("No se ha subido la foto: " + err.message, 5000); } };
  $("#pfNoFoto")?.addEventListener("click", async () => { await esApi("/api/perfil/foto", {method: "DELETE"}); SOC.v = Date.now(); MODULES.perfil(el); });
  $("#pfPin")?.addEventListener("click", () => askPin(false));
}

MODULES.miembros = async el => {
  await loadPeople();
  const ps = Object.values(SOC.people).sort((a, b) => (b.es_artista === "1") - (a.es_artista === "1"));
  el.innerHTML = `<p class="meta" style="margin:0 0 14px">${ps.length} personas en Lylium Records. Toca a alguien para ver su perfil o escribirle.</p>
    <div class="members">${ps.map(m => `<button class="card member" data-u="${m.id}" style="color:var(--ink)">${avatar(m.name, 72, m.id)}
      <b>${esc(m.artista || m.name)}</b>${m.es_artista === "1" ? '<span class="lx">Lylium Exclusive</span>' : ""}${m.insignia ? `<span class="gold">${esc(m.insignia)}</span>` : ""}${ME.role === "admin" && m.solicita_artista === "1" ? `<span class="pide" data-ap="${m.id}">Pide perfil de artista · Aprobar</span>` : ""}${ME.role === "admin" && m.descubrio ? `<small>Vía ${esc(m.descubrio)}</small>` : ""}<small>${esc(m.rol || (m.id === "admin" ? "Anfitrión" : ""))}</small>${m.estado ? `<small style="font-style:italic">${esc(m.estado)}</small>` : ""}</button>`).join("")}</div>`;
  el.querySelectorAll("[data-u]").forEach(b => b.onclick = e => { const ap = e.target.closest("[data-ap]");
    if (ap) { if (confirm("¿Darle perfil de artista (Lylium Exclusive)?")) esApi("/api/admin/artista/" + ap.dataset.ap, {method: "POST", body: {si: true}}).then(() => { SOC.people = {}; MODULES.miembros(el); }); return; }
    openProfile(b.dataset.u); });
};

/* ---------- mensajes privados ---------- */
MODULES.mensajes = async el => {
  await loadPeople();
  if (el.dataset.chat) return renderChat(el, el.dataset.chat);
  const conv = await esApi("/api/dm");
  const others = Object.values(SOC.people).filter(p => p.id !== ME.id && !conv.some(c => c.with === p.id));
  el.innerHTML = `<div class="list">${conv.map(c => `<button class="lrow conv" data-u="${c.with}">${avatar(displayName(c.with), 44, c.with)}
      <span class="grow" style="min-width:0;text-align:left"><b style="font-weight:${c.unread ? 700 : 500}">${esc(displayName(c.with))}</b><br>
      <small style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block">${c.last.from === ME.id ? "Tú: " : ""}${esc(plainPreview(c.last.text))}</small></span>
      <small>${ago(c.last.at)}</small>${c.unread ? `<span class="dotn">${c.unread}</span>` : ""}</button>`).join("") || '<div class="lrow"><span class="meta">Aún no has hablado con nadie.</span></div>'}</div>
    ${others.length ? `<h2>Escribir a…</h2><div class="chordrow">${others.map(p => `<button class="ghost" data-u="${p.id}" style="display:flex;gap:6px;align-items:center;padding:6px 12px">${avatar(p.name, 24, p.id)}${esc(p.artista || p.name)}</button>`).join("")}</div>` : ""}`;
  el.querySelectorAll("[data-u]").forEach(b => b.onclick = () => openChat(b.dataset.u));
};
function openChat(uid) { const el = $("#tab-mensajes"); el.dataset.chat = uid; go("mensajes"); }
const bubHtml = m => `<div class="bub ${m.from === ME.id ? "me" : ""}"${m.from === ME.id && !/^\[(st|gif):/.test(m.text) ? ` data-mid="${m.id}"` : ""}><span${/^\[(st|gif):/.test(m.text) ? ' class="media"' : ""}>${rich(m.text)}</span><small>${new Date(m.at).toLocaleTimeString("es-ES", {hour: "2-digit", minute: "2-digit"})} · ${fmtDate(m.at.slice(0, 10))}${m.edited ? " · editado" : ""}</small></div>`;
function chatBubbles(msgs) {
  if (!msgs.length) return '<p class="meta" style="text-align:center" id="chEmpty">Sin mensajes todavía</p>';
  const last = msgs[msgs.length - 1];
  return msgs.map(bubHtml).join("") + (last.from === ME.id ? `<small class="seen">${last.read ? "Visto" : "Enviado"}</small>` : "");
}
/* color de cada chat (tipo Instagram): fondo y burbujas propias; se guarda en este dispositivo, por conversación */
const CHAT_TEMAS = {
  normal: {n: "Como la app"},
  aguacate: {n: "Aguacate", bg: "linear-gradient(160deg,#3e552c,#2f4321)", me: "#55703c", ot: "rgba(255,255,255,.14)", ink: "#fff"},
  atardecer: {n: "Atardecer", bg: "linear-gradient(160deg,#9a3412,#6b1d4f)", me: "#c2185b", ot: "rgba(0,0,0,.28)", ink: "#fff"},
  oceano: {n: "Océano", bg: "linear-gradient(160deg,#0f4c75,#1b262c)", me: "#1d6fa5", ot: "rgba(255,255,255,.14)", ink: "#fff"},
  uva: {n: "Uva", bg: "linear-gradient(160deg,#5b2a86,#2a1342)", me: "#8e44ad", ot: "rgba(255,255,255,.14)", ink: "#fff"},
  fresa: {n: "Fresa", bg: "linear-gradient(160deg,#ffd1dc,#ffe9ef)", me: "#c2185b", ot: "#ffffff", ink: "#2b1020"},
  menta: {n: "Menta", bg: "linear-gradient(160deg,#d8f3e6,#eefaf4)", me: "#1e7a52", ot: "#ffffff", ink: "#10281d"},
  fuego: {n: "Fuego", bg: "linear-gradient(160deg,#3a0d00,#8a1c00)", me: "#bf360c", ot: "rgba(255,255,255,.14)", ink: "#fff"},
  noche: {n: "Noche", bg: "linear-gradient(160deg,#232526,#414345)", me: "#5c6bc0", ot: "rgba(255,255,255,.12)", ink: "#fff"},
};
const chatTemaDe = uid => { try { return JSON.parse(localStorage.getItem("chatTemas") || "{}")[uid] || "normal"; } catch { return "normal"; } };
function chatTema(box, uid) {
  const t = CHAT_TEMAS[chatTemaDe(uid)] || CHAT_TEMAS.normal; if (!box) return;
  box.classList.toggle("ch-tema", !!t.bg);
  [["--chbg", t.bg], ["--chme", t.me], ["--chot", t.ot], ["--chink", t.ink]].forEach(([k, v]) => v ? box.style.setProperty(k, v) : box.style.removeProperty(k));
}
function chatTemaPicker(box, uid) {
  const yo = chatTemaDe(uid);
  const m = modal(`<h3 style="margin:0 0 4px">Color del chat</h3><p class="meta" style="margin:0 0 12px">Solo cambia esta conversación, en este dispositivo.</p>
    <div class="ct-grid">${Object.entries(CHAT_TEMAS).map(([id, t]) => `<button class="ct ${id === yo ? "on" : ""}" data-ct="${id}" aria-pressed="${id === yo}">
      <span class="ct-s" style="background:${t.bg || "var(--card)"}"><i style="background:${t.me || "var(--accent)"}"></i><i style="background:${t.ot || "var(--soft)"}"></i></span><small>${t.n}</small></button>`).join("")}</div>`);
  m.querySelectorAll("[data-ct]").forEach(b => b.onclick = () => {
    try { const all = JSON.parse(localStorage.getItem("chatTemas") || "{}"); if (b.dataset.ct === "normal") delete all[uid]; else all[uid] = b.dataset.ct; localStorage.setItem("chatTemas", JSON.stringify(all)); }
    catch { toast("No se ha podido guardar en este dispositivo"); }
    chatTema(box, uid); m.remove(); });
}
async function renderChat(el, uid) {
  const msgs = await esApi("/api/dm/" + uid);
  const keep = el.querySelector("#chIn")?.value || "";
  el.innerHTML = `<div class="chat card"><header><button class="x" id="chBack" style="font-size:22px">‹</button>${avatar(displayName(uid), 36, uid)}
      <b class="grow" style="cursor:pointer" id="chProf">${esc(displayName(uid))}</b><button class="x" id="chTema" aria-label="Color del chat"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18c1 0 1.6-.8 1.6-1.6 0-.9-.7-1.3-.7-2.1 0-.9.8-1.6 1.7-1.6H17a4 4 0 0 0 4-4C21 6.9 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/></svg></button></header>
    <div class="bubbles" id="chB">${chatBubbles(msgs)}</div>
    <form class="cm-in" id="chF" action="javascript:void 0"><button type="button" class="x stbtn" id="chSt" aria-label="Sticker o GIF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8M9 10h.01M15 10h.01"/></svg></button><input id="chIn" placeholder="Mensaje…" value="${esc(keep)}" enterkeyhint="send" autocomplete="off"><button id="chGo" type="submit">Enviar</button></form></div>`;
  const b = $("#chB"); b.scrollTop = b.scrollHeight;
  $("#chBack").onclick = () => { delete el.dataset.chat; clearInterval(el._poll); MODULES.mensajes(el); };
  $("#chProf").onclick = () => openProfile(uid);
  chatTema(el.querySelector(".chat"), uid);
  $("#chTema").onclick = () => chatTemaPicker(el.querySelector(".chat"), uid);
  const paint = () => { const bb = $("#chB"); if (!bb) return; const atEnd = bb.scrollHeight - bb.scrollTop - bb.clientHeight < 80;
    bb.innerHTML = chatBubbles(msgs); if (atEnd) bb.scrollTop = bb.scrollHeight; };
  let sending = false;
  const send = async raw => { const inp = $("#chIn"), t = raw || inp.value.trim(); if (!t || sending) return; sending = true; if (!raw) { inp.value = ""; inp.focus(); }
    try { msgs.push(await esApi("/api/dm/" + uid, {method: "POST", body: {text: t}})); paint(); $("#chB").scrollTop = $("#chB").scrollHeight; }
    catch (err) { if (!raw && !inp.value) inp.value = t; toast(err.message === "Error" ? "No se pudo enviar. Revisa la conexión." : err.message); }
    finally { sending = false; } };
  $("#chGo").onmousedown = e => e.preventDefault();  // el botón no roba el foco (el teclado del móvil no se cierra)
  $("#chF").onsubmit = e => { e.preventDefault(); send(); };
  $("#chSt").onclick = () => stickerPicker(v => send(v));  // Intro, «Enviar» del teclado del iPhone y el botón pasan todos por aquí
  $("#chIn").focus();
  clearInterval(el._poll);
  el._poll = setInterval(async () => { if (el.hidden || el.dataset.chat !== uid || !$("#chB")) return clearInterval(el._poll);
    let n; try { n = await esApi("/api/dm/" + uid); } catch { return; }
    const sig = a => a.length + "|" + a.filter(m => m.read).length;
    if (sig(n) === sig(msgs)) return;
    msgs.splice(0, msgs.length, ...n); paint(); }, 4000);  // solo se repintan las burbujas: el campo y el teclado no se tocan
}

/* ---------- encargos ---------- */
const EST_COL = {"Recibido": "", "Aceptado": "on", "En curso": "on", "Entregado": "ok", "Rechazado": "no"};
MODULES.encargos = async el => {
  await loadPeople();
  if (el.dataset.open) return renderEncargo(el, el.dataset.open);
  const es = await esApi("/api/encargos"), admin = ME.role === "admin", T = SOC.opts?.tipos || [];
  el.innerHTML = `${admin ? "" : `<div class="card"><h3 style="margin:0">Pedirle una producción a Álvaro</h3>
      <p class="meta" style="margin:6px 0 0">Cuéntale qué quieres y deja los archivos (acapella, demo, stems, referencias…). Te contesta y te entrega aquí mismo.</p>
      <div class="form">
        <label class="wide">Título<input id="enT" maxlength="120" placeholder="ej. Beat para mi tema «Noches»"></label>
        <label>Qué necesitas<select id="enTipo">${T.map(t => `<option>${t}</option>`).join("")}</select></label>
        <label>Estilo<input id="enEs" placeholder="Trap oscuro, drill, R&B…"></label>
        <label>BPM (si lo sabes)<input id="enB" inputmode="numeric"></label><label>Tonalidad<input id="enK" placeholder="ej. G#m"></label>
        <label>Para cuándo<input id="enF" type="date"></label>
        <label class="wide">Referencias (enlaces de YouTube, Spotify…)<textarea id="enR" placeholder="Un enlace por línea"></textarea></label>
        <label class="wide">Explícalo con tus palabras<textarea id="enD" style="min-height:120px" placeholder="Qué quieres que suene, qué te gusta de las referencias, qué partes tienes ya…"></textarea></label>
        <label class="wide">Archivos (los que hagan falta)<input type="file" id="enFiles" multiple></label>
      </div><div class="bar" id="enBar" hidden><i></i></div>
      <div class="actions"><button id="enGo">Enviar encargo</button></div></div>`}
    <h2>${admin ? "Encargos que te han hecho" : "Mis encargos"}</h2>
    <div class="list">${es.map(e => `<button class="lrow conv" data-e="${e.id}">${avatar(displayName(e.owner), 40, e.owner)}
      <span class="grow" style="text-align:left;min-width:0"><b style="font-weight:${(admin ? e.nuevo_para_admin : e.nuevo_para_cliente) ? 700 : 500}">${esc(e.titulo)}</b><br>
      <small>${admin ? esc(displayName(e.owner)) + " · " : ""}${esc(e.tipo)} · ${ago(e.updated)}${e.fecha ? " · para el " + fmtDate(e.fecha) : ""}</small></span>
      <span class="badge ${EST_COL[e.estado]}">${e.estado}</span>${(admin ? e.nuevo_para_admin : e.nuevo_para_cliente) ? '<span class="dotn">•</span>' : ""}</button>`).join("") || `<div class="lrow"><span class="meta">${admin ? "Nadie te ha pedido nada todavía." : "Aún no has pedido nada."}</span></div>`}</div>`;
  el.querySelectorAll("[data-e]").forEach(b => b.onclick = () => { el.dataset.open = b.dataset.e; renderEncargo(el, b.dataset.e); });
  $("#enGo")?.addEventListener("click", () => {
    if (!$("#enT").value.trim()) return toast("Ponle un título");
    const fd = new FormData();
    [["titulo", "#enT"], ["tipo", "#enTipo"], ["estilo", "#enEs"], ["bpm", "#enB"], ["tono", "#enK"], ["fecha", "#enF"], ["referencias", "#enR"], ["detalle", "#enD"]].forEach(([k, s]) => fd.append(k, $(s).value));
    [...$("#enFiles").files].forEach(f => fd.append("files", f));
    const bar = $("#enBar"); bar.hidden = false; $("#enGo").disabled = true;
    const x = new XMLHttpRequest(); x.open("POST", "/api/encargos");
    x.upload.onprogress = e => e.lengthComputable && (bar.firstElementChild.style.width = e.loaded / e.total * 100 + "%");
    x.onload = () => { if (x.status < 300) { toast("Encargo enviado"); el.dataset.open = JSON.parse(x.responseText).id; MODULES.encargos(el); } else { toast("No se pudo enviar"); $("#enGo").disabled = false; } };
    x.send(fd);
  });
};
const encChat = e => e.chat.map(c => c.by === "sistema" ? `<div class="bub sys"><span>${esc(c.text)}</span></div>`
  : `<div class="bub ${c.by === ME.id ? "me" : ""}"><span>${linkify(c.text)}</span><small>${esc(displayName(c.by))} · ${ago(c.at)}</small></div>`).join("") || '<p class="meta">Aún no hay mensajes.</p>';
async function renderEncargo(el, eid) {
  let e; try { e = await esApi("/api/encargos/" + eid); } catch { delete el.dataset.open; return MODULES.encargos(el); }
  const admin = ME.role === "admin", fl = k => e.files.filter(f => f.kind === k);
  const IMG = /\.(jpe?g|png|gif|webp|heic)$/i, url = f => `/encargos-files/${e.id}/${f.kind}/${encodeURIComponent(f.name)}`;
  const fileRow = f => IMG.test(f.name) && !/\.heic$/i.test(f.name) ? `<div class="lrow"><button class="enthumb" data-img="${esc(url(f))}"><img src="${esc(url(f))}" loading="lazy" alt=""></button>
    <span class="grow" style="min-width:0"><b style="font-weight:500;word-break:break-word">${esc(f.name)}</b><br><small>${fmtSize(f.size)} · ${ago(f.at)}</small></span>
    <a class="x" href="${url(f)}?dl=1" style="text-decoration:none">⬇︎</a></div>` : `<div class="lrow"><span class="ficon ${/\.(wav|mp3|aif|flac|m4a)$/i.test(f.name) ? "a" : ""}">${/\.(wav|mp3|aif|flac|m4a)$/i.test(f.name) ? FICON.audio : FICON.file}</span>
    <span class="grow" style="min-width:0"><b style="font-weight:500;word-break:break-word">${esc(f.name)}</b><br><small>${fmtSize(f.size)} · ${ago(f.at)}</small></span>
    ${/\.(wav|mp3|aif|flac|m4a)$/i.test(f.name) ? `<button class="x" data-pl="${esc(f.kind)}|${esc(f.name)}" style="font-size:18px">▶︎</button>` : ""}
    <a class="x" href="/encargos-files/${e.id}/${f.kind}/${encodeURIComponent(f.name)}?dl=1" style="text-decoration:none">⬇︎</a></div>`;
  el.innerHTML = `<button class="ghost back" id="enBack">‹ Encargos</button>
    <div class="card"><div style="display:flex;gap:12px;align-items:center">${avatar(displayName(e.owner), 48, e.owner)}<div class="grow"><small class="lbl">${esc(e.tipo)} · de ${esc(displayName(e.owner))}</small>
      <h2 style="margin:2px 0 0">${esc(e.titulo)}</h2></div><span class="badge ${EST_COL[e.estado]}" style="font-size:13px">${e.estado}</span></div>
      <div class="kpi" style="margin-top:14px">${[["Estilo", e.estilo], ["BPM", e.bpm], ["Tonalidad", e.tono], ["Para", e.fecha && fmtDate(e.fecha)]].filter(x => x[1]).map(([k, v]) => `<div><small>${k}</small><strong style="font-size:18px">${esc(v)}</strong></div>`).join("")}</div>
      ${e.detalle ? `<p style="white-space:pre-wrap;margin:14px 0 0">${linkify(e.detalle)}</p>` : ""}
      ${e.referencias ? `<p class="meta" style="white-space:pre-wrap;margin:10px 0 0"><b>Referencias:</b><br>${linkify(e.referencias)}</p>` : ""}
      ${admin ? `<div class="actions" style="align-items:center"><select id="enSt" style="padding:8px 10px">${(SOC.opts?.estados || []).map(s => `<option ${s === e.estado ? "selected" : ""}>${s}</option>`).join("")}</select>
        <button class="ghost" id="enRev">Abrir carpeta en Finder</button></div>` : ""}</div>
    <div class="grid2" style="margin-top:14px">
      <div class="card"><h3 style="margin:0 0 8px">Archivos que ha dejado</h3><div class="list">${fl("archivo").map(fileRow).join("") || '<div class="lrow"><span class="meta">Ninguno.</span></div>'}</div>
        ${!admin ? `<div class="actions"><label class="ghost btnlike">Añadir archivos<input type="file" class="enUp" multiple hidden></label></div>` : ""}</div>
      <div class="card"><h3 style="margin:0 0 8px">Entregas de Álvaro</h3><div class="list">${fl("entrega").map(fileRow).join("") || `<div class="lrow"><span class="meta">${admin ? "Sube aquí lo que le entregues." : "Cuando esté, aparecerá aquí."}</span></div>`}</div>
        ${admin ? `<div class="actions"><label class="btnlike" style="background:var(--grad);color:#fff">Subir entrega<input type="file" class="enUp" multiple hidden></label></div>` : ""}</div></div>
    <h2>Conversación</h2><div class="card"><div class="bubbles" id="enB">${encChat(e)}</div>
      <form class="cm-in" id="enF" action="javascript:void 0" style="margin-top:10px"><input id="enMsg" placeholder="Escribe…" enterkeyhint="send" autocomplete="off"><button id="enSend" type="submit">Enviar</button></form></div>
    ${!admin && ["Recibido", "Rechazado"].includes(e.estado) ? `<div class="actions"><button class="x" id="enDel" style="color:var(--err)">Cancelar encargo</button></div>` : ""}`;
  $("#enBack").onclick = () => { delete el.dataset.open; MODULES.encargos(el); };
  const q = e.files.filter(f => /\.(wav|mp3|aif|flac|m4a)$/i.test(f.name)).map(f => ({title: f.name.replace(/\.[^.]+$/, ""), sub: e.titulo, href: `/encargos-files/${e.id}/${f.kind}/${encodeURIComponent(f.name)}`, k: f.kind + "|" + f.name}));
  el.querySelectorAll("[data-pl]").forEach(b => b.onclick = () => Player2.play(q, q.findIndex(x => x.k === b.dataset.pl)));
  const bb = $("#enB"); bb.scrollTop = bb.scrollHeight;
  let sending = false;
  const send = async () => { const inp = $("#enMsg"), t = inp.value.trim(); if (!t || sending) return; sending = true; inp.value = ""; inp.focus();
    try { const n = await esApi(`/api/encargos/${eid}/chat`, {method: "POST", body: {text: t}}); $("#enB").innerHTML = encChat(n); $("#enB").scrollTop = $("#enB").scrollHeight; }
    catch (err) { if (!inp.value) inp.value = t; toast(err.message === "Error" ? "No se pudo enviar" : err.message); }
    finally { sending = false; } };
  $("#enSend").onmousedown = ev => ev.preventDefault();
  $("#enF").onsubmit = ev => { ev.preventDefault(); send(); };
  el.querySelectorAll("[data-img]").forEach(b => b.onclick = () => modal(`<img src="${b.dataset.img}" style="width:100%;border-radius:12px;display:block" alt="">`));
  $("#enSt")?.addEventListener("change", async ev => { await esApi("/api/encargos/" + eid, {method: "PUT", body: {estado: ev.target.value}}); toast("Estado actualizado"); renderEncargo(el, eid); });
  $("#enRev")?.addEventListener("click", () => esApi(`/api/encargos/${eid}/reveal`, {method: "POST"}));
  el.querySelectorAll(".enUp").forEach(inp => inp.onchange = async () => { const fd = new FormData(); [...inp.files].forEach(f => fd.append("files", f));
    toast("Subiendo…"); await esApi(`/api/encargos/${eid}/archivos`, {method: "POST", body: fd}); toast("Subido"); renderEncargo(el, eid); });
  $("#enDel")?.addEventListener("click", async () => { if (confirm("¿Cancelar este encargo?")) { await esApi("/api/encargos/" + eid, {method: "DELETE"}); delete el.dataset.open; MODULES.encargos(el); } });
}

/* ---------- avisos de no leídos ---------- */
async function pollUnread() {
  try {
    const u = await esApi("/api/dm/unread");
    const tot = u.dm + u.encargos;
    document.querySelectorAll('[data-ig="mensajes"]').forEach(b => { b.querySelector(".tbadge")?.remove(); if (u.dm) b.insertAdjacentHTML("beforeend", `<span class="tbadge">${u.dm}</span>`); });
    document.querySelectorAll('[data-s="lylium"]').forEach(b => { b.querySelector(".tbadge")?.remove(); if (tot) b.insertAdjacentHTML("beforeend", `<span class="tbadge">${tot}</span>`); });
    [["mensajes", u.dm], ["encargos", u.encargos]].forEach(([t, n]) => { const b = document.querySelector(`#subnav [data-tab="${t}"]`); if (!b) return; b.querySelector(".tbadge")?.remove(); if (n) b.insertAdjacentHTML("beforeend", `<span class="tbadge">${n}</span>`); });
    if (navigator.setAppBadge) tot ? navigator.setAppBadge(tot) : navigator.clearAppBadge();
  } catch {}
}
document.addEventListener("tab", () => setTimeout(pollUnread, 300));
setInterval(() => document.hidden || pollUnread(), 15000); document.addEventListener("visibilitychange", () => document.hidden || pollUnread());
setTimeout(() => { loadPeople(); pollUnread(); }, 800);

/* tocar un mensaje tuyo: editar o borrar */
document.addEventListener("click", e => {
  const b = e.target.closest(".bub.me[data-mid]"); if (!b || e.target.closest("a")) return;
  const el = $("#tab-mensajes"), uid = el?.dataset.chat, txt = b.querySelector("span").innerText;
  const m = modal(`<h3 style="margin:0 0 10px">Tu mensaje</h3><textarea id="edT" rows="3" style="width:100%">${esc(txt)}</textarea>
    <div class="actions"><button id="edS">Guardar cambios</button><button class="ghost" id="edD">Borrar</button></div>`);
  m.querySelector("#edS").onclick = async () => { try { await esApi("/api/dm/msg/" + b.dataset.mid, {method: "PUT", body: {text: m.querySelector("#edT").value}}); m.remove(); toast("Mensaje editado"); uid && renderChat(el, uid); } catch (err) { toast(err.message); } };
  m.querySelector("#edD").onclick = async () => { if (!confirm("¿Borrar este mensaje para los dos?")) return; await esApi("/api/dm/msg/" + b.dataset.mid, {method: "DELETE"}); m.remove(); uid && renderChat(el, uid); };
});
