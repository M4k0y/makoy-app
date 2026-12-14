/* apariencia: oscuro / claro / automático y color base, a gusto de cada uno (se guarda en su móvil) */
const ACCENTS = ["#d6d6d8", "#0a84ff", "#bf5af2", "#ff375f", "#ff9f0a", "#30d158", "#64d2ff", "#f5f5f7"];
const ACC_N = ["Grafito", "Azul", "Morado", "Rosa", "Naranja", "Verde", "Cielo", "Blanco"];
/* ---- temas completos: una paleta = 6 colores; todo lo demás se calcula ---- */
const PAL_KEYS = [["bg", "Fondo"], ["card", "Tarjetas"], ["soft", "Botones y campos"], ["ink", "Texto"], ["mute", "Texto secundario"], ["accent", "Acento"]];
/* biblioteca de temas originales de Makoy (cat: oscuro, color, claro) */
const PALETAS = {
  aguacate: {nombre: "Aguacate", cat: "color", bg: "#3e552c", card: "#4b6435", soft: "#55703c", ink: "#fbfdf6", mute: "#dbe7cd", accent: "#f2e6a2"},
  medianoche: {nombre: "Medianoche", cat: "oscuro", bg: "#0b1020", card: "#141b31", soft: "#1d2642", ink: "#eef1ff", mute: "#9aa5c8", accent: "#7aa2ff"},
  carbon: {nombre: "Carbón", cat: "oscuro", bg: "#151515", card: "#1f1f1f", soft: "#2a2a2a", ink: "#f2f2f2", mute: "#a3a3a3", accent: "#ff7a45"},
  estudio: {nombre: "Estudio a oscuras", cat: "oscuro", bg: "#0e0b12", card: "#19141f", soft: "#241d2c", ink: "#f4eefb", mute: "#a99bb8", accent: "#c084fc"},
  vinilo: {nombre: "Vinilo", cat: "oscuro", bg: "#120d0a", card: "#1e1612", soft: "#2a1f19", ink: "#fbf1e8", mute: "#bba493", accent: "#e8a23a"},
  bosque: {nombre: "Bosque nocturno", cat: "oscuro", bg: "#08130f", card: "#10211a", soft: "#183025", ink: "#e9f7ef", mute: "#93b3a2", accent: "#4ade80"},
  neon: {nombre: "Neón", cat: "oscuro", bg: "#07070c", card: "#111122", soft: "#1a1a33", ink: "#f5f5ff", mute: "#9a9ac4", accent: "#ff3db8"},
  oceano: {nombre: "Océano", cat: "color", bg: "#0f3b57", card: "#164a6b", soft: "#1d587e", ink: "#f2fbff", mute: "#bcdcee", accent: "#7fe3ff"},
  vino: {nombre: "Vino", cat: "color", bg: "#4a1626", card: "#5a1c30", soft: "#6a2339", ink: "#fff3f6", mute: "#e6b9c6", accent: "#ffb38a"},
  lavanda: {nombre: "Lavanda", cat: "color", bg: "#4a3f78", card: "#564a8a", soft: "#62559a", ink: "#fbf9ff", mute: "#d9d2f5", accent: "#ffd166"},
  terracota: {nombre: "Terracota", cat: "color", bg: "#7a3b22", card: "#874429", soft: "#944d30", ink: "#fff7f1", mute: "#f0cdb8", accent: "#ffe08a"},
  pizarra: {nombre: "Pizarra", cat: "color", bg: "#2f3a45", card: "#38444f", soft: "#424f5b", ink: "#f4f7fa", mute: "#c3ccd5", accent: "#5eead4"},
  papel: {nombre: "Papel", cat: "claro", bg: "#f6f1e7", card: "#fffaf1", soft: "#ece4d4", ink: "#2a241c", mute: "#6f6455", accent: "#b4542d"},
  menta: {nombre: "Menta", cat: "claro", bg: "#eaf7f1", card: "#f7fcf9", soft: "#d8efe4", ink: "#10241b", mute: "#4d6b5d", accent: "#0f9d6b"},
  algodon: {nombre: "Algodón", cat: "claro", bg: "#fbeef4", card: "#fff7fa", soft: "#f3dbe6", ink: "#2b1520", mute: "#76566a", accent: "#c2367a"},
  arena: {nombre: "Arena", cat: "claro", bg: "#f3ead8", card: "#fbf5e9", soft: "#e7dcc4", ink: "#2b2418", mute: "#6d6250", accent: "#2f6f8f"},
};
const hexOk = h => /^#[0-9a-f]{6}$/i.test(h || "");
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const mezcla = (a, b, t) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
function palValida(p) {   // solo colores #rrggbb; el texto tiene que leerse (≥4,5:1) sobre fondo, tarjetas y botones
  if (!p || PAL_KEYS.some(([k]) => !hexOk(p[k]))) return null;
  const q = {nombre: String(p.nombre || "Mi tema").slice(0, 30)}; PAL_KEYS.forEach(([k]) => q[k] = p[k].toLowerCase());
  const peor = ink => Math.min(contraste(ink, q.bg), contraste(ink, q.card), contraste(ink, q.soft));
  const mejorInk = () => [q.ink, "#ffffff", "#111114"].sort((x, y) => peor(y) - peor(x))[0];
  if (peor(q.ink) < 4.5) q.ink = mejorInk();   // si el texto propio ya se lee, se respeta
  if (peor(q.ink) < 4.5) {   // no hay texto común legible: primero fondo y texto, luego tarjetas y botones hacia el fondo
    const claro = contraste("#ffffff", q.bg) >= contraste("#111114", q.bg);
    q.ink = claro ? "#ffffff" : "#111114";
    if (contraste(q.ink, q.bg) < 4.5) q.bg = claro ? "#111114" : "#ffffff";
    for (const k of ["card", "soft"]) { for (let i = 1; i <= 10 && contraste(q.ink, q[k]) < 4.5; i++) q[k] = mezcla(p[k].toLowerCase(), q.bg, Math.min(1, i / 10)); }
  }
  if (Math.min(contraste(q.mute, q.bg), contraste(q.mute, q.card)) < 3) q.mute = mezcla(q.ink, q.bg, .3);
  return q;
}
const misTemas = () => { try { return JSON.parse(localStorage.getItem("temas") || "[]"); } catch { return []; } };
const guardaTemas = l => { try { localStorage.setItem("temas", JSON.stringify(l.slice(0, 40))); } catch {} };
const palDe = t => t.modo === "custom" ? (t.paleta?.id && PALETAS[t.paleta.id] ? palValida(PALETAS[t.paleta.id]) : (t.paleta || PALETAS.aguacate)) : null;   // los temas de la biblioteca se actualizan solos

const TEMA0 = {modo: "dark", color: ACCENTS[0], tam: "m", letra: "sistema", negrita: true, dens: "normal", radio: "normal", fondo: "malla", anim: true, inicio: "", barra: null, ocultas: []};
const tema = () => { let t; try { t = {...TEMA0, ...JSON.parse(localStorage.getItem("tema") || "{}")}; } catch { t = {...TEMA0}; } if (!t.color || t.color === "#9fb3d9" || t.color === "#ff7a45") t.color = ACCENTS[0]; return t; };  // los acentos por defecto de antes pasan al grafito
function aplicaTema() {
  const t = tema(), r = document.documentElement;
  const light = t.modo === "light" || (t.modo === "auto" && matchMedia("(prefers-color-scheme: light)").matches);
  const pal = palDe(t);
  ["--bg", "--card", "--soft", "--ink", "--mute", "--on-accent"].forEach(k => r.style.removeProperty(k));
  r.dataset.theme = pal ? "custom" : light ? "light" : "dark";
  const acc = pal ? pal.accent : t.color;
  if (pal) { ["bg", "card", "soft", "ink", "mute"].forEach(k => r.style.setProperty("--" + k, pal[k], "important"));
    r.style.setProperty("--on-accent", contraste("#ffffff", acc) >= contraste("#111114", acc) ? "#ffffff" : "#111114", "important"); }
  r.style.setProperty("--accent", acc, "important"); r.style.setProperty("--accent2", acc, "important");
  r.style.setProperty("--tint", acc + "22", "important"); r.style.setProperty("--grad", acc, "important");
  r.style.setProperty("--accent-ink", contraste("#ffffff", acc) >= contraste("#111114", acc) ? "#ffffff" : "#111114", "important");
  r.classList.toggle("mk2", !pal && !light);
  try { localStorage.setItem("temaAplicado", JSON.stringify({acc, pal, light, ink: r.style.getPropertyValue("--accent-ink")})); } catch {}   // lo leen las demás apps (eco.js)   // capa v2 (makoy.css) con cualquier color
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute("content", pal ? pal.bg : light ? "#ffffff" : "#0d0e12"));
  Object.assign(r.dataset, {tam: t.tam, letra: t.letra, negrita: t.negrita ? "1" : "0", dens: t.dens, radio: t.radio, fondo: t.fondo, anim: t.anim ? "1" : "0"});
  if (typeof igBar === "function" && window.ME) { igBar(); sideNav?.(); }
}
function setTema(x) { try { localStorage.setItem("tema", JSON.stringify({...tema(), ...x})); } catch {} aplicaTema(); }
aplicaTema(); matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", aplicaTema);

/* Menú lateral (arriba a la izquierda): todas las secciones ordenadas y Configuración.
   Arriba solo queda el título y un botón con la página actual para cambiar de pestaña. */
const MENU_IC = {
  inicio: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', lylium: '<circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9.5" r="2.5"/><path d="M3 19.5a6 6 0 0 1 12 0M14.5 19.5a4.5 4.5 0 0 1 7-3.7"/>',
  musica: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>', contenido: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>',
  casa: '<path d="M4 6h2l2 10h10l2-7H7"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>', estudio: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="12" r="4"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
const mIc = k => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${MENU_IC[k] || MENU_IC.inicio}</svg>`;
const curTab = () => localStorage.getItem("tab2") || "inicio";
const curSec = () => SECTIONS.find(s => s.tabs.some(t => t[0] === curTab())) || SECTIONS[0];

function menuOpen() {
  document.querySelector(".drawer")?.remove();
  const tab = curTab(), sec = curSec(), me = (typeof SOC !== "undefined" && SOC.people?.[ME.id]) || {name: ME.name};
  const d = document.createElement("div"); d.className = "drawer";
  d.innerHTML = `<div class="dr-bg"></div><aside class="dr-in">
    <button class="dr-me" data-go="perfil">${typeof avatar === "function" ? avatar(me.name || "Tú", 44, ME.id) : ""}<span><b>${esc(me.artista || me.name || "Tú")}</b><small>Ver mi perfil</small></span></button>
    <nav class="dr-nav">${SECTIONS.filter(s => !tema().ocultas.includes(s.k) || s === sec).map(s => `<details ${s === sec ? "open" : ""}><summary class="${s === sec ? "on" : ""}">${mIc(s.k)}<span>${esc(s.label)}</span><i class="dr-chev"></i></summary>
      <div class="dr-tabs">${s.tabs.map(([k, l]) => `<button data-go="${k}" class="${k === tab ? "on" : ""}">${esc(l)}</button>`).join("")}</div></details>`).join("")}</nav>
    <button class="dr-cfg" id="drCfg">${mIc("ajustes")}<span>Configuración</span></button></aside>`;
  document.body.appendChild(d); setTimeout(() => d.classList.add("open"), 10);
  const close = () => { d.classList.remove("open"); setTimeout(() => d.remove(), 250); };
  d.querySelector(".dr-bg").onclick = close;
  d.querySelectorAll("[data-go]").forEach(b => b.onclick = () => { close(); const t = b.dataset.go; if (t === "perfil" && $("#tab-perfil")) delete $("#tab-perfil").dataset.edit; go(t); });
  d.querySelector("#drCfg").onclick = () => { close(); configOpen(); };
  let x0 = null; d.querySelector(".dr-in").ontouchstart = e => x0 = e.touches[0].clientX;
  d.querySelector(".dr-in").ontouchend = e => { if (x0 != null && x0 - e.changedTouches[0].clientX > 60) close(); x0 = null; };
}

/* Configuración: pantalla completa, agrupada como los Ajustes del iPhone */
const cfgIc = (bg, d) => `<span class="ic" style="background:${bg}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg></span>`;
const CFG_I = {
  user: cfgIc("#5e5ce6", '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'), edit: cfgIc("#0a84ff", '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  pin: cfgIc("#8e8e93", '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'), phone: cfgIc("#30d158", '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>'),
  trash: cfgIc("#ff9f0a", '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'), ia: cfgIc("#bf5af2", '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/>'),
  people: cfgIc("#ff375f", '<circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9.5" r="2.5"/><path d="M3 19.5a6 6 0 0 1 12 0M14.5 19.5a4.5 4.5 0 0 1 7-3.7"/>'), bulb: cfgIc("#ffd60a", '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/>'),
};
async function configOpen() {
  document.querySelector(".cfgpage")?.remove();
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const me = (typeof SOC !== "undefined" && SOC.people?.[ME.id]) || {name: ME.name};
  const pg = document.createElement("div"); pg.className = "cfgpage"; document.body.appendChild(pg); document.body.classList.add("noscroll");
  const close = () => { pg.remove(); document.body.classList.remove("noscroll"); };
  const row = (k, ic, l, v = "") => `<button class="cfg-r" data-c="${k}">${ic}<span class="grow">${l}</span>${v ? `<span class="v">${v}</span>` : ""}<span class="v">›</span></button>`;
  const draw = () => { const t = tema();
    pg.innerHTML = `<div class="cfg-in"><div class="cfg-top"><button id="cfgX">‹ Atrás</button></div><h1>Configuración</h1>
      <button class="cfg-me" data-c="perfil">${typeof avatar === "function" ? avatar(me.name || "Tú", 58, ME.id) : ""}<span><b>${esc(me.artista || me.name || "Tú")}</b><small>${ME.role === "admin" ? "Administrador · " : ""}Ver mi perfil</small></span><span class="chev">›</span></button>

      <div class="cfg-h">Apariencia</div><div class="cfg-g">
        <div class="ap-modes">${[["dark", "Oscuro", "pv-d"], ["light", "Claro", "pv-l"], ["auto", "Automático", "pv-a"]].map(([k, l, c]) => `<button class="ap-mode ${t.modo === k ? "on" : ""}" data-th="${k}"><span class="ap-prev ${c}"><i></i><i></i><i></i><b></b></span>${l}<span class="dot"></span></button>`).join("")}</div>
        <div class="cfg-l" style="padding:0 14px">Temas completos</div>
        <div class="tcats">${[["todos", "Todos"], ["oscuro", "Oscuros"], ["color", "De color"], ["claro", "Claros"], ["mios", "Míos"]].map(([k, l]) => `<button data-tcat="${k}" class="${(window.TCAT || "todos") === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <div class="tpl">${[...Object.entries(PALETAS).map(([id, x]) => ({id, ...x, fijo: 1})), ...misTemas().map(x => ({...x, cat: "mios"}))].filter(x => !window.TCAT || window.TCAT === "todos" || x.cat === window.TCAT).map(x => `<div class="tc ${t.modo === "custom" && (t.paleta?.id || "aguacate") === x.id ? "on" : ""}" data-tp="${x.id}">
            <div class="sw4">${["bg", "card", "soft", "accent"].map(k => `<i style="background:${x[k]}"></i>`).join("")}</div>
            <div class="tn"><span>${esc(x.nombre)}</span><span>${x.fijo ? "" : `<button data-ted="${x.id}" title="Editar">✎</button>`}<button data-tdup="${x.id}" title="Duplicar">⧉</button>${x.fijo ? "" : `<button data-tdel="${x.id}" title="Borrar">✕</button>`}</span></div></div>`).join("")}</div>
        <div class="row" style="gap:8px;padding:0 14px 14px;display:flex"><button class="cfg-link" id="tNew">+ Nuevo tema</button><button class="cfg-link" id="tIa">✦ Crear con IA</button></div>
        <div class="ap-colors">${ACCENTS.map((c, i) => `<button class="ap-c ${t.color === c ? "on" : ""}" data-ac="${c}" style="--c:${c}"><span></span>${ACC_N[i]}</button>`).join("")}</div>
        <div class="ap-demo"><span class="pill">Botón</span><span class="lk">Enlace</span><span class="grow"></span><label class="ap-own">Otro color<input type="color" id="apOwn" value="${t.color}"></label></div></div>

      <div class="cfg-h">Texto</div><div class="cfg-g cfg-pad">
        <div class="cfg-l">Tamaño</div><div class="seg3 s4">${[["s", "A", "Pequeño"], ["m", "A", "Normal"], ["l", "A", "Grande"], ["xl", "A", "Enorme"]].map(([k, a, l], i) => `<button data-o="tam" data-v="${k}" class="${t.tam === k ? "on" : ""}" title="${l}"><span style="font-size:${13 + i * 3}px">${a}</span></button>`).join("")}</div>
        <div class="cfg-l">Letra</div><div class="seg3">${[["sistema", "Clásica"], ["redonda", "Redonda"], ["mono", "Máquina"]].map(([k, l]) => `<button data-o="letra" data-v="${k}" class="${t.letra === k ? "on" : ""} lt-${k}">${l}</button>`).join("")}</div>
        <label class="cfg-sw"><span>Texto en negrita</span><input type="checkbox" class="sw" data-b="negrita" ${t.negrita ? "checked" : ""}></label></div>

      <div class="cfg-h">Diseño</div><div class="cfg-g cfg-pad">
        <div class="cfg-l">Espaciado</div><div class="seg3">${[["compacto", "Compacto"], ["normal", "Normal"], ["amplio", "Amplio"]].map(([k, l]) => `<button data-o="dens" data-v="${k}" class="${t.dens === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <div class="cfg-l">Esquinas</div><div class="seg3">${[["recto", "Rectas"], ["normal", "Suaves"], ["redondo", "Redondas"]].map(([k, l]) => `<button data-o="radio" data-v="${k}" class="${t.radio === k ? "on" : ""}">${l}</button>`).join("")}</div>
        <div class="cfg-l">Fondo y textura</div><div class="fondos">${[["negro", "Liso"], ["mate", "Mate"], ["malla", "Malla"], ["aura", "Aura"], ["degradado", "Degradado"], ["puntos", "Puntos"], ["lineas", "Rayas"], ["grafito", "Grafito"]].map(([k, l]) => `<button data-o="fondo" data-v="${k}" class="${t.fondo === k ? "on" : ""}"><i class="fx fx-${k}"></i>${l}</button>`).join("")}</div>
        <label class="cfg-sw"><span>Animaciones</span><input type="checkbox" class="sw" data-b="anim" ${t.anim ? "checked" : ""}></label></div>

      <div class="cfg-h">Barra de abajo (iPhone)</div><div class="cfg-g cfg-pad">
        <p class="meta" style="margin:0 0 10px">Elige 4 accesos. «Crear» va siempre en el centro.</p>
        <div class="bar-pick">${Object.entries(window.BAR_OPC || {}).filter(([k]) => SECTIONS.some(x => x.tabs.some(y => y[0] === k))).map(([k, [l]]) => { const sel = (t.barra || []).indexOf(k); return `<button data-bar="${k}" class="${sel >= 0 ? "on" : ""}">${sel >= 0 ? `<i>${sel + 1}</i>` : ""}${l}</button>`; }).join("")}</div>
        ${t.barra ? `<button class="cfg-link" id="barRst">Volver a la barra por defecto</button>` : ""}</div>

      <div class="cfg-h">Al abrir la app</div><div class="cfg-g cfg-pad"><select id="cfgIni" class="cfg-sel"><option value="">Donde lo dejé</option>${SECTIONS.flatMap(x => x.tabs.map(([k, l]) => `<option value="${k}" ${t.inicio === k ? "selected" : ""}>${esc(x.label)} › ${esc(l)}</option>`)).join("")}</select></div>

      <div class="cfg-h">Secciones del menú</div><div class="cfg-g">${SECTIONS.map(x => `<label class="cfg-sw cfg-r2"><span>${mIc(x.k)}${esc(x.label)}</span><input type="checkbox" class="sw" data-sec="${x.k}" ${t.ocultas.includes(x.k) ? "" : "checked"}></label>`).join("")}</div>
      <div class="cfg-g" style="margin-top:14px"><button class="cfg-r" id="cfgReset" style="justify-content:center;color:var(--accent)!important">Restablecer apariencia</button></div>

      <div class="cfg-h">Cuenta</div><div class="cfg-g">${row("editar", CFG_I.edit, "Editar perfil y foto")}${ME.role === "friend" ? row("pin", CFG_I.pin, "Cambiar PIN") : ""}</div>

      <div class="cfg-h">Notificaciones</div><div id="cfgNotif"><div class="cfg-g" style="padding:14px"><span class="meta">Cargando…</span></div></div>

      <div class="cfg-h">Este dispositivo</div><div class="cfg-g">${standalone ? "" : row("instalar", CFG_I.phone, "Instalar en el iPhone")}${row("cache", CFG_I.trash, "Borrar descargas sin conexión")}${row("ia", CFG_I.ia, "Borrar historial de la IA")}</div>

      ${ME.role === "admin" ? `<div class="cfg-h">Administración</div><div class="cfg-g">${row("compartir", CFG_I.people, "Gente y permisos")}${row("propuestas", CFG_I.bulb, "Propuestas del grupo")}</div>` : ""}
      ${ME.role === "friend" ? `<div class="cfg-g" style="margin-top:22px"><button class="cfg-r danger" data-c="salir">Cerrar sesión</button></div>` : ""}
      <p class="hint" style="text-align:center;margin-top:26px">Makoy · Lylium Records</p></div>`;
    pg.querySelector("#cfgX").onclick = close;
    pg.querySelectorAll("[data-th]").forEach(b => b.onclick = () => { setTema({modo: b.dataset.th}); draw(); });
    const todos = () => [...Object.entries(PALETAS).map(([id, x]) => ({id, ...x, fijo: 1})), ...misTemas()];
    pg.querySelectorAll("[data-tcat]").forEach(b => b.onclick = () => { window.TCAT = b.dataset.tcat; const y = pg.scrollTop; draw(); pg.scrollTop = y; });
    pg.querySelectorAll("[data-tp]").forEach(c => c.onclick = e => { if (e.target.closest("button")) return; const x = todos().find(y => y.id === c.dataset.tp); setTema({modo: "custom", paleta: {...palValida(x), id: x.id}}); draw(); });
    pg.querySelectorAll("[data-tdup]").forEach(b => b.onclick = () => { const x = todos().find(y => y.id === b.dataset.tdup); const n = {...x, fijo: undefined, id: "t" + Date.now().toString(36), nombre: x.nombre + " (copia)"}; guardaTemas([...misTemas(), n]); temaEditor(n, draw); });
    pg.querySelectorAll("[data-ted]").forEach(b => b.onclick = () => temaEditor(misTemas().find(y => y.id === b.dataset.ted), draw));
    pg.querySelectorAll("[data-tdel]").forEach(b => b.onclick = () => { const l = misTemas(), i = l.findIndex(y => y.id === b.dataset.tdel), x = l[i];
      if (!confirm(`¿Borrar el tema «${x.nombre}»?`)) return; l.splice(i, 1); guardaTemas(l);
      if (tema().paleta?.id === x.id) setTema({modo: "dark", paleta: null}); draw();
      toastUndo(`Tema «${x.nombre}» borrado`, () => { guardaTemas([...misTemas(), x]); draw(); }); });
    pg.querySelector("#tNew").onclick = () => { const base = palDe(tema()) || {bg: "#000000", card: "#111114", soft: "#1c1c20", ink: "#f5f5f7", mute: "#8e8e96", accent: tema().color};
      const n = {...base, fijo: undefined, id: "t" + Date.now().toString(36), nombre: "Mi tema"}; guardaTemas([...misTemas(), n]); temaEditor(n, draw); };
    pg.querySelector("#tIa").onclick = () => temaIA(draw);
    pg.querySelectorAll("[data-ac]").forEach(b => b.onclick = () => { setTema({color: b.dataset.ac}); draw(); });
    const keep = fn => () => { const y = pg.scrollTop; fn(); draw(); pg.scrollTop = y; };
    pg.querySelector("#apOwn").oninput = e => { setTema({color: e.target.value}); pg.querySelectorAll(".ap-c").forEach(x => x.classList.remove("on")); };
    pg.querySelectorAll("[data-o]").forEach(b => b.onclick = keep(() => setTema({[b.dataset.o]: b.dataset.v})));
    pg.querySelectorAll("[data-b]").forEach(c => c.onchange = keep(() => setTema({[c.dataset.b]: c.checked})));
    pg.querySelectorAll("[data-sec]").forEach(c => c.onchange = keep(() => { const o = new Set(tema().ocultas); c.checked ? o.delete(c.dataset.sec) : o.add(c.dataset.sec); setTema({ocultas: [...o]}); }));
    pg.querySelectorAll("[data-bar]").forEach(b => b.onclick = keep(() => { let a = [...(tema().barra || [])]; const k = b.dataset.bar;
      a = a.includes(k) ? a.filter(x => x !== k) : a.length < 4 ? [...a, k] : (toast("Máximo 4: quita uno primero"), a); setTema({barra: a.length ? a : null}); }));
    pg.querySelector("#barRst")?.addEventListener("click", keep(() => setTema({barra: null})));
    pg.querySelector("#cfgIni").onchange = e => setTema({inicio: e.target.value});
    pg.querySelector("#cfgReset").onclick = keep(() => { if (confirm("¿Volver a la apariencia de serie?")) { try { localStorage.removeItem("tema"); } catch {} aplicaTema(); } });
    pg.querySelectorAll("[data-c]").forEach(b => b.onclick = async () => {
      const c = b.dataset.c, goTo = t => { close(); go(t); };
      if (c === "perfil") { if ($("#tab-perfil")) delete $("#tab-perfil").dataset.edit; return goTo("perfil"); }
      if (c === "editar") { $("#tab-perfil") && ($("#tab-perfil").dataset.edit = 1); return goTo("perfil"); }
      if (c === "pin") { close(); return askPin(false); }
      if (c === "compartir" || c === "propuestas") return goTo(c);
      if (c === "salir") return location.href = "/salir";
      if (c === "ia") { if (!confirm("¿Borrar todas las conversaciones de la IA en este dispositivo?")) return; try { localStorage.removeItem("iaChats"); } catch {} if (typeof IA !== "undefined") { IA.chats = []; IA.msgs = []; IA.cur = null; } return toast("Historial de la IA borrado"); }
      if (c === "cache") { if (!confirm("Se borran las canciones descargadas para escuchar sin conexión. ¿Seguir?")) return; try { for (const k of await caches.keys()) await caches.delete(k); } catch {} return toast("Borrado"); }
      if (c === "instalar") return modal(`<h3 style="margin:0 0 10px">Instalar en el iPhone</h3><ol style="margin:0;padding-left:20px;line-height:1.8"><li>Abre este enlace en <b>Safari</b>.</li><li>Toca <b>Compartir</b> (el cuadrado con la flecha).</li><li>Elige <b>Añadir a pantalla de inicio</b>.</li></ol>`);
    });
    if (typeof notifSettings === "function") notifSettings(pg.querySelector("#cfgNotif")).catch(() => { pg.querySelector("#cfgNotif").innerHTML = '<div class="cfg-g" style="padding:14px"><span class="meta">No disponible en este dispositivo.</span></div>'; });
  };
  draw();
}

/* botón de menú arriba a la izquierda + selector de pestaña con la página actual */
function menuInit() {
  const top = $(".topin"); if (!top || $("#mBtn")) return;
  const b = document.createElement("button"); b.id = "mBtn"; b.className = "mbtn"; b.setAttribute("aria-label", "Menú");
  b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg>';
  b.onclick = menuOpen; top.prepend(b);
  const p = document.createElement("button"); p.id = "pageBtn"; p.className = "pagebtn"; $("#subnav").before(p);
  p.onclick = () => { const s = curSec(), t = curTab(); if (s.tabs.length < 2) return;
    const sh = modal(`<h3 style="margin:0 0 10px">${esc(s.label)}</h3><div class="sheetlist">${s.tabs.map(([k, l]) => `<button data-t="${k}" class="${k === t ? "on" : ""}">${esc(l)}${k === t ? " ✓" : ""}</button>`).join("")}</div>`);
    sh.querySelectorAll("[data-t]").forEach(x => x.onclick = () => { sh.remove(); go(x.dataset.t); }); };
  const upd = () => { const s = curSec(), t = s.tabs.find(x => x[0] === curTab()); p.hidden = s.tabs.length < 2;
    p.innerHTML = `<span>${esc(t ? t[1] : "")}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`; };
  document.addEventListener("tab", () => setTimeout(upd, 0)); upd();
}
(function wait() { if (window.ME && $(".topin") && $("#subnav")) menuInit(); else setTimeout(wait, 200); })();

/* barra de abajo tipo Instagram: lo más usado a un toque, el resto en el menú ☰ */
function igBar() {
  const bar = $("#tabbar"); if (!bar || !window.ME) return;
  const has = t => SECTIONS.some(s => s.tabs.some(x => x[0] === t));
  const ic = d => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const BAR_OPC = {inicio: ["Inicio", '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'], muro: ["Muro", '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>'],
    mensajes: ["Mensajes", '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>'], ia: ["IA", '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/>'],
    estmine: ["Estudio", '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="12" r="4"/>'], estgroup: ["Del grupo", '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="12" r="4"/>'],
    mapa: ["Mapa", '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'], contador: ["Contador", '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
    playlists: ["Playlists", '<path d="M3 6h12M3 12h12M3 18h7M17 15V5l4-1"/><circle cx="15" cy="18" r="2.5"/>'], lanzamientos: ["Lanzar", '<path d="M5 19c2-6 6-12 14-14-2 8-8 12-14 14z"/><path d="M9 15l-4 4"/>'],
    cocina: ["Cocina", '<path d="M4 11h16v2a8 8 0 0 1-16 0z"/>'], perfil: ["Perfil", ""]};
  const pref = (tema().barra || []).filter(k => BAR_OPC[k] && has(k));
  const items = pref.length === 4 ? [...pref.slice(0, 2).map(k => [k, BAR_OPC[k][0], k === "perfil" ? `<span class="ig-av">${avatar(ME.name || "Tú", 28, ME.id)}</span>` : ic(BAR_OPC[k][1])]),
      ["_crear", "Crear", ic('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="M12 8v8M8 12h8"/>')],
      ...pref.slice(2).map(k => [k, BAR_OPC[k][0], k === "perfil" ? `<span class="ig-av">${avatar(ME.name || "Tú", 28, ME.id)}</span>` : ic(BAR_OPC[k][1])])] : [
    has("inicio") ? ["inicio", "Inicio", ic('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>')] : has("estgroup") ? ["estgroup", "Estudio", ic('<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="12" cy="12" r="4"/>')] : null,
    has("muro") ? ["muro", "Muro", ic('<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>')] : null,
    ["_crear", "Crear", ic('<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><path d="M12 8v8M8 12h8"/>')],
    has("mensajes") ? ["mensajes", "Mensajes", ic('<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>')] : has("cocina") ? ["cocina", "Cocina", ic('<path d="M4 11h16v2a8 8 0 0 1-16 0z"/><path d="M8 7c0-1 1-1 1-2M12 7c0-1 1-1 1-2M16 7c0-1 1-1 1-2"/>')] : null,
    has("perfil") ? ["perfil", "Perfil", `<span class="ig-av">${typeof avatar === "function" ? avatar(ME.name || "Tú", 28, ME.id) : ""}</span>`] : null,
  ].filter(Boolean);
  if (ME.role === "admin" && window.MakoyEco) {
    items.push(["_apps", "Apps", ic('<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>')]);
  }
  window.BAR_OPC = BAR_OPC;
  const t = curTab();
  bar.innerHTML = items.map(([k, l, i]) => `<button data-ig="${k}" class="${k === t ? "on" : ""}" aria-label="${l}">${i}<span>${l}</span></button>`).join("");
  bar.classList.add("igbar");
  bar.onclick = e => { const b = e.target.closest("[data-ig]"); if (!b) return; e.stopPropagation(); const k = b.dataset.ig;
    if (k === "_apps") return window.MakoyEco.open(SECTIONS.flatMap(s =>
      s.tabs.map(([key, t]) => ({t, g: s.label, run: () => go(key)}))));
    if (k === "_crear") return crearSheet();
    if (k === "perfil" && $("#tab-perfil")) delete $("#tab-perfil").dataset.edit;
    if (k === t) return window.scrollTo({top: 0, behavior: "smooth"});
    go(k); };
}
function crearSheet() {
  const has = t => SECTIONS.some(s => s.tabs.some(x => x[0] === t));
  const m = modal(`<h3 style="margin:0 0 10px">Crear</h3><div class="sheetlist">
    ${has("muro") ? `<button data-k="foto">Publicación con fotos</button><label class="btnlike" style="display:block;text-align:center">Historia<input type="file" id="crSt" accept="image/*,video/*,audio/*" hidden></label><button data-k="post">Escribir en el Muro</button>` : ""}
    ${has("estmine") ? `<button data-k="proy">Proyecto nuevo en Estudio</button>` : ""}
    ${has("ia") ? `<button data-k="ia">Preguntar a la IA</button>` : ""}</div>`);
  m.querySelector("#crSt")?.addEventListener("change", e => { const f = e.target.files[0]; m.remove(); if (f && typeof storyComposer === "function") storyComposer(f, () => go("muro")); });
  m.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { m.remove(); const k = b.dataset.k;
    if (k === "foto" && typeof pfNew === "function") return pfNew(() => go("muro"));
    if (k === "post") { go("muro"); return setTimeout(() => $("#mwT")?.focus(), 700); }
    if (k === "proy") { go("estmine"); return setTimeout(() => document.querySelector("#tab-estmine button")?.click(), 900); }
    if (k === "ia") go("ia"); });
}
document.addEventListener("tab", () => setTimeout(igBar, 0));
(function w() { if (window.ME && $("#tabbar")?.children.length) igBar(); else setTimeout(w, 250); })();

/* en PC el menú está siempre a la vista a la izquierda */
function sideNav() {
  if (!window.ME || !SECTIONS.length) return;
  let n = document.querySelector(".sidenav");
  if (!n) { n = document.createElement("aside"); n.className = "sidenav"; document.body.appendChild(n); }
  const tab = curTab(), sec = curSec(), me = (typeof SOC !== "undefined" && SOC.people?.[ME.id]) || {name: ME.name};
  n.innerHTML = `<div class="sn-logo"><img src="/apple-touch-icon.png?v=3" alt="">Makoy</div>
    <button class="sn-search" type="button" onclick="palette()" style="background:var(--field,var(--soft))!important;color:var(--mute)!important;box-shadow:none!important"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span>Buscar</span><kbd>⌘K</kbd></button>
    <button class="dr-me" data-go="perfil">${typeof avatar === "function" ? avatar(me.name || "Tú", 38, ME.id) : ""}<span><b>${esc(me.artista || me.name || "Tú")}</b><small>Ver mi perfil</small></span></button>
    <nav class="dr-nav">${SECTIONS.filter(s => !tema().ocultas.includes(s.k) || s === sec).map(s => `<details ${s === sec ? "open" : ""}><summary class="${s === sec ? "on" : ""}">${mIc(s.k)}<span>${esc(s.label)}</span><i class="dr-chev"></i></summary>
      <div class="dr-tabs">${s.tabs.map(([k, l]) => `<button data-go="${k}" class="${k === tab ? "on" : ""}">${esc(l)}</button>`).join("")}</div></details>`).join("")}</nav>
    <button class="dr-cfg" id="snCfg">${mIc("ajustes")}<span>Configuración</span></button>`;
  n.querySelectorAll("[data-go]").forEach(b => b.onclick = () => { const t = b.dataset.go; if (t === "perfil" && $("#tab-perfil")) delete $("#tab-perfil").dataset.edit; go(t); });
  n.querySelector("#snCfg").onclick = configOpen;
}
document.addEventListener("tab", () => setTimeout(sideNav, 0));
(function w2() { if (window.ME && SECTIONS.length && $("#tabbar")) sideNav(); else setTimeout(w2, 300); })();

function toastUndo(txt, fn) {
  const d = document.createElement("div"); d.className = "toast"; d.style.cssText = "display:flex;gap:14px;align-items:center";
  d.innerHTML = `<span>${esc(txt)}</span><button class="cfg-link" style="padding:0!important">Deshacer</button>`; document.body.appendChild(d);
  d.querySelector("button").onclick = () => { fn(); d.remove(); }; setTimeout(() => d.remove(), 6000);
}
function previaHtml(p) {
  const on = contraste("#ffffff", p.accent) >= contraste("#111114", p.accent) ? "#fff" : "#111";
  return `<div class="tprev" style="background:${p.bg};color:${p.ink}"><b>${esc(p.nombre)}</b><div style="color:${p.mute};font-size:13px">Texto secundario</div>
    <div class="pc" style="background:${p.card}">Una tarjeta del Muro<div style="background:${p.soft};border-radius:10px;padding:8px;margin-top:8px;color:${p.ink}">Campo de texto</div></div>
    <span class="pb" style="background:${p.accent};color:${on}">Botón</span></div>
    <p class="meta" style="margin:0">Contraste del texto: <b class="${contraste(p.ink, p.bg) >= 4.5 ? "cr-ok" : "cr-bad"}">${contraste(p.ink, p.bg).toFixed(1)}:1</b> (mínimo 4,5)</p>`;
}
function temaEditor(x, done) {
  const m = modal(`<h3 style="margin:0 0 10px">Editar tema</h3><input id="teN" maxlength="30" value="${esc(x.nombre)}" style="width:100%;margin-bottom:10px">
    <div class="ted">${PAL_KEYS.map(([k, l]) => `<label>${l}<input type="color" data-k="${k}" value="${x[k]}"></label>`).join("")}</div><div id="teP"></div>
    <div class="actions"><button id="teOk">Guardar y aplicar</button><button class="ghost" id="teNo">Cancelar</button></div>`);
  const leer = () => { const p = {...x, nombre: m.querySelector("#teN").value.trim() || "Mi tema"}; m.querySelectorAll("[data-k]").forEach(i => p[i.dataset.k] = i.value); return p; };
  const pinta = () => m.querySelector("#teP").innerHTML = previaHtml(leer());
  m.querySelectorAll("input").forEach(i => i.oninput = pinta); pinta();
  m.querySelector("#teNo").onclick = () => { m.remove(); done(); };
  m.querySelector("#teOk").onclick = () => { const p = palValida(leer()); if (!p) return toast("Algún color no es válido"); p.id = x.id;
    guardaTemas(misTemas().map(y => y.id === x.id ? p : y)); setTema({modo: "custom", paleta: p}); m.remove(); done(); toast("Tema guardado"); };
}
/* tema desde una descripción: la IA solo devuelve 6 colores; nada de código */
function temaIA(done) {
  const m = modal(`<h3 style="margin:0 0 6px">Crear tema con IA</h3><p class="meta" style="margin:0 0 10px">Describe cómo lo quieres: colores, ambiente, una portada, un artista…</p>
    <textarea id="tiD" rows="3" placeholder="Ej.: verde aguacate apagado, tranquilo, con detalles crema" style="width:100%"></textarea>
    <div class="actions"><button id="tiGo">Generar</button></div><div id="tiR"></div>`);
  m.querySelector("#tiGo").onclick = async e => {
    const d = m.querySelector("#tiD").value.trim(); if (!d) return toast("Describe el tema");
    const b = e.currentTarget; b.disabled = true; b.textContent = "Generando…"; m.querySelector("#tiR").innerHTML = "";
    let p = null;
    try {
      const r = await iaAsk(`Diseña una paleta para una app móvil a partir de: «${d}». Responde SOLO con un objeto JSON, sin texto ni explicación, con estas claves y colores en formato #rrggbb: {"nombre": "...", "bg": fondo de la app, "card": tarjetas (algo distinto del fondo), "soft": botones y campos, "ink": texto principal con contraste mínimo 4.5:1 sobre bg y card, "mute": texto secundario, "accent": color de acento para botones}.`);
      const j = r.match(/\{[\s\S]*\}/); p = palValida(j ? JSON.parse(j[0]) : null);
    } catch (err) { m.querySelector("#tiR").innerHTML = `<p class="cr-bad">No se ha podido crear: ${esc(err.message)}. Tu tema actual no ha cambiado.</p>`; }
    b.disabled = false; b.textContent = "Generar otra";
    if (!p) { if (!m.querySelector("#tiR").innerHTML) m.querySelector("#tiR").innerHTML = '<p class="cr-bad">La IA no ha devuelto una paleta válida. Prueba otra descripción; tu tema actual no ha cambiado.</p>'; return; }
    m.querySelector("#tiR").innerHTML = previaHtml(p) + `<div class="actions"><button id="tiAp">Aplicar y guardar</button><button class="ghost" id="tiEd">Retocar</button></div>`;
    const guarda = () => { p.id = "t" + Date.now().toString(36); guardaTemas([...misTemas(), p]); return p; };
    m.querySelector("#tiAp").onclick = () => { setTema({modo: "custom", paleta: guarda()}); m.remove(); done(); toast("Tema aplicado y guardado en tus plantillas"); };
    m.querySelector("#tiEd").onclick = () => { const x = guarda(); m.remove(); temaEditor(x, done); };
  };
}

/* teclado: Esc cierra lo que esté abierto encima (hoja, Configuración, menú o reproductor grande) */
addEventListener("keydown", e => {
  if (e.key !== "Escape" || e.target.closest?.("input,textarea,select")) return;
  const hoja = [...document.querySelectorAll(".modal")].pop();
  if (hoja) return hoja.remove();
  if (document.querySelector(".cfgpage")) { document.querySelector(".cfgpage").remove(); document.body.classList.remove("noscroll"); return; }
  if (document.querySelector(".drawer")) return document.querySelector(".drawer .dr-bg")?.click();
  if (document.querySelector(".fullp") && typeof Player2 !== "undefined") Player2.closeFull?.();
});

/* alto visible real (baja cuando sale el teclado del iPhone): lo usan las hojas para no quedar tapadas */
(() => { const vv = window.visualViewport; if (!vv) return;
  const set = () => document.documentElement.style.setProperty("--vvh", vv.height + "px");
  vv.addEventListener("resize", set); set(); })();
