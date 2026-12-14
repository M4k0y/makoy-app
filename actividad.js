(() => {
  const porId = (id) => document.getElementById(id);
  const aviso = porId("aviso");
  const formulario = porId("enviar");
  const boton = formulario.querySelector("button");
  const respuesta = porId("respuesta");
  const estados = { "en marcha": "En marcha", hecha: "Hecha", error: "Error" };
  let estadoVisible = "";

  function elemento(etiqueta, texto = "", clase = "") {
    const nodo = document.createElement(etiqueta);
    if (texto) nodo.textContent = texto;
    if (clase) nodo.className = clase;
    return nodo;
  }

  function tiempo(segundos) {
    const h = Math.floor(segundos / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const s = segundos % 60;
    if (h) return `${h} h ${m} min`;
    return m ? `${m} min ${s} s` : `${s} s`;
  }

  function restante(segundos) {
    return segundos ? `≈ ${tiempo(segundos)} restantes` : "En marcha · sin tiempo restante estimado";
  }

  function resumen(total, segundos) {
    if (!total) return "0 en marcha";
    return `${total} en marcha · ${segundos ? `≈ ${tiempo(segundos)}` : "sin tiempo estimado"}`;
  }

  function tarea(t) {
    const item = elemento("div", "", "task");
    const fila = elemento("div", "", "row");
    const origen = t.origen ? `${t.origen} · ` : "";
    if (t.progreso == null) {  // sesiones abiertas: no tienen % real
      fila.append(elemento("strong", t.titulo), elemento("span", `Abierta · ${tiempo(t.transcurrido)}`, "numbers"));
      item.append(fila);
      return item;
    }
    const barra = elemento("progress");
    barra.max = 100;
    barra.value = t.progreso;
    barra.setAttribute("aria-label", `Progreso estimado de ${t.titulo}`);
    fila.append(elemento("strong", t.titulo), elemento("span", `${t.progreso}%`, "numbers"));
    item.append(fila, barra, elemento("small", `${origen}${tiempo(t.transcurrido)} transcurridos · ${restante(t.restante)}`, "numbers"));
    return item;
  }

  function motor(grupo) {
    const seccion = elemento("section", "", "mk-card stack");
    const cabecera = elemento("div", "", "row");
    cabecera.append(elemento("h2", grupo.nombre), elemento("small", resumen(grupo.total, grupo.restante), "mk-chip"));
    seccion.append(cabecera, ...(grupo.tareas.length ? grupo.tareas.map(tarea) : [elemento("p", "Inicia un encargo en Sede para ver su progreso aquí.", "mk-empty")]));
    return seccion;
  }

  function mostrarOrden(orden, existente) {
    const item = existente || elemento("article", "", "task");
    if (!existente) {
      item.dataset.id = orden.id;
      const fila = elemento("div", "", "row");
      fila.append(elemento("strong", orden.carpeta === "makoy" ? "Makoy" : "Cerebro"), elemento("small"));
      const salida = elemento("pre");
      salida.tabIndex = 0;
      salida.setAttribute("aria-label", "Últimas líneas de salida");
      item.append(fila, elemento("p", orden.texto, "order-title"), salida);
    }
    const estado = item.querySelector("small");
    estado.textContent = estados[orden.estado] || orden.estado;
    estado.className = "mk-chip" + (orden.estado === "hecha" ? " ok" : orden.estado === "error" ? " bad" : " accent");
    const salida = item.querySelector("pre");
    if (salida.textContent !== orden.salida) salida.textContent = orden.salida;
    salida.hidden = !orden.salida;
    return item;
  }

  function renderizar(datos) {
    const total = porId("total");
    total.hidden = false;
    const estimadas = datos.motores.flatMap(grupo => grupo.tareas).filter(tarea => tarea.progreso != null);
    const porcentaje = estimadas.length
      ? Math.round(estimadas.reduce((suma, tarea) => suma + tarea.progreso, 0) / estimadas.length)
      : null;
    porId("total-medicion").hidden = porcentaje === null;
    porId("total-barra").hidden = porcentaje === null;
    if (porcentaje !== null) {
      porId("total-pct").textContent = porcentaje + "%";
      porId("total-barra").value = porcentaje;
      porId("total-cobertura").textContent = `Media de ${estimadas.length} de ${datos.total} tareas con estimación`;
    }
    porId("total-valor").textContent = resumen(datos.total, datos.restante);
    const motores = porId("motores");
    const estado = JSON.stringify(datos.motores);
    if (estado !== estadoVisible) {
      motores.replaceChildren(...datos.motores.map(motor));
      estadoVisible = estado;
    }

    const lista = porId("ordenes");
    const previas = new Map(Array.from(lista.children, (item) => [item.dataset.id, item]));
    if (!datos.ordenes.length) {
      if (lista.textContent !== "Envía una orden para verla aquí.") {
        lista.replaceChildren(elemento("p", "Envía una orden para verla aquí.", "mk-empty"));
      }
      return;
    }
    const ids = new Set(datos.ordenes.map((orden) => orden.id));
    for (const [id, item] of previas) {
      if (!ids.has(id)) item.remove();
    }
    datos.ordenes.forEach((orden, i) => {
      const item = mostrarOrden(orden, previas.get(orden.id));
      if (lista.children[i] !== item) lista.insertBefore(item, lista.children[i] || null);
    });
  }

  async function consultar(url, opciones = {}) {
    const respuesta = await fetch(url, { cache: "no-store", ...opciones });
    if (respuesta.status === 401 || respuesta.status === 403 || respuesta.redirected) {
      throw new Error("Abre Makoy e inicia sesión como administrador.");
    }
    if (!respuesta.ok) {
      const error = await respuesta.json().catch(() => ({}));
      throw new Error(typeof error.detail === "string" ? error.detail : "Makoy no pudo completar la solicitud.");
    }
    return respuesta.json();
  }

  function mostrarAviso(mensaje) {
    aviso.classList.toggle("error", Boolean(mensaje));
    if (aviso.textContent !== mensaje) aviso.textContent = mensaje;
  }

  let lectura;
  async function actualizar() {
    if (lectura) return lectura;
    lectura = (async () => {
      try {
        const datos = await consultar("/api/actividad");
        renderizar(datos);
        mostrarAviso(datos.deteccion_disponible ? "" : "El Mac no pudo consultar los procesos.");
      } catch (error) {
        porId("motores").querySelector(".mk-skel")?.remove();
        mostrarAviso(error.message || "No se pudo actualizar la actividad.");
      }
    })();
    try {
      await lectura;
    } finally {
      lectura = null;
    }
  }

  formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (boton.disabled) return;
    const texto = formulario.elements.texto.value;
    boton.disabled = true;
    respuesta.textContent = "Enviando…";
    try {
      await consultar("/api/actividad/orden", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto, carpeta: formulario.elements.carpeta.value }),
      });
      if (formulario.elements.texto.value === texto) formulario.elements.texto.value = "";
      respuesta.textContent = "Orden enviada.";
      if (lectura) await lectura;
      await actualizar();
    } catch (error) {
      respuesta.textContent = error.message || "No se pudo enviar la orden.";
    } finally {
      boton.disabled = false;
    }
  });

  let sondeo;
  function programarSondeo(inmediato) {
    clearTimeout(sondeo);
    if (document.visibilityState === "hidden") return;
    sondeo = setTimeout(async () => {
      if (document.visibilityState === "hidden") return;
      await actualizar();
      programarSondeo(false);
    }, inmediato ? 0 : 3000);
  }

  document.addEventListener("visibilitychange", () => programarSondeo(true));
  programarSondeo(true);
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
    ...enlaces.map(enlace => ({t: enlace.textContent.trim(), g: "Actividad", href: enlace.href})),
    {t: "Redactar orden", run() { formulario.elements.texto.focus(); }},
  ]);
})();
