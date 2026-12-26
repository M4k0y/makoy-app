const JOB_STATES = ["Preparando", "Enviada", "Entrevista", "Oferta", "Sin respuesta", "Rechazada"];
BUSINESS.empleo = el => crudBoard(el, {
  c: "candidaturas", addLabel: "Nueva candidatura", groupBy: "estado", groups: JOB_STATES,
  intro: "Apunta cada candidatura. Por defecto te propongo volver a escribir a los 7 días si no contestan; te saldrá en Inicio.",
  sort: (a, b) => (b.fecha || "").localeCompare(a.fecha || ""),
  fields: [
    {k: "empresa", label: "Empresa"}, {k: "puesto", label: "Puesto"}, {k: "lugar", label: "Lugar"},
    {k: "estado", label: "Estado", type: "select", options: JOB_STATES},
    {k: "via", label: "Dónde la viste (InfoJobs, en persona…)"}, {k: "enlace", label: "Enlace de la oferta", type: "url"},
    {k: "fecha", label: "Fecha de envío", type: "date"}, {k: "seguimiento", label: "Volver a escribir el", type: "date"},
    {k: "contacto", label: "Contacto (nombre, email o teléfono)"}, {k: "notas", label: "Notas", type: "textarea"},
  ],
  defaults: () => ({estado: "Enviada", fecha: today(), seguimiento: addDays(today(), 7)}),
  card: c => `<b>${esc(c.empresa || "—")}</b><small>${esc([c.puesto, c.lugar].filter(Boolean).join(" · "))}</small>${c.seguimiento && ["Enviada", "Entrevista"].includes(c.estado) ? `<small>Seguimiento: ${dueTag(c.seguimiento)}</small>` : ""}`,
});

/* --- ruta para dejar el CV en persona: flujo paso a paso; cada visita se guarda en candidaturas --- */
const RUTA_KEY = "makoy-ruta-cv-v2";
// h: franja recomendada (hora decimal). Tarde: supermercados primero, tiendas y bares al final.
const RUTA_DEF = window.PERFIL?.ruta_cv || [];  // tus sitios: «ruta_cv» en ~/Documents/Makoy/perfil.json
const rutaHora = x => `${Math.floor(x)}:${String(Math.round(x % 1 * 60)).padStart(2, "0")}`;
const rutaMapa = s => `https://maps.apple.com/?q=${encodeURIComponent(s.n + " " + (s.d.includes("·") ? s.d.split("·")[0] : s.d) + " " + (window.PERFIL?.ruta_cv_zona || window.PERFIL?.ciudad || ""))}`;
const RUTA_RES = [
  ["dejado", "Dejé el CV", "Enviada"], ["volver", "Volver otro día", "Preparando"],
  ["no", "No cogen gente", "Rechazada"], ["salto", "Me lo salto", null],
];
const rutaLoad = () => { try { return JSON.parse(localStorage.getItem(RUTA_KEY)) || {}; } catch (e) { return {}; } };
const rutaSave = s => { try { localStorage.setItem(RUTA_KEY, JSON.stringify(s)); } catch (e) {} };

BUSINESS.ruta = async el => {
  const st = {fecha: today(), paso: "inicio", i: 0, hechos: {}, ...rutaLoad()};
  if (st.fecha !== today()) Object.assign(st, {fecha: today(), paso: "inicio", i: 0, hechos: {}});
  const stops = RUTA_DEF, done = Object.keys(st.hechos).length;
  const go = (o) => { Object.assign(st, o); rutaSave(st); BUSINESS.ruta(el); };
  const bar = `<div style="height:6px;border-radius:9px;background:var(--line,#ddd);overflow:hidden;margin:10px 0 16px"><div style="height:100%;width:${Math.round(done / stops.length * 100)}%;background:var(--accent,#0a6e8a);transition:width .3s"></div></div>`;
  const head = `<p class="meta">${done} de ${stops.length} sitios · ${fmtDate(st.fecha)}</p>${bar}`;

  if (st.paso === "inicio") {
    const hh = new Date().getHours() + new Date().getMinutes() / 60, sig = stops.find((x, k) => !st.hechos[k] && hh < x.h[1]);
    const ahora = hh >= 20.5 ? "Hoy ya está: inscríbete esta noche en las webs de Mercadona y Lidl y en ETT de Vigo." : sig ? `Ahora toca: <b>${esc(sig.n)}</b> (${rutaHora(sig.h[0])}–${rutaHora(sig.h[1])})` : "";
    el.innerHTML = `<div class="card"><h3 style="margin:0 0 6px">Ruta para dejar el CV</h3>${head}${ahora ? `<p style="background:#0a6e8a;color:#fff;font-size:1.05rem;border-radius:12px;padding:12px">${ahora}</p>` : ""}
      <p>Antes de salir:</p>
      ${[`15 copias de ${esc(window.PERFIL?.cv_archivo || "tu CV")} en una funda (sin impresora: copistería del centro, cierran ~20:00)`, "DNI, boli y móvil cargado con sonido (coge los números desconocidos)", "Ropa limpia y sencilla, sin gorra ni cascos", "Repasa «Qué decir» dos veces en voz alta"].map((x, k) =>
        `<label style="display:flex;gap:10px;align-items:center;margin:8px 0"><input type="checkbox" id="rp${k}" ${st["rp" + k] ? "checked" : ""}> ${esc(x)}</label>`).join("")}
      <div class="actions"><button id="rgo">${done ? "Seguir la ruta" : "Empezar"}</button><button class="ghost" id="rguion">Qué decir</button>${done ? `<button class="ghost" id="rreset">Empezar de cero</button>` : ""}</div></div>`;
    el.querySelectorAll("[id^=rp]").forEach(c => c.onchange = () => { st[c.id] = c.checked; rutaSave(st); });
    el.querySelector("#rgo").onclick = () => go({paso: "parada"});
    el.querySelector("#rguion").onclick = () => go({paso: "guion"});
    const r = el.querySelector("#rreset"); if (r) r.onclick = () => go({i: 0, hechos: {}});
    return;
  }
  if (st.paso === "guion") {
    el.innerHTML = `<div class="card"><h3 style="margin:0 0 10px">Qué decir</h3>
      <p class="meta">1 · Al entrar</p><p>«Hola, buenas. ¿Está el encargado o quien lleva el personal?»</p>
      <p class="meta" style="margin-top:12px">2 · Con el encargado (20 segundos)</p><p>«Soy ${esc(window.PERFIL?.nombre || "")}${window.PERFIL?.edad ? `, tengo ${window.PERFIL.edad} años` : ""} y vivo aquí en ${esc(window.PERFIL?.ruta_cv_zona || window.PERFIL?.ciudad || "la zona")}. Busco trabajo para empezar ya: disponibilidad total, mañanas, tardes y fines de semana. No tengo experiencia en tienda, pero aprendo rápido y vivo a cinco minutos. Te dejo mi currículum.»</p>
      <p class="meta" style="margin-top:12px">3 · Para cerrar</p><p>«¿Cuándo puedo pasarme o llamaros para saber algo?» Y pregunta su nombre.</p>
      <h3 style="margin:18px 0 6px">Si te dicen…</h3>
      ${[["No estamos cogiendo", "«Vale, gracias. ¿Te lo puedo dejar por si sale algo para Navidad o para cubrir a alguien?»"],
        ["El encargado no está", "«¿Cómo se llama y a qué hora suele estar?» Apúntalo y vuelve tú."],
        ["Échalo por la web", "«Perfecto, lo hago hoy. ¿Me dices tu nombre para decir que hablé contigo?» Apunta la web y pásasela a Claude."],
        ["¿Tienes experiencia?", "«En tienda no, pero tengo el grado medio de sonido y he organizado eventos con mucha gente: estoy acostumbrado a trabajar rápido y de cara al público.»"],
        ["¿Vienes a hacer una prueba?", "«Sí, cuando me digáis.» Ese es tu sitio: ve sin falta y puntual."],
        ["¿Tienes coche o carnet?", "«No, pero vivo aquí al lado y vengo andando.»"],
        ["¿Cuánto te quedarías?", "«Busco algo estable; si es solo Navidad, también me vale.»"]].map(([q, r]) => `<p class="meta" style="margin:10px 0 0">«${q}»</p><p style="margin:2px 0">${r}</p>`).join("")}
      <p class="meta" style="margin-top:12px">Sonríe, mira a los ojos y sé breve. Nunca en caja con cola.</p>
      <div class="actions"><button id="rback">Volver</button></div></div>`;
    el.querySelector("#rback").onclick = () => go({paso: done ? "parada" : "inicio"});
    return;
  }
  const pend = stops.map((s, k) => k).filter(k => !st.hechos[k]);
  if (!pend.length) {
    const res = stops.map((s, k) => `<li>${esc(s.n)}: <b>${esc((RUTA_RES.find(r => r[0] === st.hechos[k]) || [])[1] || "")}</b></li>`).join("");
    el.innerHTML = `<div class="card"><h3 style="margin:0 0 6px">Ruta terminada</h3>${head}<ul>${res}</ul>
      <p class="meta">Todo está guardado en Candidaturas. Vuelve en 5–7 días a los que te dijeron «pásate».</p>
      <div class="actions"><button id="rEmpleo">Ver candidaturas</button><button class="ghost" id="rinicio">Inicio de la ruta</button></div></div>`;
    el.querySelector("#rEmpleo").onclick = () => { location.hash = "empleo/candidaturas"; };
    el.querySelector("#rinicio").onclick = () => go({paso: "inicio"});
    return;
  }
  const i = st.hechos[st.i] || st.i >= stops.length ? pend[0] : st.i, s = stops[i];
  el.innerHTML = `<div class="card"><p class="meta" style="margin:0">Parada ${i + 1} de ${stops.length}</p>${bar}
    <h3 style="margin:0 0 4px">${esc(s.n)}</h3><p class="meta" style="margin:0 0 10px">${rutaHora(s.h[0])}–${rutaHora(s.h[1])} · ${esc(s.d)}</p><p>${esc(s.t)}</p>
    <div class="actions"><a class="ghost" style="text-decoration:none;padding:8px 12px;border-radius:10px;background:var(--line,#eee);color:inherit" target="_blank" href="${rutaMapa(s)}">Cómo llegar</a></div>
    <label class="meta" for="rcont" style="display:block;margin-top:12px">¿A quién se lo diste? (opcional)</label><input id="rcont" placeholder="Nombre del encargado">
    <label class="meta" for="rnota" style="display:block;margin-top:8px">¿Qué te dijeron? (opcional)</label><input id="rnota" placeholder="Ej.: pásate el lunes">
    <div class="actions" style="flex-wrap:wrap">${RUTA_RES.map(r => `<button ${r[0] === "dejado" ? "" : 'class="ghost"'} data-r="${r[0]}">${r[1]}</button>`).join("")}</div>
    <div class="actions"><button class="ghost" id="rguion2">Qué decir</button><button class="ghost" id="rinicio2">Preparación</button></div></div>`;
  el.querySelector("#rguion2").onclick = () => go({paso: "guion", i});
  el.querySelector("#rinicio2").onclick = () => go({paso: "inicio", i});
  el.querySelectorAll("[data-r]").forEach(b => b.onclick = async () => {
    const r = RUTA_RES.find(x => x[0] === b.dataset.r), contacto = el.querySelector("#rcont").value.trim(), nota = el.querySelector("#rnota").value.trim();
    b.disabled = true;
    if (r[2] && s.cv !== false) {
      try {
        await DB.add("candidaturas", {empresa: s.n, puesto: "CV en persona", lugar: s.d, estado: r[2], via: "En persona",
          fecha: today(), seguimiento: r[0] === "no" ? "" : addDays(today(), r[0] === "volver" ? 3 : 7), contacto, notas: [r[1], nota].filter(Boolean).join(" · ")});
      } catch (e) { b.disabled = false; toast("No se ha podido guardar. Revisa que Makoy esté abierto y vuelve a pulsar."); return; }
    }
    st.hechos[i] = r[0]; toast(r[2] ? `${s.n}: guardado` : "Siguiente sitio");
    go({i: i + 1});
  });
};
