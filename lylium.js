/* Lylium Records: muro del grupo, miembros, enlace para unirse y comentarios en proyectos */
const ago = iso => { const s = (Date.now() - new Date(iso)) / 1000;
  return s < 60 ? "ahora" : s < 3600 ? `hace ${Math.floor(s / 60)} min` : s < 86400 ? `hace ${Math.floor(s / 3600)} h` : s < 604800 ? `hace ${Math.floor(s / 86400)} d` : fmtDate(iso.slice(0, 10)); };
var avatar = (name, size = 38) => { const h = [...(name || "?")].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return `<span class="av" style="width:${size}px;height:${size}px;font-size:${size * .4}px;background:linear-gradient(135deg,hsl(${h} 70% 55%),hsl(${h + 40} 70% 40%))">${esc((name || "?").trim().slice(0, 1).toUpperCase())}</span>`; };
const linkify = t => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

/* una publicación del Muro (se reutiliza para actualizar solo esa tras reaccionar o comentar) */
const postHTML = p => `<article class="post card ${p.auto ? "auto" : ""}" data-id="${p.id}">
      <header><span data-prof="${p.user}" style="cursor:pointer">${avatar(p.name, 38, p.user)}</span><div class="grow"><b data-prof="${p.user}" style="cursor:pointer">${esc(typeof displayName === "function" && SOC.people[p.user] ? displayName(p.user) : p.name)}</b><small>${ago(p.at)}${p.edited ? " · editado" : ""}</small></div>
        ${p.user === ME.id && !p.auto ? `<button class="x" data-ed aria-label="Editar"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>` : ""}
        ${p.user === ME.id || ME.role === "admin" ? `<button class="x" data-del>✕</button>` : ""}</header>
      ${p.text ? `<p>${rich(p.auto ? p.text.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "").replace(/\s+([:.,»])/g, "$1").trim() : p.text)}</p>` : ""}
      ${p.fotos?.length || p.videos?.length ? `<div class="pgal">${(p.fotos || []).map(f => `<img src="/post-img/${f}" loading="lazy" decoding="async" alt="" data-pp="${p.user}">`).join("")}${(p.videos || []).map(f => `<video src="/post-img/${f}#t=0.1" controls playsinline preload="metadata"></video>`).join("")}</div>` : ""}
      ${p.ref?.type === "project" ? `<button class="refcard" data-open="${p.ref.id}">${ICONS.estudio}<span class="grow"><b>${esc(p.ref.title)}</b><small>Abrir proyecto</small></span>›</button>` : ""}
      ${p.ref?.type === "jam" ? `<button class="refcard" data-jam="${esc(p.ref.id)}"><span class="live-dot"></span><span class="grow"><b>${esc(p.ref.title)}</b><small>Unirme a la Jam</small></span>›</button>` : ""}
      <footer>${Object.entries(p.reacts || (p.likes.length ? {"🔥": p.likes} : {})).map(([e, us]) => `<button class="react ${us.includes(ME.id) ? "on" : ""}" data-r="${e}" title="${esc(us.map(u => typeof displayName === "function" ? displayName(u) : u).join(", "))}">${e} ${us.length}</button>`).join("")}
        ${p.user === ME.id && !p.auto ? `<button class="react quien" data-vistos aria-label="Ver quién lo ha visto">👁 ${(p.views || []).length}</button>` : ""}
        ${Object.values(p.reacts || {}).some(us => us.length) ? `<button class="react quien" data-quien aria-label="Ver quién ha reaccionado">${Object.values(p.reacts).reduce((n, us) => n + us.length, 0)}</button>` : ""}
        <button class="react" data-pick aria-label="Reaccionar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="12" r="8"/><path d="M8 14.5s1.2 1.5 3 1.5 3-1.5 3-1.5M8.5 10h.01M13.5 10h.01M20 3v4M18 5h4"/></svg></button><button class="react" data-cm aria-label="Comentar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg> ${p.comments.length || ""}</button></footer>
      <div class="comments" ${p.comments.length ? "" : "hidden"}>${p.comments.map(c => `<div class="cm">${avatar(c.name, 26, c.user)}<div><b>${esc(c.name)}</b> ${rich(c.text)}<small>${ago(c.at)}</small></div></div>`).join("")}
        <form class="cm-in" action="javascript:void 0"><button type="button" class="x stbtn" data-st aria-label="Sticker o GIF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8M9 10h.01M15 10h.01"/></svg></button><input placeholder="Comenta…" enterkeyhint="send"><button class="x" type="submit">Enviar</button></form></div>
    </article>`;

const muroEsp = () => { try { return ME.role === "admin" && localStorage.getItem("muroEsp") === "familia" ? "familia" : ""; } catch { return ""; } };
MODULES.muro = async el => {
  const esp = muroEsp();
  const draft = el.querySelector("#mwT")?.value || "", y = scrollY;
  const [feed, ps] = await Promise.all([esApi("/api/lylium/feed"), esApi("/api/estudio/projects?scope=all").catch(() => [])]);
  if (ME.role === "admin") feed.splice(0, feed.length, ...feed.filter(p => (p.space === "familia") === !!esp));
  const shared = ps.filter(p => p.shared);
  el.innerHTML = `${ME.role === "admin" ? `<div class="esp-sw seg" role="tablist" aria-label="Dónde publicas"><button role="tab" data-esp="" class="${esp ? "" : "on"}" aria-selected="${!esp}">Grupo</button><button role="tab" data-esp="familia" class="${esp ? "on" : ""}" aria-selected="${!!esp}">Familia</button></div>` : ""}
    ${esp ? `<p class="meta esp-aviso">Estás en el Muro de la familia: lo que publiques aquí solo lo ven ellos y tú.</p>` : `<div id="stRow"></div>`}<div class="card composer">${avatar(ME.name, 38, ME.id)}
      <div class="grow"><textarea id="mwT" placeholder="¿Qué estás haciendo? Comparte una idea, pide feedback, propón una sesión…"></textarea>
      <div class="cmp-bar"><label class="cmp-att" title="Adjuntar un proyecto"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.4 11.1-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8"/></svg><span id="mwRl">Proyecto</span>
        <select id="mwR" aria-label="Adjuntar un proyecto"><option value="">Sin proyecto</option>${shared.map(p => `<option value="${p.id}">${esc(p.title)} · ${esc(p.owner_name)}</option>`).join("")}</select></label>
      <button class="x stbtn" id="mwIa" aria-label="Mejorar con IA"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/></svg></button><button class="x stbtn" id="mwPh" aria-label="Publicar fotos"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="15" rx="3"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/></svg></button><button class="x stbtn" id="mwSt" aria-label="Enviar un sticker o GIF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8M9 10h.01M15 10h.01"/></svg></button><button id="mwGo" class="cmp-go">Publicar</button></div></div></div>
    <div class="feed">${feed.filter(p => !p.auto || /^(Lanzamiento|Estreno|Reto nuevo|Se ha unido)/.test(p.text || "")).slice(0, el._lim ||= 20).map(postHTML).join("") || `<div class="card"><p class="meta" style="margin:0">El muro está vacío. ¡Estrénalo!</p></div>`}</div>
    <div id="mwMore" style="height:1px"></div>`;
  /* se cargan 20 publicaciones y, al llegar abajo, 20 más (va mucho más suave en el iPhone) */
  { const total = feed.filter(p => !p.auto || /^(Lanzamiento|Estreno|Reto nuevo|Se ha unido)/.test(p.text || "")).length;
    if (total > el._lim) { const io = new IntersectionObserver(es => { if (es[0].isIntersecting) { io.disconnect(); el._lim += 20; const y = scrollY; MODULES.muro(el).then(() => scrollTo(0, y)); } }, {rootMargin: "600px"});
      setTimeout(() => { const t = el.querySelector("#mwMore"); t && io.observe(t); }, 300); } }
  if (draft) $("#mwT").value = draft;
  if (y) scrollTo(0, y);
  if ($("#stRow")) storiesRow($("#stRow"));
  const vids = feed.filter(p => p.videos?.length);
  if (vids.length) { const b = document.createElement("button"); b.className = "ghost vf-open"; b.textContent = `▶ Ver vídeos del grupo (${vids.length})`; b.onclick = () => vertFeed(vids); $("#stRow") ? $("#stRow").after(b) : el.querySelector(".composer").before(b); }
  $("#mwSt").onclick = () => stickerPicker(async v => { try { await esApi("/api/lylium/feed", {method: "POST", body: {text: v, ref: null, space: esp || null}}); reload(); } catch (err) { toast(err.message); } });
  const reload = () => MODULES.muro(el);
  $("#mwR").onchange = () => { const o = $("#mwR").selectedOptions[0]; $("#mwRl").textContent = $("#mwR").value ? o.textContent.split(" · ")[0] : "Proyecto"; $(".cmp-att").classList.toggle("on", !!$("#mwR").value); };
  $("#mwR").onchange = e => e.target.closest(".cmp-att").classList.toggle("on", !!e.target.value);
  $("#mwIa").onclick = () => { const t = $("#mwT").value.trim(); if (!t) return toast("Escribe algo primero y la IA lo mejora");
    iaSheet("Mejorar publicación", `Mejora este texto para el muro de nuestro colectivo musical. Mantén mi voz, natural y corto, sin hashtags ni sonar a IA. Devuelve solo el texto: ${t}`, {useLabel: "Usar texto", onUse: x => $("#mwT").value = x.trim()}); };
  $("#mwPh").onclick = () => typeof pfNew === "function" && pfNew(reload, esp);
  el.querySelectorAll("[data-esp]").forEach(b => b.onclick = () => { try { localStorage.setItem("muroEsp", b.dataset.esp); } catch {} el._lim = 20; reload(); });
  $("#mwGo").onclick = async () => {
    const t = $("#mwT").value.trim(); if (!t) return toast("Escribe algo");
    const pid = $("#mwR").value, p = shared.find(x => x.id === pid);
    const b = $("#mwGo"); b.disabled = true;
    try { await esApi("/api/lylium/feed", {method: "POST", body: {text: t, ref: p ? {type: "project", id: p.id, title: p.title} : null, space: esp || null}}); $("#mwT").value = ""; reload(); }
    catch (err) { toast(err.message); b.disabled = false; }
  };
  el.querySelectorAll("[data-jam]").forEach(b => b.onclick = async () => {
    if (typeof jamJoin !== "function") return;
    jamUnlock();   // dentro del toque, para que el iPhone deje sonar
    const j = (await fetch("/api/jam").then(r => r.ok ? r.json() : []).catch(() => [])).find(x => x.id === b.dataset.jam);
    if (!j) return toast("Esta Jam ya ha terminado");
    jamJoin(j.id);
  });
  const bindPost = a => {
    const id = a.dataset.id;
    const react = async e => { try { await esApi(`/api/lylium/feed/${id}/react`, {method: "POST", body: {emoji: e}}); await updatePost(id); } catch (err) { toast("No se ha guardado la reacción: " + err.message); } };
    a.querySelectorAll("[data-r]").forEach(b => b.onclick = () => react(b.dataset.r));
    a.querySelector("[data-pick]").onclick = ev => { if (a.querySelector(".picker")) return a.querySelector(".picker").remove(); const pk = document.createElement("div"); pk.className = "picker";
      pk.innerHTML = ["🔥", "❤️", "😂", "👏", "🎧", "🤯", "💯", "😮"].map(e => `<button>${e}</button>`).join(""); ev.currentTarget.after(pk);
      pk.querySelectorAll("button").forEach(b => b.onclick = () => react(b.textContent)); };
    a.querySelectorAll("[data-prof]").forEach(b => b.onclick = () => typeof openProfile === "function" && openProfile(b.dataset.prof));
    a.querySelector("[data-quien]")?.addEventListener("click", () => { const p0 = feed.find(x => x.id === id), nom = u => typeof displayName === "function" && SOC.people[u] ? displayName(u) : "Alguien";
      const filas = Object.entries(p0.reacts || {}).flatMap(([e, us]) => us.map(u => `<div class="lrow">${typeof avatar === "function" ? avatar(nom(u), 32, u) : ""}<span class="grow">${esc(nom(u))}</span><span style="font-size:20px">${e}</span></div>`));
      modal(`<h3 style="margin:0 0 10px">Reacciones</h3><div class="list">${filas.join("") || '<p class="meta">Nadie todavía.</p>'}</div>`); });
    a.querySelector("[data-vistos]")?.addEventListener("click", () => { const p0 = feed.find(x => x.id === id), nom = u => typeof displayName === "function" && SOC.people[u.id] ? displayName(u.id) : u.name || "Alguien";
      const rx = u => Object.entries(p0.reacts || {}).filter(([, us]) => us.includes(u.id)).map(([e]) => e).join(" ");
      const vs = p0.views || []; modal(`<h3 style="margin:0 0 10px">Visto por ${vs.length}</h3><div class="list">${vs.map(u => `<div class="lrow">${avatar(nom(u), 32, u.id)}<span class="grow">${esc(nom(u))}${u.at ? `<br><small class="meta">${ago(u.at)}</small>` : ""}</span><span style="font-size:20px">${rx(u)}</span></div>`).join("") || '<p class="meta">Nadie todavía.</p>'}</div>`); });
    a.querySelector("[data-cm]").onclick = () => { const c = a.querySelector(".comments"); c.hidden = false; c.querySelector("input").focus(); };
    const inp = a.querySelector(".cm-in input"), comment = async t => { try { await esApi(`/api/lylium/feed/${id}/comment`, {method: "POST", body: {text: t}}); await updatePost(id, true); } catch (err) { toast("No se ha enviado el comentario: " + err.message); } };
    a.querySelector(".cm-in").onsubmit = e => { e.preventDefault(); if (inp.value.trim()) comment(inp.value); };
    a.querySelector(".cm-in [data-st]").onclick = () => stickerPicker(comment);
    a.querySelector("[data-ed]")?.addEventListener("click", () => { const p0 = feed.find(x => x.id === id);
      const m = modal(`<h3 style="margin:0 0 10px">Editar publicación</h3><textarea id="peT" rows="4" style="width:100%">${esc(p0.text || "")}</textarea><div class="actions"><button id="peS">Guardar</button></div>`);
      m.querySelector("#peS").onclick = async () => { try { await esApi("/api/lylium/feed/" + id, {method: "PUT", body: {text: m.querySelector("#peT").value}}); m.remove(); toast("Publicación editada"); reload(); } catch (err) { toast(err.message); } }; });
    a.querySelector("[data-del]")?.addEventListener("click", async () => { if (confirm("¿Borrar esta publicación?")) { await esApi("/api/lylium/feed/" + id, {method: "DELETE"}); reload(); } });
    a.querySelector("[data-open]")?.addEventListener("click", e => { const pid = e.currentTarget.dataset.open, mine = ps.find(x => x.id === pid)?.mine, tab = mine ? "estmine" : "estgroup";
      go(tab); setTimeout(() => { const s = $("#tab-" + tab); s.dataset.open = pid; esProject(s, pid); }, 300); });
  };
  /* tras reaccionar o comentar se actualiza solo esa publicación: no se pierde la posición ni el comentario abierto */
  const updatePost = async (id, abrir) => {
    const nuevo = (await esApi("/api/lylium/feed")).find(x => x.id === id), viejo = el.querySelector(`.post[data-id="${id}"]`);
    if (!nuevo || !viejo) return reload();
    const i = feed.findIndex(x => x.id === id); if (i >= 0) feed[i] = nuevo;
    const abierto = abrir || !viejo.querySelector(".comments").hidden, t = document.createElement("div"); t.innerHTML = postHTML(nuevo).trim();
    const art = t.firstElementChild; viejo.replaceWith(art); bindPost(art);
    if (abierto) art.querySelector(".comments").hidden = false;
  };
  el.querySelectorAll(".post").forEach(bindPost);
  /* visitas: cada publicación de otro se apunta como vista una vez por sesión al aparecer en pantalla (si el servidor aún no lo admite, se deja de intentar) */
  window.__vistos ||= new Set();
  const vio = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting || window.__sinVistas) return; const id = e.target.dataset.id; vio.unobserve(e.target);
    if (window.__vistos.has(id)) return; window.__vistos.add(id);
    esApi(`/api/lylium/feed/${id}/view`, {method: "POST"}).catch(err => { if ([404, 405].includes(err.status)) window.__sinVistas = true; }); }), {threshold: .6});
  feed.forEach(p => { if (p.user !== ME.id && !p.auto) { const a = el.querySelector(`.post[data-id="${p.id}"]`); a && vio.observe(a); } });
};

MODULES.miembros = async el => {
  const ms = await esApi("/api/lylium/members");
  el.innerHTML = `<p class="meta" style="margin:0 0 14px">${ms.length} personas en Lylium Records.</p>
    <div class="members">${ms.map(m => `<div class="card member">${avatar(m.name, 64)}<b>${esc(m.name)}</b><small>${m.admin ? "Anfitrión · Makoy vive en su Mac" : m.since ? "desde " + fmtDate(m.since) : ""}</small></div>`).join("")}</div>`;
};

/* tarjeta del grupo en Inicio › Compartir (solo Álvaro) */
async function lyliumCard(box) {
  const [g, lan] = await Promise.all([esApi("/api/lylium/group"), fetch("/api/lan").then(r => r.json())]);
  const fr = await esApi("/api/estudio/friends"), out = fr[0]?.link_out;
  const host = out ? out.split("/u?")[0] : lan.ip ? `http://${lan.ip}:8765` : location.origin, pub = host.startsWith("https://");
  const url = `${host}/unirse?g=${g.code}`;
  box.innerHTML = `<div class="card lycard"><div style="display:flex;gap:14px;align-items:center"><span class="av" style="width:52px;height:52px;border-radius:14px;font-size:24px;background:linear-gradient(135deg,#bf5af2,#ff6ad5)">L</span>
      <div class="grow"><h3 style="margin:0">${esc(g.name)}</h3><p class="meta" style="margin:2px 0 0">Enlace para que se una todo el grupo. Entran con <b>Estudio, Muro, Herramientas y Compositor</b>; no ven Casa ni nada tuyo.</p></div></div>
    ${g.enabled ? `<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-top:14px"><div style="background:#fff;border-radius:12px;padding:8px;width:130px"><img src="/api/qr?data=${encodeURIComponent(url)}" style="width:100%;display:block"></div>
      <div class="grow" style="min-width:200px"><p class="meta" style="word-break:break-all;margin:0">${esc(url)}</p>
      <div class="actions"><button id="lyCopy">Copiar enlace</button><button class="ghost" id="lyMsg">Mensaje para el grupo</button><button class="ghost" id="lyNew">Enlace nuevo</button><button class="ghost" id="lyOff">Desactivar</button></div></div></div>`
      : `<div class="actions"><button id="lyOn">Activar el enlace para unirse</button></div>`}
    <p class="hint">${pub ? "Dirección pública (Funnel): funciona desde cualquier sitio sin instalar nada." : out ? "Desde fuera de casa necesitan Tailscale con tu Mac compartido. En tu wifi funciona tal cual." : "Ahora mismo solo funciona en tu wifi."} Quien tenga el enlace puede unirse: si se filtra, pulsa «Enlace nuevo» (los que ya están siguen dentro).</p></div>`;
  const set = async b => { await esApi("/api/lylium/group", {method: "PUT", body: b}); lyliumCard(box); };
  box.querySelector("#lyCopy")?.addEventListener("click", () => navigator.clipboard.writeText(url).then(() => toast("Enlace copiado")));
  box.querySelector("#lyNew")?.addEventListener("click", () => confirm("El enlace actual dejará de funcionar. ¿Seguro?") && set({renew: true}));
  box.querySelector("#lyOff")?.addEventListener("click", () => set({enabled: false}));
  box.querySelector("#lyOn")?.addEventListener("click", () => set({enabled: true}));
  box.querySelector("#lyMsg")?.addEventListener("click", () => {
    const msg = groupMessage(url);
    const m = modal(`<h3 style="margin:0">Mensaje para el grupo</h3><textarea id="gmT" style="width:100%;min-height:300px;margin-top:12px;padding:12px">${esc(msg)}</textarea>
      <div class="actions"><button id="gmC">Copiar</button></div><p class="hint">Revísalo y cámbialo a tu gusto antes de mandarlo.</p>`);
    m.querySelector("#gmC").onclick = () => navigator.clipboard.writeText(m.querySelector("#gmT").value).then(() => toast("Mensaje copiado"));
  });
}
function groupMessage(url) {
  return `Bueno familia 🔥 he montado una app para nosotros: Makoy, el espacio de Lylium Records.

Ahí podemos subir nuestros temas, ideas y proyectos, escuchar lo de los demás, comentarlo, descargarlo en WAV o MP3 y usar herramientas para producir (tap tempo, delays por BPM, rueda Camelot, compositor de MIDIs…). Todo va desde mi Mac, sin pagar nada.

Para entrar:
1. Instalad Tailscale (gratis, App Store o Play Store) y cread cuenta. Os paso una invitación a mi Mac para que podáis conectar desde vuestra casa.
2. Con Tailscale activado, abrid este enlace y poned vuestro nombre:
${url}
3. En el móvil: Compartir › «Añadir a pantalla de inicio» y queda como una app.

Funciona mientras mi Mac esté encendido. Lo que subáis lo decidís vosotros: privado o compartido con el grupo. Cualquier cosa me decís 🙌`;
}

/* comentarios en un proyecto (se añaden al final de la vista del proyecto) */
function projectComments(el, p) {
  const box = document.createElement("div");
  const tracks = p.files.filter(f => f.audio);
  box.innerHTML = `<h2>Comentarios</h2><div class="card">
    <div class="comments" style="border:0;padding:0;margin:0">${(p.comments || []).map(c => `<div class="cm">${avatar(c.name, 28)}<div><b>${esc(c.name)}</b>${c.track ? ` <span class="badge on">${esc(c.track.replace(/\.[^.]+$/, ""))}</span>` : ""}${c.t != null ? ` <button class="tchip" data-tt="${c.t}" data-tn="${esc(c.track || "")}">${fmtT(c.t)}</button>` : ""} ${rich(c.text)}<small>${ago(c.at)}</small></div>
      ${c.user === ME.id || p.can_edit ? `<button class="x" data-dc="${c.id}">✕</button>` : ""}</div>`).join("") || '<p class="meta" style="margin:0 0 10px">Nadie ha comentado aún. Da tu opinión sobre la mezcla, el arreglo, lo que sea.</p>'}</div>
    <div class="cm-in" style="margin-top:10px">${tracks.length ? `<select id="pcT" style="max-width:160px;padding:8px"><option value="">Todo el proyecto</option>${tracks.map(f => `<option>${esc(f.name)}</option>`).join("")}</select>` : ""}
      <input id="pcI" placeholder="Comenta (si está sonando, se guarda el minuto)…"><button id="pcGo">Enviar</button></div></div>`;
  el.appendChild(box);
  const send = async () => { const t = $("#pcI").value.trim(); if (!t) return;
    await esApi(`/api/estudio/projects/${p.id}/comments`, {method: "POST", body: pcBody(p, t)}); esProject(el, p.id); };
  box.querySelectorAll("[data-tt]").forEach(b => b.onclick = () => { const i = tracks.findIndex(f => f.name === b.dataset.tn), tt = +b.dataset.tt;
    const ts = tracks.map(f => ({pid: p.id, name: f.name, title: f.name.replace(/\.[^.]+$/, ""), sub: p.title, cover: p.cover ? fileHref(p.id, p.cover) : null}));
    const cur = Player2.q[Player2.i]; if (cur && cur.pid === p.id && cur.name === b.dataset.tn) { Player2.a.currentTime = tt; return; }
    Player2.play(ts, Math.max(0, i)); Player2.a.addEventListener("loadedmetadata", () => Player2.a.currentTime = tt, {once: true}); });
  $("#pcGo").onclick = send; $("#pcI").onkeydown = e => e.key === "Enter" && send();
  box.querySelectorAll("[data-dc]").forEach(b => b.onclick = async () => { await esApi(`/api/estudio/projects/${p.id}/comments/${b.dataset.dc}`, {method: "DELETE"}); esProject(el, p.id); });
}

/* ---------- Propuestas de mejora para Makoy ---------- */
const IDEA_STATES = ["Nueva", "Aceptada", "En marcha", "Hecha", "Descartada"];
MODULES.propuestas = async el => {
  const ideas = await esApi("/api/lylium/ideas");
  const admin = ME.role === "admin";
  const order = ideas.slice().sort((a, b) => (["Hecha", "Descartada"].includes(a.state) - ["Hecha", "Descartada"].includes(b.state)) || b.votes.length - a.votes.length);
  el.innerHTML = `<div class="card"><h3 style="margin:0">¿Qué le falta a Makoy?</h3>
      <p class="meta" style="margin:6px 0 0">Propón herramientas o mejoras. Votad las que más queráis: Álvaro revisa las más votadas y las va añadiendo.</p>
      <div class="form"><label class="wide">Idea<input id="idT" maxlength="120" placeholder="ej. Que se pueda dejar un comentario en un segundo concreto del tema"></label>
      <label class="wide">Explícala (opcional)<textarea id="idD" placeholder="Para qué la usarías, cómo te la imaginas…"></textarea></label></div>
      <div class="actions"><button id="idGo">Proponer</button>${admin ? `<button class="ghost" id="idClaude">Preparar para Claude</button>` : ""}</div></div>
    <div class="list" style="margin-top:14px">${order.map(i => `<div class="lrow idea" data-id="${i.id}" style="align-items:flex-start">
      <button class="vote ${i.votes.includes(ME.id) ? "on" : ""}" data-v>▲<b>${i.votes.length}</b></button>
      <span class="grow"><b style="font-weight:600">${esc(i.title)}</b>${i.desc ? `<br><span style="white-space:pre-wrap">${esc(i.desc)}</span>` : ""}
        <br><small>${esc(i.name)} · ${ago(i.at)}</small> <span class="badge ${["Aceptada", "En marcha", "Hecha"].includes(i.state) ? "on" : ""}">${i.state}</span>
        ${i.note ? `<br><small>Álvaro: ${esc(i.note)}</small>` : ""}</span>
      ${admin ? `<select data-st style="padding:6px 8px;max-width:130px">${IDEA_STATES.map(st => `<option ${st === i.state ? "selected" : ""}>${st}</option>`).join("")}</select>` : ""}
      ${admin || i.user === ME.id ? `<button class="x" data-del>✕</button>` : ""}</div>`).join("") || '<div class="lrow"><span class="meta">Aún no hay propuestas.</span></div>'}</div>`;
  const reload = () => MODULES.propuestas(el);
  $("#idGo").onclick = async () => { const t = $("#idT").value.trim(); if (!t) return toast("Pon la idea");
    await esApi("/api/lylium/ideas", {method: "POST", body: {title: t, desc: $("#idD").value}}); toast("Propuesta enviada"); reload(); };
  el.querySelectorAll(".idea").forEach(r => { const id = r.dataset.id;
    r.querySelector("[data-v]").onclick = async () => { await esApi(`/api/lylium/ideas/${id}/vote`, {method: "POST"}); reload(); };
    r.querySelector("[data-st]")?.addEventListener("change", async e => {
      const note = ["Descartada", "Hecha"].includes(e.target.value) ? (prompt("Nota para el grupo (opcional)") || "") : undefined;
      await esApi("/api/lylium/ideas/" + id, {method: "PUT", body: {state: e.target.value, ...(note !== undefined ? {note} : {})}}); reload(); });
    r.querySelector("[data-del]")?.addEventListener("click", async () => { if (confirm("¿Borrar la propuesta?")) { await esApi("/api/lylium/ideas/" + id, {method: "DELETE"}); reload(); } });
  });
  $("#idClaude")?.addEventListener("click", () => {
    const pend = order.filter(i => ["Nueva", "Aceptada"].includes(i.state));
    if (!pend.length) return toast("No hay propuestas pendientes");
    const txt = `Propuestas del grupo Lylium para Makoy (revísalas, descarta las que no tengan sentido y haz las que valgan la pena):\n\n` +
      pend.map((i, k) => `${k + 1}. ${i.title} — ${i.votes.length} votos, de ${i.name}${i.desc ? `\n   ${i.desc.replace(/\n/g, "\n   ")}` : ""}`).join("\n");
    navigator.clipboard.writeText(txt).then(() => toast("Copiado: pégamelo en Claude"));
  });
};

/* ---------- stickers y GIFs ----------
   Un mensaje que sea solo «[st:🔥]» se pinta como sticker animado; «[gif:https://…]» como GIF.
   Búsqueda de GIFs: hace falta una clave gratuita de Tenor (Google). Ponla en GIF_KEY y el buscador se activa solo. */
let GIF_KEY = ""; setTimeout(() => esApi("/api/gif/estado").then(r => GIF_KEY = r.ok ? "1" : "").catch(() => {}), 1500);
const STICKERS = ["🔥", "🎧", "🎹", "🎤", "🥁", "🎸", "🎛️", "💿", "🎶", "👽", "🌙", "⚡️", "💯", "🙌", "👏", "🫡", "😂", "🤯", "🥶", "😮‍💨", "😍", "🐐", "👑", "🖤", "💜", "🦋", "🌊", "🍾", "🚀", "🫶", "💀", "🤝"];
const ST_ANIM = ["bounce", "wiggle", "pulse", "spin"];

/* stickers propios estilo y2k / underground (originales de Makoy): 20 fijos y 20 animados */
const Y2K = {
  lol: ["LOL", "chrome"], xd: ["XD", "bubble"], swag: ["SWAG", "chrome"], w: ["W", "star"], l: ["L", "star"], gg: ["GG", "bubble"],
  nocap: ["NO CAP", "tag"], skrr: ["SKRR", "chrome"], ok: ["OK???", "bubble"], bro: ["BRO", "tag"], fr: ["FR FR", "chrome"], mid: ["MID", "tag"],
  fire: ["FIRE", "star"], drip: ["DRIP", "chrome"], iconic: ["ICONIC", "bubble"], mefr: ["ME FR", "tag"], bueno: ["BUENO", "chrome"],
  que: ["¿QUÉ?", "bubble"], jaja: ["JAJAJA", "tag"], cd: ["", "cd"],
  load: ["LOADING", "load", "blink"], err: ["ERROR 404", "tag", "glitch"], dead: ["DEAD", "skull", "shake"], spin: ["", "cd", "spinf"],
  star: ["", "sparkle", "spinf"], love: ["", "heart", "beat"], wow: ["WOW", "star", "jump"], banger: ["BANGER", "chrome", "shake"],
  hype: ["HYPE", "chrome", "glow"], nah: ["NAH", "bubble", "wobble"], sheesh: ["SHEESH", "chrome", "stretch"], omg: ["OMG", "star", "jump"],
  brb: ["BRB", "tag", "blink"], afk: ["AFK", "bubble", "float"], goat: ["GOAT", "chrome", "glow"], vibes: ["VIBES", "bubble", "float"],
  cold: ["COLD", "chrome", "shiver"], slay: ["SLAY", "star", "wobble"], eh: ["EH?", "bubble", "glitch"], gm: ["GG WP", "tag", "jump"],
};
const Y2K_FIJOS = Object.keys(Y2K).filter(k => !Y2K[k][2]), Y2K_ANIM = Object.keys(Y2K).filter(k => Y2K[k][2]);
function y2kSvg(k) {
  const [t, kind] = Y2K[k] || ["?", "tag"];
  const chrome = `<defs><linearGradient id="c${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#b9c3d6"/><stop offset=".55" stop-color="#5b6478"/><stop offset="1" stop-color="#e9edf5"/></linearGradient></defs>`;
  const fs = t.length > 7 ? 26 : t.length > 4 ? 34 : 46;
  const txt = (fill, stroke) => t ? `<text x="80" y="${82 + fs * .35}" text-anchor="middle" font-family="Arial Black,Impact,system-ui" font-weight="900" font-size="${fs}" font-style="italic" letter-spacing="-1" fill="${fill}" stroke="${stroke}" stroke-width="3" paint-order="stroke">${esc(t)}</text>` : "";
  const sp = (x, y, r) => `<path d="M${x} ${y - r}L${x + r * .22} ${y - r * .22}L${x + r} ${y}L${x + r * .22} ${y + r * .22}L${x} ${y + r}L${x - r * .22} ${y + r * .22}L${x - r} ${y}L${x - r * .22} ${y - r * .22}Z" fill="#fff"/>`;
  const body = {
    chrome: `${chrome}${txt(`url(#c${k})`, "#000")}${sp(132, 40, 12)}${sp(30, 120, 8)}`,
    bubble: `<rect x="10" y="38" width="140" height="84" rx="42" fill="#f5f5f7" stroke="#000" stroke-width="4"/><path d="M40 118l-8 22 26-18z" fill="#f5f5f7" stroke="#000" stroke-width="4" stroke-linejoin="round"/>${txt("#000", "#f5f5f7")}`,
    tag: `<rect x="8" y="48" width="144" height="64" rx="10" fill="#000" stroke="#f5f5f7" stroke-width="4" transform="rotate(-6 80 80)"/><g transform="rotate(-6 80 80)">${txt("#f5f5f7", "#000")}</g>`,
    star: `<path d="M80 6l18 46 48-8-34 34 34 34-48-8-18 46-18-46-48 8 34-34-34-34 48 8z" fill="#9fb3d9" stroke="#000" stroke-width="4" stroke-linejoin="round"/>${txt("#000", "#9fb3d9")}`,
    cd: `${chrome}<circle cx="80" cy="80" r="66" fill="url(#c${k})" stroke="#000" stroke-width="4"/><circle cx="80" cy="80" r="40" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="2"/><circle cx="80" cy="80" r="14" fill="#000" stroke="#fff" stroke-width="3"/>${sp(120, 48, 9)}`,
    load: `<rect x="14" y="66" width="132" height="34" rx="6" fill="#000" stroke="#f5f5f7" stroke-width="4"/><rect class="y-bar" x="20" y="72" width="60" height="22" rx="3" fill="#9fb3d9"/><text x="80" y="54" text-anchor="middle" font-family="Courier New,monospace" font-weight="700" font-size="20" fill="#f5f5f7">${esc(t)}</text>`,
    skull: `<path d="M80 22c-32 0-52 22-52 50 0 16 8 28 18 34v18h68v-18c10-6 18-18 18-34 0-28-20-50-52-50z" fill="#f5f5f7" stroke="#000" stroke-width="4"/><circle cx="60" cy="74" r="12" fill="#000"/><circle cx="100" cy="74" r="12" fill="#000"/><path d="M74 100l6-10 6 10z" fill="#000"/><path d="M62 124v-10M80 124v-10M98 124v-10" stroke="#000" stroke-width="4"/><text x="80" y="152" text-anchor="middle" font-family="Arial Black,Impact" font-weight="900" font-size="18" fill="#f5f5f7" stroke="#000" stroke-width="3" paint-order="stroke">${esc(t)}</text>`,
    heart: `${chrome}<path d="M80 136S20 98 20 58c0-20 16-34 32-34 12 0 22 6 28 16 6-10 16-16 28-16 16 0 32 14 32 34 0 40-60 78-60 78z" fill="url(#c${k})" stroke="#000" stroke-width="4"/>${sp(112, 52, 10)}`,
    sparkle: `${sp(80, 80, 62)}${sp(130, 30, 14)}${sp(30, 130, 10)}`,
  }[kind];
  return `<svg viewBox="0 0 160 160" class="y2k" aria-label="${esc(t || k)}">${body}</svg>`;
}
const isGifUrl = u => /^https:\/\/[^\s"'<>]+$/.test(u) && /(\.gif|\.webp)(\?|$)|giphy\.com\/media|media\d*\.giphy\.com|media\.tenor\.com|tenor\.com\/.+\.gif/i.test(u);
function rich(t) {
  const st = /^\[st:([^\]]{1,16})\]$/.exec(t || ""), gf = /^\[gif:(\S+)\]$/.exec(t || "");
  if (st && st[1].startsWith("y:") && Y2K[st[1].slice(2)]) { const k = st[1].slice(2); return `<span class="sticker yst ${Y2K[k][2] ? "ya-" + Y2K[k][2] : ""}">${y2kSvg(k)}</span>`; }
  if (st) return `<span class="sticker st-${ST_ANIM[[...st[1]].reduce((a, c) => a + c.codePointAt(0), 0) % ST_ANIM.length]}">${esc(st[1])}</span>`;
  if (gf && isGifUrl(gf[1])) return `<img class="gifmsg" src="${esc(gf[1])}" alt="GIF" loading="lazy" referrerpolicy="no-referrer">`;
  return linkify(t);
}
const plainPreview = t => /^\[st:y:/.test(t) ? "Sticker" : /^\[st:/.test(t) ? "Sticker " + t.slice(4, -1) : /^\[gif:/.test(t) ? "GIF" : t;
function stickerPicker(onPick) {
  const m = modal(`<div class="seg" style="margin-bottom:12px"><button class="on" data-k="st">Stickers</button><button data-k="gif">GIF</button></div><div id="spBody"></div>`);
  const body = m.querySelector("#spBody");
  const pick = v => { m.remove(); onPick(v); };
  const show = k => {
    m.querySelectorAll(".seg button").forEach(b => b.classList.toggle("on", b.dataset.k === k));
    if (k === "st") {
      body.innerHTML = `<small class="lbl">Makoy y2k</small><div class="ygrid">${Y2K_FIJOS.map(k => `<button data-s="y:${k}">${y2kSvg(k)}</button>`).join("")}</div>
        <small class="lbl">Emojis</small><div class="stgrid">${STICKERS.map(e => `<button data-s="${e}">${e}</button>`).join("")}</div>`;
      body.querySelectorAll("[data-s]").forEach(b => b.onclick = () => pick(`[st:${b.dataset.s}]`));
      return;
    }
    body.innerHTML = `<small class="lbl">Animados Makoy</small><div class="ygrid">${Y2K_ANIM.map(k => `<button data-s="y:${k}" class="ya-${Y2K[k][2]}">${y2kSvg(k)}</button>`).join("")}</div>
      <small class="lbl" style="margin-top:10px;display:block">GIFs</small>${GIF_KEY ? `<input id="gfQ" placeholder="Buscar GIFs…" style="width:100%;padding:10px 12px"><div class="gifgrid" id="gfR"></div>` :
      `<p class="meta" style="margin:0 0 10px">El buscador de GIFs aún no está activado. Mientras, pega el enlace de un GIF (en GIPHY o Tenor: «Copiar enlace del GIF»).</p>`}
      <form class="cm-in" id="gfF" action="javascript:void 0" style="margin-top:10px"><input id="gfU" placeholder="https://media.giphy.com/…gif" inputmode="url" autocomplete="off"><button type="submit">Enviar</button></form>`;
    body.querySelector("#gfF").onsubmit = e => { e.preventDefault(); const u = body.querySelector("#gfU").value.trim();
      if (!isGifUrl(u)) return toast("Ese enlace no parece un GIF (tiene que acabar en .gif o ser de GIPHY o Tenor)"); pick(`[gif:${u}]`); };
    const q = body.querySelector("#gfQ");
    if (q) { let tm; const load = async () => { try {
        const r = await esApi(`/api/gif?q=${encodeURIComponent(q.value.trim())}`);
        const g = body.querySelector("#gfR"); g.innerHTML = (r.urls || []).map(u => `<button data-g="${esc(u)}"><img src="${esc(u)}" loading="lazy" alt=""></button>`).join("");
        g.querySelectorAll("[data-g]").forEach(b => b.onclick = () => pick(`[gif:${b.dataset.g}]`)); } catch { toast("No se pudieron cargar los GIFs"); } };
      q.oninput = () => { clearTimeout(tm); tm = setTimeout(load, 350); }; load(); }
  };
  m.querySelectorAll(".seg button").forEach(b => b.onclick = () => show(b.dataset.k));
  show("st");
}

/* ---------- historias de 24 h ---------- */
const STORY = {list: []};
const seenStories = () => { try { return JSON.parse(localStorage.getItem("stories-seen") || "[]"); } catch { return []; } };
const storyName = (u, by) => typeof displayName === "function" && SOC.people[u] ? displayName(u) : by[u]?.[0]?.name || "?";
async function storiesRow(box) {
  if (!box) return;
  try { STORY.list = await esApi("/api/lylium/feed-stories"); } catch { STORY.list = []; }
  const seen = new Set(seenStories()), by = {};
  STORY.list.forEach(s => (by[s.user] = by[s.user] || []).push(s));
  const allSeen = u => by[u].every(s => seen.has(s.id));
  const users = Object.keys(by).sort((a, b) => (a === ME.id ? -1 : b === ME.id ? 1 : 0) || (allSeen(a) - allSeen(b)));
  box.innerHTML = `<div class="stories"><label class="story add"><span class="ring">${avatar(ME.name, 58, ME.id)}<i>+</i></span><small>Tu historia</small>
      <input type="file" class="stUp" accept="image/*,video/*,audio/*" hidden></label>
    ${users.map(u => `<button class="story" data-su="${u}"><span class="ring ${allSeen(u) ? "seen" : ""}">${avatar(storyName(u, by), 58, u)}</span><small>${esc(u === ME.id ? "Tú" : storyName(u, by))}</small></button>`).join("")}</div>`;
  box.querySelectorAll("[data-su]").forEach(b => b.onclick = () => storyViewer(users.slice(), users.indexOf(b.dataset.su), by, () => storiesRow(box)));
  box.querySelector(".stUp").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) storyComposer(f, () => storiesRow(box)); };
}
function storyComposer(file, done) {
  const kind = file.type.startsWith("image/") ? "img" : file.type.startsWith("video/") ? "video" : "audio", url = URL.createObjectURL(file);
  const m = modal(`<h3 style="margin:0 0 10px">Nueva historia · 24 h</h3>
    ${kind === "img" ? `<img src="${url}" style="width:100%;max-height:50vh;object-fit:contain;border-radius:12px;display:block">`
      : kind === "video" ? `<video src="${url}" controls playsinline style="width:100%;max-height:50vh;border-radius:12px"></video>`
      : `<audio src="${url}" controls style="width:100%"></audio>`}
    ${kind !== "img" ? `<label class="lbl" style="display:flex;gap:8px;align-items:center;margin-top:10px">Empieza en el segundo <input id="stS" type="number" min="0" step="1" value="0" inputmode="numeric" style="width:90px;padding:6px 8px"></label><p class="hint" style="margin:4px 0 0">Se guardan 30 segundos desde ahí.</p>` : ""}
    <input id="stC" maxlength="140" placeholder="Escribe algo (opcional)" style="width:100%;margin-top:10px;padding:10px 12px">
    <div class="bar" id="stBar" hidden><i></i></div><div class="actions"><button id="stGo">Publicar historia</button></div>`);
  const media = m.querySelector("audio,video"), stS = m.querySelector("#stS");
  if (media && stS) stS.onchange = () => { media.currentTime = +stS.value || 0; };
  const close = () => { media?.pause(); URL.revokeObjectURL(url); m.remove(); };
  m.onclick = e => { if (e.target === m) close(); };
  m.querySelector("#stGo").onclick = () => {
    const fd = new FormData(); fd.append("file", file); fd.append("caption", m.querySelector("#stC").value); fd.append("start", stS?.value || 0);
    const bar = m.querySelector("#stBar"), b = m.querySelector("#stGo"), reset = () => { b.disabled = false; b.textContent = "Publicar historia"; };
    bar.hidden = false; b.disabled = true; b.textContent = "Subiendo…";
    const x = new XMLHttpRequest(); x.open("POST", "/api/lylium/feed-stories");
    x.upload.onprogress = e => { if (e.lengthComputable) { bar.firstElementChild.style.width = e.loaded / e.total * 100 + "%"; if (e.loaded === e.total) b.textContent = "Preparando…"; } };
    x.onload = () => { if (x.status < 300) { toast("Historia publicada"); close(); done(); }
      else { let d = ""; try { d = JSON.parse(x.responseText).detail; } catch {} toast(d || "No se pudo subir"); reset(); } };
    x.onerror = () => { toast("Se cortó la conexión"); reset(); };
    x.send(fd);
  };
}
function storyViewer(users, ui, by, onClose) {
  const v = document.createElement("div"); v.className = "storyview"; document.body.appendChild(v);
  let si = 0, timer, media, paused = false, held = false, downT = 0, downY = 0, elapsed = 0, last = 0;
  const stop = () => { clearInterval(timer); if (media) { media.onended = null; media.pause(); media.removeAttribute("src"); media.load(); media = null; } };
  const close = () => { stop(); v.remove(); document.removeEventListener("keydown", key); onClose(); };
  const next = () => { if (si < by[users[ui]].length - 1) si++; else if (ui < users.length - 1) { ui++; si = 0; } else return close(); show(); };
  const prev = () => { if (si > 0) si--; else if (ui > 0) { ui--; si = by[users[ui]].length - 1; } show(); };
  const pause = on => { paused = on; v.classList.toggle("paused", on); if (media) on ? media.pause() : media.play().catch(() => {}); };
  const key = e => { if (e.target.closest?.("input")) return; if (e.key === "Escape") close(); if (e.key === "ArrowRight") next(); if (e.key === "ArrowLeft") prev(); };
  document.addEventListener("keydown", key);
  /* mantener pulsado = pausa; deslizar hacia abajo = cerrar */
  v.onpointerdown = e => { if (e.target.closest("button,input,a,form,.sv-emo")) { downT = 0; return; } downT = Date.now(); downY = e.clientY; held = false; setTimeout(() => { if (downT) { held = true; pause(true); } }, 220); };
  v.onpointerup = e => { if (!downT && !held) return;   // el toque no empezó en la historia (botón, campo, emoji): no cierra ni pasa
    const dy = e.clientY - downY; const wasHeld = held; downT = 0; held = false; if (wasHeld) { pause(false); return; }
    if (e.target.closest("button,input,a,form,.sv-foot,.sv-emo")) return; if (dy > 90) return close(); (e.clientX < innerWidth * .33 ? prev : next)(); };
  const show = () => {
    stop(); paused = false; v.classList.remove("paused");
    const u = users[ui], ss = by[u], s = ss[si], src = `/api/lylium/feed-stories/${s.id}/file`, nm = storyName(u, by), mine = u === ME.id;
    try { const seen = new Set(seenStories()); seen.add(s.id); localStorage.setItem("stories-seen", JSON.stringify([...seen].slice(-300))); } catch {}
    if (!mine) esApi(`/api/lylium/feed-stories/${s.id}/view`, {method: "POST"}).catch(() => {});
    s.views ||= []; const views = s.views;
    v.innerHTML = `<div class="sv-bars">${ss.map((_, i) => `<span><i style="width:${i < si ? 100 : 0}%"></i></span>`).join("")}</div>
      <header class="sv-head"><span data-prof="${u}" style="display:flex;gap:10px;align-items:center;cursor:pointer">${avatar(nm, 34, u)}<b>${esc(nm)}</b></span><small>${ago(s.at)}</small><span class="grow"></span>
        ${mine || ME.role === "admin" ? `<button class="sv-x" id="svDel" aria-label="Borrar historia"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>` : ""}
        <button class="sv-x" id="svX" aria-label="Cerrar">✕</button></header>
      <div class="sv-media">${s.kind === "img" ? `<img src="${src}" alt="" draggable="false">` : s.kind === "video" ? `<video src="${src}" playsinline autoplay></video>`
        : `<div class="sv-audio">${avatar(nm, 140, u)}<div class="eq"><i></i><i></i><i></i><i></i><i></i></div><audio src="${src}" autoplay playsinline></audio></div>`}</div>
      ${s.caption ? `<p class="sv-cap">${linkify(s.caption)}</p>` : ""}
      <div class="sv-foot">${mine ? `<button class="sv-views" id="svViews"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>${views.length ? `Visto por ${views.length}${views.some(x => x.like) ? ` · ♥ ${views.filter(x => x.like).length}` : ""}` : "Nadie la ha visto aún"}</button><button class="sv-views" id="svDest" aria-label="Destacar en mi perfil">★ Destacar</button>`
        : `<form class="sv-reply" id="svR" action="javascript:void 0"><input id="svRI" placeholder="Responder a ${esc(nm)}…" autocomplete="off" enterkeyhint="send"></form>
           <button class="sv-like ${views.find(x => x.id === ME.id)?.like ? "on" : ""}" id="svLike" aria-label="Me gusta"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 21s-7.5-4.6-9.5-9.3C1.2 8.6 3.3 5 6.8 5c2 0 3.6 1.1 5.2 3 1.6-1.9 3.2-3 5.2-3 3.5 0 5.6 3.6 4.3 6.7C19.5 16.4 12 21 12 21z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>`}</div>
      ${mine ? "" : `<div class="sv-emo">${["😂", "😮", "😍", "😢", "👏", "🔥", "🎉", "💯"].map(r => `<button class="sv-react" data-r="${r}">${r}</button>`).join("")}</div>`}`;
    v.querySelector("#svX").onclick = close;
    v.querySelector("[data-prof]").onclick = () => { close(); typeof openProfile === "function" && openProfile(u); };
    v.querySelector("#svDel")?.addEventListener("click", async () => { pause(true); if (!confirm("¿Borrar esta historia?")) return pause(false);
      await esApi("/api/lylium/feed-stories/" + s.id, {method: "DELETE"}); ss.splice(si, 1);
      if (!ss.length) { users.splice(ui, 1); if (!users.length) return close(); ui = Math.min(ui, users.length - 1); si = 0; } else si = Math.min(si, ss.length - 1); show(); });
    v.querySelector("#svDest")?.addEventListener("click", () => { pause(true);
      const m = modal(`<h3 style="margin:0 0 6px">Destacar en tu perfil</h3><p class="meta" style="margin:0 0 10px">Se guarda una copia que no caduca y sale en tu perfil. Las demás historias siguen durando 24 h.</p>
        <input id="dsT" maxlength="40" placeholder="Título (opcional)" style="width:100%"><div class="actions"><button id="dsOk">Destacar</button></div>`);
      new MutationObserver((_, o) => { if (!m.isConnected) { o.disconnect(); pause(false); } }).observe(document.body, {childList: true});
      m.querySelector("#dsOk").onclick = async e => { e.currentTarget.disabled = true;
        try { await esApi(`/api/lylium/feed-stories/${s.id}/destacar`, {method: "POST", body: {titulo: m.querySelector("#dsT").value.trim()}}); m.remove(); toast("Destacada en tu perfil"); }
        catch (err) { e.target.disabled = false; toast("No se ha destacado: " + err.message); } }; });
    v.querySelector("#svViews")?.addEventListener("click", () => { pause(true);
      const m = modal(`<h3 style="margin:0 0 10px">Visto por</h3>${views.length ? `<div class="list">${views.map(x => `<div class="lrow">${avatar(x.name, 32, x.id)}<span class="grow">${esc(typeof displayName === "function" && SOC.people[x.id] ? displayName(x.id) : x.name)}</span>${x.like ? '<span style="color:#ff375f;font-size:18px">♥</span>' : ""}</div>`).join("")}</div>` : '<p class="meta">Nadie todavía.</p>'}`);
      new MutationObserver((_, o) => { if (!m.isConnected) { o.disconnect(); pause(false); } }).observe(document.body, {childList: true}); });
    const dm = async t => { try { await esApi("/api/dm/" + u, {method: "POST", body: {text: t}}); toast("Enviado a " + nm); } catch (e) { toast(e.message); } };
    const ri = v.querySelector("#svRI");
    if (ri) { ri.onfocus = () => pause(true); ri.onblur = () => pause(false);
      v.querySelector("#svR").onsubmit = () => { const t = ri.value.trim(); if (!t) return; dm(`Respondió a tu historia: ${t}`); ri.value = ""; ri.blur(); }; }
    v.querySelector("#svLike")?.addEventListener("click", async e => {
      const b = e.currentTarget; if (b.dataset.pend) return;   // toques rápidos: una petición cada vez
      const antes = b.classList.contains("on");
      b.dataset.pend = 1; b.setAttribute("aria-busy", "true"); b.classList.toggle("on", !antes); b.classList.add("pop"); setTimeout(() => b.classList.remove("pop"), 400);
      try { const r = await esApi(`/api/lylium/feed-stories/${s.id}/like`, {method: "POST"});
        const me_ = views.find(x => x.id === ME.id); if (me_) me_.like = r.like; else views.push({id: ME.id, like: r.like}); b.classList.toggle("on", !!r.like); }
      catch (err) { b.classList.toggle("on", antes); toast("No se ha guardado el me gusta: " + err.message); }   // se deshace si falla
      finally { delete b.dataset.pend; b.removeAttribute("aria-busy"); } });
    if (ri) ri.addEventListener("pointerdown", () => v.classList.add("typing")), ri.addEventListener("focus", () => v.classList.add("typing")), ri.addEventListener("blur", () => setTimeout(() => v.classList.remove("typing"), 150));
    v.querySelectorAll("[data-r]").forEach(b => b.onclick = () => { dm(b.dataset.r); b.classList.add("pop"); setTimeout(() => b.classList.remove("pop"), 400); });
    media = v.querySelector("video,audio"); const bar = v.querySelectorAll(".sv-bars i")[si];
    /* precarga la siguiente para que el cambio sea instantáneo */
    const nx = si < ss.length - 1 ? ss[si + 1] : ui < users.length - 1 ? by[users[ui + 1]][0] : null;
    if (nx && nx.kind === "img") { const im = new Image(); im.src = `/api/lylium/feed-stories/${nx.id}/file`; }
    const tok = v.dataset.tok = Math.random();
    if (media) {
      media.onended = next;
      media.play().catch(() => { v.querySelector(".sv-media").insertAdjacentHTML("beforeend", `<button class="sv-play">▶︎ Tocar para escuchar</button>`);
        v.querySelector(".sv-play").onclick = ev => { ev.stopPropagation(); ev.currentTarget.remove(); media?.play(); }; });
      const loop = () => { if (v.dataset.tok != tok || !v.isConnected) return; if (media?.duration) bar.style.width = Math.min(100, media.currentTime / media.duration * 100) + "%"; requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    } else {
      const img = v.querySelector(".sv-media img");
      const start = () => { img?.classList.add("ok"); elapsed = 0; last = performance.now();
        const loop = n => { if (v.dataset.tok != tok || !v.isConnected) return; if (!paused) elapsed += n - last; last = n;
          const p = elapsed / 5500; bar.style.width = Math.min(100, p * 100) + "%"; if (p >= 1) return next(); requestAnimationFrame(loop); };
        requestAnimationFrame(loop); };
      img && !img.complete ? (img.onload = start, img.onerror = start) : start();
    }
  };
  show();
}

/* comentarios de una publicación desde el feed vertical (mismos datos que el Muro) */
async function vfComentarios(id, cuenta) {
  const m = modal(`<h3 style="margin:0 0 10px">Comentarios</h3><div class="list vf-cl"><p class="meta">Cargando…</p></div>
    <form class="cm-in" style="display:flex;gap:8px;margin-top:10px"><input class="grow" maxlength="1000" placeholder="Escribe un comentario…" aria-label="Comentario"><button>Enviar</button></form>`);
  m.classList.add("vf-modal");
  const pinta = async () => { try { const p = (await esApi("/api/lylium/feed")).find(x => x.id === id); const cs = p?.comments || [];
      m.querySelector(".vf-cl").innerHTML = cs.map(c => `<div class="cm">${avatar(c.name, 26, c.user)}<div><b>${esc(c.name)}</b> ${rich(c.text)}<small>${ago(c.at)}</small></div></div>`).join("") || '<p class="meta">Nadie ha comentado todavía.</p>';
      if (cuenta) cuenta.textContent = cs.length || ""; }
    catch (err) { m.querySelector(".vf-cl").innerHTML = `<p class="meta">⚠︎ No se han podido cargar: ${esc(err.message)}</p>`; } };
  const inp = m.querySelector("input");
  m.querySelector("form").onsubmit = async e => { e.preventDefault(); const t = inp.value.trim(); if (!t) return; const b = m.querySelector("form button"); b.disabled = true;
    try { await esApi(`/api/lylium/feed/${id}/comment`, {method: "POST", body: {text: t}}); inp.value = ""; await pinta(); } catch (err) { toast("No se ha enviado: " + err.message); } b.disabled = false; };
  pinta();
}

/* Feed vertical de vídeos del grupo: solo el vídeo visible tiene src y suena; al acabar la lista vuelve a empezar */
function vertFeed(posts) {
  const items = posts.flatMap(p => p.videos.map(f => ({p, f})));
  const ov = document.createElement("div"); ov.className = "vfeed"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Vídeos del grupo");
  ov.innerHTML = `<button class="vf-x" aria-label="Cerrar">✕</button><div class="vf-sc"></div>`;
  document.body.appendChild(ov); document.body.style.overflow = "hidden";
  const sc = ov.querySelector(".vf-sc"); let vuelta = 0;
  const fuego = p => (p.reacts?.["🔥"] || p.likes || []).length;
  const añade = () => { sc.insertAdjacentHTML("beforeend", items.map(({p, f}, i) => `<section class="vf-it" data-k="${vuelta}-${i}" data-f="${esc(f)}" data-id="${p.id}">
      <video playsinline loop preload="none"></video>
      <div class="vf-info"><b>${esc(typeof displayName === "function" && SOC.people[p.user] ? displayName(p.user) : p.name)}</b>${p.text ? `<p>${esc(p.text.slice(0, 220))}</p>` : ""}<small>${ago(p.at)}</small></div>
      <div class="vf-acts"><button class="vf-r" aria-label="Reaccionar con fuego">🔥<span>${fuego(p) || ""}</span></button>
      <button class="vf-r vf-c" aria-label="Comentarios">💬<span>${p.comments?.length || ""}</span></button></div></section>`).join("")); vuelta++;
    // ventana acotada: como mucho 3 vueltas en el DOM; al añadir otra se quita la más antigua sin mover lo que ves
    const sobra = sc.children.length - items.length * 3;
    if (sobra > 0) { let h = 0; [...sc.children].slice(0, sobra).forEach(n => { h += n.offsetHeight; io.unobserve(n); fin.unobserve(n); apaga(n.querySelector("video")); n.remove(); }); sc.scrollTop -= h; }
    sc.querySelectorAll(".vf-it:not([data-on])").forEach(s => { s.dataset.on = 1; io.observe(s); fin.observe(s);
      s.querySelector("video").onclick = e => e.target.paused ? e.target.play().catch(() => {}) : e.target.pause();
      s.querySelector(".vf-r").onclick = async e => { const b = e.currentTarget; b.disabled = true;
        try { await esApi(`/api/lylium/feed/${s.dataset.id}/react`, {method: "POST", body: {emoji: "🔥"}}); b.classList.toggle("on"); }
        catch (err) { toast("No se ha podido reaccionar: " + err.message); } b.disabled = false; };
      s.querySelector(".vf-c").onclick = () => vfComentarios(s.dataset.id, s.querySelector(".vf-c span")); }); };
  const apaga = v => { v.pause(); if (v.getAttribute("src")) { v.removeAttribute("src"); v.load(); } };
  const io = new IntersectionObserver(es => es.forEach(e => { const v = e.target.querySelector("video");
    if (e.isIntersecting && e.intersectionRatio > .6) { if (!v.getAttribute("src")) v.src = "/post-img/" + e.target.dataset.f; if (!document.hidden) v.play().catch(() => {}); }
    else apaga(v); }), {root: sc, threshold: [0, .6]});
  const fin = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting && e.target === sc.lastElementChild)) añade(); }, {root: sc});
  const vis = () => { const v = [...sc.querySelectorAll("video[src]")][0]; if (v) document.hidden ? v.pause() : v.play().catch(() => {}); };
  const tecla = e => e.key === "Escape" && !document.querySelector(".modal") && cierra();
  const cierra = () => { io.disconnect(); fin.disconnect(); sc.querySelectorAll("video").forEach(apaga); document.removeEventListener("visibilitychange", vis); removeEventListener("keydown", tecla, true); document.body.style.overflow = ""; ov.remove(); };
  ov.querySelector(".vf-x").onclick = cierra; document.addEventListener("visibilitychange", vis); addEventListener("keydown", tecla, true);
  if (typeof Player2 !== "undefined" && !Player2.a?.paused) Player2.toggle?.();   // que no suenen a la vez
  añade();
}
