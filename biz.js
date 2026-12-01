const BUSINESS = {};

/* Vista CRUD agrupada por un campo de estado (estilo tablero) */
async function crudBoard(el, cfg) {
  const items = await DB.list(cfg.c);
  const q = el.dataset.q || "";
  const shown = items.filter(i => !q || JSON.stringify(i).toLowerCase().includes(q.toLowerCase()));
  el.innerHTML = `<div class="card">
    <div class="actions" style="margin:0;align-items:center"><button id="cbAdd">${esc(cfg.addLabel)}</button>
    <input id="cbQ" placeholder="Buscar…" value="${esc(q)}" style="font:inherit;font-size:14px;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);flex:1;min-width:140px">
    <span class="meta">${items.length} en total</span></div>
    ${cfg.intro ? `<p class="hint">${cfg.intro}</p>` : ""}
    <div class="cols">${cfg.groups.map(g => {
      const its = shown.filter(i => (i[cfg.groupBy] || cfg.groups[0]) === g).sort(cfg.sort || (() => 0));
      return `<div class="col"><h4>${esc(g)} · ${its.length}</h4>${its.map(i => `<div class="it" data-id="${i.id}">${cfg.card(i)}</div>`).join("") || '<div class="empty" style="font-size:13px">—</div>'}</div>`;
    }).join("")}</div></div>`;
  const reload = () => crudBoard(el, cfg);
  el.querySelector("#cbQ").oninput = e => { el.dataset.q = e.target.value; clearTimeout(el._t); el._t = setTimeout(() => { reload().then(() => { const i = el.querySelector("#cbQ"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 250); };
  el.querySelector("#cbAdd").onclick = () => formModal(cfg.addLabel, cfg.fields, cfg.defaults ? cfg.defaults() : {}, async o => { await DB.add(cfg.c, o); reload(); });
  el.querySelectorAll(".it").forEach(d => d.onclick = () => {
    const it = items.find(i => i.id === d.dataset.id);
    formModal("Editar", cfg.fields, it, async o => { await DB.put(cfg.c, it.id, o); reload(); }, async () => { await DB.del(cfg.c, it.id); reload(); });
  });
}

/* Páginas para imprimir o guardar como PDF (presupuestos, tarjetas QR): se abren aparte */
async function openPrintable(html) {
  try {
    const {id} = await dbRequest("/api/printable", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({html})});
    if (!id) throw new Error("No se recibió el enlace para imprimir.");
    const url = `${location.origin}/print/${encodeURIComponent(id)}`;
    if (window.pywebview?.api?.open_external) {
      await window.pywebview.api.open_external(url);
      toast("Abierto en tu navegador. Desde ahí puedes guardarlo como PDF.");
    } else if (!window.open(url, "_blank")) location.href = url;
  } catch (error) {
    toast(`No se pudo abrir la página para imprimir. ${error.message}`, 5000);
  }
}

/* Negocio: clientes de la agencia, presupuestos, QR/NFC para reseñas y candidaturas de empleo */
const CLIENT_STATES = ["Por contactar", "Contactado", "Reunión", "Propuesta enviada", "Cliente", "Descartado"];
const dueTag = d => d ? `<span class="${daysTo(d) < 0 ? "due" : daysTo(d) <= 2 ? "soon" : ""}">${daysTo(d) < 0 ? "atrasado · " : ""}${fmtDate(d)}</span>` : "";

BUSINESS.clientes = el => crudBoard(el, {
  c: "clientes", addLabel: "Nuevo negocio", groupBy: "estado", groups: CLIENT_STATES,
  intro: "Negocios de Cangas, Vigo o donde sea: en qué punto estás y cuál es el siguiente paso. Los próximos pasos salen en Inicio.",
  sort: (a, b) => (a.proxima || "9").localeCompare(b.proxima || "9"),
  fields: [
    {k: "nombre", label: "Negocio"}, {k: "tipo", label: "Tipo (bar, peluquería…)"}, {k: "zona", label: "Zona"},
    {k: "estado", label: "Estado", type: "select", options: CLIENT_STATES},
    {k: "contacto", label: "Persona de contacto"}, {k: "telefono", label: "Teléfono", type: "tel"},
    {k: "instagram", label: "Instagram o web"}, {k: "servicios", label: "Qué le encaja (web, carta, NFC…)"},
    {k: "siguiente", label: "Siguiente paso", wide: true}, {k: "proxima", label: "Fecha del siguiente paso", type: "date"},
    {k: "notas", label: "Notas", type: "textarea"},
  ],
  defaults: () => ({estado: "Por contactar", proxima: today()}),
  card: c => `<b>${esc(c.nombre || "Sin nombre")}</b><small>${esc([c.tipo, c.zona].filter(Boolean).join(" · "))}</small>${c.siguiente ? `<small>→ ${esc(c.siguiente)} ${dueTag(c.proxima)}</small>` : ""}`,
});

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

/* --- presupuestos --- */
const DEFAULT_SERVICES = [
  {nombre: "Web sencilla para negocio local", desc: "Una página con información, horario, ubicación, contacto y enlace a reseñas. Dominio y hosting aparte.", tipo: "Pago único"},
  {nombre: "Carta digital con QR", desc: "Carta accesible desde el móvil, con QR para las mesas. Incluye cambios de precios durante el periodo acordado.", tipo: "Pago único"},
  {nombre: "Pack de reseñas NFC + QR", desc: "Tarjetas o expositores NFC y QR que llevan directamente a dejar una reseña en Google.", tipo: "Pago único"},
  {nombre: "Imagen de marca básica", desc: "Logotipo, colores y tipografías con una guía de uso de una página.", tipo: "Pago único"},
  {nombre: "Mantenimiento mensual", desc: "Cambios en la web o la carta, copias de seguridad y soporte.", tipo: "Mensual"},
];
BUSINESS.presu = async el => {
  const $ = selector => el.querySelector(selector);
  let [servs, quotes, clients, st] = await Promise.all([DB.list("servicios"), DB.list("presupuestos"), DB.list("clientes"), settings()]);
  if (!servs.length) { for (const s of DEFAULT_SERVICES) await DB.add("servicios", {...s, precio: null}); servs = await DB.list("servicios"); }
  const draft = el._draft || (el._draft = {cliente: "", lineas: [], notas: "", validez: 15, iva: false, fecha: today()});
  const subtotal = () => draft.lineas.reduce((s, l) => s + (+l.precio || 0) * (+l.cant || 1), 0);
  const sub = subtotal();
  el.innerHTML = `<div class="grid2">
    <div class="card"><h3 style="margin:0">Nuevo presupuesto</h3>
      <div class="form">
        <label class="wide">Cliente<input id="qC" list="qCl" value="${esc(draft.cliente)}" placeholder="Nombre del negocio"><datalist id="qCl">${clients.map(c => `<option value="${esc(c.nombre)}">`).join("")}</datalist></label>
        <label>Fecha<input type="date" id="qF" value="${draft.fecha}"></label><label>Válido (días)<input type="number" id="qV" value="${draft.validez}"></label>
        <label class="wide" style="flex-direction:row;align-items:center;gap:6px;color:var(--ink);font-size:14px"><input type="checkbox" id="qI" ${draft.iva ? "checked" : ""}> Añadir IVA (21 %): actívalo solo si facturas con IVA</label>
      </div>
      <div class="list" style="margin-top:14px">${draft.lineas.map((l, i) => `<div class="lrow quote-line"><span class="grow">${esc(l.nombre)}<br><small>${esc(l.tipo || "")}</small></span>
        <input data-c="${i}" aria-label="Cantidad de ${esc(l.nombre)}" type="number" value="${l.cant}" min="1" style="width:52px;font:inherit;font-size:13px;padding:5px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">×
        <input data-p="${i}" aria-label="Precio de ${esc(l.nombre)} en euros" type="number" inputmode="decimal" step="0.01" value="${l.precio ?? ""}" placeholder="€" style="width:80px;font:inherit;font-size:13px;padding:5px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">
        <button class="x" data-rm="${i}" aria-label="Quitar ${esc(l.nombre)}">✕</button></div>`).join("") || '<div class="empty">Añade servicios desde tu catálogo →</div>'}</div>
      <div class="form"><label class="wide">Notas (plazos, qué incluye, forma de pago)<textarea id="qN">${esc(draft.notas)}</textarea></label></div>
      <div class="kpi" style="margin-top:12px"><div><small>Subtotal</small><strong id="qSub">${eur(sub)}</strong></div><div id="qIvaTotal" ${draft.iva ? "" : 'style="display:none"'}><small>Total con IVA</small><strong id="qTotal">${eur(sub * 1.21)}</strong></div></div>
      <div class="actions"><button id="qSave">Guardar y ver PDF</button><button class="ghost" id="qReset">Empezar de cero</button></div>
      ${!st.negocio ? '<p class="hint">Añade tus datos comerciales en <a href="/">Makoy</a> › Inicio › Ajustes para mostrarlos en el presupuesto.</p>' : ""}</div>
    <div class="card"><h3 style="margin:0">Tu catálogo</h3><p class="hint">Pon tus precios una vez; luego solo los añades. Los precios son tuyos: no pongo cifras por ti.</p>
      <div class="list">${servs.map(s => `<div class="lrow"><span class="grow">${esc(s.nombre)}<br><small>${s.precio != null ? eur(s.precio) : "sin precio"} · ${esc(s.tipo || "")}</small></span>
        <button class="ghost" data-add="${s.id}" style="padding:6px 10px;font-size:13px">Añadir</button><button class="x" data-ed="${s.id}">Editar</button></div>`).join("")}</div>
      <div class="actions"><button class="ghost" id="sNew">Nuevo servicio</button></div></div>
  </div>
  <div class="card" style="margin-top:14px"><h3 style="margin:0">Presupuestos guardados</h3>
    <div class="list">${quotes.sort((a, b) => b.creado.localeCompare(a.creado)).map(q => `<div class="lrow"><span class="grow">${esc(q.cliente)}<br><small>${fmtDate(q.fecha)} · Nº ${esc(q.numero)}</small></span><b>${eur(q.total)}</b>
      <button class="ghost" data-pdf="${q.id}" style="padding:6px 10px;font-size:13px">PDF</button><button class="x" data-dq="${q.id}">✕</button></div>`).join("") || '<div class="empty">Ninguno todavía.</div>'}</div></div>`;
  const reload = () => BUSINESS.presu(el);
  const sync = () => { draft.cliente = $("#qC").value; draft.fecha = $("#qF").value; draft.validez = +$("#qV").value || 15; draft.iva = $("#qI").checked; draft.notas = $("#qN").value; };
  ["#qC", "#qF", "#qV", "#qN"].forEach(s => $(s).onchange = sync);
  const updateTotals = () => {
    const amount = subtotal();
    el.querySelector("#qSub").textContent = eur(amount);
    el.querySelector("#qTotal").textContent = eur(amount * 1.21);
    el.querySelector("#qIvaTotal").style.display = draft.iva ? "" : "none";
  };
  $("#qI").onchange = () => { sync(); updateTotals(); };
  el.querySelectorAll("[data-c]").forEach(i => i.oninput = () => {
    draft.lineas[i.dataset.c].cant = +i.value || 1;
    updateTotals();
  });
  el.querySelectorAll("[data-p]").forEach(i => i.oninput = () => {
    draft.lineas[i.dataset.p].precio = i.value === "" ? null : +i.value;
    updateTotals();
  });
  el.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { sync(); draft.lineas.splice(b.dataset.rm, 1); reload(); });
  el.querySelectorAll("[data-add]").forEach(b => b.onclick = () => { sync(); const s = servs.find(x => x.id === b.dataset.add); draft.lineas.push({nombre: s.nombre, desc: s.desc, tipo: s.tipo, precio: s.precio, cant: 1}); reload(); });
  const sFields = [{k: "nombre", label: "Servicio", wide: true}, {k: "precio", label: "Precio (€)", type: "number"}, {k: "tipo", label: "Tipo", type: "select", options: ["Pago único", "Mensual", "Anual"]}, {k: "desc", label: "Descripción (sale en el PDF)", type: "textarea"}];
  el.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => { const s = servs.find(x => x.id === b.dataset.ed);
    formModal("Editar servicio", sFields, s, async o => { await DB.put("servicios", s.id, o); reload(); }, async () => { await DB.del("servicios", s.id); reload(); }); });
  $("#sNew").onclick = () => formModal("Nuevo servicio", sFields, {tipo: "Pago único"}, async o => { await DB.add("servicios", o); reload(); });
  $("#qReset").onclick = () => { el._draft = null; reload(); };
  $("#qSave").onclick = async e => {
    sync();
    draft.cliente = draft.cliente.trim();
    if (!draft.cliente) return toast("Pon el cliente.");
    if (!draft.fecha) return toast("Pon la fecha del presupuesto.");
    if (!draft.lineas.length) return toast("Añade al menos un servicio.");
    if (draft.lineas.some(l => l.precio == null)) return toast("Hay servicios sin precio.");
    const b = e.currentTarget;
    const sub = subtotal();
    const numero = `${new Date().getFullYear()}-${String(quotes.length + 1).padStart(3, "0")}`;
    const controls = [...el.querySelectorAll("input,textarea,#qSave,#qReset,[data-add],[data-rm]")]
      .filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    b.textContent = "Guardando…";
    let guardado = false;
    try {
      const q = await DB.add("presupuestos", {...draft, numero, total: draft.iva ? sub * 1.21 : sub, subtotal: sub});
      guardado = true;
      el._draft = null;
      await printQuote(q, st);
      await reload();
    } catch (error) {
      toast(guardado ? `Presupuesto guardado. No se pudo actualizar la lista. ${error.message}` : error.message);
    } finally {
      if (guardado) b.textContent = "Guardado";
      else {
        controls.forEach(control => { control.disabled = false; });
        b.textContent = "Guardar y ver PDF";
      }
    }
  };
  el.querySelectorAll("[data-pdf]").forEach(b => b.onclick = () => printQuote(quotes.find(q => q.id === b.dataset.pdf), st));
  el.querySelectorAll("[data-dq]").forEach(b => b.onclick = async () => { if (confirm("¿Borrar este presupuesto?")) { await DB.del("presupuestos", b.dataset.dq); reload(); } });
};
function printQuote(q, st) {
  const until = addDays(q.fecha, +q.validez || 15);
  return openPrintable(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Presupuesto ${esc(q.numero)} · ${esc(q.cliente)}</title>
  <style>body{font:14px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#1d1d1f;max-width:720px;margin:40px auto;padding:0 28px}
  h1{font-size:28px;margin:0 0 4px;letter-spacing:-.02em}.mute{color:#6e6e73}table{width:100%;border-collapse:collapse;margin-top:28px}
  th{text-align:left;font-size:12px;color:#6e6e73;font-weight:500;border-bottom:1px solid #ddd;padding:8px 0}td{padding:12px 0;border-bottom:1px solid #eee;vertical-align:top}
  td.n{text-align:right;white-space:nowrap;padding-left:16px}.tot{margin-top:18px;text-align:right;font-size:16px}.tot b{font-size:22px}
  header{display:flex;justify-content:space-between;gap:20px;align-items:flex-start}.btn{margin-top:30px}@media print{.btn{display:none}body{margin:0}}</style></head><body>
  <header><div><h1>Presupuesto</h1><div class="mute">Nº ${esc(q.numero)} · ${new Date(q.fecha + "T12:00").toLocaleDateString("es-ES", {day: "numeric", month: "long", year: "numeric"})}</div></div>
  <div style="text-align:right">${st.negocio ? `<b>${esc(st.negocio)}</b><br>` : ""}<span class="mute">${[st.email, st.telefono, st.web].filter(Boolean).map(esc).join("<br>")}</span></div></header>
  <p style="margin-top:28px"><span class="mute">Para</span><br><b style="font-size:16px">${esc(q.cliente)}</b></p>
  <table><tr><th>Servicio</th><th style="text-align:right">Cant.</th><th style="text-align:right">Precio</th><th style="text-align:right">Importe</th></tr>
  ${q.lineas.map(l => `<tr><td><b>${esc(l.nombre)}</b>${l.tipo === "Mensual" ? " <span class='mute'>(al mes)</span>" : l.tipo === "Anual" ? " <span class='mute'>(al año)</span>" : ""}<br><span class="mute">${esc(l.desc || "")}</span></td>
  <td class="n">${l.cant}</td><td class="n">${eur(l.precio)}</td><td class="n">${eur(l.precio * l.cant)}</td></tr>`).join("")}</table>
  <div class="tot">${q.iva ? `Subtotal ${eur(q.subtotal)}<br>IVA (21 %) ${eur(q.subtotal * 0.21)}<br>` : ""}<b>Total ${eur(q.total)}</b>${q.iva ? "" : "<br><span class='mute' style='font-size:12px'>Impuestos no incluidos</span>"}</div>
  ${q.notas ? `<p style="margin-top:28px;white-space:pre-wrap">${esc(q.notas)}</p>` : ""}
  <p class="mute" style="margin-top:28px">Presupuesto válido hasta el ${new Date(until + "T12:00").toLocaleDateString("es-ES", {day: "numeric", month: "long", year: "numeric"})}.</p>
  <button class="btn" onclick="print()">Guardar como PDF o imprimir</button></body></html>`);
}

/* --- QR y NFC para reseñas o cualquier enlace --- */
BUSINESS.qr = async el => {
  const $ = selector => el.querySelector(selector);
  if (el.dataset.ready) return;
  el.dataset.ready = 1;
  el.innerHTML = `<div class="grid2"><div class="card"><h3 style="margin:0">Crear QR</h3>
    <div class="form">
      <label class="wide">Tipo<select id="qrT"><option value="review">Reseña en Google (con Place ID)</option><option value="url">Cualquier enlace (carta, web, Instagram…)</option></select></label>
      <label class="wide" id="qrPW">Place ID del negocio<input id="qrP" placeholder="ChIJ…"></label>
      <label class="wide" id="qrUW" hidden>Enlace<input id="qrU" type="url" placeholder="https://"></label>
      <label class="wide">Texto de la tarjeta<input id="qrTx" value="¿Te ha gustado? Déjanos tu reseña"></label>
      <label class="wide">Nombre del negocio (para la tarjeta)<input id="qrN"></label>
    </div>
    <p class="hint" id="qrHelp">El Place ID se busca en el <a href="https://developers.google.com/maps/documentation/places/web-service/place-id" target="_blank" rel="noopener" style="color:var(--accent)">buscador oficial de Place ID de Google</a>: escribes el negocio y copias el código que empieza por «ChIJ».</p>
    <div class="actions"><button id="qrGo">Generar</button></div></div>
    <div class="card" id="qrOut"><p class="meta">Aquí aparecerá el QR.</p></div></div>`;
  $("#qrT").onchange = () => { const r = $("#qrT").value === "review"; $("#qrPW").hidden = !r; $("#qrHelp").hidden = !r; $("#qrUW").hidden = r; };
  $("#qrGo").onclick = () => {
    const review = $("#qrT").value === "review";
    const link = review ? ($("#qrP").value.trim() ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent($("#qrP").value.trim())}` : "") : $("#qrU").value.trim();
    if (!link) return toast(review ? "Pega el Place ID." : "Pega el enlace.");
    if (!/^https?:\/\//i.test(link)) return toast("El enlace debe empezar por http:// o https://.");
    const svg = `/api/qr?data=${encodeURIComponent(link)}`, png = svg + "&fmt=png";
    $("#qrOut").innerHTML = `<div style="background:#fff;border-radius:14px;padding:14px;max-width:280px;margin:0 auto"><img src="${svg}" alt="QR" style="width:100%;display:block"></div>
      <p class="meta" style="word-break:break-all;margin-top:10px">${esc(link)}</p>
      <div class="actions"><a href="${esc(link)}" target="_blank" rel="noopener"><button class="ghost">Probar enlace</button></a>
      <a href="${png}" download="qr.png"><button class="ghost">PNG</button></a><a href="${svg}" download="qr.svg"><button class="ghost">SVG (imprenta)</button></a>
      <button id="qrCard">Tarjeta para imprimir</button></div>
      <p class="hint"><b>NFC:</b> con la app gratuita NFC Tools en el iPhone, «Escribir» › «Añadir un registro» › «URL», pega este mismo enlace y acerca la pegatina NFC (NTAG213 o NTAG215).</p>`;
    $("#qrCard").onclick = () => {
      openPrintable(`<!doctype html><html><head><meta charset="utf-8"><title>Tarjeta QR</title><style>body{font-family:-apple-system,Helvetica,sans-serif;display:flex;flex-wrap:wrap;gap:10mm;padding:10mm}
      .c{width:85mm;height:55mm;border:1px solid #ddd;border-radius:4mm;display:flex;align-items:center;gap:5mm;padding:5mm;box-sizing:border-box}
      .c img{width:38mm;height:38mm}.c b{font-size:13pt;display:block;margin-bottom:2mm}.c span{font-size:10pt;color:#555}@media print{button{display:none}}</style></head><body>
      ${Array(4).fill(`<div class="c"><img src="${location.origin + png}"><div><b>${esc($("#qrTx").value)}</b><span>${esc($("#qrN").value)}</span></div></div>`).join("")}
      <button onclick="print()" style="width:100%">Imprimir</button></body></html>`);
    };
  };
};

/* --- ruta para dejar el CV en persona: flujo paso a paso; cada visita se guarda en candidaturas --- */
const RUTA_KEY = "makoy-ruta-cv-v2";
// h: franja recomendada (hora decimal). Tarde: supermercados primero, tiendas y bares al final.
const RUTA_DEF = [
  {n: "Lidl Cangas", d: "Avenida de Bueu 53", h: [17, 17.6], t: "La que más opciones tiene por los refuerzos de Navidad. Di que vives cerca y que puedes empezar ya."},
  {n: "Alcampo Cangas", d: "Avenida Xosé María Castroviejo", h: [17.6, 18.1], t: "Caja y reposición. Pregunta si cogen gente para Navidad."},
  {n: "Froiz (centro)", d: "Centro de Cangas", h: [18.1, 18.4], t: "Caja, reposición o almacén."},
  {n: "Gadis (centro)", d: "Centro de Cangas", h: [18.4, 18.7], t: "Caja, reposición o almacén."},
  {n: "Eroski (centro)", d: "Centro de Cangas", h: [18.7, 19], t: "Si es franquicia, pregunta por el dueño o el encargado."},
  {n: "Tiendas del centro", d: "Ropa, calzado, bazares, droguerías", h: [19, 19.75], t: "En diciembre buscan refuerzos. Entra donde no haya cola. Suelen cerrar a las 20:00–20:30."},
  {n: "Bares y cafeterías", d: "Centro y paseo", h: [19.75, 20.3], t: "Antes de las cenas. Pregunta por camarero o ayudante de cocina. Si hay jaleo, deja el CV y vete."},
  {n: "Carrefour Express A Portela", d: "Estrada da Magdalena 59", h: [20.3, 22.5], t: "Abre de 7 a 23: entra en un momento sin cola."},
  {n: "BricoCentro O Morrazo", d: "Polígono A Portela", h: [10, 12.5], t: "Mañana por la mañana. Les escribiste el 10/11: «Os escribí hace unos días y quería traerlo en mano»."},
  {n: "Cash Galicia", d: "Polígono A Portela", h: [10, 12.5], t: "Mañana por la mañana. Les escribiste el 10/11. Refuerza en mano."},
  {n: "Lusomar", d: "Polígono A Portela", h: [10, 12.5], t: "Mañana por la mañana. Les escribiste el 10/11. Refuerza en mano."},
  {n: "Oficina de Emprego de Cangas", d: "Avenida Lugo 37 · 886 120 680", h: [9, 10], t: "Mañana a las 9:00. Date de alta en Cangas y pregunta por cursos gratis de manipulador de alimentos y carretilla. Lleva el DNI.", cv: false},
];
const rutaHora = x => `${Math.floor(x)}:${String(Math.round(x % 1 * 60)).padStart(2, "0")}`;
const rutaMapa = s => `https://maps.apple.com/?q=${encodeURIComponent(s.n + " " + (s.d.includes("·") ? s.d.split("·")[0] : s.d) + " Cangas")}`;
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
      ${["15 copias de CV_Alvaro_Guevara_Supermercado_2026-11-27.pdf en una funda (sin impresora: copistería del centro, cierran ~20:00)", "DNI, boli y móvil cargado con sonido (coge los números desconocidos)", "Ropa limpia y sencilla, sin gorra ni cascos", "Repasa «Qué decir» dos veces en voz alta"].map((x, k) =>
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
      <p class="meta" style="margin-top:12px">2 · Con el encargado (20 segundos)</p><p>«Soy Álvaro, tengo 18 años y vivo aquí en Cangas. Busco trabajo para empezar ya: disponibilidad total, mañanas, tardes y fines de semana. No tengo experiencia en tienda, pero aprendo rápido y vivo a cinco minutos. Te dejo mi currículum.»</p>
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
    el.querySelector("#rEmpleo").onclick = () => { location.hash = "negocio/empleo"; };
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
