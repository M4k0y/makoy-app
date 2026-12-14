import {$, api, esc, problem, status} from "./apps_sueltas.js";

const library = $("#library");
const manager = $("#manager");
const recent = $("#recent");
const modeButton = $("#game-mode");
const mac = "/api/mac";
const modePath = mac + "/modo-juego";
const storageKey = "makoy.arena.favorites";
const gameKey = game => game.id || game.ruta;
const fallbackCover = "/static/iconos/arena-512.png";
const starIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/></svg>';
const favorites = new Set();
try {
  for (const key of JSON.parse(localStorage.getItem(storageKey) || "[]")) favorites.add(key);
} catch {}
let favoritesOnly = false;
let games = [];
let libraryError = null;
let pending = false;
let refreshing = false;
let revision = 0;

function played(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (!minutes) return seconds ? "< 1 min" : "Sin tiempo registrado";
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

function settings(game) {
  const a = game.ajustes;
  if (!a) return "";
  return `<details data-settings="${esc(game.ruta)}"><summary>Ajustes · ${esc(a.fps)} FPS</summary>
    <form>
      <fieldset>
        <label class="bar">Escala <output>${esc(a.escala)}</output>
          <input name="escala" type="range" min="0.5" max="1" step="0.01" value="${esc(a.escala)}"></label>
        <label class="bar">FPS <select name="fps">
          <option value="30"${a.fps === 30 ? " selected" : ""}>30</option>
          <option value="60"${a.fps === 60 ? " selected" : ""}>60</option>
        </select></label>
        <label class="check"><input name="sobremesa" type="checkbox"${a.sobremesa ? " checked" : ""}> Modo sobremesa</label>
        <label class="check"><input name="pantalla_completa" type="checkbox"${a.pantalla_completa ? " checked" : ""}> Pantalla completa</label>
        <label class="check"><input name="ver_fps" type="checkbox"${a.ver_fps ? " checked" : ""}> Mostrar FPS</label>
        <button type="submit">Guardar ajustes</button>
        <p><small>Los cambios se aplican al abrir el juego.</small></p>
      </fieldset>
    </form></details>`;
}

async function action(control, work, message) {
  if (pending) return;
  pending = true;
  revision++;
  control.disabled = true;
  status("En curso…");
  try {
    await work();
    status(message);
    setTimeout(() => refresh(true), 1800);
  } catch (error) {
    status(error.message, true);
  } finally {
    pending = false;
    control.disabled = false;
  }
}

function renderGames() {
  if (libraryError) {
    library.innerHTML = problem(libraryError);
    return;
  }
  const filter = $("#filter").value.trim().toLocaleLowerCase("es");
  const matches = games.filter(j => (!favoritesOnly || favorites.has(gameKey(j))) &&
    j.nombre.toLocaleLowerCase("es").includes(filter));
  const order = $("#sort").value;
  matches.sort((a, b) => (order === "recent" ? b.ultima_partida - a.ultima_partida
    : order === "hours" ? b.segundos_jugados - a.segundos_jugados : 0) || a.nombre.localeCompare(b.nombre, "es"));
  const empty = !games.length ? "No se encontraron juegos. Comprueba que EXT esté conectado."
    : favoritesOnly && !filter ? "Marca un juego con la estrella para guardarlo aquí." : "Cambia la búsqueda o desactiva el filtro de favoritos.";
  $("#overview").textContent = `${games.length} en la biblioteca · ${games.filter(j => j.abierto).length} abiertos`;
  const open = new Set([...library.querySelectorAll("details[open]")].map(d => d.dataset.settings));
  library.innerHTML = matches.length ? matches.map((j, i) => {
    const state = j.abierto ? (j.tapada ? "Abierto · ventana tapada" : j.fps == null ? "Abierto" : `Abierto · ${j.fps} FPS`)
      : j.compilando ? "Compilando…" : j.error || (j.log_at ? `Última sesión: ${new Date(j.log_at * 1000).toLocaleDateString("es-ES")}` : "");
    return `<article class="mk-card game${j.abierto ? " active" : ""}" data-index="${i}">
      <img class="game-cover" loading="lazy" decoding="async" src="${esc(j.portada || fallbackCover)}" alt="">
      <div class="game-content">
      <div class="bar"><h3 class="grow">${esc(j.nombre)}</h3>
        <button type="button" class="star" data-favorite aria-label="Favorito: ${esc(j.nombre)}" aria-pressed="${favorites.has(gameKey(j))}">${starIcon}</button>
      </div>
      <p class="muted">${esc(played(j.segundos_jugados))}</p>
      ${state ? `<p class="${j.error && !j.abierto ? "error" : "muted"}">${esc(state)}</p>` : ""}
      <div class="bar">${j.abierto ? '<button class="danger" data-action="cerrar">Cerrar</button>' : j.compilando ? "" :
        '<button class="primary" data-action="modo">Jugar</button><button class="ghost" data-action="abrir">Abrir</button><button class="ghost" data-action="lanzador">Abrir lanzador</button>'}</div>
      ${settings(j)}
    </div></article>`;
  }).join("") : `<p class="mk-empty">${empty}</p>`;

  for (const card of library.querySelectorAll("article")) {
    const j = matches[Number(card.dataset.index)];
    $("img", card).onerror = event => {
      const img = event.currentTarget;
      img.onerror = null;
      img.src = fallbackCover;
    };
    const star = $("[data-favorite]", card);
    star.onclick = () => {
      const key = gameKey(j);
      if (favorites.has(key)) favorites.delete(key);
      else favorites.add(key);
      try {
        localStorage.setItem(storageKey, JSON.stringify([...favorites]));
      } catch {
        status("Los favoritos se conservarán mientras esta página siga abierta.", true);
      }
      if (favoritesOnly && !favorites.has(key)) {
        renderGames();
        $("#favorites").focus();
      } else {
        star.setAttribute("aria-pressed", String(favorites.has(key)));
      }
    };
    for (const button of card.querySelectorAll("[data-action]")) {
      button.onclick = () => {
        const name = button.dataset.action;
        if (name === "cerrar" && !confirm("¿Cerrar el juego? Guarda antes la partida.")) return;
        if (name === "modo") {
          if (modeButton.getAttribute("aria-pressed") !== "true" &&
              !confirm("¿Jugar con Modo juego? Se cerrarán apps de fondo y se pausarán las compilaciones y descargas activas.")) return;
          action(button, () => api(mac + "/abrir", {ruta: j.ruta, id: j.id, modo_juego: true}),
            "Modo juego activado. Apertura solicitada en el Mac.");
          return;
        }
        action(button, () => api(`${mac}/juego/${name === "cerrar" ? "cerrar" : "abrir"}`, {
          ruta: j.ruta, id: j.id, lanzador: name === "lanzador",
        }), name === "cerrar" ? "Cierre solicitado en el Mac." : "Apertura solicitada en el Mac.");
      };
    }
    const form = $("form", card);
    if (!form) continue;
    $("details", card).open = open.has(j.ruta);
    form.escala.oninput = () => { $("output", form).value = form.escala.value; };
    form.onsubmit = event => {
      event.preventDefault();
      const body = {
        ruta: j.ruta, escala: Number(form.escala.value), fps: Number(form.fps.value),
        sobremesa: form.sobremesa.checked, pantalla_completa: form.pantalla_completa.checked,
        ver_fps: form.ver_fps.checked,
      };
      action($("fieldset", form), async () => {
        const result = await api(mac + "/juego/ajustes", body);
        j.ajustes = result.ajustes;
        $("summary", card).textContent = `Ajustes · ${result.ajustes.fps} FPS`;
      }, "Ajustes guardados.");
    };
  }
}

function renderActivity() {
  const candidates = games.filter(j => (j.abierto || j.ultima_partida) && !j.compilando)
    .sort((a, b) => Number(b.abierto) - Number(a.abierto) || b.ultima_partida - a.ultima_partida).slice(0, 4);
  $("#continue").hidden = !candidates.length;
  recent.innerHTML = candidates.map((j, i) => `<article>
    <img src="${esc(j.portada || fallbackCover)}" alt="" width="58" height="58">
    <div><h3>${esc(j.nombre)}</h3><small>${j.abierto ? "Ahora en el Mac" : esc(new Date(j.ultima_partida * 1000).toLocaleDateString("es-ES"))}</small></div>
    ${j.abierto ? "" : `<button data-index="${i}">Jugar</button>`}</article>`).join("");
  for (const button of recent.querySelectorAll("button")) {
    const j = candidates[Number(button.dataset.index)];
    button.onclick = () => action(button, () => api(mac + "/juego/abrir", {ruta: j.ruta, id: j.id}), "Apertura solicitada en el Mac.");
  }
  const week = games.filter(j => j.segundos_semana > 0).sort((a, b) => b.segundos_semana - a.segundos_semana);
  const total = week.reduce((sum, j) => sum + j.segundos_semana, 0);
  $("#week").innerHTML = total ? `<div class="mk-stat"><b>${esc(played(total))}</b><span>Tiempo desde el lunes</span></div>
    <div class="mk-stat"><b>${week.length}</b><span>Juegos jugados</span></div>
    <div class="mk-stat"><b>${esc(week[0].nombre)}</b><span>Más jugado</span></div>`
    : '<p class="mk-empty">Juega una partida para registrar tiempo esta semana.</p>';
}

function renderMode(mode) {
  modeButton.disabled = false;
  modeButton.removeAttribute("title");
  modeButton.setAttribute("aria-pressed", String(!!mode.activo));
  modeButton.textContent = mode.activo ? "Salir del modo juego" : "Modo juego";
  const details = $("#mode-details");
  details.className = "mk-chip" + (mode.activo ? " accent" : "");
  details.textContent = mode.activo ? [
    "Modo juego activo",
    mode.cerradas?.length ? `Apps cerradas: ${mode.cerradas.join(", ")}` : "",
    mode.pausados?.length ? "Compilaciones en pausa" : "",
    mode.descargas_pausadas ? "Descargas en pausa" : "",
    "Al salir se reanuda la actividad pausada.",
  ].filter(Boolean).join(" · ") : "Modo juego desactivado";
  modeButton.onclick = () => {
    if (!mode.activo && !confirm("¿Activar Modo juego? Makoy puede cerrar apps de fondo y pausará las compilaciones y descargas activas.")) return;
    action(modeButton, async () => {
      renderMode(await api(modePath, {activar: !mode.activo, pausar: true}));
    }, mode.activo ? "Modo juego desactivado." : "Modo juego activado.");
  };
}

function compilationDetails(build) {
  const elapsed = seconds => seconds < 60 ? `${seconds} s` : played(seconds);
  const steps = build.paso ? `Paso ${build.paso} de ${build.pasos}` : "Preparando";
  const timing = [
    build.eta_s != null ? `Quedan ~${elapsed(build.eta_s)} en este paso`
      : build.en_fase_s != null ? `${elapsed(build.en_fase_s)} en este paso` : "",
    build.total_s != null ? `${elapsed(build.total_s)} en total` : "",
  ].filter(Boolean);
  return `<div class="row"><div class="grow"><strong>${esc(build.juego)}</strong>
    <p class="muted">${[steps, build.fase, build.pct_paso != null ? build.pct_paso + "%" : "", build.detalle].filter(Boolean).map(esc).join(" · ")}</p>
    ${build.pct != null ? `<progress max="100" value="${esc(build.pct)}" aria-label="Progreso de compilación"></progress>` : ""}
    ${timing.length ? `<p class="muted">${esc(timing.join(" · "))}</p>` : ""}
    ${build.lineas?.length ? `<details data-key="build:${esc(build.juego)}"><summary>Detalle de la compilación</summary><pre>${esc(build.lineas.join("\n"))}</pre></details>` : ""}
    </div></div>`;
}

function renderManager(g) {
  const open = new Set([...manager.querySelectorAll("details[open]")].map(d => d.dataset.key));
  manager.innerHTML = `<p class="muted">${g.corriendo ? "Gestor en marcha" : "Gestor detenido"} ·
    ${g.pausada ? "Compilaciones en pausa" : g.compilaciones.length ? "Compilaciones activas" : "Sin compilaciones activas"}</p>
    ${g.pausada || g.compilaciones.length ? `<button id="compilation">${g.pausada ? "Reanudar compilaciones" : "Pausar compilaciones"}</button>` : ""}
    ${g.compilaciones.map(compilationDetails).join("")}
    <p class="muted">En cola: ${esc(g.pendientes.join(", ") || "Ninguno")}</p>
    ${Object.keys(g.hechos || {}).length ? `<p class="muted">Hechos: ${esc(Object.keys(g.hechos).join(", "))}</p>` : ""}
    ${g.probar.length ? `<p class="muted">Por probar: ${esc(g.probar.join(", "))}</p>` : ""}
    ${g.malos.length ? `<p class="error">Con errores: ${esc(g.malos.join(", "))}</p>` : ""}
    ${g.avisos.map(line => `<p class="error">${esc(line)}</p>`).join("")}
    ${g.pruebas.length ? `<details data-key="tests"><summary>Pruebas recientes</summary><pre>${esc(g.pruebas.join("\n"))}</pre></details>` : ""}
    ${g.builds.length ? `<details data-key="builds"><summary>Última compilación por juego</summary>
      ${g.builds.map(b => `<div class="row"><div class="grow"><strong>${esc(b.juego)}</strong><p class="muted">${esc(b.ultima)}</p></div></div>`).join("")}</details>` : ""}
    <details data-key="log"><summary>Registro del gestor</summary><pre>${esc(g.log.join("\n") || "Sin entradas")}</pre></details>`;
  for (const details of manager.querySelectorAll("details")) details.open = open.has(details.dataset.key);
  const button = $("#compilation");
  if (button) button.onclick = () => action(button,
    () => api(mac + "/compilacion/" + (g.pausada ? "reanudar" : "pausar"), {}),
    g.pausada ? "Compilaciones reanudadas." : "Compilaciones en pausa.");
}

async function refresh(force = false) {
  if (refreshing || pending || (!force && document.hidden)) return;
  refreshing = true;
  const start = revision;
  try {
    const [list, builds, mode] = await Promise.allSettled([api(mac + "/juegos2"), api(mac + "/gestor"), api(modePath)]);
    if (start !== revision || pending) return;
    libraryError = list.status === "rejected" ? list.reason : null;
    if (!libraryError) games = list.value;
    if (force || (!library.contains(document.activeElement) && !library.querySelector("details[open]"))) renderGames();
    if (!libraryError && (force || !recent.contains(document.activeElement))) renderActivity();
    if (mode.status === "fulfilled") renderMode(mode.value);
    else {
      $("#mode-details").className = "mk-chip bad";
      $("#mode-details").textContent = "No se pudo consultar el modo juego.";
      modeButton.disabled = true;
      modeButton.title = mode.reason.message;
    }
    if (force || !manager.contains(document.activeElement)) {
      if (builds.status === "fulfilled") renderManager(builds.value);
      else manager.innerHTML = problem(builds.reason);
    }
  } finally {
    refreshing = false;
  }
}

$("#filter").oninput = renderGames;
$("#sort").onchange = renderGames;
$("#favorites").onclick = event => {
  favoritesOnly = !favoritesOnly;
  event.currentTarget.setAttribute("aria-pressed", String(favoritesOnly));
  renderGames();
};
$("#refresh").onclick = () => refresh(true);
let refreshTimer;
function syncRefresh() {
  clearInterval(refreshTimer);
  if (document.visibilityState === "hidden") return;
  refresh();
  refreshTimer = setInterval(refresh, 8000);
}
document.addEventListener("visibilitychange", syncRefresh);
syncRefresh();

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
    ...enlaces.map(enlace => ({t: enlace.textContent.trim(), g: "Arena", href: enlace.href})),
    {t: "Buscar juego", run() { $("#filter").focus(); }},
  ]);
});
