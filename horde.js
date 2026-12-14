/* Chat de Makoy con AI Horde: conversaciones, modelo, instrucciones y respuestas en Markdown. */
(() => {
  const $ = (id) => document.getElementById(id);
  const col = $("col"), hilo = $("hilo"), texto = $("texto"), boton = $("boton"), selModelo = $("modelo"), sistema = $("sistema");
  let chats = [], actual = null, pidiendo = null, defecto = "";

  const nuevoId = () => crypto.randomUUID().replace(/-/g, "");
  const api = async (ruta, opc = {}) => {
    const r = await fetch(ruta, { ...opc, headers: { "Content-Type": "application/json" }, credentials: "same-origin" });
    if (!r.ok) {
      let msg = "Error " + r.status;
      try { msg = (await r.json()).detail || msg; } catch {}
      throw new Error(msg);
    }
    return r.json();
  };
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* Markdown mínimo y seguro: se escapa todo y luego se da formato. */
  function md(src) {
    const bloques = [];
    src = src.replace(/```(\w*)\n?([\s\S]*?)(```|$)/g, (_, l, c) => { bloques.push(`<pre><code>${esc(c.replace(/\n$/, ""))}</code></pre>`); return `\u0000${bloques.length - 1}\u0000`; });
    const linea = (t) => esc(t)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    let html = "", lista = null;
    const cerrar = () => { if (lista) { html += `</${lista}>`; lista = null; } };
    for (const l of src.split("\n")) {
      const b = l.match(/^\u0000(\d+)\u0000$/), h = l.match(/^(#{1,4})\s+(.*)/), ul = l.match(/^\s*[-*•]\s+(.*)/), ol = l.match(/^\s*\d+[.)]\s+(.*)/);
      if (b) { cerrar(); html += bloques[+b[1]]; }
      else if (h) { cerrar(); html += `<h${Math.min(4, h[1].length + 1)}>${linea(h[2])}</h${Math.min(4, h[1].length + 1)}>`; }
      else if (ul || ol) { const t = ul ? "ul" : "ol"; if (lista !== t) { cerrar(); html += `<${t}>`; lista = t; } html += `<li>${linea((ul || ol)[1])}</li>`; }
      else if (!l.trim()) cerrar();
      else { cerrar(); html += `<p>${linea(l)}</p>`; }
    }
    cerrar();
    return html.replace(/\u0000(\d+)\u0000/g, (_, i) => bloques[+i]);
  }

  const icono = trazo => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${trazo}"/></svg>`;

  const enlaces = [...document.querySelectorAll(".marco-nav a")];

  function mostrarSeccion() {
    const destino = enlaces.find(enlace => enlace.hash === location.hash) || enlaces[0];
    for (const enlace of enlaces) {
      const activa = enlace === destino;
      $(enlace.hash.slice(1)).hidden = !activa;
      if (activa) enlace.setAttribute("aria-current", "location");
      else enlace.removeAttribute("aria-current");
    }
  }

  function volverAMensajes() {
    if (location.hash !== "#mensajes") history.pushState(null, "", "#mensajes");
    mostrarSeccion();
  }

  window.addEventListener("hashchange", mostrarSeccion);
  mostrarSeccion();

  function pintarLista() {
    const lista = $("lista");
    lista.replaceChildren();
    for (const c of chats) {
      const row = document.createElement("div");
      row.className = "chat-row";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chat ghost";
      b.classList.toggle("activo", actual && c.id === actual.id);
      b.textContent = c.titulo || "Chat";
      b.onclick = () => { volverAMensajes(); abrir(c); };
      const quitar = document.createElement("button");
      quitar.type = "button";
      quitar.className = "x danger";
      quitar.setAttribute("aria-label", `Borrar ${b.textContent}`);
      quitar.innerHTML = icono("m6 6 12 12M18 6 6 18");
      quitar.onclick = () => borrar(c).catch(error => mostrarError(error.message));
      row.append(b, quitar);
      lista.append(row);
    }
    if (!chats.length) lista.innerHTML = '<p class="mk-empty">Crea un chat para guardar tu primera conversación.</p>';
  }

  function mostrarError(mensaje) {
    const error = document.createElement("p");
    error.className = "error";
    error.setAttribute("role", "alert");
    error.textContent = mensaje;
    col.append(error);
  }

  function pintar() {
    col.innerHTML = "";
    if (!actual.mensajes.length) {
      col.innerHTML = `<div class="mk-empty vacio"><h2>Empieza una conversación</h2><p>Elige un modelo y escribe tu primer mensaje.</p></div>`;
    }
    actual.mensajes.forEach((m, i) => {
      const d = document.createElement("div");
      d.className = "msg " + (m.rol === "ia" ? "ia" : "user");
      if (m.rol === "ia") {
        d.innerHTML = md(m.texto);
        const a = document.createElement("div"); a.className = "acciones";
        a.innerHTML = `<button type="button" data-a="copiar">Copiar</button>` + (i === actual.mensajes.length - 1 ? `<button type="button" data-a="otra">Otra respuesta</button>` : "") +
          (m.modelo ? `<span class="mk-chip">${esc(m.modelo.split("/").pop())}</span>` : "");
        a.onclick = (e) => {
          const q = e.target.dataset.a;
          if (q === "copiar") navigator.clipboard.writeText(m.texto).then(() => { e.target.textContent = "Copiado"; setTimeout(() => e.target.textContent = "Copiar", 1200); });
          if (q === "otra" && !pidiendo) { actual.mensajes.pop(); pedir(); }
        };
        d.append(a);
      } else d.textContent = m.texto;
      col.append(d);
    });
    hilo.scrollTop = hilo.scrollHeight;
  }

  function abrir(c) {
    if (pidiendo) parar();
    actual = c;
    sistema.value = c.sistema || "";
    if (c.modelo && [...selModelo.options].some((o) => o.value === c.modelo)) selModelo.value = c.modelo;
    pintarLista(); pintar(); texto.focus();
  }

  function nuevo() {
    abrir({ id: nuevoId(), titulo: "Nuevo chat", modelo: selModelo.value || defecto, sistema: "", mensajes: [] });
  }

  async function guardar() {
    if (!actual.mensajes.length) return;
    actual.actualizado = Date.now() / 1000;
    if (!chats.includes(actual)) chats.unshift(actual);
    chats.sort((a, b) => (b.actualizado || 0) - (a.actualizado || 0));
    pintarLista();
    try { await api("/api/horde/chats/" + actual.id, { method: "PUT", body: JSON.stringify(actual) }); } catch {}
  }

  async function borrar(c) {
    if (!confirm(`¿Borrar «${c.titulo}»?`)) return;
    await api("/api/horde/chats/" + c.id, { method: "DELETE" });
    chats = chats.filter((x) => x !== c);
    if (actual === c) nuevo(); else pintarLista();
  }

  function estadoEspera(t) {
    let e = col.querySelector(".espera");
    if (!e) { e = document.createElement("div"); e.className = "espera"; col.append(e); }
    e.innerHTML = `<span class="mk-skel" aria-hidden="true"></span>${esc(t)}`;
    hilo.scrollTop = hilo.scrollHeight;
  }

  function modoBoton() {
    boton.classList.toggle("parar", !!pidiendo);
    boton.innerHTML = icono(pidiendo ? "M7 7h10v10H7z" : "M12 19V5m-6 6 6-6 6 6");
    boton.setAttribute("aria-label", pidiendo ? "Parar" : "Enviar");
    boton.disabled = !pidiendo && !texto.value.trim();
  }

  async function pedir() {
    const chat = actual, ticket = {};
    pidiendo = ticket; modoBoton(); pintar();
    estadoEspera("Enviando…");
    chat.modelo = selModelo.value; chat.sistema = sistema.value.trim();
    try {
      const { id } = await api("/api/horde/enviar", { method: "POST", body: JSON.stringify({ mensajes: chat.mensajes, modelo: chat.modelo, sistema: chat.sistema }) });
      ticket.id = id;
      const t0 = Date.now();
      while (pidiendo === ticket) {
        await new Promise((r) => setTimeout(r, 2000));
        if (pidiendo !== ticket) return;
        const s = await api("/api/horde/estado/" + id);
        if (s.error) throw new Error(s.error);
        if (s.hecho) {
          if (!s.texto) throw new Error("El modelo devolvió una respuesta vacía. Pulsa enviar otra vez.");
          chat.mensajes.push({ rol: "ia", texto: s.texto, modelo: s.modelo });
          break;
        }
        const seg = Math.round((Date.now() - t0) / 1000);
        estadoEspera(s.procesando ? `Escribiendo… ${seg} s` : `En cola${s.cola ? " · posición " + s.cola : ""}${s.espera ? " · ~" + s.espera + " s" : ""}`);
      }
      if (pidiendo !== ticket) return;
      pidiendo = null; modoBoton();
      if (chat === actual) pintar();
      await guardar();
    } catch (e) {
      if (pidiendo !== ticket) return;
      pidiendo = null; modoBoton();
      if (chat === actual) { pintar(); const d = document.createElement("div"); d.className = "error"; d.textContent = e.message; col.append(d); }
      await guardar();
    }
  }

  function parar() {
    const t = pidiendo; pidiendo = null; modoBoton();
    if (t && t.id) api("/api/horde/estado/" + t.id, { method: "DELETE" }).catch(() => {});
    pintar();
  }

  $("form").onsubmit = (e) => {
    e.preventDefault();
    if (pidiendo) return parar();
    const t = texto.value.trim();
    if (!t || !actual) return;
    if (!actual.mensajes.length) actual.titulo = t.slice(0, 48);
    actual.mensajes.push({ rol: "user", texto: t });
    texto.value = ""; texto.style.height = "";
    pedir();
  };
  texto.addEventListener("input", () => { texto.style.height = "auto"; texto.style.height = texto.scrollHeight + "px"; modoBoton(); });
  texto.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); $("form").requestSubmit(); }
  });
  $("nuevo").onclick = () => { volverAMensajes(); nuevo(); };
  selModelo.onchange = () => { if (actual) actual.modelo = selModelo.value; };
  sistema.onchange = () => { if (actual) { actual.sistema = sistema.value.trim(); guardar(); } };

  async function cargarModelos() {
    try {
      const d = await api("/api/horde/modelos");
      defecto = d.defecto;
      const prev = selModelo.value;
      selModelo.innerHTML = "";
      for (const m of d.modelos) {
        if (!m.maquinas) continue;
        const o = document.createElement("option");
        o.value = m.nombre;
        o.textContent = `${m.corto}${m.sin_censura ? " (sin filtro)" : ""} · ${m.maquinas} máq.${m.espera > 60 ? " · ~" + Math.round(m.espera / 60) + " min" : ""}`;
        selModelo.append(o);
      }
      selModelo.value = (actual && actual.modelo) || prev || defecto;
      if (!selModelo.value) selModelo.selectedIndex = 0;
      if (d.anonimo) $("pie").innerHTML += " Sin clave propia vas con prioridad baja.";
    } catch (e) {
      $("modelos-error").textContent = "No se pudo consultar la lista. Puedes probar el modelo predeterminado.";
      $("modelos-error").hidden = false;
      selModelo.innerHTML = `<option value="${esc(defecto || "koboldcpp/gemma-4-31B-it-heretic")}">gemma-4-31B-it-heretic</option>`;
    }
  }

  (async () => {
    await cargarModelos();
    let errorLista;
    try { chats = await api("/api/horde/chats"); } catch (error) { errorLista = error; }
    nuevo();
    modoBoton();
    if (errorLista) mostrarError("No se pudieron cargar las conversaciones. " + errorLista.message);
  })();
  window.MakoyEco?.add([
    ...enlaces.map(enlace => ({t: enlace.textContent.trim(), g: "Chat", href: enlace.href})),
    {t: "Nuevo chat", g: "Chat", run() { $("nuevo").click(); }},
    {t: "Elegir modelo", g: "Chat", run() { volverAMensajes(); selModelo.focus(); }},
  ]);
})();
