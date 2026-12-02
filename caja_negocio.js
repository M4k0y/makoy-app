const esc = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[char]));

const CLIENT_STATES = ["Prospecto", "Visitado", "Propuesta", "Aceptado", "Pagado", "En pausa", "Descartado"];
const LEGACY_STAGES = new Map([
  ["Por contactar", "Prospecto"], ["Contactado", "Prospecto"], ["Reunión", "Visitado"],
  ["Propuesta enviada", "Propuesta"], ["Cliente", "Aceptado"],
]);
const clientStage = status => CLIENT_STATES.includes(status) ? status : LEGACY_STAGES.get(status) || "Prospecto";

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

const CLIENT_FIELDS = [
  {k: "nombre", label: "Negocio"}, {k: "tipo", label: "Tipo (bar, peluquería…)"}, {k: "zona", label: "Zona"},
  {k: "estado", label: "Fase", type: "select", options: CLIENT_STATES},
  {k: "contacto", label: "Persona de contacto"}, {k: "telefono", label: "Teléfono", type: "tel"},
  {k: "instagram", label: "Instagram o web"}, {k: "servicios", label: "Qué le encaja (web, carta, NFC…)"},
  {k: "siguiente", label: "Siguiente paso", wide: true}, {k: "proxima", label: "Fecha del seguimiento", type: "date"},
  {k: "notas", label: "Notas", type: "textarea"},
];

BUSINESS.clientes = async el => {
  let clients = (await DB.list("clientes")).map(client => ({...client, estado: clientStage(client.estado)}));
  const date = new Intl.DateTimeFormat("sv-SE", {timeZone: "Europe/Madrid"}).format(new Date());
  const byDate = (a, b) => (a.proxima || "9").localeCompare(b.proxima || "9");
  el.innerHTML = `<section class="card"><div class="bar month-header"><h2>Seguimiento</h2>
    <button class="primary" data-add-client type="button">Nuevo negocio</button></div>
    <div data-reminders></div></section>
    <section class="caja-pipeline"><h2>Embudo de clientes</h2>
      <label class="caja-search">Buscar clientes<input type="search" value="${esc(el.dataset.query || "")}"></label>
      <p class="muted">Arrastra la tarjeta o usa «Mover a» para cambiar de fase.</p>
      <div class="cols" tabindex="0" role="region" aria-label="Fases del embudo" data-pipeline></div>
    </section>`;
  const search = el.querySelector("input");
  const board = el.querySelector("[data-pipeline]");
  const reminders = el.querySelector("[data-reminders]");
  const activeChanges = new Set();
  let dragged = null;
  let highlighted = null;

  function render() {
    const query = search.value.trim().toLocaleLowerCase("es");
    const shown = clients.filter(client => [client.nombre, client.tipo, client.zona, client.contacto]
      .some(value => String(value || "").toLocaleLowerCase("es").includes(query)));
    const upcoming = clients.filter(client => client.proxima && !["Pagado", "Descartado"].includes(client.estado)).sort(byDate);
    reminders.innerHTML = upcoming.length ? `<ul class="caja-reminders">${upcoming.map(client => `<li>
      <button type="button" class="ghost" data-client="${esc(client.id)}">${esc(client.nombre || "Sin nombre")}</button>
      <span>${esc(client.siguiente || "Contactar")}</span>
      <small>${client.proxima < date ? "Vencido · " : client.proxima === date ? "Hoy · " : ""}${fmtDate(client.proxima)}</small>
    </li>`).join("")}</ul>` : "<p>Asigna una fecha al siguiente paso para verlo aquí.</p>";
    board.innerHTML = CLIENT_STATES.map(stage => {
      const rows = shown.filter(client => client.estado === stage).sort(byDate);
      return `<section class="col" data-stage="${stage}"><h3>${stage} <small>${rows.length}</small></h3>
        ${rows.map(client => `<article class="client-card" draggable="true" data-drag="${esc(client.id)}">
          <button type="button" class="it" data-client="${esc(client.id)}"><strong>${esc(client.nombre || "Sin nombre")}</strong>
          <small>${esc([client.tipo, client.zona].filter(Boolean).join(" · "))}</small>
          ${client.proxima ? `<small>Seguimiento · ${fmtDate(client.proxima)}</small>` : ""}</button>
          <label>Mover a<select data-move="${esc(client.id)}" aria-label="Mover a otra fase a ${esc(client.nombre || "cliente")}">
            ${CLIENT_STATES.map(option => `<option ${option === stage ? "selected" : ""}>${option}</option>`).join("")}
          </select></label>
        </article>`).join("") || "<p class='muted'>Sin clientes</p>"}</section>`;
    }).join("");
  }

  function edit(client) {
    formModal(client ? "Editar negocio" : "Nuevo negocio", CLIENT_FIELDS, client || {estado: "Prospecto"}, async values => {
      if (!values.nombre) throw new Error("Indica el nombre del negocio.");
      const saved = client ? await DB.put("clientes", encodeURIComponent(client.id), values) : await DB.add("clientes", values);
      clients = [...clients.filter(item => item.id !== saved.id), saved];
      render();
      el.querySelector("[data-add-client]").focus({preventScroll: true});
    }, client ? async () => {
      await DB.del("clientes", encodeURIComponent(client.id));
      clients = clients.filter(item => item.id !== client.id);
      render();
      el.querySelector("[data-add-client]").focus({preventScroll: true});
    } : undefined);
  }

  async function move(id, stage, restoreFocus = false) {
    const client = clients.find(item => item.id === id);
    if (!client || client.estado === stage || activeChanges.has(id)) return;
    activeChanges.add(id);
    const control = [...board.querySelectorAll("[data-move]")].find(node => node.dataset.move === id);
    if (control) control.disabled = true;
    try {
      const saved = await DB.put("clientes", encodeURIComponent(id), {estado: stage});
      const index = clients.findIndex(item => item.id === id);
      if (index >= 0) clients[index] = saved;
      render();
      if (restoreFocus) [...board.querySelectorAll("[data-move]")].find(node => node.dataset.move === id)?.focus();
      toast(`${client.nombre} pasó a ${stage}.`);
    } catch (error) {
      if (control) control.value = client.estado;
      toast(error.message);
    } finally {
      if (control) control.disabled = false;
      activeChanges.delete(id);
    }
  }

  el.querySelector("[data-add-client]").onclick = () => edit();
  el.onclick = event => {
    const button = event.target.closest("[data-client]");
    if (button) edit(clients.find(client => client.id === button.dataset.client));
  };
  search.oninput = () => { el.dataset.query = search.value; render(); };
  board.onchange = event => { if (event.target.dataset.move) move(event.target.dataset.move, event.target.value, true); };
  function clearDrag() {
    highlighted?.classList.remove("drop-target");
    highlighted = dragged = null;
  }
  board.ondragstart = event => {
    const card = event.target.closest("[data-drag]");
    if (!card || activeChanges.has(card.dataset.drag)) { event.preventDefault(); return; }
    dragged = card.dataset.drag;
    event.dataTransfer.setData("text/plain", dragged);
    event.dataTransfer.effectAllowed = "move";
  };
  board.ondragover = event => {
    const column = event.target.closest("[data-stage]");
    if (!dragged || !column) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    highlighted?.classList.remove("drop-target");
    column.classList.add("drop-target");
    highlighted = column;
  };
  board.ondrop = event => {
    const stage = event.target.closest("[data-stage]")?.dataset.stage;
    if (dragged && stage) {
      event.preventDefault();
      move(dragged, stage);
    }
    clearDrag();
  };
  board.ondragend = clearDrag;
  render();
};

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
    $("#qrOut").innerHTML = `<div class="qr-preview"><img src="${svg}" alt="Código QR"></div>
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


/* Plantillas basadas en las tres guías locales de Ganar dinero. */
const SALES_TEMPLATES = {
  Fiverr: (offer, result, price, term) =>
    `Puedo ayudarte con ${offer}. La entrega incluye ${result}. ${price} ${term}\n\n¿Qué materiales tienes listos? Con eso te confirmo el paquete, los límites y las revisiones por Fiverr.`,
  Freelance: (offer, result, price, term) =>
    `Puedo encargarme de ${offer}. Propongo un primer hito con esta entrega: ${result}. ${price} ${term}\n\n¿Te encaja como primera entrega? Si me compartes los requisitos y los materiales autorizados, concretamos cómo dar el hito por terminado y las revisiones.`,
  "Producto digital": (offer, result, price, term) =>
    `Tengo disponible ${offer}. Recibirías ${result}. ${price} ${term}\n\n¿Con qué programa y versión trabajas? Puedo confirmar compatibilidad, formatos y licencia y enseñarte una muestra antes de que decidas.`,
};
const SALES_REPLIES = {
  Precio: result => `Entiendo que quieras ajustar el presupuesto. Podemos reducir el alcance y empezar con lo imprescindible de esta entrega: ${result}. ¿Qué parte te interesa resolver primero?`,
  Plazo: result => `Entiendo que lo necesites pronto. Podemos priorizar una primera versión de ${result}. ¿Qué necesitas tener listo y para qué fecha? Así te confirmo si puedo llegar.`,
  Confianza: result => `Podemos acordar cómo revisar ${result} antes de empezar. ¿Qué te gustaría comprobar para saber si te encaja? Si tengo una muestra propia comparable, te la enseño.`,
  Compatibilidad: result => `Antes de cerrar, quiero asegurarme de que puedas usar ${result}. ¿Qué programa, versión y formato necesitas?`,
};

BUSINESS.mensajes = el => {
  if (el.firstElementChild?.matches(".sales-workbench")) return;
  el.innerHTML = `<div class="grid2 sales-workbench"><form class="card">
    <h2>Preparar un mensaje</h2>
    <div class="form">
      <label>Plantilla<select name="template">${Object.keys(SALES_TEMPLATES).map(key => `<option>${key}</option>`).join("")}</select></label>
      <label>Tipo de mensaje<select name="reply"><option value="">Oferta</option>${Object.keys(SALES_REPLIES).map(key => `<option value="${key}">Objeción · ${key}</option>`).join("")}</select></label>
      <label class="wide">Servicio o producto<input name="offer" maxlength="160" required></label>
      <label class="wide">Qué recibe el cliente<input name="result" maxlength="220" required></label>
      <label>Precio acordado o propuesto<input name="price" placeholder="Opcional" maxlength="100"></label>
      <label>Plazo de entrega<input name="term" placeholder="Opcional" maxlength="100"></label>
      <button class="primary wide" type="submit">Generar borrador</button>
    </div>
    </form><section class="card"><h2>Borrador</h2>
      <label class="caja-search">Revisa y edita el texto<textarea rows="9" placeholder="Aquí aparecerá tu mensaje."></textarea></label>
      <button type="button" class="ghost" data-copy disabled>Copiar</button>
    </section></div>`;
  const form = el.querySelector("form");
  const output = el.querySelector("textarea");
  const copy = el.querySelector("[data-copy]");
  form.elements.reply.onchange = () => { form.elements.offer.required = !form.elements.reply.value; };
  form.onsubmit = event => {
    event.preventDefault();
    const values = new FormData(form);
    const get = name => values.get(name).trim();
    const reply = get("reply");
    const result = get("result");
    const offer = get("offer");
    if (!result || (!reply && !offer)) return toast("Completa los datos de la entrega.");
    const price = get("price");
    const term = get("term");
    output.value = (reply ? SALES_REPLIES[reply](result) :
      SALES_TEMPLATES[get("template")](offer, result, price ? `Precio propuesto: ${price}.` : "", term ? `Plazo propuesto: ${term}.` : ""))
      .replace(/ +\n/g, "\n");
    copy.disabled = false;
    output.focus();
  };
  output.oninput = () => { copy.disabled = !output.value.trim(); };
  copy.onclick = async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(output.value);
      else {
        output.select();
        if (!document.execCommand("copy")) throw new Error();
      }
      toast("Borrador copiado.");
    } catch {
      output.focus();
      output.select();
      toast("Seleccioné el borrador. Usa el menú del dispositivo para copiarlo.");
    }
  };
};
