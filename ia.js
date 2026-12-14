/* IA de Makoy: chat en Lylium › IA y ayudante dentro de otras herramientas (proyectos, lanzamientos, perfil, muro, retos) */
const IA = {msgs: [], draft: "", ctx: [], cat: "prod"};
try { const d = JSON.parse(localStorage.getItem("iaChats") || "null"); if (d) Object.assign(IA, {chats: d.chats || [], cur: d.cur}); } catch {}
IA.chats ||= []; IA.cur ||= null;
{ const c = IA.chats.find(x => x.id === IA.cur); IA.msgs = c ? c.msgs : []; }
const iaSave = () => {
  if (IA.msgs.length) { let c = IA.chats.find(x => x.id === IA.cur);
    if (!c) { c = {id: Date.now().toString(36), msgs: []}; IA.chats.unshift(c); IA.cur = c.id; }
    c.msgs = IA.msgs.slice(-40); c.title = (IA.msgs[0]?.content || "Chat").slice(0, 60); c.at = Date.now(); }
  IA.chats = IA.chats.slice(0, 30);
  try { localStorage.setItem("iaChats", JSON.stringify({chats: IA.chats, cur: IA.cur})); } catch {}
};

/* categorías: cada una con sus herramientas (✦ = se envía sola con un toque) y el contexto que activa */
const IA_CATS = [
  {k: "prod", l: "Producción", ctx: ["proyectos"], t: [
    ["Feedback de mezcla", "Mi tema suena así: … ¿Qué revisarías en la mezcla en FL Studio? Pasos concretos con plugins de stock."],
    ["Acordes y escala", "Dame una progresión de 4 acordes y la escala para un beat de trap oscuro en "],
    ["Idea de beat", "Dame una idea completa de beat: BPM, tonalidad, drums (patrón de hi-hats), 808, melodía y estructura, estilo "],
    ["Estructura del tema", "Propón una estructura (intro, hook, versos, puente) con compases para un tema de "],
    ["Sound design", "Cómo diseño en FL Studio (Sytrus/Harmor/Serum si lo tengo) un sonido tipo "],
    ["Samples y flips", "Ideas para samplear y hacer un flip de este tipo de sonido sin problemas de derechos: "],
    ["✦ Qué termino primero", "Mira mis proyectos y dime cuál tiene más sentido terminar primero y qué 3 pasos le faltan."]]},
  {k: "letra", l: "Letras", ctx: ["perfil"], t: [
    ["Ideas de letra", "Dame 3 ideas de letra (tema, hook y 4 versos) para un tema de "],
    ["Hook pegadizo", "Escribe 5 hooks cortos y pegadizos sobre "],
    ["Rimas", "Dame rimas en español (consonantes y asonantes) para la palabra "],
    ["Métrica para el BPM", "Escribe 8 barras que encajen en un beat de 140 BPM sobre "],
    ["Corregir mi letra", "Corrige y mejora esta letra sin cambiar mi estilo ni mi jerga: "]]},
  {k: "lanzar", l: "Lanzamiento", ctx: ["lanzamientos", "proyectos"], t: [
    ["Plan de lanzamiento", "Hazme un plan de lanzamiento de 3 semanas, día a día, para el single "],
    ["Pitch a playlists", "Escribe un pitch breve (máx. 500 caracteres) para enviar mi tema a playlists. El tema: "],
    ["Nombre y portada", "Propón 10 nombres y 3 ideas de portada (foto, tipografía, colores) para un tema que va de "],
    ["Distribuidoras gratis", "Compara opciones gratuitas o baratas para subir mi música a Spotify y Apple Music, con pros y contras."],
    ["✦ Qué falta por hacer", "Mira los lanzamientos del sello y dime qué es lo más urgente esta semana para cada uno."]]},
  {k: "redes", l: "Redes", ctx: ["perfil"], t: [
    ["Post para Instagram", "Escribe 3 opciones de post corto para Instagram anunciando "],
    ["Guion de reel", "Guion de un reel vertical de 15 segundos (planos, texto en pantalla y audio) para "],
    ["Idea de videoclip", "Idea de videoclip vertical barato, grabado con el móvil, para un tema "],
    ["Bio de artista", "Escríbeme una bio de artista corta (3 frases) con este estilo: "],
    ["Calendario de contenido", "Hazme un calendario de contenido de 2 semanas para redes de un productor que "]]},
  {k: "grupo", l: "Grupo", ctx: ["muro"], t: [
    ["✦ Resumen del grupo", "Resume en 5 puntos lo que ha pasado últimamente en el Muro del grupo y qué temas o planes hay."],
    ["Organizar un evento", "Ayúdame a organizar un evento del colectivo (sala, line-up, horarios, promoción, presupuesto) en "],
    ["Mensaje para el grupo", "Escribe un mensaje natural para el grupo sobre "]]},
  {k: "casa", l: "Casa", ctx: ["casa"], casa: true, t: [
    ["✦ Menú de la semana", "Hazme un menú de comidas y cenas para esta semana para 3 personas, barato y con mucha proteína, y la lista de la compra agrupada por pasillo."],
    ["Receta con lo que hay", "Tengo esto en casa: … Dame una receta para 3, con cantidades en vasos y cucharadas, tiempos y orden."],
    ["Ganar masa muscular", "Plan de comidas sencillo y barato para ganar masa muscular, para alguien que mide … y pesa …"],
    ["Repartir gastos", "Ayúdame a repartir estos gastos entre 3 personas de forma justa: "]]},
  {k: "negocio", l: "Negocio", admin: true, ctx: [], t: [
    ["Propuesta a un negocio", `Escribe una propuesta corta para un negocio local de ${window.PERFIL?.zona || "mi ciudad"} ofreciendo web, carta digital y tarjeta NFC para reseñas de Google. El negocio: `],
    ["Mensaje de contacto", "Escribe un mensaje de WhatsApp natural, sin parecer plantilla, para ofrecer mis servicios a "],
    ["Precios razonados", "Ayúdame a poner precios razonados (coste, tiempo y margen) a estos servicios: "],
    ["Responder a un cliente", "Ayúdame a responder a este cliente: "]]},
  {k: "libre", l: "Otras", ctx: [], t: [
    ["Resumir un texto", "Resume en 5 puntos este texto: "],
    ["Traducir", "Traduce al inglés de forma natural: "],
    ["Corregir un texto", "Corrige ortografía y estilo sin cambiar el tono: "],
    ["Explicar algo", "Explícame de forma sencilla: "]]},
];
const IA_CTX = [["perfil", "Mi perfil"], ["proyectos", "Mis proyectos"], ["lanzamientos", "Lanzamientos"], ["muro", "Muro"], ["casa", "Casa"]];
const IA_ATAJOS = IA_CATS.flatMap(c => c.t);

/* formato básico de las respuestas: negritas, listas, títulos y saltos de línea */
function iaFmt(t) {
  const e = esc(t || "");
  return e.replace(/^### (.*)$/gm, "<b class='ia-h'>$1</b>").replace(/^## (.*)$/gm, "<b class='ia-h'>$1</b>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>").replace(/^\s*[-*] (.*)$/gm, "<span class='ia-li'>$1</span>")
    .replace(/^\s*(\d+)\. (.*)$/gm, "<span class='ia-li'><i>$1.</i> $2</span>").replace(/\n/g, "<br>");
}

/* pregunta suelta a la IA (para usarla dentro de otras herramientas) */
async function iaAsk(prompt, pid) {
  const r = await esApi("/api/ia/chat", {method: "POST", body: {messages: [{role: "user", content: prompt}], pid: pid || null}});
  return r.text;
}

/* hoja con la respuesta de la IA: copiar, usar o seguir en el chat */
async function iaSheet(title, prompt, {pid, onUse, useLabel = "Usar"} = {}) {
  const m = modal(`<h3 style="margin:0 0 4px">${esc(title)}</h3><p class="meta" style="margin:0 0 12px">Asistente Makoy</p>
    <div class="ia-out" id="iaOut"><span class="ia-dots"><i></i><i></i><i></i></span></div>
    <div class="actions" id="iaOA" hidden>${onUse ? `<button id="iaUse">${esc(useLabel)}</button>` : ""}<button class="ghost" id="iaCopy">Copiar</button>
      <button class="ghost" id="iaAgain">Otra versión</button><button class="ghost" id="iaChat">Seguir en el chat</button></div>`);
  let text = "";
  const run = async () => {
    m.querySelector("#iaOut").innerHTML = '<span class="ia-dots"><i></i><i></i><i></i></span>'; m.querySelector("#iaOA").hidden = true;
    try { text = await iaAsk(prompt, pid); m.querySelector("#iaOut").innerHTML = iaFmt(text); m.querySelector("#iaOA").hidden = false; }
    catch (e) { m.querySelector("#iaOut").innerHTML = `<p class="meta">No ha podido responder: ${esc(e.message)}</p>`; }
  };
  m.querySelector("#iaCopy").onclick = () => { navigator.clipboard?.writeText(text); toast("Copiado"); };
  m.querySelector("#iaAgain").onclick = run;
  m.querySelector("#iaChat").onclick = () => { m.remove(); IA.msgs.push({role: "user", content: prompt}, {role: "assistant", content: text}); IA.pid = pid || IA.pid; iaSave(); go("ia"); };
  m.querySelector("#iaUse")?.addEventListener("click", () => { m.remove(); onUse(text); });
  run();
}

/* botón pequeño «con IA» reutilizable */
const iaBtn = (id, label = "Con IA") => `<button type="button" class="ia-act" id="${id}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>${esc(label)}</button>`;

MODULES.ia = async el => {
  const st = await esApi("/api/ia/estado").catch(() => ({lista: false}));
  IA.ps ||= await esApi("/api/estudio/projects?scope=all").catch(() => []);
  const casa = ME.role === "admin" || (ME.perms || []).includes("casa");
  const cats = IA_CATS.filter(c => (!c.casa || casa) && (!c.admin || ME.role === "admin"));
  const cat = cats.find(c => c.k === IA.cat) || cats[0];
  const ctxs = IA_CTX.filter(([k]) => k !== "casa" || casa);
  el.innerHTML = `<div class="ia-wrap">
    <div class="ia-top"><div><h3 style="margin:0">Asistente Makoy</h3><small class="meta">${st.lista ? "Gratis · conoce tus proyectos y el grupo" : "Aún no está activado"}</small></div>
      <div style="display:flex;gap:6px">${IA.chats.length ? `<button class="ghost" id="iaHist" style="min-height:34px;padding:6px 12px">Historial</button>` : ""}
      ${IA.msgs.length ? `<button class="ghost" id="iaNew" style="min-height:34px;padding:6px 12px">Nuevo</button>` : ""}</div></div>
    ${IA.msgs.length ? "" : `<div class="ia-cats">${cats.map(c => `<button class="ia-cat ${c === cat ? "on" : ""}" data-c="${c.k}">${esc(c.l)}</button>`).join("")}</div>
      <div class="ia-chips">${cat.t.map(([l], i) => `<button class="ia-chip" data-a="${i}">${l.startsWith("✦") ? `<b>${esc(l.slice(2))}</b>` : esc(l)}</button>`).join("")}</div>`}
    <details class="ia-ctx" ${IA.ctx.length || IA.pid ? "open" : ""}><summary>Qué sabe la IA${IA.ctx.length || IA.pid ? ` · ${IA.ctx.length + (IA.pid ? 1 : 0)} activo` : ""}</summary>
      <select id="iaP" class="ia-proj"><option value="">Ningún proyecto concreto</option>${IA.ps.map(p => `<option value="${p.id}" ${IA.pid === p.id ? "selected" : ""}>${esc(p.title)} · ${esc(p.owner_name)}</option>`).join("")}</select>
      <div class="ia-chips" style="margin-top:8px">${ctxs.map(([k, l]) => `<button class="ia-chip tog ${IA.ctx.includes(k) ? "on" : ""}" data-x="${k}">${esc(l)}</button>`).join("")}</div>
      <p class="hint" style="margin:6px 0 0">Solo se envía lo que marques, y solo en tus mensajes.</p></details>
    <div class="ia-msgs" id="iaB">${IA.msgs.map((m, i) => m.role === "user" ? `<div class="ia-u">${esc(m.content)}</div>`
      : `<div class="ia-a">${iaFmt(m.content)}<div class="ia-tools"><button class="ia-act" data-cp="${i}">Copiar</button>${i === IA.msgs.length - 1 ? `<button class="ia-act" id="iaRe">Otra respuesta</button><button class="ia-act" id="iaShort">Más corto</button>` : ""}</div></div>`).join("")}
      ${IA.wait ? `<div class="ia-a"><span class="ia-dots"><i></i><i></i><i></i></span></div>` : ""}</div>
    <div class="ia-in"><textarea id="iaIn" rows="1" enterkeyhint="send" autocomplete="off" placeholder="Pregunta lo que quieras…">${esc(IA.draft || "")}</textarea>
      <button id="iaGo" aria-label="Enviar"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></div>
    <p class="hint" id="iaQ" style="text-align:center">${IA.q != null ? `Te quedan ${IA.q} mensajes hoy` : ""}</p></div>`;
  const inp = $("#iaIn");
  const grow = () => { inp.style.height = "auto"; inp.style.height = Math.min(140, inp.scrollHeight) + "px"; };
  inp.oninput = () => { IA.draft = inp.value; grow(); }; grow();
  const send = async (txt, keep) => {
    const t = (txt ?? inp.value).trim(); if (!t || IA.wait) return;
    if (!keep) IA.msgs.push({role: "user", content: t}); IA.draft = ""; IA.wait = true; iaSave(); MODULES.ia(el);
    try { const r = await esApi("/api/ia/chat", {method: "POST", body: {messages: IA.msgs, pid: IA.pid || null, ctx: IA.ctx}}); IA.msgs.push({role: "assistant", content: r.text}); IA.q = r.quedan; }
    catch (e) { IA.msgs.push({role: "assistant", content: "No ha podido responder: " + e.message}); }
    IA.wait = false; iaSave(); await MODULES.ia(el);
  };
  el.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { IA.cat = b.dataset.c; const c = IA_CATS.find(x => x.k === IA.cat); IA.ctx = [...new Set(c.ctx)]; MODULES.ia(el); });
  el.querySelectorAll("[data-a]").forEach(b => b.onclick = () => { const [l, pr] = cat.t[+b.dataset.a];
    IA.ctx = [...new Set([...IA.ctx, ...cat.ctx])];
    if (l.startsWith("✦")) return send(pr);
    inp.value = IA.draft = pr; grow(); inp.focus(); });
  el.querySelectorAll("[data-x]").forEach(b => b.onclick = () => { const k = b.dataset.x; IA.ctx = IA.ctx.includes(k) ? IA.ctx.filter(x => x !== k) : [...IA.ctx, k]; MODULES.ia(el); });
  el.querySelectorAll("[data-cp]").forEach(b => b.onclick = () => { navigator.clipboard?.writeText(IA.msgs[+b.dataset.cp].content); toast("Copiado"); });
  $("#iaRe")?.addEventListener("click", () => { IA.msgs.pop(); send(IA.msgs[IA.msgs.length - 1].content, true); });
  $("#iaShort")?.addEventListener("click", () => send("Hazlo más corto y directo."));
  $("#iaP").onchange = e => { IA.pid = e.target.value; MODULES.ia(el); };
  $("#iaNew")?.addEventListener("click", () => { IA.msgs = []; IA.cur = null; IA.q = null; iaSave(); MODULES.ia(el); });
  $("#iaHist")?.addEventListener("click", () => {
    const m = modal(`<h3 style="margin:0 0 10px">Conversaciones</h3><div class="sheetlist">${IA.chats.map(c => `<button data-h="${c.id}">${esc(c.title || "Chat")}<br><small class="meta">${c.at ? ago(new Date(c.at).toISOString()) : ""}</small></button>`).join("")}</div>
      <div class="actions"><button class="ghost" id="iaClr">Borrar historial</button></div>`);
    m.querySelectorAll("[data-h]").forEach(b => b.onclick = () => { const c = IA.chats.find(x => x.id === b.dataset.h); IA.cur = c.id; IA.msgs = c.msgs; m.remove(); MODULES.ia(el); });
    m.querySelector("#iaClr").onclick = () => { if (!confirm("¿Borrar todas las conversaciones de este dispositivo?")) return; IA.chats = []; IA.msgs = []; IA.cur = null; iaSave(); m.remove(); MODULES.ia(el); };
  });
  $("#iaGo").onclick = () => send();
  inp.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer:coarse)").matches) { e.preventDefault(); send(); } };
  const b = $("#iaB"); b.lastElementChild?.scrollIntoView({block: "end"});
};

/* en el chat de IA el botón flotante «+» tapa el de enviar: se oculta solo aquí */
document.addEventListener("tab", e => { const f = document.querySelector(".fab"); if (f) f.style.display = e.detail === "ia" ? "none" : ""; });
