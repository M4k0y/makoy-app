/* Iconos SVG para controles: sustituye ✕ ⋯ ▶︎ ❚❚ ⏮ ⏭ en botones (estilo iOS, mismo trazo que player.js) */
const UI_ICONS = {
  "✕": ['<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>', "Cerrar"],
  "⋯": ['<svg viewBox="0 0 24 24"><circle fill="currentColor" cx="5" cy="12" r="2"/><circle fill="currentColor" cx="12" cy="12" r="2"/><circle fill="currentColor" cx="19" cy="12" r="2"/></svg>', "Más opciones"],
  "▶︎": ['<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 4.8v14.4c0 .8.9 1.3 1.6.9l11.3-7.2c.6-.4.6-1.4 0-1.8L8.6 3.9C7.9 3.5 7 4 7 4.8z"/></svg>', "Reproducir"],
  "❚❚": ['<svg viewBox="0 0 24 24"><rect fill="currentColor" x="5.5" y="4" width="4.5" height="16" rx="1.4"/><rect fill="currentColor" x="14" y="4" width="4.5" height="16" rx="1.4"/></svg>', "Pausa"],
  "⏭": ['<svg viewBox="0 0 32 24"><path fill="currentColor" d="M2 5.2v13.6c0 .9 1 1.4 1.7.9L13 13c.6-.4.6-1.4 0-1.8L3.7 4.3C3 3.8 2 4.3 2 5.2zm14 0v13.6c0 .9 1 1.4 1.7.9L27 13c.6-.4.6-1.4 0-1.8l-9.3-6.9C17 3.8 16 4.3 16 5.2z"/></svg>', "Siguiente"],
  "⏮": ['<svg viewBox="0 0 32 24" style="transform:scaleX(-1)"><path fill="currentColor" d="M2 5.2v13.6c0 .9 1 1.4 1.7.9L13 13c.6-.4.6-1.4 0-1.8L3.7 4.3C3 3.8 2 4.3 2 5.2zm14 0v13.6c0 .9 1 1.4 1.7.9L27 13c.6-.4.6-1.4 0-1.8l-9.3-6.9C17 3.8 16 4.3 16 5.2z"/></svg>', "Anterior"],
};
UI_ICONS["▶"] = UI_ICONS["▶︎"];
UI_ICONS["⬇︎"] = UI_ICONS["⬇"] = ['<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12M6 11l6 6 6-6M5 20h14"/></svg>', "Descargar"];
function iconize(root) {
  (root.querySelectorAll ? root.querySelectorAll("button, a.x") : []).forEach(b => {
    if (b.children.length) return;
    const k = b.textContent.trim(), ic = UI_ICONS[k];
    const pre = !ic && /^▶︎?\s/.test(k);  // «▶︎ Reproducir» → icono + texto
    if (pre) { b.innerHTML = UI_ICONS["▶︎"][0] + `<span>${esc(k.replace(/^▶︎?\s+/, ""))}</span>`; b.classList.add("ico", "ico-txt"); return; }
    if (!ic) return;
    b.innerHTML = ic[0]; b.classList.add("ico"); if (!b.getAttribute("aria-label")) b.setAttribute("aria-label", b.title || ic[1]);
  });
}
new MutationObserver(ms => { for (const m of ms) { if (m.target.nodeType === 1 && m.target.tagName === "BUTTON") iconize(m.target.parentNode || document); m.addedNodes.forEach(n => n.nodeType === 1 && (n.tagName === "BUTTON" ? iconize(n.parentNode || document) : iconize(n))); } })
  .observe(document.documentElement, {childList: true, subtree: true, characterData: true});
document.addEventListener("DOMContentLoaded", () => iconize(document));

/* Makoy: buscador universal (⌘K), herramientas de producción, cocina y notas */

/* ================= buscador universal ================= */
async function palette() {
  if ($(".pal")) return;
  const m = modal(`<div class="pal"><input id="palQ" placeholder="Buscar en Makoy: herramientas, temas, proyectos, recetas, clientes…" autocomplete="off">
    <div id="palR" class="sheetlist" style="max-height:60vh;overflow:auto"></div><p class="hint">↑ ↓ para moverte · Intro para abrir · Esc para cerrar</p></div>`);
  m.classList.add("palm");
  const items = [];
  SECTIONS.forEach(s => s.tabs.forEach(([k, l]) => items.push({t: l, sub: s.label, ic: ICONS[s.k] || "", run: () => go(k)})));
  if (window.ME?.role !== "friend") {
    (window.MakoyEco?.apps || []).filter(a => a.href !== "/").forEach(a => items.push({t: a.t, sub: `App · ${a.d}`, ic: ICONS.enlace, run: () => { location.href = a.href; }}));
    QUICK.forEach(([ic, l, fn]) => items.push({t: l, sub: "Acción rápida", ic: ICONS[ic], run: fn}));
    TOOLS_INDEX.forEach(([k, l]) => items.push({t: l, sub: "Herramienta", ic: ICONS.musica, run: () => { go("herr"); setTimeout(() => document.getElementById("tl-" + k)?.scrollIntoView({behavior: "smooth", block: "center"}), 400); }}));
    RECIPES.forEach(r => items.push({t: r.n, sub: `Receta · ${r.t} min`, ic: ICONS.casa, run: () => { go("cocina"); setTimeout(() => showRecipe(r.id), 300); }}));
  }
  $("#palQ").focus();
  const extra = Promise.all([
    window.ME?.role !== "friend" ? fetch("/api/library").then(r => r.json()).then(d => d.items.map(i => ({t: i.meta?.title || i.folder, sub: `Tema · ${i.analysis?.bpm ?? "?"} BPM · ${i.analysis?.key_short ?? ""}`, ic: ICONS.musica, run: () => { go("dl"); setTimeout(() => openItem(i.folder), 300); }}))).catch(() => []) : [],
    fetch("/api/estudio/projects?scope=all").then(r => r.ok ? r.json() : []).then(ps => ps.map(p => ({t: p.title, sub: `${p.tipo} · ${p.owner_name}`, ic: ICONS.estudio, run: () => { const tab = p.mine ? "estmine" : "estgroup"; go(tab); setTimeout(() => { const el = $("#tab-" + tab); el.dataset.open = p.id; esProject(el, p.id); }, 300); }}))).catch(() => []),
    window.ME?.role !== "friend" ? DB.list("clientes").then(cs => cs.map(c => ({t: c.nombre, sub: `Cliente · ${c.estado || ""}`, ic: ICONS.inicio, run: () => { location.href = "/app/caja#clientes"; }}))).catch(() => []) : [],
  ]).then(a => items.push(...a.flat()));
  let sel = 0, shown = [], cargando = true;
  const norm = s => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const render = () => {
    const q = norm($("#palQ").value).trim();
    let rec = []; try { rec = JSON.parse(localStorage.getItem("palRec") || "[]"); } catch {}
    const recI = rec.map(r => items.find(i => i.t + "|" + i.sub === r)).filter(Boolean);
    shown = (q ? items.filter(i => q.split(/\s+/).every(w => norm(i.t + " " + i.sub).includes(w))) : [...recI, ...items.filter(i => !recI.includes(i))].slice(0, 12)).slice(0, 40);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    $("#palR").innerHTML = shown.map((i, k) => `<button data-k="${k}" class="${k === sel ? "sel" : ""}">${i.ic}<span class="grow" style="min-width:0"><b style="font-weight:500">${esc(i.t)}</b><br><small style="color:var(--mute)">${esc(i.sub)}</small></span></button>`).join("") || `<div class="lrow"><span class="meta">${cargando ? "Buscando también en temas y proyectos…" : `Nada con «${esc($("#palQ").value)}».`}</span></div>`;
    if (!q && recI.length) $("#palR").insertAdjacentHTML("afterbegin", `<div class="pal-h">Recientes</div>`);
    $("#palR").querySelectorAll("[data-k]").forEach(b => b.onclick = () => pick(+b.dataset.k));
  };
  const pick = k => { const i = shown[k]; if (!i) return; m.remove();
    try { const r = JSON.parse(localStorage.getItem("palRec") || "[]").filter(x => x !== i.t + "|" + i.sub); localStorage.setItem("palRec", JSON.stringify([i.t + "|" + i.sub, ...r].slice(0, 6))); } catch {}
    i.run(); };
  $("#palQ").oninput = () => { sel = 0; render(); };
  $("#palQ").onkeydown = e => {
    if (e.key === "ArrowDown") { sel = Math.min(sel + 1, shown.length - 1); render(); e.preventDefault(); $("#palR .sel")?.scrollIntoView({block: "nearest"}); }
    else if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); render(); e.preventDefault(); $("#palR .sel")?.scrollIntoView({block: "nearest"}); }
    else if (e.key === "Enter") pick(sel);
    else if (e.key === "Escape") m.remove();
  };
  render(); extra.then(() => { cargando = false; render(); });
}
addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); palette(); }
  if (e.key === "Escape") document.querySelector(".modal:last-of-type")?.remove();
});

/* ================= herramientas de producción ================= */
const TOOLS_INDEX = [["tap", "Tap tempo"], ["metro", "Metrónomo"], ["delay", "Delays y reverb por BPM"], ["trans", "Transpositor y rueda Camelot"],
  ["freq", "Notas a frecuencia (y Hz a nota)"], ["dur", "Duración por compases y BPM"], ["stretch", "Cambiar de BPM: pitch y stretch"]];
const NN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const CAM_MAJ = {0: 8, 7: 9, 2: 10, 9: 11, 4: 12, 11: 1, 6: 2, 1: 3, 8: 4, 3: 5, 10: 6, 5: 7}, CAM_MIN = {9: 8, 4: 9, 11: 10, 6: 11, 1: 12, 8: 1, 3: 2, 10: 3, 5: 4, 0: 5, 7: 6, 2: 7};

/* Tono por autocorrelación normalizada (35–1500 Hz), sobre la señal a la mitad de muestras. null si hay silencio. */
function detectPitch(raw, sr0) {
  const b = new Float32Array(raw.length >> 1); for (let i = 0; i < b.length; i++) b[i] = (raw[2 * i] + raw[2 * i + 1]) / 2;
  const sr = sr0 / 2;
  let rms = 0; for (let i = 0; i < b.length; i++) rms += b[i] * b[i];
  if (Math.sqrt(rms / b.length) < 0.01) return null;
  const minL = Math.max(2, Math.floor(sr / 1500)), maxL = Math.min(Math.floor(sr / 35), (b.length >> 1) - 2), N = b.length - maxL - 1;
  const c = new Float32Array(maxL + 2); let top = 0;
  for (let L = minL - 1; L <= maxL + 1; L++) {
    let s = 0, e1 = 0, e2 = 0;
    for (let i = 0; i < N; i++) { const x = b[i], y = b[i + L]; s += x * y; e1 += x * x; e2 += y * y; }
    c[L] = s / Math.sqrt(e1 * e2 || 1); if (L >= minL && L <= maxL && c[L] > top) top = c[L];
  }
  if (top < 0.5) return null;
  for (let L = minL; L <= maxL; L++) if (c[L] > 0.9 * top && c[L] >= c[L - 1] && c[L] >= c[L + 1]) {
    const y0 = c[L - 1], y1 = c[L], y2 = c[L + 1], den = y0 - 2 * y1 + y2, d = den ? (y0 - y2) / (2 * den) : 0;
    return sr / (L + d);
  }
  return null;
}

/* Cadenas de efectos por estilo. Valores de partida escritos a mano (no son las cadenas reales de nadie).
   tune: Speed de Pitcher (0 = robótico, 1 = natural) · hpf: corte de graves de la voz · pres/air: dB de presencia (3-5 kHz) y aire (12 kHz)
   ratio/att/rel: compresor de voz · rvb/dly: mezcla de reverb y delay · clip: saturación del 808 (0-100) · lufs: volumen orientativo del máster */
const CHAIN_STYLES = {
  trap:   {label: "Trap melódico", ref: "Al estilo del trap melódico de Atlanta (Future, Young Thug, Gunna): voz con autotune marcado, brillante y con delays.", tune: .12, hpf: 90, pres: 3, air: 2.5, ratio: 4, att: 10, rel: 80, rvb: 14, dly: ["1/4", 22, 30], clip: 35, glide: "corto (60–80 ms)", lufs: -8, scale: "menor natural o frigio"},
  rage:   {label: "Rage", ref: "Al estilo rage (Playboi Carti, Yeat, Ken Carson): voz muy procesada y comprimida, 808 distorsionado y máster muy fuerte.", tune: 0, hpf: 110, pres: 4.5, air: 3, ratio: 8, att: 2, rel: 50, rvb: 10, dly: ["1/8", 18, 20], clip: 70, glide: "largo (120–200 ms)", lufs: -6, scale: "menor"},
  plugg:  {label: "Plugg / pluggnb", ref: "Al estilo plugg (Summrs, Autumn!, Kankan): voz suave y aireada, reverb amplia y 808 limpio y redondo.", tune: .05, hpf: 85, pres: 2, air: 4, ratio: 3, att: 15, rel: 120, rvb: 24, dly: ["1/4 con puntillo", 28, 26], clip: 15, glide: "medio (80–120 ms)", lufs: -9, scale: "mayor o menor con séptimas"},
  rnb:    {label: "R&B actual", ref: "Al estilo del R&B oscuro actual (The Weeknd, Brent Faiyaz, SZA): voz natural y cercana, ambiente amplio y graves suaves.", tune: .45, hpf: 75, pres: 2, air: 3, ratio: 3, att: 20, rel: 150, rvb: 22, dly: ["1/8 con puntillo", 20, 18], clip: 10, glide: "sutil o sin glide", lufs: -10, scale: "dórico o menor con novenas"},
  drill:  {label: "Drill", ref: "Al estilo drill (Pop Smoke, Central Cee, Fivio Foreign): voz seca y al frente, 808 con glides y mucho peso.", tune: .3, hpf: 100, pres: 3.5, air: 1.5, ratio: 5, att: 5, rel: 70, rvb: 8, dly: ["1/8", 12, 14], clip: 45, glide: "muy marcado (150–250 ms)", lufs: -7, scale: "menor armónico"},
  latin:  {label: "Urbano latino", ref: "Al estilo urbano latino (Bad Bunny, Quevedo, Myke Towers): voz brillante con autotune, coros anchos y bajo controlado.", tune: .15, hpf: 95, pres: 3, air: 3, ratio: 4, att: 8, rel: 90, rvb: 16, dly: ["1/8", 20, 22], clip: 25, glide: "corto", lufs: -7, scale: "menor natural"},
};
const CHAIN_BUILD = {
  voz: s => [
    ["Pitcher (o NewTone si quieres editar nota a nota)", "Afinación", `Tonalidad del tema (${s.scale}), Speed ${s.tune.toFixed(2)}${s.tune < .1 ? ": efecto robótico, se nota a propósito" : s.tune > .35 ? ": casi natural" : ": autotune marcado pero musical"}, Formant en 0.`],
    ["Fruity Parametric EQ 2", "Limpieza", `Paso alto (banda 1, tipo High pass) a ${s.hpf} Hz · −3 dB en 250–350 Hz (Q 1,2) si suena a caja · −2 dB en 2,5–3 kHz solo si pita.`],
    ["Fruity Compressor", "Control", `Threshold −18 dB (que reduzca 4–6 dB en las partes fuertes), Ratio ${s.ratio}:1, Attack ${s.att} ms, Release ${s.rel} ms, Knee 6, Gain para igualar volumen.`],
    ["Fruity Parametric EQ 2", "Color", `+${s.pres} dB de presencia en 4 kHz (Q 0,8) · +${s.air} dB de aire con shelf alto en 12 kHz.`],
    ["Fruity Parametric EQ 2", "Eses", "Si las «s» pitan después de subir el aire: −2 a −4 dB entre 6 y 8 kHz con Q estrecha (busca la frecuencia exacta barriendo)."],
    ["Fruity Delay 3 (en un envío)", "Profundidad", `Tiempo ${s.dly[0]}, Feedback ${s.dly[1]} %, Wet ${s.dly[2]} % en el envío; corta graves del delay por debajo de 300 Hz y agudos por encima de 7 kHz.`],
    ["Fruity Reeverb 2 (en otro envío)", "Espacio", `Room size ${s.rvb > 20 ? 70 : s.rvb > 12 ? 55 : 35}, Decay ${s.rvb > 20 ? "2,2" : s.rvb > 12 ? "1,6" : "1,0"} s, Pre-delay 20–30 ms, HighCut 6 kHz, Wet ${s.rvb} % del envío.`],
  ],
  "808": s => [
    ["Canal del 808 (sampler)", "Notas y glide", `Glide ${s.glide}: en el Piano Roll, notas superpuestas con Portamento activado en el canal. Afina el 808 a la tónica del tema.`],
    ["Fruity Parametric EQ 2", "Base", "Paso alto a 28–32 Hz (quita lo que no se oye y gasta volumen) · +2 dB en la fundamental (40–60 Hz según la nota) · −2 dB en 250 Hz si choca con la voz."],
    ["Fruity Soft Clipper", "Saturación", `Threshold ${(100 - s.clip * .6).toFixed(0)} %, Post ${s.clip > 50 ? "+2" : "0"} dB. ${s.clip > 50 ? "Mucha distorsión: que se oiga en el móvil, aunque pierda limpieza." : s.clip < 20 ? "Casi nada: 808 redondo y limpio." : "Lo justo para que se oiga en altavoces pequeños."}`],
    ["Fruity Compressor", "Igualar notas", `Ratio 4:1, Attack ${s.clip > 50 ? 1 : 10} ms, Release 120 ms, que reduzca 3–5 dB.`],
    ["Fruity Limiter (sidechain)", "Hueco para el bombo", "En modo Compressor, sidechain desde el canal del bombo: Ratio 4:1, Attack 0, Release 60–90 ms, que baje 3–6 dB cuando entra el bombo."],
  ],
  master: s => [
    ["Fruity Parametric EQ 2", "Retoque general", "Paso alto a 25 Hz · −1 dB en 200–300 Hz si va turbio · +1 dB shelf a 10 kHz si le falta brillo. Movimientos pequeños."],
    ["Fruity Compressor", "Pegamento", "Ratio 2:1, Attack 30 ms, Release 100–200 ms, que reduzca solo 1–2 dB."],
    ["Maximus", "Multibanda", `Preset «Clear the mud» o similar: banda baja con ratio suave para fijar el 808, banda media casi sin tocar, banda alta +1 dB.${s.lufs >= -7 ? " Puedes subir el gain de la banda alta un poco más para que suene más agresivo." : ""}`],
    ["Fruity Soft Clipper", "Recortar picos", `Threshold 100 %, Post 0; sube la ganancia de entrada hasta que recorte ${s.lufs >= -7 ? "2–3" : "1–2"} dB en los golpes.`],
    ["Fruity Limiter", "Volumen final", `Ceiling −1 dB, Release automático; sube la ganancia hasta unos ${s.lufs} LUFS integrados (mídelo con Voxengo SPAN o en «Mezcla vs referencia»). Es orientativo: compara con un tema de referencia.`],
  ],
};

/* Editor de vídeo para redes: recortar, 9:16, música de fondo y texto. Se renderiza en el Mac (cola). */
async function videoEditor(box) {
  const fmT = x => `${Math.floor(x / 60)}:${(x % 60).toFixed(1).padStart(4, "0")}`;
  box.innerHTML = `<h3><span class="dot"></span>Editor de vídeo para redes</h3>
    <p class="meta">Sube un clip, recórtalo, pásalo a vertical, ponle un tema de fondo y un texto. Se monta en el Mac y te lo descargas en MP4.</p>
    <label class="drop-up" id="veDrop"><input type="file" id="veF" accept="video/*" hidden><b>Elegir vídeo</b><span class="meta">Del carrete o de Archivos</span></label>
    <div id="veEd" hidden>
      <video id="veV" playsinline muted class="ve-prev"></video>
      <div class="cutrng"><input type="range" id="veA" min="0" max="1000" value="0" aria-label="Inicio"><input type="range" id="veB" min="0" max="1000" value="1000" aria-label="Final"></div>
      <div class="kpi"><div><small>Inicio</small><strong id="veTa">0:00.0</strong></div><div><small>Final</small><strong id="veTb"></strong></div><div><small>Dura</small><strong id="veTd"></strong></div></div>
      <div class="actions"><button class="ghost" id="vePlay">Ver el recorte</button></div>
      <div class="form">
        <label>Formato<select id="veFmt"><option value="9:16">Vertical 9:16 (Reels, TikTok)</option><option value="1:1">Cuadrado 1:1</option><option value="orig">Como está</option></select></label>
        <label>Encaje<select id="veFit"><option value="fill">Rellenar (recorta los lados)</option><option value="blur">Entero, con fondo desenfocado</option></select></label>
        <label class="wide">Música de fondo<select id="veMus"><option value="">Sin música</option></select></label>
        <label>Empezar la música en (s)<input type="number" id="veMs" value="0" min="0" step="0.5"></label>
        <label>Volumen del vídeo<input type="range" id="veVo" min="0" max="150" value="100"></label>
        <label>Volumen de la música<input type="range" id="veVm" min="0" max="150" value="90"></label>
        <label class="wide">Título<input id="veT1" placeholder="opcional"></label>
        <label>Texto pequeño<input id="veT2" placeholder="artista, fecha…"></label>
        <label>Posición del texto<select id="vePos"><option value="bottom">Abajo</option><option value="top">Arriba</option></select></label>
      </div>
      <div class="actions"><button id="veGo">Crear vídeo</button><span class="meta" id="veMsg"></span></div>
      <div class="bar" id="veBar" hidden><i></i></div>
    </div>
    <div id="veList"></div>`;
  const V = box.querySelector("#veV"), A = box.querySelector("#veA"), B = box.querySelector("#veB");
  let file = null, dur = 0, url = null;
  const t = v => v / 1000 * dur;
  const upd = () => { box.querySelector("#veTa").textContent = fmT(t(A.value)); box.querySelector("#veTb").textContent = fmT(t(B.value)); box.querySelector("#veTd").textContent = fmT(t(B.value - A.value)); };
  A.oninput = () => { if (+A.value > +B.value - 5) A.value = +B.value - 5; V.currentTime = t(A.value); upd(); };
  B.oninput = () => { if (+B.value < +A.value + 5) B.value = +A.value + 5; V.currentTime = t(B.value); upd(); };
  box.querySelector("#veF").onchange = e => {
    file = e.target.files[0]; if (!file) return;
    if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(file); V.src = url;
    V.onloadedmetadata = () => { dur = V.duration || 0; A.value = 0; B.value = 1000; upd(); box.querySelector("#veEd").hidden = false; box.querySelector("#veDrop b").textContent = file.name; };
  };
  let stopT;
  box.querySelector("#vePlay").onclick = () => { if (!V.paused) return V.pause(); Player2.a.pause(); V.muted = false; V.currentTime = t(A.value); V.play().catch(() => {});
    clearInterval(stopT); stopT = setInterval(() => { if (V.currentTime >= t(B.value) || V.paused) { V.pause(); clearInterval(stopT); } }, 60); };
  V.onplay = V.onpause = () => box.querySelector("#vePlay").textContent = V.paused ? "Ver el recorte" : "Parar";
  document.addEventListener("tab", () => V.pause());
  // temas para el fondo: tu biblioteca y lo que puedes ver en Estudio
  const [lib, ps] = await Promise.all([fetch("/api/library").then(r => r.ok ? r.json() : {items: []}).catch(() => ({items: []})),
    fetch("/api/estudio/projects?scope=all").then(r => r.ok ? r.json() : []).catch(() => [])]);
  const opts = [...(lib.items || []).filter(i => i.files?.mix).map(i => `<option value="lib|${esc(i.folder)}">${esc(i.meta?.title || i.folder)}</option>`),
    ...ps.flatMap(p => p.files.filter(f => f.audio).map(f => `<option value="estudio|${esc(p.id + "/" + f.name)}">${esc(f.name.replace(/\.[^.]+$/, ""))} · ${esc(p.owner_name)}</option>`))];
  box.querySelector("#veMus").innerHTML += opts.join("");
  const list = async () => {
    const vs = await fetch("/api/teaser-edit/list").then(r => r.ok ? r.json() : []).catch(() => []);
    box.querySelector("#veList").innerHTML = vs.length ? `<h3 style="margin:18px 0 8px">Tus vídeos</h3><div class="ve-grid">${vs.map(v => `<div class="ve-it">
      <video src="/api/teaser-edit/file/${encodeURIComponent(v.id)}" controls playsinline preload="metadata"></video>
      <small>${esc(v.title || "Vídeo")} · ${v.format === "orig" ? "original" : v.format} · ${Math.round(v.seconds)} s</small>
      <div class="actions" style="margin-top:6px"><a href="/api/teaser-edit/file/${encodeURIComponent(v.id)}?dl=1" class="btnlike ghost" download>Descargar</a><button class="ghost" data-del="${esc(v.id)}">Borrar</button></div></div>`).join("")}</div>` : "";
    box.querySelectorAll("#veList [data-del]").forEach(b => b.onclick = async () => { if (b.disabled) return; b.disabled = true;
      try { const r = await fetch("/api/teaser-edit/" + encodeURIComponent(b.dataset.del), {method: "DELETE"});
        if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(typeof d.detail === "string" ? d.detail : r.status === 403 ? "No tienes permiso" : r.status === 404 ? "Ese vídeo ya no existe" : "Fallo en el servidor (" + r.status + ")"); }
        toast("Vídeo a la Papelera"); list(); }
      catch (err) { b.disabled = false; toast("No se ha borrado: " + (err.message === "Failed to fetch" ? "sin conexión" : err.message)); } });
  };
  list();
  box.querySelector("#veGo").onclick = () => {
    if (!file) return toast("Elige un vídeo");
    const go = box.querySelector("#veGo"), msg = box.querySelector("#veMsg"), bar = box.querySelector("#veBar");
    const [mk, mr] = (box.querySelector("#veMus").value || "|").split(/\|(.*)/s);
    const fd = new FormData();
    Object.entries({start: t(A.value).toFixed(2), end: t(B.value).toFixed(2), format: box.querySelector("#veFmt").value, fit: box.querySelector("#veFit").value,
      title: box.querySelector("#veT1").value, subtitle: box.querySelector("#veT2").value, pos: box.querySelector("#vePos").value,
      music_kind: mk || "", music_ref: mr || "", music_start: box.querySelector("#veMs").value || 0,
      vol_orig: box.querySelector("#veVo").value / 100, vol_music: box.querySelector("#veVm").value / 100}).forEach(([k, v]) => fd.append(k, v));
    fd.append("video", file);
    go.disabled = true; bar.hidden = false; V.pause();
    const x = new XMLHttpRequest(); x.open("POST", "/api/teaser-edit");
    x.upload.onprogress = e => { if (e.lengthComputable) { const pc = Math.round(e.loaded / e.total * 100); bar.firstElementChild.style.width = pc + "%"; msg.textContent = pc < 100 ? `Subiendo… ${pc} %` : "En cola…"; } };
    const fin = m => { go.disabled = false; bar.hidden = true; msg.textContent = m || ""; };
    x.onerror = () => fin("Se cortó la conexión al subir");
    x.onload = async () => {
      let j = {}; try { j = JSON.parse(x.responseText); } catch {}
      if (x.status >= 300) return fin(j.detail || `No se pudo (error ${x.status})`);
      try { await waitJob(j.id, s => msg.textContent = s.message || ""); fin("Listo: lo tienes abajo"); toast("Vídeo listo"); list(); }
      catch (e) { fin(e.message); }
    };
    x.send(fd);
  };
}

MODULES.herr = async el => {
  if (el.dataset.ready) return; el.dataset.ready = 1;
  const bpm0 = +(localStorage.getItem("bpm") || 140);
  el.innerHTML = `<div class="tools">
  <div class="card" id="tl-video" style="grid-column:1/-1"></div>
  <div class="card" id="tl-tap"><h3><span class="dot"></span>Tap tempo</h3><p class="meta">Toca al ritmo (o pulsa la barra espaciadora aquí).</p>
    <button id="tapB" class="tapbig">TAP</button><div class="kpi" style="margin-top:12px"><div><small>BPM</small><strong id="tapV">—</strong></div><div><small>Mitad / doble</small><strong id="tapH" style="font-size:18px">—</strong></div></div>
    <div class="actions"><button class="ghost" id="tapUse">Usar este BPM en todo</button><button class="ghost" id="tapR">Reiniciar</button></div></div>

  <div class="card" id="tl-metro"><h3><span class="dot"></span>Metrónomo</h3>
    <div class="form"><label>BPM<input type="number" id="mtB" value="${bpm0}" min="30" max="300"></label><label>Compás<select id="mtS"><option value="4">4/4</option><option value="3">3/4</option><option value="6">6/8</option></select></label></div>
    <div class="beats" id="mtDots"></div><div class="actions"><button id="mtGo">▶︎ Empezar</button></div></div>

  <div class="card" id="tl-delay"><h3><span class="dot"></span>Delays y reverb por BPM</h3>
    <div class="form"><label>BPM<input type="number" id="dlB" value="${bpm0}"></label></div><div id="dlT" role="region" aria-label="Tabla de tiempos por BPM" tabindex="0" style="max-width:100%;overflow-x:auto"></div>
    <p class="hint">Normal / con puntillo / tresillo. Pre-delay de reverb: 1/64 o 1/32 suele sonar natural; el decay, cerca de 1/2 o 1 compás para que respire con el tempo.</p></div>

  <div class="card" id="tl-trans"><h3><span class="dot"></span>Transpositor y rueda Camelot</h3>
    <div class="form"><label>Tonalidad<select id="trK">${NN.map((n, i) => `<option value="${i}">${n}</option>`).join("")}</select></label>
      <label>Modo<select id="trM"><option value="min">menor</option><option value="maj">mayor</option></select></label>
      <label>Semitonos<input type="number" id="trS" value="0" min="-12" max="12"></label></div>
    <div id="trOut" style="margin-top:12px"></div><svg id="wheel" viewBox="-110 -110 220 220" style="width:100%;max-width:320px;display:block;margin:12px auto 0"></svg></div>

  <div class="card" id="tl-freq"><h3><span class="dot"></span>Notas a frecuencia</h3>
    <div class="form"><label>Nota<select id="fqN">${NN.map((n, i) => `<option value="${i}" ${i === 9 ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Octava<input type="number" id="fqO" value="4" min="0" max="8"></label><label>Afinación (A4)<input type="number" id="fqA" value="440"></label></div>
    <div class="kpi" style="margin-top:12px"><div><small>Frecuencia</small><strong id="fqV">—</strong></div><div><small>MIDI</small><strong id="fqM">—</strong></div></div>
    <div class="form"><label>O escribe Hz<input type="number" id="fqH" placeholder="ej. 55"></label></div><p class="meta" id="fqHo"></p>
    <div class="actions"><button class="ghost" id="fqPlay">Escuchar la nota</button></div></div>

  <div class="card" id="tl-tuner"><h3><span class="dot"></span>Afinador</h3>
    <p class="meta">Canta o toca una nota cerca del micro: para afinar una voz, un sample o un instrumento, o sacar la nota de un 808.</p>
    <div class="tuner-note" id="tuN">—</div><p class="meta" style="text-align:center;margin:0" id="tuH">&nbsp;</p>
    <div class="tuner-meter"><i id="tuI" style="left:50%"></i></div>
    <div style="display:flex;justify-content:space-between" class="meta"><span>−50</span><span id="tuC">cents</span><span>+50</span></div>
    <div class="actions"><button id="tuGo">Activar micro</button></div><p class="hint" id="tuMsg">El audio no sale del dispositivo: se analiza aquí mismo.</p></div>

  <div class="card" id="tl-chain" style="grid-column:1/-1"><h3><span class="dot"></span>Cadenas de efectos al estilo de…</h3>
    <p class="meta">Un punto de partida con plugins de FL Studio. Son cadenas escritas para acercarte a ese sonido, no las que usan esos artistas de verdad: ajústalas de oído.</p>
    <div class="form"><label>Estilo de referencia<select id="chS">${Object.entries(CHAIN_STYLES).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join("")}</select></label>
      <label>Para<select id="chT"><option value="voz">Voz principal</option><option value="808">808 / bajo</option><option value="master">Máster</option></select></label></div>
    <p class="hint" id="chRef"></p><ol class="chain" id="chOut"></ol>
    <div class="actions"><button class="ghost" id="chCopy">Copiar la cadena</button><button class="ghost" id="chSave">Guardar</button></div>
    <h4 style="margin:18px 0 6px">Presets a medida</h4>
    <p class="meta" style="margin:0">Ahora están en <b>Música › Presets</b>: marcas tus plugins (UAD, Waves, FabFilter, Soundtoys…) y eliges el artista o la canción.</p>
    <div class="actions"><button id="chAi">Ir a Presets</button></div>
    <div id="chMine"></div></div>

  <div class="card" id="tl-dur"><h3><span class="dot"></span>Duración por compases</h3>
    <div class="form"><label>BPM<input type="number" id="duB" value="${bpm0}"></label><label>Compases<input type="number" id="duC" value="64"></label></div>
    <p style="font-size:22px;font-weight:600;margin:12px 0 0" id="duV"></p><p class="hint">Útil para estructurar: un tema de 3 minutos a 140 BPM son unos 105 compases.</p></div>

  <div class="card" id="tl-stretch"><h3><span class="dot"></span>Cambiar de BPM</h3>
    <div class="form"><label>BPM original<input type="number" id="stA" value="90"></label><label>BPM nuevo<input type="number" id="stB" value="${bpm0}"></label></div>
    <div id="stOut" style="margin-top:10px"></div></div>
  </div>`;

  // presets propios: con IA y guardados en este dispositivo
  const PK = "makoyPresets", getP = () => { try { return JSON.parse(localStorage.getItem(PK) || "[]"); } catch { return []; } };
  const drawP = () => { const ps = getP(); $("#chMine").innerHTML = ps.length ? `<h4 style="margin:18px 0 6px">Mis presets</h4><div class="list">${ps.map((x, i) => `<div class="lrow"><span class="grow"><b style="font-weight:600">${esc(x.t)}</b><br><small class="meta">${esc(x.at)}</small></span><button class="ghost" data-pv="${i}" style="min-height:32px;padding:5px 10px">Ver</button><button class="x" data-pd="${i}">✕</button></div>`).join("")}</div>` : "";
    $("#chMine").querySelectorAll("[data-pv]").forEach(b => b.onclick = () => { const x = getP()[+b.dataset.pv]; const m = modal(`<h3 style="margin:0 0 10px">${esc(x.t)}</h3><div class="ia-out">${typeof iaFmt === "function" ? iaFmt(x.txt) : esc(x.txt)}</div><div class="actions"><button class="ghost" id="pvC">Copiar</button></div>`); m.querySelector("#pvC").onclick = () => { navigator.clipboard?.writeText(x.txt); toast("Copiado"); }; });
    $("#chMine").querySelectorAll("[data-pd]").forEach(b => b.onclick = () => { const ps = getP(); ps.splice(+b.dataset.pd, 1); localStorage.setItem(PK, JSON.stringify(ps)); drawP(); }); };
  const saveP = (t, txt) => { const ps = getP(); ps.unshift({t, txt, at: new Date().toLocaleDateString("es-ES")}); try { localStorage.setItem(PK, JSON.stringify(ps.slice(0, 40))); } catch {} drawP(); toast("Preset guardado"); };
  $("#chSave").onclick = () => saveP($("#chS").selectedOptions[0].text + " · " + $("#chT").selectedOptions[0].text, [...document.querySelectorAll("#chOut li")].map((li, i) => `${i + 1}. ${li.innerText}`).join("\n"));
  $("#chAi").onclick = () => go("presets");
  drawP();

  // tap tempo
  let taps = [];
  const tap = () => { const t = performance.now(); taps = taps.filter(x => t - x < 3000).concat(t);
    if (taps.length > 1) { const iv = (taps.at(-1) - taps[0]) / (taps.length - 1), b = 60000 / iv; $("#tapV").textContent = b.toFixed(1); $("#tapH").textContent = `${(b / 2).toFixed(1)} · ${(b * 2).toFixed(1)}`; } };
  $("#tapB").onclick = tap;
  $("#tl-tap").addEventListener("keydown", e => { if (e.code === "Space") { e.preventDefault(); tap(); } });
  $("#tapR").onclick = () => { taps = []; $("#tapV").textContent = "—"; $("#tapH").textContent = "—"; };
  $("#tapUse").onclick = () => { const b = Math.round(+$("#tapV").textContent); if (!b) return toast("Toca unas cuantas veces primero");
    localStorage.setItem("bpm", b); ["#mtB", "#dlB", "#duB", "#stB"].forEach(s => { $(s).value = b; $(s).dispatchEvent(new Event("input")); }); toast(`${b} BPM en todas las herramientas`); };

  // metrónomo (programado con WebAudio para que no se desfase)
  let ctx, timer, next, beat = 0;
  const dots = () => { $("#mtDots").innerHTML = Array.from({length: +$("#mtS").value}, (_, i) => `<i data-b="${i}"></i>`).join(""); };
  dots(); $("#mtS").onchange = dots;
  $("#mtGo").onclick = () => {
    if (timer) { clearInterval(timer); timer = null; $("#mtGo").textContent = "▶︎ Empezar"; return; }
    ctx = ctx || new AudioContext(); ctx.resume(); next = ctx.currentTime + 0.05; beat = 0; $("#mtGo").textContent = "■ Parar";
    timer = setInterval(() => {
      const spb = 60 / Math.max(30, +$("#mtB").value), n = +$("#mtS").value;
      while (next < ctx.currentTime + 0.12) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = beat % n === 0 ? 1500 : 1000;
        g.gain.setValueAtTime(0.4, next); g.gain.exponentialRampToValueAtTime(0.001, next + 0.05); o.connect(g); g.connect(ctx.destination); o.start(next); o.stop(next + 0.06);
        const b = beat % n; setTimeout(() => $("#mtDots")?.querySelectorAll("i").forEach((d, k) => d.classList.toggle("on", k === b)), (next - ctx.currentTime) * 1000);
        next += spb; beat++;
      }
    }, 25);
  };

  // delays
  const dl = () => { const b = +$("#dlB").value || 120, q = 60000 / b;
    const rows = [["1/1", 4], ["1/2", 2], ["1/4", 1], ["1/8", .5], ["1/16", .25], ["1/32", .125], ["1/64", .0625]];
    $("#dlT").innerHTML = `<table class="tbl" style="min-width:420px"><tr><th>Nota</th><th>Normal</th><th>Puntillo</th><th>Tresillo</th><th>Hz (LFO)</th></tr>${rows.map(([n, f]) => `<tr><td>${n}</td><td>${(q * f).toFixed(1)} ms</td><td>${(q * f * 1.5).toFixed(1)} ms</td><td>${(q * f * 2 / 3).toFixed(1)} ms</td><td>${(1000 / (q * f)).toFixed(2)}</td></tr>`).join("")}</table>`; };
  $("#dlB").oninput = dl; dl();

  // transpositor + rueda camelot
  const tr = () => {
    const k = +$("#trK").value, mode = $("#trM").value, sh = +$("#trS").value, nk = ((k + sh) % 12 + 12) % 12;
    const cam = (pc, m) => (m === "maj" ? CAM_MAJ : CAM_MIN)[pc] + (m === "maj" ? "B" : "A");
    const rel = mode === "min" ? (k + 3) % 12 : (k + 9) % 12;
    $("#trOut").innerHTML = `<div class="kpi"><div><small>Original</small><strong>${NN[k]}${mode === "min" ? "m" : ""} · ${cam(k, mode)}</strong></div>
      <div><small>${sh > 0 ? "+" : ""}${sh} semitonos</small><strong>${NN[nk]}${mode === "min" ? "m" : ""} · ${cam(nk, mode)}</strong></div>
      <div><small>Relativa</small><strong>${NN[rel]}${mode === "min" ? "" : "m"} · ${cam(rel, mode === "min" ? "maj" : "min")}</strong></div></div>
      <p class="hint">En FL Studio: Pitch del canal o el knob de transposición del sampler, ${sh} semitonos. Con +/−2 suele sonar natural; más allá, mejor stretch con formantes.</p>`;
    const cur = cam(nk, mode), num = parseInt(cur), ok = new Set([cur, `${(num % 12) + 1}${cur.slice(-1)}`, `${((num + 10) % 12) + 1}${cur.slice(-1)}`, `${num}${cur.endsWith("A") ? "B" : "A"}`]);
    let g = "";
    for (let i = 1; i <= 12; i++) {
      const a = (i - 1) * 30 - 90, rad = a * Math.PI / 180;
      for (const [ring, L, r0, r1] of [["B", "B", 72, 104], ["A", "A", 40, 72]]) {
        const id = `${i}${L}`, a0 = (a - 15) * Math.PI / 180, a1 = (a + 15) * Math.PI / 180;
        const p = (r, t) => `${(r * Math.cos(t)).toFixed(1)},${(r * Math.sin(t)).toFixed(1)}`;
        g += `<path d="M${p(r0, a0)} L${p(r1, a0)} A${r1} ${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0} ${r0} 0 0 0 ${p(r0, a0)}" fill="${id === cur ? "var(--accent)" : ok.has(id) ? "var(--tint)" : "var(--soft)"}" stroke="var(--card)" stroke-width="1.5"/>`;
        const rm = (r0 + r1) / 2; g += `<text x="${(rm * Math.cos(rad)).toFixed(1)}" y="${(rm * Math.sin(rad) + 3.5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${id === cur ? "#fff" : "var(--ink)"}">${id}</text>`;
      }
    }
    $("#wheel").innerHTML = g + `<text x="0" y="4" text-anchor="middle" font-size="11" fill="var(--mute)">Camelot</text>`;
  };
  ["#trK", "#trM", "#trS"].forEach(s => $(s).oninput = tr); tr();

  // frecuencias
  const fq = () => { const midi = (+$("#fqO").value + 1) * 12 + +$("#fqN").value, f = +$("#fqA").value * Math.pow(2, (midi - 69) / 12);
    $("#fqV").textContent = f.toFixed(2) + " Hz"; $("#fqM").textContent = midi; return f; };
  ["#fqN", "#fqO", "#fqA"].forEach(s => $(s).oninput = fq); fq();
  $("#fqH").oninput = () => { const h = +$("#fqH").value; if (!h) return $("#fqHo").textContent = "";
    const m = 69 + 12 * Math.log2(h / +$("#fqA").value), r = Math.round(m), c = Math.round((m - r) * 100);
    $("#fqHo").textContent = `${h} Hz ≈ ${NN[(r % 12 + 12) % 12]}${Math.floor(r / 12) - 1} (${c >= 0 ? "+" : ""}${c} cents)`; };
  $("#fqPlay").onclick = () => { ctx = ctx || new AudioContext(); const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = fq();
    g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.2);
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 1.3); };

  // afinador: autocorrelación sobre el micro (sin enviar nada al servidor)
  let tuStream, tuRaf, tuCtx;
  const tuStop = () => { clearTimeout(tuRaf); tuStream?.getTracks().forEach(t => t.stop()); tuStream = null; tuCtx?.close(); tuCtx = null;
    $("#tuGo").textContent = "Activar micro"; };
  $("#tuGo").onclick = async () => {
    if (tuStream) return tuStop();
    if (!navigator.mediaDevices?.getUserMedia) return $("#tuMsg").textContent = window.isSecureContext ? "Este navegador no deja usar el micro." :
      "El micro solo funciona con conexión segura: abre Makoy en el Mac (localhost) o con el enlace https de fuera de casa.";
    try { tuStream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}}); }
    catch { return $("#tuMsg").textContent = "No hay permiso para el micro. Actívalo en los ajustes del navegador."; }
    tuCtx = new AudioContext(); const an = tuCtx.createAnalyser(); an.fftSize = 4096;
    tuCtx.createMediaStreamSource(tuStream).connect(an);
    const buf = new Float32Array(an.fftSize), sr = tuCtx.sampleRate; let smooth = 0;
    $("#tuGo").textContent = "■ Parar"; $("#tuMsg").textContent = "Escuchando…";
    const loop = () => {
      if (!document.body.contains($("#tuGo")) || $("#tl-tuner").offsetParent === null) return tuStop();
      an.getFloatTimeDomainData(buf);
      const f = detectPitch(buf, sr);
      if (f) {
        smooth = smooth && Math.abs(f - smooth) / smooth < 0.06 ? smooth * 0.7 + f * 0.3 : f;
        const A = +$("#fqA").value || 440, m = 69 + 12 * Math.log2(smooth / A), r = Math.round(m), c = Math.round((m - r) * 100);
        $("#tuN").textContent = NN[(r % 12 + 12) % 12] + (Math.floor(r / 12) - 1);
        $("#tuH").textContent = smooth.toFixed(1) + " Hz";
        $("#tuC").textContent = (c > 0 ? "+" : "") + c + " cents";
        const i = $("#tuI"); i.style.left = (50 + c) + "%"; i.classList.toggle("ok", Math.abs(c) <= 5);
      }
      tuRaf = setTimeout(loop, 70);
    };
    loop();
  };

  videoEditor($("#tl-video"));

  // cadenas de efectos
  const chain = () => { const st = CHAIN_STYLES[$("#chS").value], ty = $("#chT").value, steps = CHAIN_BUILD[ty](st);
    $("#chRef").textContent = st.ref;
    $("#chOut").innerHTML = steps.map(([pl, what, set]) => `<li><b>${esc(pl)}</b><span>${esc(what)}</span><small>${esc(set)}</small></li>`).join(""); };
  $("#chS").onchange = $("#chT").onchange = chain; chain();
  $("#chCopy").onclick = () => { const st = CHAIN_STYLES[$("#chS").value], ty = $("#chT").selectedOptions[0].textContent;
    const txt = `${ty} · ${st.label}\n` + CHAIN_BUILD[$("#chT").value](st).map(([pl, w, se], i) => `${i + 1}. ${pl}: ${w}. ${se}`).join("\n");
    navigator.clipboard.writeText(txt).then(() => toast("Cadena copiada")).catch(() => toast("No se pudo copiar")); };

  // duración
  const du = () => { const s = (+$("#duC").value || 0) * 4 * 60 / (+$("#duB").value || 120); $("#duV").textContent = `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")} min`; };
  ["#duB", "#duC"].forEach(s => $(s).oninput = du); du();

  // stretch
  const st = () => { const a = +$("#stA").value, b = +$("#stB").value; if (!a || !b) return;
    const ratio = b / a, semis = 12 * Math.log2(ratio);
    $("#stOut").innerHTML = `<div class="kpi"><div><small>Velocidad</small><strong>${(ratio * 100).toFixed(1)} %</strong></div><div><small>Si solo cambias velocidad, el tono sube</small><strong>${semis > 0 ? "+" : ""}${semis.toFixed(2)} st</strong></div></div>
      <p class="hint">${Math.abs(semis) < 1 ? "Cambio pequeño: un stretch normal no se notará." : "Cambio grande: en FL usa Stretch en el canal o NewTime para no tocar el tono, o asume el cambio de tono como efecto (estilo sped up / slowed)."}${Math.abs(b / a - 2) < 0.05 || Math.abs(b / a - 0.5) < 0.05 ? " Ojo: es el doble o la mitad; quizá ni necesites cambiarlo, solo cambia la sensación." : ""}</p>`; };
  ["#stA", "#stB"].forEach(s => $(s).oninput = st); st();
};

/* ================= cocina: temporizadores y conversor ================= */
const TIMERS = [];
MODULES.cocina = async el => {
  const st = await settings();
  el.innerHTML = `<div class="tools">
    <div class="card"><h3><span class="dot"></span>Temporizadores</h3><p class="meta">Puedes tener varios a la vez (arroz, horno, pasta…). Suenan aunque cambies de pestaña.</p>
      <div class="chordrow" id="tmQuick">${[["Pasta", 10], ["Arroz", 18], ["Huevo duro", 10], ["Lentejas", 35], ["Horno pollo", 45], ["Merluza", 15]].map(([n, m]) => `<button class="ghost" data-n="${n}" data-m="${m}" style="padding:6px 14px">${n} · ${m}′</button>`).join("")}</div>
      <div class="form"><label>Nombre<input id="tmN" placeholder="ej. Salsa"></label><label>Minutos<input id="tmM" type="number" value="5"></label></div>
      <div class="actions"><button id="tmAdd">Empezar</button></div><div id="tmList" class="list" style="margin-top:12px"></div></div>
    <div class="card"><h3><span class="dot"></span>Conversor de recetas</h3>
      <div class="form"><label class="wide">Receta<select id="cvR">${RECIPES.map(r => `<option value="${r.id}">${esc(r.n)}</option>`).join("")}</select></label>
        <label>Comensales<input id="cvP" type="number" value="${st.comensales || 3}" min="1" max="20"></label></div>
      <div id="cvOut" style="margin-top:10px"></div></div>
    <div class="card"><h3><span class="dot"></span>Equivalencias sin báscula</h3><table class="tbl"><tr><th>Ingrediente</th><th>1 vaso (200 ml)</th><th>1 cucharada</th></tr>
      ${[["Arroz", "≈ 190 g", "≈ 15 g"], ["Lentejas / garbanzos secos", "≈ 190 g", "≈ 14 g"], ["Harina", "≈ 120 g", "≈ 10 g"], ["Azúcar", "≈ 180 g", "≈ 15 g"], ["Avena", "≈ 90 g", "≈ 7 g"], ["Aceite", "≈ 180 g", "≈ 13 g"], ["Pasta corta", "≈ 80 g", "—"], ["Leche / agua", "200 g", "15 g"]].map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>
      <p class="hint">Aproximado: depende de cuánto llenes el vaso. Para ganar masa, una ración de arroz de unos 100 g en crudo por persona va bien.</p></div></div>`;
  const cv = () => { const r = RECIPES.find(x => x.id === $("#cvR").value), n = +$("#cvP").value || 3, f = n / 3;
    $("#cvOut").innerHTML = `<p class="meta">${r.t} min · ~${r.p} g de proteína por ración (aprox.)</p><ul style="margin:6px 0 0;padding-left:18px">${r.ing.map(([nm, q, u]) => `<li>${esc(nm)}: ${fmtQty(q * f, u)}</li>`).join("")}</ul>
      <div class="actions"><button class="ghost" id="cvSee">Ver pasos</button><button class="ghost" id="cvT">Temporizador de ${r.t}′</button></div>`;
    $("#cvSee").onclick = () => showRecipe(r.id); $("#cvT").onclick = () => startTimer(r.n, r.t); };
  ["#cvR", "#cvP"].forEach(s => $(s).oninput = cv); cv();
  el.querySelectorAll("#tmQuick [data-n]").forEach(b => b.onclick = () => startTimer(b.dataset.n, +b.dataset.m));
  $("#tmAdd").onclick = () => startTimer($("#tmN").value || "Temporizador", +$("#tmM").value || 5);
  renderTimers();
};
function startTimer(name, min) {
  TIMERS.push({name, end: Date.now() + min * 60000, id: Math.random()}); toast(`${name}: ${min} min`);
  if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
  renderTimers();
}
function renderTimers() {
  const box = $("#tmList"); if (!box) return;
  box.innerHTML = TIMERS.map(t => { const s = Math.max(0, Math.round((t.end - Date.now()) / 1000));
    return `<div class="lrow"><span class="grow"><b style="font-weight:500">${esc(t.name)}</b></span><b style="font-size:20px;font-variant-numeric:tabular-nums;${s === 0 ? "color:var(--err)" : ""}">${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}</b><button class="x" data-tx="${t.id}">✕</button></div>`; }).join("") || '<div class="lrow"><span class="meta">Sin temporizadores.</span></div>';
  box.querySelectorAll("[data-tx]").forEach(b => b.onclick = () => { TIMERS.splice(TIMERS.findIndex(t => t.id == b.dataset.tx), 1); renderTimers(); });
}
setInterval(() => {
  TIMERS.forEach(t => { if (!t.rang && Date.now() >= t.end) { t.rang = true; beep(); toast(`⏰ ${t.name}: ¡listo!`, 8000);
    try { if (Notification.permission === "granted") new Notification("Makoy", {body: `${t.name}: ¡listo!`}); } catch {} } });
  if (TIMERS.length) renderTimers();
}, 1000);
function beep() { try { const c = new AudioContext(); [0, .35, .7].forEach(d => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880;
  g.gain.setValueAtTime(.3, c.currentTime + d); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + d + .3); o.connect(g); g.connect(c.destination); o.start(c.currentTime + d); o.stop(c.currentTime + d + .3); }); } catch {} }
function showRecipe(id) {
  const r = RECIPES.find(x => x.id === id); if (!r) return;
  modal(`<h3 style="margin:0">${esc(r.n)}</h3><p class="meta">${r.t} min · para 3 · ~${r.p} g de proteína por ración (aprox.)</p>
    <h4 style="margin:14px 0 6px">Ingredientes</h4><ul style="margin:0;padding-left:18px">${r.ing.map(([nm, q, u]) => `<li>${esc(nm)}: ${fmtQty(q, u)}</li>`).join("")}</ul>
    <h4 style="margin:14px 0 6px">Pasos</h4><ol style="margin:0;padding-left:18px">${r.pasos.map(p => `<li style="margin:5px 0">${esc(p)}</li>`).join("")}</ol>`);
}

/* ================= notas rápidas ================= */
MODULES.notas = async el => {
  const notas = (await DB.list("notas")).sort((a, b) => (b.fijada ? 1 : 0) - (a.fijada ? 1 : 0) || b.creado.localeCompare(a.creado));
  const cats = ["Idea de tema", "Letra", "Pendiente", "Compra", "Otra"];
  el.innerHTML = `<div class="card"><textarea id="nT" placeholder="Escribe una idea, una letra, algo que no se te puede olvidar…" style="width:100%;min-height:90px;padding:12px"></textarea>
    <div class="actions" style="align-items:center"><select id="nC" style="padding:9px 12px">${cats.map(c => `<option>${c}</option>`).join("")}</select><button id="nAdd">Guardar nota</button>
    <span class="meta">⌘ + Intro para guardar</span></div></div>
    <div class="chordrow" id="nF" style="margin:14px 0"><span data-f="" class="on">Todas</span>${cats.map(c => `<span data-f="${c}">${c}</span>`).join("")}</div>
    <div class="notes">${notas.map(n => `<div class="note ${n.hecha ? "done" : ""}" data-c="${esc(n.cat)}"><small>${esc(n.cat)} · ${fmtDate(n.creado.slice(0, 10))}${n.fijada ? " · 📌" : ""}</small>
      <p>${esc(n.texto)}</p><div class="actions" style="margin-top:6px"><button class="x" data-pin="${n.id}">${n.fijada ? "Desfijar" : "Fijar"}</button><button class="x" data-done="${n.id}">${n.hecha ? "Reabrir" : "Hecha"}</button><button class="x" data-dn="${n.id}">Borrar</button></div></div>`).join("") || '<p class="meta">Aún no hay notas.</p>'}</div>`;
  const reload = () => MODULES.notas(el);
  const add = async () => { const t = $("#nT").value.trim(); if (!t) return; await DB.add("notas", {texto: t, cat: $("#nC").value}); reload(); };
  $("#nAdd").onclick = add; $("#nT").onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) add(); };
  el.querySelectorAll("#nF span").forEach(s => s.onclick = () => { el.querySelectorAll("#nF span").forEach(x => x.classList.toggle("on", x === s));
    el.querySelectorAll(".note").forEach(n => n.hidden = s.dataset.f && n.dataset.c !== s.dataset.f); });
  const upd = (id, o) => DB.put("notas", id, o).then(reload);
  el.querySelectorAll("[data-pin]").forEach(b => b.onclick = () => upd(b.dataset.pin, {fijada: !notas.find(n => n.id === b.dataset.pin).fijada}));
  el.querySelectorAll("[data-done]").forEach(b => b.onclick = () => upd(b.dataset.done, {hecha: !notas.find(n => n.id === b.dataset.done).hecha}));
  el.querySelectorAll("[data-dn]").forEach(b => b.onclick = async () => { if (confirm("¿Borrar esta nota?")) { await DB.del("notas", b.dataset.dn); reload(); } });
};

/* ---------- Presets (Música › Presets) ---------- */
{
/* Presets: «Mis plugins» (lo que tienes instalado) + presets con IA inspirados en un artista o canción, usando solo esos plugins */
const PLUGINS = {
  "FL Studio (incluidos)": ["Fruity Parametric EQ 2", "Fruity Limiter", "Fruity Compressor", "Maximus", "Fruity Reeverb 2", "Fruity Delay 3", "Pitcher", "Newtone", "Gross Beat", "Soundgoodizer", "Fruity Blood Overdrive", "Fruity Fast Dist", "Fruity Stereo Shaper", "Vintage Chorus", "Transient Processor", "Frequency Splitter"],
  "Antares Auto-Tune": ["Auto-Tune Pro", "Auto-Tune Pro 11", "Auto-Tune Artist", "Auto-Tune Access", "Auto-Tune EFX+", "Auto-Tune Hybrid", "Harmony Engine"],
  "UAD": ["Auto-Tune Realtime", "1176 Classic Limiter", "Teletronix LA-2A", "Pultec EQP-1A", "Neve 1073", "API Vision Channel", "SSL 4000 E Channel", "Fairchild 670", "Ampex ATR-102", "Studer A800", "EMT 140 Plate", "Capitol Chambers", "Galaxy Tape Echo", "Lexicon 224", "Oxide Tape", "Pure Plate", "Verve Analog Machines", "Hitsville EQ"],
  "Waves": ["CLA-76", "CLA-2A", "CLA Vocals", "RVox", "RCompressor", "Renaissance EQ", "SSL E-Channel", "SSL G-Master Buss", "H-Delay", "H-Reverb", "R-Verb", "Vocal Rider", "OVox", "Waves Tune Real-Time", "DeEsser", "Abbey Road Chambers", "J37 Tape", "Kramer Master Tape", "L2 Ultramaximizer", "Doubler", "PuigTec EQP1A", "Scheps Omni Channel", "Sibilance", "Clarity Vx"],
  "FabFilter": ["Pro-Q 3", "Pro-Q 4", "Pro-C 2", "Pro-L 2", "Pro-R 2", "Pro-DS", "Pro-MB", "Saturn 2", "Timeless 3", "Volcano 3", "Pro-G", "Simplon"],
  "Soundtoys": ["Decapitator", "EchoBoy", "EchoBoy Jr", "Little AlterBoy", "Crystallizer", "MicroShift", "PrimalTap", "Radiator", "Devil-Loc", "FilterFreak", "PanMan", "Tremolator", "Little Plate", "SuperPlate", "Sie-Q", "Effect Rack"],
  "Valhalla": ["VintageVerb", "Supermassive", "Room", "Plate", "Delay", "Shimmer", "FreqEcho", "SpaceModulator"],
  "iZotope": ["Ozone", "Nectar", "Neutron", "RX", "Vinyl", "Trash"],
  "Xfer / Kilohearts / otros": ["OTT", "Serum FX", "Kilohearts Snap Heap", "Soothe2", "Trackspacer", "Portal", "ShaperBox", "Gullfoss", "Saturation Knob", "Black Box HG-2", "Slate VMR"],
  "Arturia": ["Analog Lab V", "Comp FET-76", "Pre 1973", "Rev PLATE-140", "Delay TAPE-201", "Tape MELLO-FI"],
};
const PRK = "makoyPresets", PLK = "makoyPlugins";
const lee = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch { return d; } };
const guarda = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { toast("No se ha podido guardar en este dispositivo"); return false; } };
const misPlugins = () => lee(PLK, {sel: PLUGINS["FL Studio (incluidos)"].slice(), otros: ""});

MODULES.presets = async el => {
  const mp = misPlugins();
  const total = () => misPlugins().sel.length + misPlugins().otros.split(",").filter(x => x.trim()).length;
  el.innerHTML = `<div class="card"><h3 style="margin:0 0 4px">Crear un preset</h3>
      <p class="meta" style="margin:0 0 12px">Inspirado en un artista o una canción y hecho solo con <b>tus plugins</b>. Es un punto de partida para acercarte a ese sonido, no la cadena real de ese artista: ajústalo de oído.</p>
      <div class="form">
        <label>Artista de referencia<input id="pzA" maxlength="60" placeholder="ej. Yung Lean, Ken Carson, Rosalía"></label>
        <label>Canción (opcional)<input id="pzC" maxlength="80" placeholder="ej. Ginseng Strip 2002"></label>
        <label>Para<select id="pzT"><option>Voz principal</option><option>Coros / adlibs</option><option>Voz con autotune</option><option>808 / bajo</option><option>Melodía / pad</option><option>Drums</option><option>Bus de voces</option><option>Máster</option></select></label>
        <label>Qué buscas (opcional)<input id="pzD" maxlength="120" placeholder="ej. más aire, voz lejana, autotune duro"></label>
        <label>Tonalidad (opcional)<input id="pzK" maxlength="12" placeholder="ej. F# menor"></label>
        <label>BPM (opcional)<input id="pzB" type="number" min="40" max="300" placeholder="ej. 140" value="${+localStorage.getItem("bpm") || ""}"></label>
      </div>
      <p class="meta" id="pzUsa" style="margin:10px 0 0"></p>
      <div class="actions"><button id="pzGo">Crear con IA</button><button class="ghost" id="pzPl">Mis plugins</button></div></div>
    <div class="card"><div style="display:flex;align-items:center;gap:8px"><h3 style="margin:0" class="grow">Mis presets</h3><input id="pzF" placeholder="Buscar…" style="max-width:160px"></div><div id="pzL" style="margin-top:10px"></div></div>
    <div class="card" id="pzPlugins"></div>`;

  const usa = () => { $("#pzUsa").textContent = `Usará tus ${total()} plugins marcados.`; };
  const pintaPlugins = () => { const m = misPlugins();
    $("#pzPlugins").innerHTML = `<h3 style="margin:0 0 4px">Mis plugins</h3><p class="meta" style="margin:0 0 10px">Marca los que tienes instalados: los presets solo usarán estos. Se guarda en este dispositivo.</p>
      ${Object.entries(PLUGINS).map(([marca, ps]) => { const n = ps.filter(p => m.sel.includes(p)).length;
        return `<details class="pz-g" ${n ? "open" : ""}><summary><b>${esc(marca)}</b><small class="meta">${n ? n + " marcados" : "ninguno"}</small></summary>
          <div class="pz-acts"><button class="ghost sm" data-all="${esc(marca)}">Marcar todos</button><button class="ghost sm" data-none="${esc(marca)}">Ninguno</button></div>
          <div class="pz-list">${ps.map(p => `<label class="pz-it"><input type="checkbox" value="${esc(p)}" ${m.sel.includes(p) ? "checked" : ""}><span>${esc(p)}</span></label>`).join("")}</div></details>`; }).join("")}
      <label style="display:block;margin-top:12px">Otros plugins que tengas (separados por comas)<input id="pzO" value="${esc(m.otros)}" placeholder="ej. Melodyne, Ableton Echo, RC-20" style="width:100%"></label>`;
    const save = () => { const sel = [...$("#pzPlugins").querySelectorAll("input[type=checkbox]:checked")].map(i => i.value);
      if (guarda(PLK, {sel, otros: $("#pzO").value})) { usa(); $("#pzPlugins").querySelectorAll(".pz-g").forEach(g => { const k = g.querySelectorAll("input:checked").length; g.querySelector("summary small").textContent = k ? k + " marcados" : "ninguno"; }); } };
    $("#pzPlugins").querySelectorAll("input[type=checkbox]").forEach(i => i.onchange = save);
    $("#pzO").onchange = save;
    $("#pzPlugins").querySelectorAll("[data-all],[data-none]").forEach(b => b.onclick = () => { const g = b.closest(".pz-g"); g.querySelectorAll("input[type=checkbox]").forEach(i => i.checked = !!b.dataset.all); save(); }); };

  const pintaLista = () => { const q = ($("#pzF").value || "").toLowerCase(), ps = lee(PRK, []).map((x, i) => ({...x, i})).filter(x => !q || (x.t + " " + (x.artista || "") + " " + (x.cancion || "")).toLowerCase().includes(q));
    $("#pzL").innerHTML = ps.length ? `<div class="list">${ps.map(x => `<div class="lrow"><span class="grow" style="min-width:0"><b>${esc(x.t)}</b><br><small class="meta">${esc([x.para, x.at].filter(Boolean).join(" · "))}</small></span>
      <button class="ghost sm" data-v="${x.i}">Ver</button><button class="ghost sm" data-d="${x.i}" aria-label="Borrar preset">✕</button></div>`).join("")}</div>`
      : `<p class="meta" style="margin:0">${q ? "Ningún preset coincide." : "Aún no has guardado ninguno. Crea uno arriba."}</p>`;
    $("#pzL").querySelectorAll("[data-v]").forEach(b => b.onclick = () => { const x = lee(PRK, [])[+b.dataset.v]; if (!x) return;
      const m = modal(`<h3 style="margin:0 0 4px">${esc(x.t)}</h3>${x.plugins ? `<p class="meta" style="margin:0 0 10px">Con: ${esc(x.plugins)}</p>` : ""}<div class="ia-out">${typeof iaFmt === "function" ? iaFmt(x.txt) : esc(x.txt)}</div><div class="actions"><button class="ghost" id="pvC">Copiar</button></div>`);
      m.querySelector("#pvC").onclick = () => navigator.clipboard?.writeText(x.txt).then(() => toast("Copiado"), () => toast("No se ha podido copiar")); });
    $("#pzL").querySelectorAll("[data-d]").forEach(b => b.onclick = () => { const all = lee(PRK, []), x = all[+b.dataset.d]; if (!x) return;
      all.splice(+b.dataset.d, 1); guarda(PRK, all); pintaLista();
      const vuelve = () => { const a = lee(PRK, []); a.splice(Math.min(+b.dataset.d, a.length), 0, x); guarda(PRK, a); pintaLista(); };
      typeof toastUndo === "function" ? toastUndo("Preset borrado", vuelve) : toast("Preset borrado"); }); };

  $("#pzF").oninput = pintaLista;
  $("#pzPl").onclick = () => $("#pzPlugins").scrollIntoView({behavior: "smooth"});
  $("#pzGo").onclick = () => {
    const a = $("#pzA").value.trim(), c = $("#pzC").value.trim(), para = $("#pzT").value, d = $("#pzD").value.trim(), k = $("#pzK").value.trim(), bpm = $("#pzB").value;
    if (!a && !c) return toast("Escribe un artista o una canción de referencia");
    const m = misPlugins(), lista = [...m.sel, ...m.otros.split(",").map(x => x.trim()).filter(Boolean)];
    if (!lista.length) return toast("Marca primero los plugins que tienes");
    const ref = [a && `del artista ${a}`, c && `de la canción «${c}»`].filter(Boolean).join(", en concreto ");
    const t = `${c ? c + (a ? " · " + a : "") : a} · ${para}`;
    iaSheet("Preset: " + t,
      `Crea un preset/cadena de efectos para ${para} inspirado en el sonido ${ref}${d ? `. Lo que busco: ${d}` : ""}${k ? `. Tonalidad: ${k}` : ""}${bpm ? `. Tempo: ${bpm} BPM (da delays y pre-delays en ms y en notas)` : ""}.
Usa SOLO estos plugins, que son los que tengo instalados; no menciones ninguno más: ${lista.join(", ")}.
Primero, en una línea, qué caracteriza ese sonido. Después la cadena en orden: para cada plugin, nombre exacto y valores concretos (Hz, dB, ms, ratio, attack/release, mix %, retune speed y humanize si hay autotune). Si un paso ideal necesita un plugin que no tengo, resuélvelo con uno de mi lista y dilo. Termina con 2 consejos de oído. Aclara al final que es una aproximación, no la cadena real del artista. Sin introducción.`,
      {useLabel: "Guardar preset", onUse: txt => { const all = lee(PRK, []); all.unshift({t, txt, para, artista: a, cancion: c, plugins: lista.slice(0, 40).join(", "), at: new Date().toLocaleDateString("es-ES")});
        if (guarda(PRK, all.slice(0, 80))) { pintaLista(); toast("Preset guardado en Mis presets"); } }});
  };
  usa(); pintaPlugins(); pintaLista();
};
}
