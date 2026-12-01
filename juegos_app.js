import {$, api, esc, problem, status} from "./apps_sueltas.js";

const library = $("#library");
const manager = $("#manager");
const mac = "/api/mac";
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
  const matches = games.filter(j => j.nombre.toLocaleLowerCase("es").includes(filter));
  $("#overview").textContent = `${games.length} en la biblioteca · ${games.filter(j => j.abierto).length} abiertos`;
  const open = new Set([...library.querySelectorAll("details[open]")].map(d => d.dataset.settings));
  library.innerHTML = matches.length ? matches.map((j, i) => {
    const state = j.abierto ? (j.tapada ? "Abierto · ventana tapada" : j.fps == null ? "Abierto" : `Abierto · ${j.fps} FPS`)
      : j.compilando ? "Compilando…" : j.error || (j.log_at ? `Última sesión: ${new Date(j.log_at * 1000).toLocaleDateString("es-ES")}` : "");
    return `<article class="panel game${j.abierto ? " active" : ""}" data-index="${i}">
      <h3>${esc(j.nombre)}</h3>
      <p class="muted">${esc(played(j.segundos_jugados))}</p>
      ${state ? `<p class="${j.error && !j.abierto ? "error" : "muted"}">${esc(state)}</p>` : ""}
      <div class="bar">${j.abierto ? '<button data-action="cerrar">Cerrar</button>' : j.compilando ? "" :
        '<button class="primary" data-action="abrir">Jugar</button><button data-action="lanzador">Abrir lanzador</button>'}</div>
      ${settings(j)}
    </article>`;
  }).join("") : `<p class="muted">${games.length ? "No hay coincidencias." : "No se encontraron juegos. Comprueba que EXT esté conectado."}</p>`;

  for (const card of library.querySelectorAll("article")) {
    const j = matches[Number(card.dataset.index)];
    for (const button of card.querySelectorAll("[data-action]")) {
      button.onclick = () => {
        const name = button.dataset.action;
        if (name === "cerrar" && !confirm("¿Cerrar el juego? Guarda antes la partida.")) return;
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

function renderManager(g) {
  const open = new Set([...manager.querySelectorAll("details[open]")].map(d => d.dataset.key));
  manager.innerHTML = `<p class="muted">${g.corriendo ? "Gestor en marcha" : "Gestor detenido"} ·
    ${g.pausada ? "Compilaciones en pausa" : g.compilaciones.length ? "Compilaciones activas" : "Sin compilaciones activas"}</p>
    ${g.pausada || g.compilaciones.length ? `<button id="compilation">${g.pausada ? "Reanudar compilaciones" : "Pausar compilaciones"}</button>` : ""}
    ${g.compilaciones.map(b => `<div class="row"><div class="grow"><strong>${esc(b.juego)}</strong>
      <p class="muted">${esc([b.fase, b.detalle].filter(Boolean).join(" · "))}</p>
      ${b.pct != null ? `<progress max="100" value="${esc(b.pct)}" aria-label="Progreso de compilación"></progress>` : ""}
      </div></div>`).join("")}
    <p class="muted">En cola: ${esc(g.pendientes.join(", ") || "Ninguno")}</p>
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
    const [list, builds] = await Promise.allSettled([api(mac + "/juegos2"), api(mac + "/gestor")]);
    if (start !== revision || pending) return;
    if (force || (!library.contains(document.activeElement) && !library.querySelector("details[open]"))) {
      libraryError = list.status === "rejected" ? list.reason : null;
      if (!libraryError) games = list.value;
      renderGames();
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
$("#refresh").onclick = () => refresh(true);
refresh(true);
setInterval(refresh, 8000);
