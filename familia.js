/* Sección Familia (abuelo, tío… y Álvaro). Pensada para el móvil: letra grande, botones grandes y todo a un toque.
   Inicio · Agenda · Medicinas · Compra · Tablón · Fotos · Teléfonos · Recetas */
const FAM = {
  api: (col, id) => "/api/familia/" + col + (id ? "/" + id : ""),
  hoy: () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); },
  fecha: (f, corto) => { if (!f) return ""; const t = new Date(f + "T12:00").toLocaleDateString("es-ES", corto ? {weekday: "short", day: "numeric", month: "short"} : {weekday: "long", day: "numeric", month: "long"}); return t.charAt(0).toUpperCase() + t.slice(1); },
  proxima: e => { if (!e.fecha) return null; if (e.anual !== "1") return e.fecha;
    const hoy = FAM.hoy(), y = +hoy.slice(0, 4), md = e.fecha.slice(5); return (y + "-" + md) >= hoy ? y + "-" + md : (y + 1) + "-" + md; },
  dias: f => Math.round((new Date(f + "T12:00") - new Date(FAM.hoy() + "T12:00")) / 864e5),
  cuando: n => n === 0 ? "Hoy" : n === 1 ? "Mañana" : n < 0 ? "Pasado" : n < 7 ? `En ${n} días` : n < 14 ? "La semana que viene" : `En ${n} días`,
  tomas: m => { try { return JSON.parse(m.tomas || "{}"); } catch { return {}; } },
  horas: m => (m.horas || "").split(/[,\s]+/).filter(h => /^\d{1,2}:\d{2}$/.test(h)).sort(),
  cargando: el => { el.innerHTML = '<div class="fam-load"><i></i><i></i><i></i></div>'; },
  error: (el, err, re) => { el.innerHTML = `<div class="fam-empty"><span>⚠️</span><b>No se ha podido cargar</b><p>${esc(err.message)}</p><button id="famRe">Reintentar</button></div>`; el.querySelector("#famRe").onclick = re; },
  vacio: (ico, t, p) => `<div class="fam-empty"><span>${ico}</span><b>${t}</b>${p ? `<p>${p}</p>` : ""}</div>`,
  cab: (t, sub, btn) => `<div class="fam-cab"><div class="grow"><h2>${t}</h2>${sub ? `<p>${sub}</p>` : ""}</div>${btn ? `<button class="fam-add" id="famAdd" aria-label="${esc(btn)}"><span aria-hidden="true">+</span>${esc(btn)}</button>` : ""}</div>`,
  // hoja con formulario: campos [clave, etiqueta, tipo, opciones]
  form: (titulo, campos, x, guardar, borrar) => {
    const m = modal(`<h3 class="fam-mt">${esc(titulo)}</h3><div class="fam-form">${campos.map(([k, l, t, o]) =>
      t === "area" ? `<label>${l}<textarea data-k="${k}" rows="${o || 4}">${esc(x?.[k] || "")}</textarea></label>`
      : t === "check" ? `<label class="fam-chk"><input type="checkbox" data-k="${k}" ${x?.[k] === "1" ? "checked" : ""}><span>${l}</span></label>`
      : t === "chips" ? `<div class="fam-lbl">${l}<div class="fam-chips">${o.map(v => `<button type="button" class="ghost fam-chip ${x?.[k] === v ? "on" : ""}" data-chip="${k}" data-v="${esc(v)}">${esc(v)}</button>`).join("")}</div><input type="hidden" data-k="${k}" value="${esc(x?.[k] || "")}"></div>`
      : `<label>${l}<input data-k="${k}" type="${t || "text"}" ${t === "tel" ? 'inputmode="tel" autocomplete="tel"' : ""} ${t === "number" ? 'inputmode="numeric" min="0"' : ""} value="${esc(x?.[k] || "")}"></label>`).join("")}</div>
      <div class="fam-acts"><button id="fOk">Guardar</button>${borrar ? '<button class="ghost fam-del" id="fDel">Borrar</button>' : ""}</div>`);
    m.classList.add("fam-modal");
    m.querySelectorAll("[data-chip]").forEach(b => b.onclick = () => { m.querySelectorAll(`[data-chip="${b.dataset.chip}"]`).forEach(c => c.classList.toggle("on", c === b)); m.querySelector(`[data-k="${b.dataset.chip}"]`).value = b.dataset.v; });
    m.querySelector("#fOk").onclick = async e => { const b = e.currentTarget, v = {};
      m.querySelectorAll("[data-k]").forEach(i => v[i.dataset.k] = i.type === "checkbox" ? (i.checked ? "1" : "") : i.value.trim());
      b.disabled = true; b.textContent = "Guardando…";
      try { await guardar(v); m.remove(); toast("Guardado"); } catch (err) { b.disabled = false; b.textContent = "Guardar"; toast("No se ha guardado: " + err.message); } };
    m.querySelector("#fDel")?.addEventListener("click", async () => { if (!confirm("¿Seguro que quieres borrarlo?")) return;
      try { await borrar(); m.remove(); toast("Borrado"); } catch (err) { toast("No se ha borrado: " + err.message); } });
    setTimeout(() => m.querySelector("input:not([type=hidden]),textarea")?.focus(), 250);
  },
  // tiempo de tu ciudad (perfil) (Open-Meteo, gratis y sin clave); se guarda 30 min
  tiempo: async () => {
    try { const c = JSON.parse(localStorage.getItem("famTiempo") || "null"); if (c && Date.now() - c.t < 18e5) return c.d; } catch {}
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${window.PERFIL?.lat ?? 40.42}&longitude=${window.PERFIL?.lon ?? -3.7}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FMadrid&forecast_days=1`);
    if (!r.ok) throw new Error("sin datos");
    const j = await r.json(), d = {t: Math.round(j.current.temperature_2m), code: j.current.weather_code, max: Math.round(j.daily.temperature_2m_max[0]), min: Math.round(j.daily.temperature_2m_min[0]), lluvia: j.daily.precipitation_probability_max[0]};
    try { localStorage.setItem("famTiempo", JSON.stringify({t: Date.now(), d})); } catch {}
    return d;
  },
  cielo: c => c === 0 ? ["☀️", "Despejado"] : c <= 2 ? ["🌤️", "Algo de nubes"] : c === 3 ? ["☁️", "Nublado"] : c <= 48 ? ["🌫️", "Niebla"] : c <= 67 ? ["🌧️", "Lluvia"] : c <= 77 ? ["❄️", "Nieve"] : c <= 82 ? ["🌦️", "Chubascos"] : ["⛈️", "Tormenta"],
};

/* ---------- Inicio ---------- */
MODULES.fam = async el => {
  FAM.cargando(el);
  let ag, med, tl, co, tb; try { [ag, med, tl, co, tb] = await Promise.all(["agenda", "medicinas", "telefonos", "compra", "tablon"].map(c => esApi(FAM.api(c)))); } catch (err) { return FAM.error(el, err, () => MODULES.fam(el)); }
  const hoy = FAM.hoy(), h = new Date().getHours(), saludo = h < 13 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches", nombre = (ME.name || "").split(" ")[0];
  const prox = ag.map(e => ({...e, p: FAM.proxima(e)})).filter(e => e.p && e.p >= hoy).sort((a, b) => (a.p + (a.hora || "")).localeCompare(b.p + (b.hora || ""))).slice(0, 3);
  const pend = med.flatMap(m => FAM.horas(m).filter(x => !(FAM.tomas(m)[hoy] || []).includes(x)).map(x => ({m, h: x})));
  const favs = tl.filter(t => t.fav === "1").slice(0, 4), faltan = co.filter(x => x.hecho !== "1").length, fijo = tb.find(x => x.fijado === "1");
  const tile = (go, ico, t, sub, cls) => `<button class="ghost fam-tile ${cls}" data-go="${go}"><span class="fam-ti">${ico}</span><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}</button>`;
  el.innerHTML = `<div class="fam-hero"><p class="fam-hoy">${FAM.fecha(hoy)}</p><h2>${saludo}${nombre ? ", " + esc(nombre) : ""}</h2><div id="famTiempo" class="fam-tiempo"></div></div>
    ${fijo ? `<button class="ghost fam-aviso" data-go="tablon"><span>📌</span><span class="grow"><b>${esc(fijo.titulo)}</b>${fijo.texto ? `<small>${esc(fijo.texto.slice(0, 90))}</small>` : ""}</span></button>` : ""}
    ${pend.length ? `<div class="fam-card fam-med"><h3>💊 Medicinas de hoy</h3>${pend.slice(0, 4).map(x => `<button class="ghost fam-pill" data-m="${x.m.id}" data-h="${esc(x.h)}"><b>${esc(x.h)}</b><span class="grow">${esc(x.m.nombre)}${x.m.dosis ? ` · ${esc(x.m.dosis)}` : ""}</span><span class="fam-tick">✓ Me la tomé</span></button>`).join("")}</div>` : ""}
    <div class="fam-tiles">
      ${tile("mensajes", "💬", ME.role === "admin" ? "Mensajes" : "Escribir a Álvaro", "", "t-azul")}
      ${tile("famfotos", "📷", "Fotos", "", "t-rosa")}
      ${tile("agenda", "📅", "Agenda", prox[0] ? FAM.cuando(FAM.dias(prox[0].p)) + ": " + esc(prox[0].titulo) : "", "t-naranja")}
      ${tile("medicinas", "💊", "Medicinas", pend.length ? `${pend.length} por tomar hoy` : med.length ? "Todo tomado ✓" : "", "t-verde")}
      ${tile("compra", "🛒", "Compra", faltan ? `${faltan} por comprar` : "", "t-amarillo")}
      ${tile("tablon", "📌", "Tablón", tb.length ? `${tb.length} ${tb.length === 1 ? "aviso" : "avisos"}` : "", "t-morado")}
      ${tile("telefonos", "📞", "Teléfonos", "", "t-azul")}
      ${tile("recetasfam", "🍲", "Recetas", "", "t-naranja")}
    </div>
    ${favs.length ? `<div class="fam-card"><h3>Llamar rápido</h3><div class="fam-favs">${favs.map(t => `<a class="fam-fav" href="tel:${esc((t.numero || "").replace(/[^\d+]/g, ""))}"><span>${esc((t.nombre || "?").charAt(0).toUpperCase())}</span>${esc(t.nombre)}</a>`).join("")}</div></div>` : ""}
    <div class="fam-card"><h3>Próximamente</h3>${prox.length ? prox.map(e => `<div class="fam-mini"><span class="fam-cuando ${FAM.dias(e.p) <= 1 ? "pronto" : ""}">${FAM.cuando(FAM.dias(e.p))}</span><span class="grow">${esc(e.titulo)}${e.hora ? ` · ${esc(e.hora)}` : ""}</span></div>`).join("") : '<p class="fam-gris">Nada apuntado. Añade cumpleaños y citas en la Agenda.</p>'}</div>
    <a class="fam-112" href="tel:112"><span>🚑</span><span class="grow"><b>Emergencias 112</b><small>Toca para llamar</small></span></a>`;
  el.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go(b.dataset.go));
  el.querySelectorAll(".fam-pill").forEach(b => b.onclick = async () => { const m = med.find(x => x.id === b.dataset.m), t = FAM.tomas(m);
    t[hoy] = [...new Set([...(t[hoy] || []), b.dataset.h])]; b.disabled = true;
    const body = {tomas: JSON.stringify(t)}; if (m.quedan !== undefined && m.quedan !== "" && +m.quedan > 0) body.quedan = String(+m.quedan - 1);
    try { await esApi(FAM.api("medicinas", m.id), {method: "PUT", body}); toast("Apuntada ✓"); MODULES.fam(el); } catch (err) { b.disabled = false; toast("No se ha guardado: " + err.message); } });
  FAM.tiempo().then(d => { const [i, t] = FAM.cielo(d.code), box = el.querySelector("#famTiempo");
    if (box) box.innerHTML = `<span class="fam-tt">${i} ${d.t}°</span><span>${t} en ${esc(window.PERFIL?.ciudad || "tu ciudad")} · máx ${d.max}° mín ${d.min}°${d.lluvia >= 40 ? ` · ☂️ ${d.lluvia}% de lluvia` : ""}</span>`; }).catch(() => {});
};

/* ---------- Agenda ---------- */
MODULES.agenda = async el => {
  FAM.cargando(el);
  let ag; try { ag = await esApi(FAM.api("agenda")); } catch (err) { return FAM.error(el, err, () => MODULES.agenda(el)); }
  const TIPOS = ["Cumpleaños", "Médico", "Comida familiar", "Recado", "Otro"], ICO = {"Cumpleaños": "🎂", "Médico": "🩺", "Comida familiar": "🍽️", "Recado": "📝", "Otro": "📌"};
  const hoy = FAM.hoy(), lst = ag.map(e => ({...e, p: FAM.proxima(e)})).sort((a, b) => ((a.p || "9") + (a.hora || "")).localeCompare((b.p || "9") + (b.hora || "")));
  const fut = lst.filter(e => e.p && e.p >= hoy), pas = lst.filter(e => !e.p || e.p < hoy).reverse();
  const grupos = [["Hoy y mañana", fut.filter(e => FAM.dias(e.p) <= 1)], ["Esta semana", fut.filter(e => FAM.dias(e.p) > 1 && FAM.dias(e.p) < 7)], ["Más adelante", fut.filter(e => FAM.dias(e.p) >= 7)]].filter(g => g[1].length);
  const fila = e => { const d = e.p ? new Date(e.p + "T12:00") : null;
    return `<button class="ghost fam-ev" data-id="${e.id}"><span class="fam-dia">${d ? `<small>${d.toLocaleDateString("es-ES", {month: "short"}).replace(".", "")}</small><b>${d.getDate()}</b>` : "—"}</span>
      <span class="grow"><b>${ICO[e.tipo] || "📌"} ${esc(e.titulo)}</b><small>${e.p ? FAM.fecha(e.p, true) : ""}${e.hora ? " · " + esc(e.hora) : ""}${e.anual === "1" ? " · cada año" : ""}</small>${e.nota ? `<small class="fam-nota">${esc(e.nota)}</small>` : ""}</span>
      ${e.p && e.p >= hoy ? `<span class="fam-cuando ${FAM.dias(e.p) <= 1 ? "pronto" : ""}">${FAM.cuando(FAM.dias(e.p))}</span>` : ""}</button>`; };
  el.innerHTML = FAM.cab("Agenda", "Cumpleaños, médicos y planes de la familia", "Apuntar")
    + (grupos.length ? grupos.map(([t, l]) => `<h4 class="fam-h4">${t}</h4><div class="fam-card fam-list">${l.map(fila).join("")}</div>`).join("") : FAM.vacio("📅", "No hay nada próximo", "Apunta cumpleaños, citas del médico o comidas familiares."))
    + (pas.length ? `<details class="fam-pasados"><summary>Ya pasados (${pas.length})</summary><div class="fam-card fam-list">${pas.slice(0, 30).map(fila).join("")}</div></details>` : "");
  const campos = [["titulo", "¿Qué es?"], ["tipo", "Tipo", "chips", TIPOS], ["fecha", "Día", "date"], ["hora", "Hora (si hace falta)", "time"], ["anual", "Se repite cada año (cumpleaños, aniversarios)", "check"], ["nota", "Nota", "area", 3]];
  el.querySelector("#famAdd").onclick = () => FAM.form("Apuntar en la agenda", campos, {tipo: "Cumpleaños", fecha: hoy}, async v => { await esApi(FAM.api("agenda"), {method: "POST", body: v}); MODULES.agenda(el); });
  el.querySelectorAll("[data-id]").forEach(b => b.onclick = () => { const x = ag.find(e => e.id === b.dataset.id);
    FAM.form("Editar", campos, x, async v => { await esApi(FAM.api("agenda", x.id), {method: "PUT", body: v}); MODULES.agenda(el); },
      async () => { await esApi(FAM.api("agenda", x.id), {method: "DELETE"}); MODULES.agenda(el); }); });
};

/* ---------- Medicinas (privadas) ---------- */
MODULES.medicinas = async el => {
  FAM.cargando(el);
  let med; try { med = await esApi(FAM.api("medicinas")); } catch (err) { return FAM.error(el, err, () => MODULES.medicinas(el)); }
  const hoy = FAM.hoy(), ahora = new Date().toTimeString().slice(0, 5);
  el.innerHTML = FAM.cab("Medicinas", "Solo las ves tú. Toca cada hora cuando te la tomes.", "Añadir")
    + (med.length ? med.map(m => { const t = FAM.tomas(m)[hoy] || [], hs = FAM.horas(m), q = m.quedan !== undefined && m.quedan !== "" ? +m.quedan : null;
      return `<div class="fam-card fam-medc"><div class="fam-medh"><span class="fam-ti">💊</span><span class="grow"><b>${esc(m.nombre)}</b>${m.dosis ? `<small>${esc(m.dosis)}</small>` : ""}</span><button class="ghost fam-ed" data-ed="${m.id}" aria-label="Editar ${esc(m.nombre)}">Editar</button></div>
        ${m.nota ? `<p class="fam-gris">${esc(m.nota)}</p>` : ""}
        <div class="fam-tomas">${hs.map(h => { const ok = t.includes(h), tarde = !ok && h < ahora;
          return `<button class="ghost fam-toma ${ok ? "ok" : tarde ? "tarde" : ""}" data-m="${m.id}" data-h="${esc(h)}" aria-pressed="${ok}">${ok ? "✓" : tarde ? "⏰" : "○"} ${esc(h)}</button>`; }).join("") || '<span class="fam-gris">Sin horas: pulsa Editar y añádelas.</span>'}</div>
        ${q !== null ? `<p class="fam-stock ${q <= 5 ? "bajo" : ""}">${q <= 5 ? "⚠️ " : ""}Quedan ${q}${q <= 5 ? " · toca ir a la farmacia" : ""}</p>` : ""}</div>`; }).join("")
      : FAM.vacio("💊", "No hay medicinas apuntadas", "Apúntalas con sus horas y aquí podrás marcar cada toma."));
  const campos = [["nombre", "Nombre"], ["dosis", "Cuánto (ej. 1 pastilla)"], ["horas", "Horas, separadas por comas (ej. 09:00, 21:00)"], ["quedan", "Cuántas quedan (opcional)", "number"], ["nota", "Nota (ej. con comida)", "area", 2]];
  el.querySelector("#famAdd").onclick = () => FAM.form("Añadir medicina", campos, {}, async v => { await esApi(FAM.api("medicinas"), {method: "POST", body: v}); MODULES.medicinas(el); });
  el.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => { const x = med.find(m => m.id === b.dataset.ed);
    FAM.form("Editar medicina", campos, x, async v => { await esApi(FAM.api("medicinas", x.id), {method: "PUT", body: v}); MODULES.medicinas(el); },
      async () => { await esApi(FAM.api("medicinas", x.id), {method: "DELETE"}); MODULES.medicinas(el); }); });
  el.querySelectorAll("[data-h]").forEach(b => b.onclick = async () => { const m = med.find(x => x.id === b.dataset.m), t = FAM.tomas(m), l = t[hoy] || [], quita = l.includes(b.dataset.h);
    t[hoy] = quita ? l.filter(h => h !== b.dataset.h) : [...l, b.dataset.h];
    Object.keys(t).sort().slice(0, -14).forEach(k => delete t[k]);
    const body = {tomas: JSON.stringify(t)};
    if (m.quedan !== undefined && m.quedan !== "") body.quedan = String(Math.max(0, +m.quedan + (quita ? 1 : -1)));
    b.disabled = true;
    try { await esApi(FAM.api("medicinas", m.id), {method: "PUT", body}); MODULES.medicinas(el); } catch (err) { b.disabled = false; toast("No se ha guardado: " + err.message); } });
};

/* ---------- Lista de la compra compartida ---------- */
MODULES.compra = async el => {
  FAM.cargando(el);
  let co; try { co = await esApi(FAM.api("compra")); } catch (err) { return FAM.error(el, err, () => MODULES.compra(el)); }
  const falta = co.filter(x => x.hecho !== "1"), hecho = co.filter(x => x.hecho === "1");
  const fila = x => `<button class="ghost fam-check ${x.hecho === "1" ? "ok" : ""}" data-id="${x.id}" aria-pressed="${x.hecho === "1"}"><span class="fam-box">${x.hecho === "1" ? "✓" : ""}</span><span class="grow"><b>${esc(x.nombre)}</b>${x.cantidad ? `<small>${esc(x.cantidad)}</small>` : ""}</span><small class="fam-quien">${esc(x.por_nombre || "")}</small></button>`;
  el.innerHTML = FAM.cab("Lista de la compra", "La ve toda la familia. Toca para tachar.", "")
    + `<form class="fam-quick" id="coF"><input id="coN" placeholder="Añadir… (ej. leche)" maxlength="120" autocomplete="off" enterkeyhint="done" aria-label="Qué hay que comprar"><input id="coC" placeholder="Cuánto" maxlength="40" aria-label="Cantidad"><button aria-label="Añadir">+</button></form>`
    + (falta.length ? `<div class="fam-card fam-list">${falta.map(fila).join("")}</div>` : FAM.vacio("🛒", "No falta nada", "Escribe arriba lo que haga falta comprar."))
    + (hecho.length ? `<h4 class="fam-h4">En el carro (${hecho.length})</h4><div class="fam-card fam-list">${hecho.map(fila).join("")}</div><button class="ghost fam-limpiar" id="coL">Quitar lo comprado</button>` : "");
  el.querySelector("#coF").onsubmit = async e => { e.preventDefault(); const n = el.querySelector("#coN").value.trim(); if (!n) return;
    try { await esApi(FAM.api("compra"), {method: "POST", body: {nombre: n, cantidad: el.querySelector("#coC").value.trim()}}); await MODULES.compra(el); el.querySelector("#coN").focus(); } catch (err) { toast("No se ha añadido: " + err.message); } };
  el.querySelectorAll("[data-id]").forEach(b => b.onclick = async () => { const x = co.find(i => i.id === b.dataset.id); b.classList.toggle("ok");
    try { await esApi(FAM.api("compra", x.id), {method: "PUT", body: {hecho: x.hecho === "1" ? "" : "1"}}); MODULES.compra(el); } catch (err) { b.classList.toggle("ok"); toast("No se ha guardado: " + err.message); } });
  el.querySelector("#coL")?.addEventListener("click", async () => { try { const r = await esApi("/api/familia/compra/limpiar", {method: "POST"}); toast(`Quitados ${r.quitados}`); MODULES.compra(el); } catch (err) { toast(err.message); } });
};

/* ---------- Tablón de avisos ---------- */
MODULES.tablon = async el => {
  FAM.cargando(el);
  let tb; try { tb = await esApi(FAM.api("tablon")); } catch (err) { return FAM.error(el, err, () => MODULES.tablon(el)); }
  tb.sort((a, b) => (b.fijado === "1") - (a.fijado === "1") || (b.at || "").localeCompare(a.at || ""));
  const COL = {"Amarillo": "y", "Verde": "g", "Azul": "b", "Rosa": "p"};
  el.innerHTML = FAM.cab("Tablón", "Avisos y notas para toda la familia", "Escribir")
    + (tb.length ? `<div class="fam-notas">${tb.map(n => `<button class="ghost fam-nota-c c-${COL[n.color] || "y"}" data-id="${n.id}">${n.fijado === "1" ? '<span class="fam-pin">📌</span>' : ""}<b>${esc(n.titulo)}</b>${n.texto ? `<p>${esc(n.texto)}</p>` : ""}<small>${esc(n.por_nombre || "")} · ${n.at ? FAM.fecha(n.at.slice(0, 10), true) : ""}</small></button>`).join("")}</div>`
      : FAM.vacio("📌", "El tablón está vacío", "Deja un aviso: «El domingo comemos en casa», «Llamad a la tía»…"));
  const campos = [["titulo", "Título"], ["texto", "Mensaje", "area", 4], ["color", "Color", "chips", Object.keys(COL)], ["fijado", "Fijarlo arriba (sale en Inicio)", "check"]];
  el.querySelector("#famAdd").onclick = () => FAM.form("Nuevo aviso", campos, {color: "Amarillo"}, async v => { await esApi(FAM.api("tablon"), {method: "POST", body: v}); MODULES.tablon(el); });
  el.querySelectorAll("[data-id]").forEach(b => b.onclick = () => { const x = tb.find(n => n.id === b.dataset.id);
    FAM.form("Editar aviso", campos, x, async v => { await esApi(FAM.api("tablon", x.id), {method: "PUT", body: v}); MODULES.tablon(el); },
      async () => { await esApi(FAM.api("tablon", x.id), {method: "DELETE"}); MODULES.tablon(el); }); });
};

/* ---------- Fotos de la familia (las del Muro de la familia) ---------- */
MODULES.famfotos = async el => {
  FAM.cargando(el);
  let feed; try { feed = await esApi("/api/lylium/feed"); } catch (err) { return FAM.error(el, err, () => MODULES.famfotos(el)); }
  const ps = feed.filter(p => p.space === "familia" || (ME.role !== "admin")).filter(p => (p.fotos || []).length || (p.videos || []).length);
  const items = ps.flatMap(p => [...(p.fotos || []).map(f => ({p, f})), ...(p.videos || []).map(f => ({p, f, v: 1}))]);
  el.innerHTML = FAM.cab("Fotos", "Las fotos y vídeos que compartís en familia", "Subir")
    + (items.length ? `<div class="fam-fotos">${items.map((x, i) => `<button class="ghost fam-foto" data-i="${i}" aria-label="Ver foto de ${esc(x.p.name)}">${x.v ? `<video src="/post-img/${x.f}#t=0.1" muted playsinline preload="metadata"></video><span class="fam-play">▶</span>` : `<img src="/post-img/${x.f}" loading="lazy" decoding="async" alt="">`}</button>`).join("")}</div>`
      : FAM.vacio("📷", "Aún no hay fotos", "Sube la primera: verás aquí todas las de la familia."));
  el.querySelector("#famAdd").onclick = () => typeof pfNew === "function" && pfNew(() => MODULES.famfotos(el), "familia");
  el.querySelectorAll("[data-i]").forEach(b => b.onclick = () => { const x = items[+b.dataset.i];
    modal(`<div class="fam-ver">${x.v ? `<video src="/post-img/${x.f}" controls playsinline autoplay></video>` : `<img src="/post-img/${x.f}" alt="">`}</div><p style="margin:10px 0 0"><b>${esc(x.p.name)}</b>${x.p.text ? " · " + esc(x.p.text) : ""}</p><p class="fam-gris" style="margin:2px 0 0">${x.p.at ? FAM.fecha(x.p.at.slice(0, 10)) : ""}</p>`).classList.add("fam-modal"); });
};

/* ---------- Teléfonos ---------- */
MODULES.telefonos = async el => {
  FAM.cargando(el);
  let tl; try { tl = await esApi(FAM.api("telefonos")); } catch (err) { return FAM.error(el, err, () => MODULES.telefonos(el)); }
  tl.sort((a, b) => (b.fav === "1") - (a.fav === "1") || a.nombre.localeCompare(b.nombre, "es"));
  el.innerHTML = FAM.cab("Teléfonos", "Un toque en «Llamar» y marca solo", "Añadir")
    + (tl.length ? `<div class="fam-card fam-list">${tl.map(t => `<div class="fam-tel"><span class="fam-av">${esc((t.nombre || "?").charAt(0).toUpperCase())}</span><button class="ghost grow fam-telb" data-ed="${t.id}"><b>${t.fav === "1" ? "⭐ " : ""}${esc(t.nombre)}</b><small>${esc(t.numero)}${t.nota ? " · " + esc(t.nota) : ""}</small></button>
      <a class="fam-call" href="tel:${esc((t.numero || "").replace(/[^\d+]/g, ""))}" aria-label="Llamar a ${esc(t.nombre)}">📞 Llamar</a></div>`).join("")}</div>`
      : FAM.vacio("📞", "No hay teléfonos", "Apunta médico, farmacia, vecinos, familia… Los marcados con ⭐ salen en Inicio."))
    + `<a class="fam-112" href="tel:112"><span>🚑</span><span class="grow"><b>Emergencias 112</b><small>Toca para llamar</small></span></a>`;
  const campos = [["nombre", "Nombre"], ["numero", "Número", "tel"], ["nota", "Nota (opcional)"], ["fav", "⭐ Favorito: sale en Inicio para llamar rápido", "check"]];
  el.querySelector("#famAdd").onclick = () => FAM.form("Añadir teléfono", campos, {}, async v => { await esApi(FAM.api("telefonos"), {method: "POST", body: v}); MODULES.telefonos(el); });
  el.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => { const x = tl.find(t => t.id === b.dataset.ed);
    FAM.form("Editar teléfono", campos, x, async v => { await esApi(FAM.api("telefonos", x.id), {method: "PUT", body: v}); MODULES.telefonos(el); },
      async () => { await esApi(FAM.api("telefonos", x.id), {method: "DELETE"}); MODULES.telefonos(el); }); });
};

/* ---------- Recetas ---------- */
MODULES.recetasfam = async el => {
  FAM.cargando(el);
  let rc; try { rc = await esApi(FAM.api("recetas")); } catch (err) { return FAM.error(el, err, () => MODULES.recetasfam(el)); }
  el.innerHTML = FAM.cab("Recetas", "Las recetas de casa, para que no se pierdan", "Añadir")
    + `<input class="fam-buscar" id="rcB" placeholder="🔍 Buscar receta" aria-label="Buscar receta">`
    + (rc.length ? `<div class="fam-card fam-list" id="rcL">${rc.map(r => `<button class="ghost fam-ev" data-id="${r.id}" data-q="${esc((r.titulo + " " + (r.de || "") + " " + (r.ingredientes || "")).toLowerCase())}"><span class="fam-ti">🍲</span><span class="grow"><b>${esc(r.titulo)}</b><small>${[r.de && "De " + r.de, r.para && "Para " + r.para].filter(Boolean).map(esc).join(" · ")}</small></span><span class="chev">›</span></button>`).join("")}</div>`
      : FAM.vacio("🍲", "No hay recetas", "Guardad aquí las recetas de la abuela, del tío…"));
  el.querySelector("#rcB").oninput = e => { const q = e.target.value.toLowerCase().trim(); el.querySelectorAll("[data-q]").forEach(b => b.hidden = q && !b.dataset.q.includes(q)); };
  const campos = [["titulo", "Nombre de la receta"], ["de", "Receta de (ej. la abuela)"], ["para", "Para cuántos"], ["ingredientes", "Ingredientes (uno por línea)", "area", 6], ["pasos", "Cómo se hace", "area", 8]];
  el.querySelector("#famAdd").onclick = () => FAM.form("Añadir receta", campos, {}, async v => { await esApi(FAM.api("recetas"), {method: "POST", body: v}); MODULES.recetasfam(el); });
  el.querySelectorAll("[data-id]").forEach(b => b.onclick = () => { const r = rc.find(x => x.id === b.dataset.id);
    const ing = (r.ingredientes || "").split("\n").map(x => x.trim()).filter(Boolean);
    const m = modal(`<h3 class="fam-mt">🍲 ${esc(r.titulo)}</h3><p class="fam-gris" style="margin:0 0 12px">${[r.de && "De " + r.de, r.para && "Para " + r.para].filter(Boolean).map(esc).join(" · ")}</p>
      ${ing.length ? `<h4 class="fam-h4">Ingredientes</h4><div class="fam-ings">${ing.map(i => `<label class="fam-chk"><input type="checkbox"><span>${esc(i)}</span></label>`).join("")}</div>` : ""}
      ${r.pasos ? `<h4 class="fam-h4">Cómo se hace</h4><p class="fam-txt">${esc(r.pasos)}</p>` : ""}
      <div class="fam-acts"><button class="ghost" id="rcE">Editar</button></div>`);
    m.classList.add("fam-modal");
    m.querySelector("#rcE").onclick = () => { m.remove(); FAM.form("Editar receta", campos, r, async v => { await esApi(FAM.api("recetas", r.id), {method: "PUT", body: v}); MODULES.recetasfam(el); },
      async () => { await esApi(FAM.api("recetas", r.id), {method: "DELETE"}); MODULES.recetasfam(el); }); }; });
};
