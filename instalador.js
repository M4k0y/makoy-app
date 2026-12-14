const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const corto = (r) => String(r).replace(/^\/Volumes\/EXT\//, "EXT/").replace(/^\/Users\/(?!Shared\/)[^/]+\//, "~/");
let subiendo = 0;
const porSubir = [];

function aviso(texto, error = false) {
  $("notice").textContent = texto;
  $("notice").className = error ? "error" : "";
}

function pintar(d) {
  const conexion = $("estado-conexion");
  conexion.hidden = Boolean(d.ext);
  conexion.textContent = d.ext ? "" : "El disco EXT está desconectado. Conéctalo para instalar.";
  $("carpeta").textContent = corto(d.carpeta);
  const h = d.historial || [];
  const cola = d.cola || [];
  const pr = d.progreso;
  const barra = pr ? `<p>${esc(pr.fase)}${pr.pct != null ? ` · ${pr.pct}%` : "…"}</p>
    <progress max="100" ${pr.pct == null ? "" : `value="${Number(pr.pct)}"`} aria-label="Progreso de instalación"></progress>` : "";
  $("cola").innerHTML = (d.en_curso || cola.length)
    ? `<div class="mk-stat"><b>${cola.length}</b><span>En espera</span></div>`
      + (d.en_curso ? `<div class="item"><b>Instalando ${esc(d.en_curso)}</b>${barra}</div>` : "")
      + (cola.length ? `<ol>${cola.map(n => `<li>${esc(n)}</li>`).join("")}</ol>` : "")
    : '<p class="mk-empty">Suelta un archivo para empezar una instalación.</p>';
  $("hist").innerHTML =
    (h.length ? h.map((r) => `<div class="item">
      <span class="mk-chip ${r.ok ? "ok" : "bad"}">${r.ok ? "Instalado" : "Error"}</span> <b>${esc(r.archivo)}</b>
      <span class="muted"> · ${new Date(r.fecha * 1000).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}</span>
      ${r.instalado.map((x) => `<p>${esc(x.tipo)}: ${esc(x.nombre)}${x.destino ? ` → ${esc(corto(x.destino))}` : ""}</p>`).join("")}
      ${(r.avisos || []).map((x) => `<p class="mal">${esc(x)}</p>`).join("")}
      ${r.error ? `<p class="mal">${esc(r.error)}</p>` : ""}
    </div>`).join("") : `<p class="mk-empty">Las instalaciones completadas aparecerán aquí.</p>`);
}

// ---- contraseñas: la lista solo se repinta si cambia, para no borrar lo que estás escribiendo
let firmaEspera = "";

function pintarEspera(lista, recordadas, siete) {
  $("claves-contenido").hidden = !lista.length;
  $("claves-vacias").hidden = Boolean(lista.length);
  $("recordadas").innerHTML = recordadas
    ? `Contraseñas recordadas: ${recordadas}. <button type="button" class="olvidar" id="olvidar">Olvidarlas</button>` : "";
  const firma = JSON.stringify([lista, siete]);
  if (firma === firmaEspera) return;
  firmaEspera = firma;
  const valores = {};
  const foco = document.activeElement?.dataset?.id;
  document.querySelectorAll("#esperan input").forEach((i) => { valores[i.dataset.id] = i.value; });
  $("esperan").innerHTML = (siete ? "" : `<p class="mal">Falta 7-Zip (brew install sevenzip): sin él los rar con contraseña no se abren.</p>`) +
    lista.map((t) => {
      const mal = t.error === "La contraseña no es correcta";
      return `<div class="item espera">
        <b>${esc(t.nombre)}</b>
        <span class="${mal ? "mal" : "muted"}"> · ${esc(t.error || "Pide contraseña")}${mal && t.intentos > 1 ? ` (${t.intentos} intentos)` : ""}</span>
        ${t.dentro ? `<p>La pide ${esc(t.dentro)}, que va dentro.</p>` : ""}
        ${mal && t.detalle ? `<p>7-Zip dice: ${esc(t.detalle)}</p>` : ""}
        <form class="bar" data-form="${esc(t.id)}" autocomplete="off">
          <input class="clave" type="password" data-id="${esc(t.id)}" placeholder="${mal ? "Vuelve a escribirla" : "Contraseña de este"}"
            aria-label="Contraseña de ${esc(t.nombre)}" autocomplete="off" spellcheck="false">
          <button type="submit">Probar</button>
          <button class="danger" type="button" data-quitar="${esc(t.id)}">Quitar</button>
        </form>
      </div>`;
    }).join("");
  document.querySelectorAll("#esperan input").forEach((i) => {
    if (valores[i.dataset.id]) i.value = valores[i.dataset.id];
    if (foco && foco === i.dataset.id) i.focus();
  });
  verClaves();
}

function verClaves() {
  const tipo = $("ver-claves").checked ? "text" : "password";
  document.querySelectorAll("input.clave").forEach((i) => { i.type = tipo; });
}

async function post(ruta, cuerpo) {
  const r = await fetch(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.detail || `Error ${r.status}`);
  return d;
}

async function probarClave(input, id = null) {
  const clave = input.value;
  if (!clave) { input.focus(); return; }
  try {
    const d = await post("/api/instalador/clave", { clave, id });
    input.value = "";
    aviso(d.probando > 1 ? `Probando la contraseña en ${d.probando} archivos…` : "Probando la contraseña…");
  } catch (e) {
    aviso(e.message, true);
  }
  cargar();
}

$("clave-todos").addEventListener("submit", (e) => { e.preventDefault(); probarClave($("clave-global")); });
$("esperan").addEventListener("submit", (e) => {
  e.preventDefault();
  const id = e.target.dataset.form;
  probarClave(e.target.querySelector("input"), id);
});
$("esperan").addEventListener("click", async (e) => {
  const id = e.target.dataset?.quitar;
  if (!id) return;
  try { await post("/api/instalador/quitar", { id }); aviso("Quitado de la lista"); } catch (err) { aviso(err.message, true); }
  cargar();
});
$("recordadas").addEventListener("click", async (e) => {
  if (e.target.id !== "olvidar") return;
  try { await post("/api/instalador/olvidar", {}); aviso("Contraseñas olvidadas"); } catch (err) { aviso(err.message, true); }
  cargar();
});
$("ver-claves").addEventListener("change", verClaves);

const icono = (trazo) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${trazo}"/></svg>`;
const caja = icono("M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10");
const archivo = icono("M6 3h8l4 4v14H6zM14 3v5h4M9 13h6m-6 4h6");
const QUE = { instalador: "otro instalador: puede que también haga falta", plugin: "plugin", lee: "instrucciones: léelas antes",
  sonido: "presets o sonidos", comprimido: "comprimido", carpeta: "carpeta", archivo: "archivo" };
// ---- «Por instalar»: tarjetas con dónde va cada cosa y un botón por instalador
let firmaPend = "";
function pintarPend(lista) {
  $("pend-panel").hidden = !lista.length;
  const firma = JSON.stringify(lista);
  if (firma === firmaPend) return;
  firmaPend = firma;
  const abierto = lista.find((x) => x.estado === "abierto");
  const etiqueta = { listo: "Listo para instalar", abierto: "Instalando… ciérralo al terminar", revisar: "No he visto nada nuevo" };
  $("pend").innerHTML = lista.map((x) => `<article class="tarjeta">
    <header><span class="ico" aria-hidden="true">${caja}</span>
      <div><h3>${esc(x.nombre)}</h3><small>de ${esc(x.origen || "una descarga")}</small></div>
      <span class="mk-chip estado ${esc(x.estado)}">${esc(etiqueta[x.estado] || x.estado)}</span></header>
    <ul>${(x.donde || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
    ${(x.extras || []).length ? `<div class="extras"><small>También venía${x.extras.length > 1 ? "n" : ""} con él:</small>
      ${x.extras.map((e) => `<div class="extra"><span class="ico-p" aria-hidden="true">${archivo}</span>
        <span class="grow">${esc(e.nombre)}<small> · ${esc(QUE[e.clase] || "Archivo")}</small></span>
        <button data-extra="abrir" data-id="${esc(x.id)}" data-n="${esc(e.nombre)}">Abrir</button>
        <button data-extra="finder" data-id="${esc(x.id)}" data-n="${esc(e.nombre)}" title="Lo enseña seleccionado en el Finder para que lo arrastres">Mostrar en Finder</button></div>`).join("")}</div>` : ""}
    ${x.estado === "revisar" ? `<p class="mal" style="margin:0">Si lo has instalado bien, dale a «Ya está»; si no, ábrelo otra vez.</p>` : ""}
    <div class="bar">
      ${x.estado === "abierto" ? "" : `<button class="primary" data-pend="abrir" data-id="${esc(x.id)}" ${abierto ? "disabled" : ""}>${x.estado === "revisar" ? "Abrir otra vez" : "Instalar"}</button>`}
      <button data-pend="listo" data-id="${esc(x.id)}">Ya está</button>
      <button class="danger" data-pend="quitar" data-id="${esc(x.id)}">Quitar</button>
    </div></article>`).join("");
}

$("pend").addEventListener("click", async (e) => {
  const x = e.target.closest("button[data-extra]");
  if (x) {
    try { await post("/api/instalador/extra", { id: x.dataset.id, nombre: x.dataset.n, accion: x.dataset.extra }); } catch (err) { aviso(err.message, true); }
    return;
  }
  const b = e.target.closest("button[data-pend]");
  if (!b) return;
  b.disabled = true;
  try { await post(`/api/instalador/pendiente/${b.dataset.pend}`, { id: b.dataset.id }); } catch (err) { aviso(err.message, true); }
  cargar();
});

async function cargar() {
  try {
    const r = await fetch("/api/instalador");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 501) {
        $("elegir").disabled = true;
        $("archivo").disabled = true;
      }
      throw new Error(d.detail || `Error ${r.status}`);
    }
    pintar(d);
    pintarEspera(d.esperan || [], d.claves_recordadas || 0, d.siete !== false);
    pintarPend(d.pendientes || []);
  } catch (e) {
    const conexion = $("estado-conexion");
    conexion.textContent = "No se pudo consultar la cola. " + e.message;
    conexion.hidden = false;
  }
}

// Las subidas van de una en una (varios rar a la vez saturaban el disco); luego el servidor los instala en cola
function subir(f) {
  porSubir.push(f);
  if (porSubir.length === 1) siguiente();
}

async function siguiente() {
  const f = porSubir[0];
  if (!f) return;
  try { await subirUno(f); } finally { porSubir.shift(); siguiente(); }
}

async function subirUno(f) {
  subiendo++;
  aviso(`Subiendo ${f.name}${porSubir.length > 1 ? ` (quedan ${porSubir.length - 1})` : ""}…`);
  try {
    const r = await fetch(`/api/instalador/subir?nombre=${encodeURIComponent(f.name)}`, { method: "POST", body: f });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.detail || `Error ${r.status}`);
    aviso(`${f.name}: en cola para instalar`);
  } catch (e) {
    aviso(`${f.name}: ${e.message}`, true);
  } finally {
    subiendo--;
    cargar();
  }
}

const zona = $("zona");
for (const ev of ["dragenter", "dragover"]) zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.add("encima"); });
for (const ev of ["dragleave", "drop"]) zona.addEventListener(ev, () => zona.classList.remove("encima"));
zona.addEventListener("drop", (e) => {
  e.preventDefault();
  if ($("archivo").disabled) return;
  const fs = [...e.dataTransfer.files];
  if (fs.some((f) => !f.type && f.size % 4096 === 0 && /\.(app|vst3|component|vst|clap)$/i.test(f.name)))
    aviso("Las apps y plugins sueltos (sin comprimir) son carpetas: arrástralos a EXT/Instalar en el Finder.", true);
  fs.filter((f) => !/\.(app|vst3|component|vst|clap)$/i.test(f.name)).forEach(subir);
});
$("archivo").addEventListener("change", (e) => [...e.target.files].forEach(subir));

window.cargar = cargar;
cargar();
setInterval(() => { if (!document.hidden && !subiendo) cargar(); }, 2000);

$("elegir").addEventListener("click", () => $("archivo").click());
document.addEventListener("DOMContentLoaded", () => {
  const enlaces = [...document.querySelectorAll(".marco-nav a")];
  function marcarSeccion() {
    const destino = enlaces.find(enlace => enlace.hash === location.hash) || enlaces[0];
    for (const enlace of enlaces) {
      if (enlace === destino) enlace.setAttribute("aria-current", "location");
      else enlace.removeAttribute("aria-current");
    }
  }
  window.addEventListener("hashchange", marcarSeccion);
  marcarSeccion();
  window.MakoyEco?.add([
    ...enlaces.map(enlace => ({t: enlace.textContent.trim(), g: "Instalador", href: enlace.href})),
    {t: "Elegir archivos para instalar", run() { $("elegir").click(); }},
  ]);
});
