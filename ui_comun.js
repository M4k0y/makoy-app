const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const fmtDate = d => d ? new Date(d + "T12:00").toLocaleDateString("es-ES", {day: "numeric", month: "short"}) : "";
const daysTo = d => Math.round((new Date(d + "T12:00") - new Date(today() + "T12:00")) / 864e5);
const eur = n => (Math.round((+n || 0) * 100) / 100).toLocaleString("es-ES", {style: "currency", currency: "EUR"});

async function dbRequest(url, options) {
  let response;
  try { response = await fetch(url, options); }
  catch { throw new Error("No hay conexión con Makoy. Vuelve a intentarlo."); }
  let data;
  try { data = await response.json(); }
  catch { throw new Error("No se ha podido leer la respuesta de Makoy. Vuelve a intentarlo."); }
  if (!response.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "No se ha podido completar la operación.");
  return data;
}
const DB = {
  list: c => dbRequest(`/api/db/${c}`),
  add: (c, o) => dbRequest(`/api/db/${c}`, {method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(o)}),
  put: (c, id, o) => dbRequest(`/api/db/${c}/${id}`, {method: "PUT", headers: {"Content-Type":"application/json"}, body: JSON.stringify(o)}),
  del: (c, id) => dbRequest(`/api/db/${c}/${id}`, {method: "DELETE"}),
};
const DEFAULT_SETTINGS = {id: "yo", compis: (window.PERFIL?.compis || ["Yo"]).join(", "), presupuesto: 100, comensales: 3, proteina: 1.8,
  negocio: "", email: "", telefono: "", web: "", voz_baja: "", voz_alta: ""};
async function settings() {
  if (window.ME?.role === "friend") return {...DEFAULT_SETTINGS, ...(await (await fetch("/api/casa/ajustes")).json())};
  const s = (await DB.list("ajustes")).find(x => x.id === "yo");
  return {...DEFAULT_SETTINGS, ...(s || {})};
}

/* ---------- formularios y listas genéricos ---------- */
function fieldHtml(f, v) {
  const val = v ?? f.def ?? "";
  const wide = f.type === "textarea" || f.wide ? "wide" : "";
  if (f.type === "select") return `<label class="${wide}">${f.label}<select name="${f.k}">${f.options.map(o => `<option ${o === val ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
  if (f.type === "textarea") return `<label class="wide">${f.label}<textarea name="${f.k}">${esc(val)}</textarea></label>`;
  return `<label class="${wide}">${f.label}<input name="${f.k}" type="${f.type || "text"}" value="${esc(val)}" ${f.type === "number" ? 'step="any"' : ""} ${f.ph ? `placeholder="${esc(f.ph)}"` : ""}></label>`;
}
function readForm(el, fields) {
  const o = {};
  fields.forEach(f => { const i = el.querySelector(`[name="${f.k}"]`); if (i) o[f.k] = f.type === "number" ? (i.value === "" ? null : +i.value) : i.value.trim(); });
  return o;
}
function modal(html) {
  const previousFocus = document.activeElement;
  const m = document.createElement("div"); m.className = "modal fade form-overlay";
  m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.tabIndex = -1;
  m.innerHTML = `<div class="card">${html}</div>`;
  m.setAttribute("aria-label", m.querySelector("h2,h3")?.textContent || "Ventana de Makoy");
  const focusable = () => [...m.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(node => node.getClientRects().length > 0);
  const remove = m.remove.bind(m);
  m.remove = () => { remove(); if (previousFocus?.isConnected) previousFocus.focus({preventScroll:true}); };
  m.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); m.remove(); }
    if (e.key === "Tab") {
      const nodes = focusable(), first = nodes[0], last = nodes.at(-1);
      if (!first) { e.preventDefault(); m.focus(); }
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === m)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  m.onclick = e => { if (e.target === m) m.remove(); };
  document.body.appendChild(m);
  requestAnimationFrame(() => { if (m.isConnected) (focusable()[0] || m).focus(); });
  return m;
}
function formModal(title, fields, item, onSave, onDelete) {
  const m = modal(`<h3 style="margin:0">${esc(title)}</h3><div class="form">${fields.map(f => fieldHtml(f, item?.[f.k])).join("")}</div>
    <p id="fmError" class="err" role="alert" hidden></p>
    <div class="actions" style="margin-top:16px"><button id="fmSave">Guardar</button><button class="ghost" id="fmCancel">Cancelar</button>
    ${onDelete ? '<button class="ghost" id="fmDel" style="margin-left:auto;color:var(--err)">Borrar</button>' : ""}</div>`);
  const save = m.querySelector("#fmSave"), del = m.querySelector("#fmDel"), error = m.querySelector("#fmError");
  let busy = false;
  const run = async (button, label, action) => {
    if (busy) return;
    busy = true; save.disabled = true; if (del) del.disabled = true;
    const original = button.textContent; button.textContent = label; error.hidden = true;
    try { if (await action() !== false) m.remove(); }
    catch (err) { error.textContent = "No se ha podido guardar el cambio: " + (err.message || "Vuelve a intentarlo."); error.hidden = false; }
    finally { busy = false; save.disabled = false; if (del) del.disabled = false; button.textContent = original; }
  };
  m.querySelector("#fmCancel").onclick = () => m.remove();
  save.onclick = () => run(save, "Guardando…", () => onSave(readForm(m, fields)));
  if (onDelete) del.onclick = () => { if (!busy && confirm("¿Borrar? No se puede deshacer.")) return run(del, "Borrando…", onDelete); };
  m.querySelector("input,select,textarea")?.focus();
}
