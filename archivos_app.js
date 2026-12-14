import {$, api, bytes, esc, percent, problem, status, url} from "./apps_sueltas.js";
import {openMaintenance} from "./boveda_sistema.js";

const maintenance = new Set(["resumen", "sistema", "terminal"]);
const mac = "/api/mac";
const org = mac + "/org";
const downloads = mac + "/descargas";
const fileStore = "/api/files";
const dialog = $("#dialog");
const sections = {resumen: "#maintenance", sistema: "#maintenance", terminal: "#maintenance", ext: "#browser", mac: "#browser", bandeja: "#tray", org: "#organizer", descargas: "#downloads"};
const paths = {ext: "", mac: ""};
let view = "resumen";
let query = "";
let request = 0;
let working = false;
let poll = 0;
let previewRequest;
let browserData;
let studyFriends = [];
let newExports = [];
const previewTypes = {
  img: /\.(png|jpe?g|gif|webp|avif)$/i,
  audio: /\.(mp3|wav|m4a|ogg|flac|aac|aiff?)$/i,
  video: /\.(mp4|m4v|mov|webm)$/i,
  text: /\.(txt|md|csv|log|json|xml|ya?ml|ini|srt|html|css|js|py)$/i,
};
const previewType = name => Object.keys(previewTypes).find(type => previewTypes[type].test(name));
const fileHref = path => "/files-dl/" + path.split("/").map(encodeURIComponent).join("/");
const modified = item => item.mtime ? Date.parse(item.mtime) : (item.at || 0) * 1000;

function bind(root, handlers) {
  for (const button of root.querySelectorAll("button[data-action]")) {
    button.onclick = () => handlers[button.dataset.action](button, button.dataset.value);
  }
}

function button(action, label, value = "") {
  return `<button type="button" data-action="${action}" data-value="${esc(value)}">${label}</button>`;
}

function row(title, detail, actions = "", progress = null) {
  return `<div class="row"><div class="grow">${title}${detail ? `<div><small>${esc(detail)}</small></div>` : ""}
    ${progress === null ? "" : `<progress max="100" value="${progress}" aria-label="Progreso"></progress>`}
    </div>${actions}</div>`;
}
const title = name => `<strong>${esc(name)}</strong>`;
const empty = text => `<p class="mk-empty">${text}</p>`;
const loading = '<div class="mk-skel" role="status" aria-label="Cargando"></div>';
const folderIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';

async function act(control, work, success, update = true) {
  if (working) return;
  working = true;
  clearTimeout(poll);
  ++request;
  const startedInDialog = dialog.open;
  control.disabled = true;
  if (startedInDialog) {
    $("#dialog-error").textContent = "";
    $("#dialog-close").disabled = true;
  }
  status("En curso…");
  try {
    const data = await work();
    status(typeof success === "function" ? success(data) : success);
    if (update) load(true);
  } catch (error) {
    status(error.message, true);
    if (startedInDialog) $("#dialog-error").textContent = error.message;
  } finally {
    working = false;
    control.disabled = false;
    $("#dialog-close").disabled = false;
    schedule();
  }
}

function formDialog(label, markup, submit, submitLabel) {
  $("#dialog-title").textContent = label;
  $("#dialog-error").textContent = "";
  $("#dialog-body").innerHTML = `<form><fieldset>${markup}<p><button class="primary">${submitLabel}</button></p></fieldset></form>`;
  const form = $("form", dialog);
  form.onsubmit = event => {
    event.preventDefault();
    submit($("fieldset", form), new FormData(form));
  };
  if (!dialog.open) dialog.showModal();
}

function diskState() {
  api(mac + "/estado").then(data => {
    $("#disk").innerHTML = [["Mac", data.mac], ["EXT", data.ext]].map(([name, disk]) => `<article class="mk-card disk">
      <h2>${name}</h2>
      ${disk ? `<progress max="100" value="${percent(disk.usado, disk.total)}" aria-label="Espacio usado en ${name}"></progress>
        <div class="mk-stat"><b>${bytes(disk.libre)}</b><span>Libres de ${bytes(disk.total)}</span></div>`
        : `<p class="muted">${name === "EXT" && !data.ext_conectado ? "Desconectado" : "Espacio no disponible"}</p>`}
    </article>`).join("");
  }).catch(error => { $("#disk").innerHTML = problem(error); });
}

function browse(path) {
  paths[view] = path;
  query = "";
  $("#search").reset();
  load(true);
}

function moveToTray(control, ruta, complete) {
  if (!confirm("¿Mover este archivo a la Bandeja?")) return;
  act(control, async () => {
    await api(mac + "/bandeja", {ruta});
    complete?.();
  }, "Traslado iniciado.");
}

function shareLabel(item) {
  const who = item.share === "todos" ? "Todos mis amigos"
    : Array.isArray(item.share) ? item.share.map(id => studyFriends.find(friend => friend.id === id)?.name).filter(Boolean).join(", ") || "Nadie"
    : "Solo yo";
  return who + (item.inherited ? " · heredado" : "");
}

function shareFile(item) {
  const selection = Array.isArray(item.share) ? item.share : [];
  const choices = [
    ["yo", "Solo yo"], ["todos", "Todos mis amigos"],
    ...(studyFriends.length ? [["elegir", "Elegir personas"]] : []),
    ...(item.path.includes("/") ? [["heredar", "Igual que su carpeta"]] : []),
  ];
  const current = item.inherited ? "heredar" : Array.isArray(item.share) ? "elegir" : item.share;
  formDialog(`Compartir ${item.name}`, `<label>Visibilidad <select name="visibility">
    ${choices.map(([value, label]) => `<option value="${value}" ${value === current ? "selected" : ""}>${label}</option>`).join("")}</select></label>
    <fieldset id="share-friends" ${current === "elegir" ? "" : "hidden"}><legend>Personas con acceso</legend>
      ${studyFriends.map(friend => `<label><input type="checkbox" name="friend" value="${esc(friend.id)}" ${selection.includes(friend.id) ? "checked" : ""}> ${esc(friend.name)}</label>`).join("")}
    </fieldset>`, (control, fields) => {
    const visibility = fields.get("visibility");
    const selected = fields.getAll("friend");
    const share = visibility === "heredar" ? null : visibility === "elegir" ? (selected.length ? selected : "yo") : visibility;
    act(control, async () => {
      await api(fileStore + "/share", {path: item.path, share});
      dialog.close();
    }, "Visibilidad actualizada.");
  }, "Guardar");
  const select = $('#dialog-body select[name="visibility"]');
  select.onchange = () => { $("#share-friends").hidden = select.value !== "elegir"; };
}

function renderBrowser(data) {
  browserData = data;
  const local = view === "mac";
  const path = paths[view];
  const crumb = $("#crumb");
  const parts = path ? path.split("/") : [];
  crumb.innerHTML = button("browse", local ? "Archivos de Estudio" : "EXT") + parts.map((name, i) =>
    button("browse", esc(name), parts.slice(0, i + 1).join("/"))).join("");
  bind(crumb, {browse: (_, value) => browse(value)});

  const actions = $("#file-actions");
  actions.innerHTML = local ? `<div class="bar">${button("mkdir", "Nueva carpeta")} ${button("upload", "Subir archivos")} ${data.folder ? button("share", "Compartir carpeta") : ""}</div>` : "";
  bind(actions, {
    share: () => shareFile(data.folder),
    mkdir: () => formDialog("Nueva carpeta", '<label>Nombre <input name="name" required></label>', (control, fields) =>
      act(control, async () => {
        await api(fileStore + "/mkdir", {path, name: String(fields.get("name")).trim()});
        dialog.close();
      }, "Carpeta creada."), "Crear carpeta"),
    upload: () => formDialog("Subir archivos", '<label>Archivos <input type="file" name="files" multiple required></label>', (control, fields) =>
      act(control, async () => {
        fields.set("path", path);
        await api(fileStore + "/upload", fields);
        dialog.close();
      }, "Archivos subidos."), "Subir"),
  });

  const list = $("#listing");
  const items = local && query
    ? data.items.filter(item => item.name.toLocaleLowerCase("es").includes(query.toLocaleLowerCase("es"))) : [...data.items];
  const order = $("#sort").value;
  items.sort((a, b) => Number(b.dir) - Number(a.dir)
    || (order === "size" ? (b.size || 0) - (a.size || 0) : order === "date" ? modified(b) - modified(a) : 0)
    || a.name.localeCompare(b.name, "es"));
  const summary = query ? `${items.length} resultados para «${query}»` :
    `${data.total ?? items.length} elementos`;
  const exports = local && !path && newExports.length ? `<div class="panel">
    <h2>Nuevas exportaciones de FL</h2>
    ${newExports.map(item => row(title(item.name), shareLabel(item),
      button("preview", "Escuchar", item.path) + button("share", "Compartir", item.path))).join("")}
    ${button("seen", "Marcar como vistas")}</div>` : "";
  const recent = query ? [] : items.filter(item => !item.dir && modified(item))
    .sort((a, b) => modified(b) - modified(a)).slice(0, 3);
  const recentFiles = recent.length ? `<details class="mk-card">
    <summary>Recientes en esta carpeta</summary>${recent.map(item => renderFile(item, local)).join("")}</details>` : "";
  list.innerHTML = exports + recentFiles + `<div class="bar"><p class="muted grow">${esc(summary)}</p>
    ${query ? button("browse", "Limpiar búsqueda", path) : ""}</div>`
    + (items.length ? items.map(item => renderFile(item, local)).join("") : empty("Carpeta vacía. Abre otra carpeta o limpia la búsqueda."))
    + (data.completo === false ? empty("Búsqueda parcial. Prueba en una carpeta más concreta.") : "")
    + (data.total > items.length ? empty("El listado ha alcanzado el límite del servidor.") : "");
  const findItem = value => items.find(item => (local ? item.path : item.ruta) === value)
    || (local ? newExports.find(item => item.path === value) : null);
  bind(list, {
    share: (_, value) => shareFile(findItem(value)),
    seen: control => act(control, () => api(fileStore + "/nuevos/vistos", {}), "Exportaciones marcadas como vistas."),
    browse: (_, value) => browse(value),
    tray: moveToTray,
    finder: (control, value) => act(control, () => local
      ? api(fileStore + "/reveal", {path: value}) : api(mac + "/accion", {accion: "finder", valor: value}), "Mostrado en Finder.", false),
    edit: (_, value) => editFile(items.find(item => item.path === value), path),
    preview: (_, value) => openPreview(findItem(value), local),
  });
}

function renderFile(item, local) {
  const path = local ? item.path : item.ruta;
  const name = item.dir
    ? `<button type="button" class="folder" data-action="browse" data-value="${esc(path)}">${folderIcon}${esc(item.name)}</button>` : title(item.name);
  const date = modified(item);
  const detail = [item.dir ? "Carpeta" : bytes(item.size),
    date ? new Date(date).toLocaleDateString("es-ES") : "", local ? shareLabel(item) : "", query ? path : ""].filter(Boolean).join(" · ");
  let actions = button("finder", "Finder", path);
  if (!item.dir && (previewType(item.name) || (local && item.audio))) actions = button("preview", "Vista previa", path) + actions;
  if (local) {
    if (!item.dir) {
      actions += `<a class="button" href="${esc(fileHref(path))}?dl=1">Descargar</a>`;
    }
    actions += button("share", "Compartir", path) + button("edit", "Gestionar", path);
  } else if (!item.dir) actions += button("tray", "A Bandeja", path);
  return row(name, detail, actions);
}

async function openPreview(item, local) {
  if (!item || dialog.open) return;
  const type = previewType(item.name) || (local && item.audio ? "audio" : null);
  if (!type) return;
  const src = local ? fileHref(item.path) + "?fmt=preview" : url(mac + "/archivos/preview", {ruta: item.ruta});
  const body = $("#dialog-body");
  const error = $("#dialog-error");
  $("#dialog-title").textContent = item.name;
  error.textContent = "";
  body.replaceChildren();
  dialog.showModal();
  if (type !== "text") {
    const media = document.createElement(type);
    if (type === "img") media.alt = item.name;
    else {
      media.controls = true;
      media.preload = "metadata";
      if (type === "video") media.playsInline = true;
    }
    media.onerror = () => { error.textContent = "Este archivo no está disponible o el navegador no admite su formato."; };
    body.append(media);
    media.src = src;
    return;
  }
  const controller = new AbortController();
  previewRequest = controller;
  body.textContent = "Cargando vista previa…";
  try {
    const response = await fetch(src, {signal: controller.signal});
    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("text/plain")) {
      throw new Error("No se pudo leer el archivo.");
    }
    const pre = document.createElement("pre");
    pre.textContent = await response.text();
    if (controller.signal.aborted) return;
    body.replaceChildren(pre);
    if (response.headers.get("X-Preview-Truncated") === "1") {
      body.insertAdjacentHTML("beforeend", '<p class="muted">Mostrando los primeros 64 KB.</p>');
    }
  } catch (failure) {
    if (!controller.signal.aborted) {
      body.replaceChildren();
      error.textContent = failure.message;
    }
  }
}

function editFile(item, path) {
  formDialog(item.name, `<div class="stack">
    <label>Nombre <input name="name" required value="${esc(item.name)}"></label>
    <label>Carpeta destino <input name="to" value="${esc(path)}" placeholder="Raíz de Makoy Archivos"></label>
    <small>Usa una ruta relativa. Deja el destino vacío para mover a la raíz.</small>
    ${item.audio ? ["mp3", "wav"].filter(fmt => !item.name.toLowerCase().endsWith("." + fmt)).map(fmt =>
      `<a class="button" href="${esc(fileHref(item.path))}?fmt=${fmt}&amp;dl=1">Descargar ${fmt.toUpperCase()}</a>`).join(" ") : ""}
    ${button("trash", "Enviar a la Papelera")}
    </div>`, (control, fields) => {
    const name = String(fields.get("name")).trim();
    const to = String(fields.get("to")).trim();
    if (!name || (name === item.name && to === path)) return;
    act(control, async () => {
      await api(fileStore + "/move", {path: item.path, to, ...(name === item.name ? {} : {name})});
      dialog.close();
    }, "Archivo actualizado.");
  }, "Guardar");
  bind($("#dialog-body"), {trash: control => {
    if (!confirm(`¿Enviar «${item.name}» a la Papelera del Mac?`)) return;
    act(control, async () => {
      await api(fileStore + "/trash", {path: item.path});
      dialog.close();
    }, "Enviado a la Papelera.");
  }});
}

function uploadToTray(file, progress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url(mac + "/subir", {nombre: file.name}));
    xhr.responseType = "json";
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) progress.value = percent(event.loaded, event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(xhr.response?.detail || `No se pudo subir ${file.name}.`));
    };
    xhr.onerror = () => reject(new Error(`Se perdió la conexión al subir ${file.name}.`));
    xhr.send(file);
  });
}

function uploadTrayFiles(files) {
  if (!files.length || working) return;
  const control = $("#tray-upload");
  const progress = $("#tray-progress");
  return act(control, async () => {
    const failures = [];
    progress.hidden = false;
    try {
      for (const file of files) {
        progress.value = 0;
        status(`Subiendo ${file.name}…`);
        try { await uploadToTray(file, progress); }
        catch (error) { failures.push(error.message); }
      }
    } finally {
      progress.hidden = true;
      control.value = "";
      load(true);
    }
    if (failures.length) throw new Error(failures.join(" · "));
    return files.length;
  }, count => `${count} archivo${count === 1 ? "" : "s"} en Bandeja.`, false);
}

function renderTray(items) {
  const root = $("#tray-list");
  root.innerHTML = items.map(i => row(i.dir ? button("browse", esc(i.name), i.ruta) : title(i.name),
    i.dir ? "Carpeta" : bytes(i.size),
    (!i.dir && previewType(i.name) ? button("preview", "Vista previa", i.ruta) : "") +
    button("finder", "Finder", i.ruta))).join("") || empty("La Bandeja está vacía.");
  bind(root, {
    browse: (_, value) => { paths.ext = value; switchView("ext"); },
    finder: (control, value) => act(control, () => api(mac + "/accion", {accion: "finder", valor: value}), "Mostrado en Finder.", false),
    preview: (_, value) => openPreview(items.find(item => item.ruta === value), false),
  });
}

function renderOrganizer(data) {
  const root = $("#org-results");
  const target = $("#target").value;
  const state = data.estado;
  const result = data.resultados[target];
  const undo = data.deshacer[0];
  const active = state.estado === "analizando";
  const report = result ? `
    <p class="muted">${result.archivos} archivos · ${bytes(result.bytes)} · ${esc(new Date(result.fecha * 1000).toLocaleString("es-ES"))}</p>
    <details><summary>Archivos de más de 500 MB (${result.grandes.length})</summary>
      ${result.grandes.map(c => row(title(c.ruta), bytes(c.size))).join("") || empty("Ninguno en el análisis.")}</details>
    <details><summary>Posibles duplicados (${result.duplicados.length})</summary>
      <p class="muted">Coincidencias por nombre y tamaño.</p>
      ${result.duplicados.map(c => row(title(c.nombre), [bytes(c.size), ...c.rutas].join("\n"))).join("") || empty("Ninguno en el análisis.")}</details>
    <details><summary>Tipos de archivo</summary>${result.categorias.map(c => row(title(c.cat), `${c.archivos} archivos · ${bytes(c.bytes)}`)).join("")}</details>
    <details><summary>Carpetas para ordenar</summary>
      ${result.desordenadas.map(c => row(title(c.ruta), `${c.sueltos} archivos sueltos · ${bytes(c.bytes)}`, button("plan", "Ver plan", c.ruta))).join("") || empty("No hay carpetas para ordenar.")}
    </details>` : empty("Aún no hay un análisis de este disco.");
  root.innerHTML = (active
    ? `<progress aria-label="Analizando disco"></progress><p class="muted">Analizando ${state.donde === "ext" ? "EXT" : "Mac"} · ${state.archivos} archivos · ${bytes(state.bytes)}</p>${button("cancel", "Cancelar análisis")}`
    : `<div class="bar">${button("analyze", result ? "Volver a analizar" : "Analizar disco")}</div>`)
    + (state.estado === "error" ? problem(new Error(state.error)) : "")
    + (state.estado === "cancelado" ? empty("Análisis cancelado.") : "") + report
    + (undo && !active ? button("undo", `Deshacer último orden (${undo.n})`) : "");
  bind(root, {
    analyze: control => act(control, () => api(org + "/analizar", {donde: target}), "Análisis iniciado."),
    cancel: control => act(control, () => api(org + "/cancelar", {}), "Cancelación solicitada."),
    undo: control => {
      if (!confirm("¿Devolver los archivos del último orden a su ubicación anterior?")) return;
      act(control, () => api(org + "/deshacer", {}), r =>
        `${r.devueltos} devueltos${r.fallos.length ? ". Fallaron: " + r.fallos.join(", ") : "."}`);
    },
    plan: openPlan,
  });
}

async function openPlan(control, carpeta) {
  control.disabled = true;
  status("Cargando plan…");
  const selectedDisk = $("#target").value;
  try {
    const plan = await api(url(org + "/plan", {carpeta}));
    if (view !== "org" || $("#target").value !== selectedDisk) return;
    if (!plan.movimientos.length) {
      status("La carpeta ya está ordenada.");
      return;
    }
    status("");
    formDialog("Revisar plan", `<p class="muted">${esc(plan.carpeta)}</p>${Object.keys(plan.resumen).map(cat =>
      `<details open><summary>${esc(cat)} · ${plan.resumen[cat]}</summary>${plan.movimientos.filter(m => m.cat === cat).map(m =>
        `<label class="check"><input type="checkbox" name="names" value="${esc(m.nombre)}" checked> ${esc(m.nombre)}</label>`).join("")}</details>`).join("")}`,
    (fieldset, fields) => {
      const nombres = fields.getAll("names");
      if (!nombres.length) {
        $("#dialog-error").textContent = "Selecciona algún archivo.";
        return;
      }
      act(fieldset, async () => {
        const result = await api(org + "/ordenar", {carpeta: plan.carpeta, nombres});
        dialog.close();
        return result;
      }, r => `${r.movidos} ordenados${r.saltados.length ? ". Saltados: " + r.saltados.map(s => s.nombre + " (" + s.motivo + ")").join(", ") : "."}`);
    }, "Ordenar selección");
  } catch (error) {
    status(error.message, true);
  } finally {
    control.disabled = false;
  }
}

function renderDownloads(data) {
  const root = $("#download-list");
  const states = {active: "Descargando", waiting: "En cola", paused: "En pausa", complete: "Terminada · en Bandeja", error: "Error", removed: "Quitada"};
  const active = data.items.some(i => i.estado === "active" || i.estado === "waiting");
  const paused = data.items.some(i => i.estado === "paused");
  const speed = data.global ? bytes(data.global.velocidad) + "/s" : "";
  root.innerHTML = `<p class="muted">${data.activo ? "aria2 disponible · " + speed : data.otro ? "Gestionadas en el Mac por Descargar.command" : "Motor de descargas detenido"}</p>
    <div class="bar">
      ${active ? button("pausar", "Pausar todo") : ""}
      ${paused || (!data.activo && !data.otro) ? button("reanudar", "Reanudar todo") : ""}
      ${data.items.some(i => ["complete", "error", "removed"].includes(i.estado)) ? button("limpiar", "Limpiar terminadas") : ""}
    </div>`
    + (data.items.map(i => row(title(i.nombre), [states[i.estado] || i.estado,
      i.total ? `${bytes(i.hecho)} de ${bytes(i.total)}` : "", i.estado === "active" ? bytes(i.velocidad) + "/s" : "", i.error].filter(Boolean).join(" · "),
      ["active", "waiting"].includes(i.estado) ? button("pausar", "Pausar", i.gid) : i.estado === "paused" ? button("reanudar", "Reanudar", i.gid) : "",
      i.total ? percent(i.hecho, i.total) : null)).join("") || empty("No hay descargas en la lista."))
    + (data.log.length ? `<details><summary>Registro</summary><pre>${esc(data.log.join("\n"))}</pre></details>` : "");
  const change = (control, action, gid) => act(control, () => api(downloads + "/" + action, gid ? {gid} : {}), "Descargas actualizadas.");
  bind(root, {
    pausar: (control, gid) => change(control, "pausar", gid),
    reanudar: (control, gid) => change(control, "reanudar", gid),
    limpiar: control => change(control, "limpiar"),
  });
}

let activeTasks = false;
let taskStates = new Map();
async function transfers(ticket) {
  try {
    const items = await api(mac + "/tareas");
    if (ticket !== request) return;
    const wasActive = activeTasks;
    activeTasks = items.some(i => i.estado === "moviendo");
    const justFinished = items.some(i => taskStates.get(i.id) === "moviendo" && i.estado === "hecho");
    taskStates = new Map(items.map(i => [i.id, i.estado]));
    $("#transfers").hidden = !items.length;
    $("#transfer-list").innerHTML = items.map(i => row(title(i.nombre),
      i.estado === "error" ? "Error · " + i.error : i.estado === "hecho" ? "En la Bandeja" : `${bytes(i.hecho)} de ${bytes(i.total)}`,
      "", i.estado === "moviendo" ? percent(i.hecho, i.total) : null)).join("");
    return justFinished || (wasActive && !activeTasks);
  } catch (error) {
    if (ticket !== request) return;
    $("#transfers").hidden = false;
    $("#transfer-list").innerHTML = problem(error);
  }
}

const targets = {ext: "#listing", mac: "#listing", bandeja: "#tray-list", org: "#org-results", descargas: "#download-list"};

async function load(showLoading = false) {
  clearTimeout(poll);
  const ticket = ++request;
  const current = view;
  if (maintenance.has(current)) {
    const container = $("#maintenance");
    if (showLoading || !container.firstChild) {
      const root = document.createElement("div");
      root.className = "maintenance";
      root.innerHTML = loading;
      container.replaceChildren(root);
      try { await openMaintenance(current, root, switchView); }
      catch (error) { if (root.isConnected) root.innerHTML = problem(error); }
    }
    if (ticket === request) schedule();
    return;
  }
  const root = $(targets[current]);
  if (showLoading) {
    browserData = null;
    root.innerHTML = loading;
  }
  const ruta = paths[current];
  const sources = {
    ext: () => api(query ? url(mac + "/buscar", {ruta, q: query}) : url(mac + "/archivos", {
      ruta, orden: {size: "tamano", date: "fecha", name: "nombre"}[$("#sort").value],
    })),
    mac: async () => {
      const [data, friends, exports] = await Promise.all([
        api(url(fileStore, {path: ruta})).catch(error => {
          if (!ruta) throw error;
          return api(fileStore);
        }),
        api("/api/estudio/friends"),
        api(fileStore + "/nuevos"),
      ]);
      if (ticket !== request) return data;
      studyFriends = friends;
      newExports = exports;
      if (data.path) {
        const parts = data.path.split("/");
        parts.pop();
        const parent = await api(url(fileStore, {path: parts.join("/")}));
        data.folder = parent.items.find(item => item.path === data.path);
      }
      return data;
    },
    bandeja: () => api(mac + "/bandeja"),
    org: () => api(org),
    descargas: () => api(downloads),
  };
  const renders = {ext: renderBrowser, mac: renderBrowser, bandeja: renderTray, org: renderOrganizer, descargas: renderDownloads};
  try {
    const [data, moved] = await Promise.all([sources[current](), transfers(ticket)]);
    if (ticket !== request) return;
    if (moved && (current === "ext" || current === "bandeja")) return load();
    if (current === "ext" && !query) paths.ext = data.ruta;
    if (current === "mac") paths.mac = data.path;
    if (showLoading || moved || !root.contains(document.activeElement)) {
      const open = [...root.querySelectorAll("details")].map(detail => detail.open);
      renders[current](data);
      if (!showLoading) root.querySelectorAll("details").forEach((detail, i) => { detail.open = !!open[i]; });
    }
  } catch (error) {
    if (ticket === request) root.innerHTML = problem(error);
  } finally {
    if (ticket === request) schedule();
  }
}

function schedule() {
  clearTimeout(poll);
  poll = setTimeout(async () => {
    if (working || document.hidden || dialog.open) return schedule();
    if (view === "org" || view === "descargas") return load();
    if (view === "resumen" && !$("#maintenance").contains(document.activeElement)) return load(true);
    const ticket = request;
    const moved = await transfers(ticket);
    if (ticket !== request) return;
    if (moved && (view === "ext" || view === "bandeja")) return load(true);
    schedule();
  }, activeTasks || view === "org" || view === "descargas" ? 2800 : 8000);
}

function switchView(next, updateHash = true) {
  if (updateHash && location.hash !== "#" + next) history.pushState(null, "", "#" + next);
  if (view !== next) $("#maintenance").replaceChildren();
  view = next;
  query = "";
  $("#search").reset();
  $("#crumb").replaceChildren();
  $("#file-actions").replaceChildren();
  if (next === "ext" || next === "mac") {
    $("#crumb").innerHTML = button("browse", next === "mac" ? "Archivos de Estudio" : "EXT");
    bind($("#crumb"), {browse: () => browse("")});
  }
  for (const selector of new Set(Object.values(sections))) $(selector).hidden = selector !== sections[view];
  for (const enlace of $("#navigation").querySelectorAll("a")) {
    if (enlace.dataset.view === view) enlace.setAttribute("aria-current", "location");
    else enlace.removeAttribute("aria-current");
  }
  load(true);
}

function viewFromHash() {
  const name = location.hash.slice(1);
  switchView(Object.hasOwn(sections, name) ? name : "resumen", false);
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", viewFromHash);
$("#refresh").onclick = () => { diskState(); load(true); };
$("#sort").onchange = () => {
  if (view === "ext" && !query) load(true);
  else if (browserData) renderBrowser(browserData);
};
$("#target").onchange = () => load(true);
$("#dialog-close").onclick = () => dialog.close();
dialog.oncancel = event => { if (working) event.preventDefault(); };
dialog.onclose = () => {
  if (dialog.open) return;
  previewRequest?.abort();
  previewRequest = null;
  $("#dialog-body").replaceChildren();
};
document.addEventListener("keydown", event => {
  if (event.defaultPrevented || event.isComposing || event.repeat || dialog.open || working ||
      event.metaKey || event.ctrlKey || event.shiftKey ||
      event.target.closest("input, textarea, select, [contenteditable]")) return;
  const browsing = view === "ext" || view === "mac";
  if (event.altKey && event.key === "ArrowUp" && browsing) {
    event.preventDefault();
    const parts = paths[view].split("/");
    parts.pop();
    browse(parts.join("/"));
  } else if (!event.altKey && event.key === "/" && browsing) {
    event.preventDefault();
    $("#search input").focus();
  } else if (!event.altKey && event.key.toLowerCase() === "r") {
    event.preventDefault();
    $("#refresh").click();
  }
});
$("#search").onsubmit = event => {
  event.preventDefault();
  const term = event.currentTarget.elements.query.value.trim();
  if (term.length < 2) {
    status("Escribe al menos dos caracteres.", true);
    return;
  }
  query = term;
  status("");
  load(true);
};
$("#transfer").onsubmit = event => {
  event.preventDefault();
  const form = event.currentTarget;
  moveToTray($("button", form), form.elements.path.value.trim(), () => form.reset());
};
$("#tray-finder").onclick = event => act(event.currentTarget,
  () => api(mac + "/accion", {accion: "abrir_bandeja"}), "Bandeja abierta en Finder.", false);
$("#tray-upload").onchange = event => uploadTrayFiles([...event.currentTarget.files]);
$("#tray-drop").ondragover = event => event.preventDefault();
$("#tray-drop").ondrop = event => {
  event.preventDefault();
  uploadTrayFiles([...event.dataTransfer.files]);
};
$("#browser").ondragover = event => {
  if (view === "mac" && event.dataTransfer.types.includes("Files")) event.preventDefault();
};
$("#browser").ondrop = event => {
  if (view !== "mac" || !event.dataTransfer.files.length) return;
  event.preventDefault();
  const data = new FormData();
  data.set("path", paths.mac);
  for (const file of event.dataTransfer.files) data.append("files", file);
  const control = $("#file-actions button[data-action=upload]");
  if (control) act(control, () => api(fileStore + "/upload", data), "Archivos subidos.");
};
$("#download-form").onsubmit = event => {
  event.preventDefault();
  const form = event.currentTarget;
  act($("button", form), async () => {
    const result = await api(downloads, {enlaces: form.elements.links.value});
    form.reset();
    return result;
  }, r => `${r.anadidos} descargas añadidas.`);
};

diskState();
viewFromHash();


document.addEventListener("DOMContentLoaded", () => {
  window.MakoyEco?.add([
    ...[...$("#navigation").querySelectorAll("[data-view]")].map(tab => ({
      t: tab.textContent.trim(), g: "Bóveda", href: tab.href,
    })),
    {t: "Actualizar archivos y discos", run() { $("#refresh").click(); }},
  ]);
});
