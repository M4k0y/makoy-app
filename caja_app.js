(() => {
  const view = document.querySelector("#caja-view");
  const notice = document.querySelector("#notice");
  const nav = document.querySelector("#caja-nav");
  const sections = new Map();
  const localDate = () => new Intl.DateTimeFormat("sv-SE", {timeZone: "Europe/Madrid"}).format(new Date());
  const money = cents => eur(cents / 100);
  let selectedMonth = localDate().slice(0, 7);
  let prospectos;
  const emergencyDeadline = Date.parse("2026-12-05T00:00:00+01:00");
  const sources = ["Segunda mano", "Música", "Web y NFC", "Vídeo y contenido", "Freelance", "Productos digitales", "Turnos", "Otros"];
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
  const goalAmount = 25000;
  const emergencyActions = [
    ["segunda-mano", "Vender artículos propios en desuso", "20–120 € orientativos · confirmar artículos, precio y comprador", "Elige hasta cinco artículos que puedas vender, compara precios y publica fotos en Wallapop o Vinted. Prioriza recogida en persona por Wallapop y confirma el cobro al entregar."],
    ["conocidos", "Ofrecer un servicio a conocidos", "15–45 € por encargo · precios propuestos", "Escribe a cinco conocidos. Ofrece una clase corta de FL, grabar o mezclar una voz, un vídeo con la ZV1 o un arreglo básico de ordenador. Cierra alcance, hora y pago al entregar."],
    ["restaurantes", "Presentar la carta QR + NFC", "95 € por anticipo confirmado · pack de 190 €", "Prueba en el móvil las demos de O Lar de Angel, A Carabela y Bodega Mondariz. Confirma horario, trayecto y quién decide. Pide cinco minutos para enseñar la carta. Confirma cómo facturar antes de cobrar el 50 %."],
    ["turnos", "Buscar un turno de un día en Vigo", "Ejemplo: 60 € brutos por 6 h a 10 €/h · confirmar tarifa y abono", "Consulta Eurofirms, Adecco, Randstad, JOB TODAY y Jobandtalent. Pregunta por extras de eventos, montaje de sonido o mudanzas. Confirma contrato, alta, trayecto y día de pago."],
    ["marketplaces", "Preparar Fiverr y Upwork", "0 € previstos antes del 5 · confirmar tarifas y plazos", "Si ya hiciste lo anterior, dedica 15 minutos al borrador de arreglo móvil de Fiverr y guarda una búsqueda de encargos en Upwork."],
  ];

  function updateCountdown() {
    const clock = document.querySelector("#caja-cuenta-atras");
    if (!clock) return;
    const remaining = emergencyDeadline - Date.now();
    const minutes = Math.ceil(remaining / 60000);
    clock.textContent = remaining <= 0 ? "Plazo cerrado"
      : `${Math.floor(minutes / 1440)} d · ${Math.floor(minutes / 60) % 24} h · ${minutes % 60} min`;
  }

  function goalMetrics(movimientos) {
    const total = movimientos.reduce((sum, item) => item.tipo === "Ingreso" &&
      item.fecha >= "2026-12-02" && item.fecha < "2026-12-05" ? sum + item.centimos : sum, 0);
    const missing = Math.max(0, goalAmount - total);
    const remainingDays = Math.max(0, Date.parse("2026-12-05") - Date.parse(localDate())) / 86400000;
    return {total, missing, pace: remainingDays ? Math.ceil(missing / remainingDays) : null};
  }

  function renderGoal(section, movimientos) {
    const {total, missing, pace} = goalMetrics(movimientos);
    section.innerHTML = `<div class="bar goal-heading"><h2>250 € antes del 5 de diciembre</h2>
      <span id="caja-cuenta-atras"></span></div>
      <p class="goal-total"><strong>${money(total)}</strong><span> cobrados</span></p>
      <progress aria-label="Progreso del objetivo de 250 euros" max="${goalAmount}" value="${Math.min(total, goalAmount)}"></progress>
      <p class="goal-context"><strong>${missing ? `Faltan ${money(missing)}` : "Objetivo alcanzado"}</strong>
      <span>${pace === null ? "2–4 dic 2026" : `${money(pace)} al día para llegar`}</span></p>`;
    updateCountdown();
  }

  function bindQuickPayment(form, reload) {
    let paymentId = newId();
    form.onsubmit = async event => {
      event.preventDefault();
      const fields = form.querySelector("fieldset");
      if (fields.disabled) return;
      const values = new FormData(form);
      fields.disabled = true;
      try {
        const via = values.get("via");
        await post("movimientos", {id: paymentId, fecha: localDate(), tipo: "Ingreso",
          concepto: values.get("concepto").trim() || via, centimos: cents(Number(values.get("importe"))), via});
        paymentId = newId();
        form.reset();
        toast("Cobro registrado.");
        await reload();
      } catch (error) {
        toast(error.message);
      } finally {
        fields.disabled = false;
      }
    };
  }

  function renderEmergencyPlan(section, actions) {
    const completed = new Map(actions.map(action => [action.id, action.hecha]));
    const pending = emergencyActions.filter(([id]) => !completed.get(id)).slice(0, 3);
    const actionRow = ([id, title, amount, today]) => `<li>
        <h3 id="emergency-${id}">${title}</h3><small>${amount}</small><p>${today}</p>
        <button type="button" class="ghost" data-action="${id}" aria-describedby="emergency-${id}"
          aria-pressed="${completed.get(id) === true}">${completed.get(id) ? "Reabrir" : "Marcar como hecha"}</button></li>`;
    section.innerHTML = `<h2>Próximas acciones</h2>
      ${pending.length ? `<ol class="emergency-actions">${pending.map(actionRow).join("")}</ol>` : "<p>Has completado el plan.</p>"}
      <details><summary>Resto del plan del 2 al 4 de diciembre</summary>
      <ul class="emergency-actions">${emergencyActions.filter(action => !pending.includes(action)).map(actionRow).join("")}</ul></details>`;
    section.querySelectorAll("[data-action]").forEach(button => {
      button.onclick = async () => {
        const id = button.dataset.action;
        const hecha = button.getAttribute("aria-pressed") !== "true";
        button.disabled = true;
        try {
          await post("emergencia", {id, hecha});
          completed.set(id, hecha);
          renderEmergencyPlan(section, [...completed].map(([id, hecha]) => ({id, hecha})));
          section.querySelector("[data-action]")?.focus({preventScroll: true});
          toast(hecha ? "Acción marcada como hecha." : "Acción marcada como pendiente.");
        } catch (error) {
          toast(error.message);
        } finally {
          button.disabled = false;
          if (document.activeElement === document.body && button.isConnected) button.focus();
        }
      };
    });
  }

  function toast(message) {
    notice.textContent = message;
  }

  window.toast = toast;

  function cents(value) {
    const amount = Math.round(value * 100);
    if (!Number.isSafeInteger(amount) || amount <= 0 || Math.abs(value * 100 - amount) > 0.00001) {
      throw new Error("Introduce un importe mayor de cero con un máximo de dos decimales.");
    }
    return amount;
  }

  function post(path, item) {
    return dbRequest("/api/caja/" + path, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(item)});
  }

  function report(section, error, retry) {
    section.innerHTML = `<p class="error" role="alert">${esc(error.message)}</p><button class="ghost" type="button">Reintentar</button>`;
    section.querySelector("button").onclick = retry;
  }

  const proposalTitle = row => row.titulo || row.title;
  const proposalActions = row => `
    ${row.notas.length ? `<ul class="proposal-notes">${row.notas.map(note => `<li>${esc(note)}</li>`).join("")}</ul>` : ""}
    <div class="bar proposal-actions">
      ${row.descartada
        ? `<button type="button" class="ghost" data-learn="recuperar">Recuperar</button>`
        : `<button type="button" class="ghost" data-learn="mejorar">Mejorar/combinar</button>
           <button type="button" class="ghost" data-learn="descartar">Descartar</button>`}
    </div>${row.motivo ? `<p class="muted">Motivo: ${esc(row.motivo)}</p>` : ""}`;

  async function learn(button, row, reload) {
    const accion = button.dataset.learn;
    const save = async (data, message) => {
      await post("aprendizaje", {origen: row.ref, accion, ...data});
      await reload();
      toast(message);
    };
    if (accion === "recuperar" || accion === "reaccion") {
      button.disabled = true;
      try {
        const opinion = row.opinion === button.value ? "" : button.value;
        await save({opinion}, accion === "recuperar" ? "Propuesta recuperada." : "Opinión guardada.");
      } catch (error) {
        toast(error.message);
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (accion === "descartar") {
      formModal("Descartar " + proposalTitle(row), [{k: "nota", label: "Motivo (opcional)", type: "textarea"}],
        {}, data => save(data, "Propuesta descartada."));
      return;
    }
    button.disabled = true;
    try {
      const lists = await Promise.all([dbRequest("/api/caja/vias"), dbRequest("/api/caja/ideas")]);
      if (!button.isConnected) return;
      button.disabled = false;
      const options = lists.flat().filter(other => other.ref !== row.ref && !other.descartada);
      const dialog = modal(`<h3>Mejorar/combinar</h3><p class="muted">${esc(proposalTitle(row))}</p>
        <form class="form proposal-form">
          <label class="wide">Combinar con<select name="otro"><option value="">Solo añadir una nota</option>
            ${options.map(other => `<option value="${esc(other.ref)}">${esc(proposalTitle(other))}</option>`).join("")}
          </select></label>
          <label class="wide" hidden>Nombre de la nueva versión<input name="version" maxlength="140"></label>
          <label class="wide"><span>Nota de mejora</span><textarea name="nota" maxlength="1500" required></textarea></label>
          <p class="error wide" role="alert" hidden></p>
          <div class="bar wide"><button class="primary" type="submit">Guardar</button>
            <button type="button" class="ghost">Cancelar</button></div>
        </form>`);
      const form = dialog.querySelector("form");
      const {otro, version, nota} = form.elements;
      const submit = form.querySelector("[type=submit]");
      const errorText = form.querySelector("[role=alert]");
      otro.onchange = () => {
        version.parentElement.hidden = !otro.value;
        version.required = Boolean(otro.value);
        nota.previousElementSibling.textContent = otro.value ? "Primer paso de la combinación" : "Nota de mejora";
      };
      form.querySelector("[type=button]").onclick = () => dialog.remove();
      form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        errorText.hidden = true;
        try {
          await save({accion: otro.value ? "combinar" : "mejorar", otro: otro.value || null,
            version: version.value, nota: nota.value}, otro.value ? "Combinación guardada en Vías de ingreso." : "Nota guardada.");
          dialog.remove();
        } catch (error) {
          errorText.textContent = error.message;
          errorText.hidden = false;
        } finally {
          submit.disabled = false;
        }
      };
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  }

  async function renderVias(action, board) {
    const rows = await dbRequest("/api/caja/vias");
    const active = rows.filter(via => !via.descartada);
    const now = localDate();
    const planned = active.filter(via => via.accion && /^\d{4}-\d{2}-\d{2}$/.test(via.fecha));
    const next = planned.find(via => via.fecha <= now) || planned.sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
    action.innerHTML = `<h2>Siguiente acción para ganar dinero hoy</h2>${next
      ? `<p><strong>${esc(next.accion)}</strong></p><small>${esc(next.title)} · ${next.fecha === now ? "Para hoy" : (next.fecha < now ? "Pendiente desde " : "Planificada para ") + fmtDate(next.fecha)}</small>`
      : "<p>Asigna una acción y una fecha en una nota de Ganar dinero.</p>"}`;
    const cards = list => list.map(via => `<article class="card proposal" data-ref="${esc(via.ref)}">
        <h3>${esc(via.title)}</h3><p class="muted">${esc(via.estado)}</p>
        ${via.combinada ? "" : `<dl><dt>Precio</dt><dd>${esc(via.precio || "Por confirmar")}</dd><dt>Coste</dt><dd>${esc(via.coste || "Por confirmar")}</dd>
        <dt>Tiempo</dt><dd>${esc(via.tiempo || "Por confirmar")}</dd></dl>`}
        ${via.accion ? `<p class="via-action"><small>${esc(via.accion)}</small></p>` : ""}
        ${via.descartada ? "" : `<div class="bar" role="group" aria-label="Tu opinión">${[["👍", "Me gusta"], ["👎", "No me interesa"]].map(([emoji, label]) =>
          `<button type="button" class="ghost" data-reaction data-learn="reaccion" value="${emoji}" aria-label="${label}" aria-pressed="${via.opinion === emoji}">${emoji}</button>`).join("")}</div>`}
        ${proposalActions(via)}</article>`).join("");
    const discarded = rows.filter(via => via.descartada);
    const archiveOpen = board.querySelector("details")?.open;
    board.innerHTML = `<h2>Vías de ingreso</h2>
      ${active.length ? `<div class="via-grid">${cards(active)}</div>` : '<p class="muted">No hay vías activas.</p>'}
      ${discarded.length ? `<details class="proposal-archive" ${archiveOpen ? "open" : ""}><summary>Descartadas (${discarded.length})</summary>
        <div class="via-grid">${cards(discarded)}</div></details>` : ""}`;
    board.onclick = event => {
      const button = event.target.closest("[data-learn]");
      if (!button) return;
      const row = rows.find(via => via.ref === button.closest("[data-ref]").dataset.ref);
      return learn(button, row, () => renderVias(action, board));
    };
  }

  function movementModal(item, reload) {
    const fields = [
      {k: "concepto", label: "Concepto", wide: true},
      {k: "tipo", label: "Tipo", type: "select", options: ["Ingreso", "Gasto"]},
      {k: "fecha", label: "Fecha del cobro o pago", type: "date"},
      {k: "importe", label: "Importe (€)", type: "number"},
      {k: "via", label: "Vía", type: "select", options: ["Sin clasificar", ...new Set([...sources, ...(item?.via ? [item.via] : [])])]},
      {k: "periodicidad", label: "Periodicidad", type: "select", options: ["Puntual", "Recurrente"]},
    ];
    const id = item?.id || newId();
    const fecha = selectedMonth === localDate().slice(0, 7) ? localDate() : selectedMonth + "-01";
    formModal(item ? "Editar movimiento" : "Anotar movimiento", fields, {
      fecha, ...item, importe: item ? item.centimos / 100 : null,
      periodicidad: item?.recurrente ? "Recurrente" : "Puntual",
    }, async values => {
      if (!values.concepto || values.concepto.length > 160 || !values.fecha) throw new Error("Indica la fecha y un concepto de hasta 160 caracteres.");
      const recurrente = values.periodicidad === "Recurrente";
      if (recurrente && values.tipo === "Gasto") throw new Error("Marca como recurrentes solo los ingresos.");
      await post("movimientos", {id, fecha: values.fecha, tipo: values.tipo, concepto: values.concepto,
        centimos: cents(values.importe), recurrente, via: values.via === "Sin clasificar" ? "" : values.via});
      selectedMonth = values.fecha.slice(0, 7);
      reload();
    }, item ? async () => {
      await dbRequest("/api/caja/movimientos/" + item.id, {method: "DELETE"});
      reload();
    } : undefined);
  }

  const goalFields = [
    {k: "ingreso", label: "Ingresos"},
    {k: "beneficio", label: "Beneficio"},
    {k: "recurrente", label: "Ingresos recurrentes"},
  ];

  function goalModal(goal, reload) {
    const mes = selectedMonth;
    formModal("Objetivos del mes", goalFields.map(({k, label}) => ({k, label: label + " (€)", type: "number"})),
      Object.fromEntries(goalFields.map(({k}) => [k, goal[k] ? goal[k] / 100 : null])), async values => {
        await post("objetivos", {mes, ...Object.fromEntries(goalFields.map(({k}) => [k, values[k] === null ? null : cents(values[k])]))});
        reload();
      });
  }

  async function renderCuentas(section) {
    const {movimientos, objetivos} = await dbRequest("/api/caja/cuentas");
    function render() {
      const items = movimientos.filter(item => item.fecha.startsWith(selectedMonth + "-"))
        .sort((a, b) => b.fecha.localeCompare(a.fecha));
      const total = {ingreso: 0, gasto: 0, recurrente: 0};
      for (const item of items) {
        if (item.tipo === "Ingreso") {
          total.ingreso += item.centimos;
          if (item.recurrente) total.recurrente += item.centimos;
        } else total.gasto += item.centimos;
      }
      total.beneficio = total.ingreso - total.gasto;
      const goal = objetivos.find(item => item.mes === selectedMonth) || {};
      const reload = () => renderCuentas(section).catch(error => {
        report(section, error, reload);
      });
      const bySource = new Map();
      for (const item of items.filter(item => item.tipo === "Ingreso")) {
        const via = item.via || "Sin clasificar";
        bySource.set(via, (bySource.get(via) || 0) + item.centimos);
      }
      const ranking = [...bySource].sort((a, b) => b[1] - a[1]);
      const best = ranking.find(([via]) => via !== "Sin clasificar");
      const {pace} = goalMetrics(movimientos);
      section.innerHTML = `<div class="bar month-header"><h2>Caja del mes</h2>
        <label>Mes <input type="month" id="caja-mes" value="${esc(selectedMonth)}" min="1000-01" max="9999-12"></label></div>
        <div class="money-grid">${[["ingreso", "Ingresos"], ["gasto", "Gastos"], ["beneficio", "Beneficio"], ["recurrente", "Recurrente"]]
          .map(([k, label]) => `<div><small>${label}</small><strong>${money(total[k])}</strong></div>`).join("")}</div>
        <p class="muted"><small>Recurrente suma los ingresos cobrados este mes y marcados como recurrentes.</small></p>
        <section class="source-stats"><h3>Ingresos por vía</h3>
          <p>Mejor vía del mes <strong>${best ? esc(best[0]) + " · " + money(best[1]) : "Pendiente de clasificar"}</strong></p>
          <p>Ritmo para el objetivo de diciembre <strong>${pace === null ? "Plazo cerrado" : money(pace) + " al día"}</strong></p>
          ${ranking.length ? `<ul>${ranking.map(([via, value]) => `<li><div class="bar"><span class="grow">${esc(via)}</span><strong>${money(value)}</strong></div>
            <meter aria-label="Parte de los ingresos de ${esc(via)}" max="${total.ingreso}" value="${value}"></meter></li>`).join("")}</ul>` : "<p>Aún no hay ingresos este mes.</p>"}
        </section>
        <div class="grid2">
          <section><h3>Movimientos</h3>${items.map((item, index) => `<div class="lrow">
            <span class="grow">${esc(item.concepto)}<br><small>${fmtDate(item.fecha)}${item.recurrente ? " · Recurrente" : ""}</small></span>
            <strong>${item.tipo === "Gasto" ? "−" : "+"}${money(item.centimos)}</strong>
            <button type="button" class="ghost" data-edit="${index}" aria-label="Editar ${esc(item.concepto)}">Editar</button>
          </div>`).join("") || "<p class=muted>Aún no hay movimientos de este mes.</p>"}
          <button type="button" id="caja-anotar">Anotar movimiento</button></section>
          <section><h3>Objetivos mensuales</h3>${goalFields.filter(({k}) => goal[k]).map(({k, label}) => `<div class="goal-row">
            <small>${label} · ${money(total[k])} de ${money(goal[k])}</small>
            <progress aria-label="Objetivo de ${label.toLowerCase()}" value="${Math.max(0, Math.min(total[k], goal[k]))}" max="${goal[k]}"></progress>
          </div>`).join("") || "<p class=muted>Aún no has fijado objetivos para este mes.</p>"}
          <button type="button" class="ghost" id="caja-objetivos">Editar objetivos</button></section>
        </div>`;
      section.querySelector("#caja-mes").onchange = e => {
        if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(e.target.value)) selectedMonth = e.target.value;
        render();
        section.querySelector("#caja-mes").focus();
      };
      section.querySelector("#caja-anotar").onclick = () => movementModal(null, reload);
      section.querySelector("#caja-objetivos").onclick = () => goalModal(goal, reload);
      section.querySelectorAll("[data-edit]").forEach(b => {
        b.onclick = () => movementModal(items[b.dataset.edit], reload);
      });
    }
    render();
  }

  const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const ideaFilters = [
    ["Rápidas", "Hasta 3 días de mínimo estimado", row => row.minimo <= 3],
    ["Sin inversión", "Servicios con materiales propios o del cliente. Comprueba los costes antes de ofrecerlos.",
      (_, text) => /\b(propi[oa]s?|del cliente|gratuit[oa]s?|sin inversion)\b/.test(text) &&
        !/\b(comprar|inversion inicial|suscripcion)\b/.test(text)],
    ["Música", "", (_, text) => /\b(fl|flp|audio|vocal|vocales|beats?|mezcla|musica|grabacion|sonido|juce|presets?)\b/.test(text)],
    ["IA", "", (_, text) => /\b(ia|llm|codex|claude|openrouter|chatgpt|prompts?|modelos de lenguaje)\b/.test(text)],
    ["Contenido", "", (_, text) => /\b(videos?|reels?|subtitulos|miniaturas?|contenido|guiones?|guion|clips?)\b/.test(text)],
  ];

  async function renderIdeas(section) {
    const rows = await dbRequest("/api/caja/ideas");
    const reactions = [["👍", "Me gusta"], ["👎", "No me interesa"], ["🔥", "Pasar al plan"]];
    section.innerHTML = `<h2>Muro de ideas</h2>
      <p class="muted">Ordenado por primer cobro estimado. 🔥 añade el primer paso al plan.</p>
      <label class="caja-search">Buscar ideas<input type="search" value="${esc(section.dataset.query || "")}"></label>
      <div class="bar idea-filters" role="group" aria-label="Filtrar ideas">
        ${["Todas", ...ideaFilters.map(([name]) => name)].map((name, index) =>
          `<button type="button" class="ghost" data-filter="${index}" aria-pressed="false">${name}</button>`).join("")}
    </div><label class="check idea-archive"><input type="checkbox" data-archive ${section.dataset.archive === "true" ? "checked" : ""}> Ver descartadas</label>
    <p role="status" class="muted" data-count></p><div class="via-grid" data-ideas></div>`;
    const search = section.querySelector("input");
    const archive = section.querySelector("[data-archive]");
    const results = section.querySelector("[data-ideas]");
    const filters = [...section.querySelectorAll("[data-filter]")];
    let filter = Number(section.dataset.filter || 0);
    function render() {
      const current = ideaFilters[filter - 1];
      const terms = normalize(search.value).trim().split(/\s+/);
      const available = rows.filter(row => row.descartada === archive.checked);
      const shown = available.filter(row => {
        const text = normalize(row.titulo + " " + row.paso);
        return terms.every(term => text.includes(term)) && (!current || current[2](row, text));
      });
      filters.forEach((button, index) => button.setAttribute("aria-pressed", String(filter === index)));
      section.querySelector("[data-count]").textContent = `${shown.length} de ${available.length} ideas${current?.[1] ? " · " + current[1] : ""}`;
      results.innerHTML = shown.map(row => `<article class="card proposal" data-ref="${esc(row.ref)}">
        <h3>${esc(row.titulo)}</h3><p class="muted">${row.minimo}–${row.maximo} días</p>
        <p>${esc(row.paso)}</p>
        ${row.descartada ? "" : `<div class="bar" role="group" aria-label="Tu opinión sobre ${esc(row.titulo)}" data-idea="${esc(row.id)}">
          ${reactions.map(([emoji, label]) => `<button type="button" class="ghost"
            data-reaction="${emoji}" aria-label="${label}" aria-pressed="${row.opinion === emoji}">${emoji}</button>`).join("")}
        </div>`}${proposalActions(row)}</article>`).join("") || "<p>No hay ideas con estos filtros.</p>";
    }
    const saving = new Set();
    results.onclick = async event => {
      const learningButton = event.target.closest("[data-learn]");
      if (learningButton) {
        const row = rows.find(idea => idea.ref === learningButton.closest("[data-ref]").dataset.ref);
        return learn(learningButton, row, () => renderIdeas(section));
      }
      const button = event.target.closest("[data-reaction]");
      if (!button) return;
      const group = button.closest("[data-idea]");
      const id = group.dataset.idea;
      if (saving.has(id)) return;
      const opinion = button.getAttribute("aria-pressed") === "true" ? "" : button.dataset.reaction;
      const buttons = [...group.querySelectorAll("button")];
      saving.add(id);
      buttons.forEach(control => { control.disabled = true; });
      try {
        const row = await post(`ideas/${id}/reaccion`, {opinion});
        Object.assign(rows.find(idea => idea.id === id), row);
        for (const control of results.querySelectorAll(`[data-idea="${id}"] button`)) {
          control.setAttribute("aria-pressed", String(control.dataset.reaction === row.opinion));
        }
        toast(opinion === "🔥" ? "Guardada en el plan de Caja." : "Opinión guardada.");
      } catch (error) {
        toast(error.message);
      } finally {
        saving.delete(id);
        buttons.forEach(control => { control.disabled = false; });
        if (document.activeElement === document.body && button.isConnected) button.focus();
      }
    };
    search.oninput = () => { section.dataset.query = search.value; render(); };
    archive.onchange = () => { section.dataset.archive = String(archive.checked); render(); };
    filters.forEach((button, index) => {
      button.onclick = () => { filter = index; section.dataset.filter = String(index); render(); };
    });
    render();
  }

  async function renderPlanIdeas(section) {
    const rows = (await dbRequest("/api/caja/ideas")).filter(row => row.tarea && !row.descartada);
    section.innerHTML = `<h2>Plan de ideas</h2>${rows.length
      ? `<ol class="emergency-actions">${rows.map(row => `<li><strong>${esc(row.titulo)}</strong>
        <p>${esc(row.paso)}</p><label><input type="checkbox" data-task="${esc(row.id)}"
          ${row.hecha ? "checked" : ""}> Hecha</label></li>`).join("")}</ol>`
      : '<p>Marca una idea con 🔥 en el <a href="#ideas">muro</a> para añadirla al plan.</p>'}`;
    section.querySelectorAll("[data-task]").forEach(input => {
      input.onchange = async () => {
        const hecha = input.checked;
        input.disabled = true;
        try {
          await post(`ideas/${input.dataset.task}/tarea`, {hecha});
          toast(hecha ? "Tarea completada." : "Tarea reabierta.");
        } catch (error) {
          input.checked = !hecha;
          toast(error.message);
        } finally {
          input.disabled = false;
          if (document.activeElement === document.body && input.isConnected) input.focus();
        }
      };
    });
  }

  async function hoy(section) {
    section.innerHTML = `<div class="business-section">
      <div class="today-grid">
        <section class="caja-emergency" aria-label="Objetivo de cobros" id="caja-goal"><p role="status">Cargando objetivo…</p></section>
        <form class="card quick-payment"><h2>Registrar un cobro</h2>
          <fieldset class="form">
            <label>Importe (€)<input name="importe" type="number" inputmode="decimal" step="0.01" min="0.01" max="1000000000" required></label>
            <label>Vía<select name="via">${sources.map(via => `<option>${esc(via)}</option>`).join("")}</select></label>
            <label class="wide">Concepto (opcional)<input name="concepto" maxlength="160"></label>
            <button type="submit" class="primary wide">He cobrado</button>
          </fieldset>
        </form>
      </div>
      <section class="card" id="caja-plan"><h2>Próximas acciones</h2><p role="status">Cargando…</p></section>
      <section class="card" id="caja-plan-ideas"><h2>Plan de ideas</h2><p role="status">Cargando…</p></section>
      <section class="card" id="caja-accion"><p role="status">Cargando…</p></section>
      <section id="caja-vias" aria-label="Vías de ingreso"></section>
    </div>`;
    const goal = section.querySelector("#caja-goal");
    const plan = section.querySelector("#caja-plan");
    const planIdeas = section.querySelector("#caja-plan-ideas");
    const action = section.querySelector("#caja-accion");
    const board = section.querySelector("#caja-vias");
    const loadGoal = () => dbRequest("/api/caja/cuentas")
      .then(({movimientos, emergencia}) => {
        renderGoal(goal, movimientos);
        renderEmergencyPlan(plan, emergencia);
      }).catch(error => {
        report(goal, error, loadGoal);
        report(plan, error, loadGoal);
      });
    const loadIdeas = () => renderPlanIdeas(planIdeas).catch(error => report(planIdeas, error, loadIdeas));
    const loadVias = () => renderVias(action, board).catch(error => report(action, error, loadVias));
    bindQuickPayment(section.querySelector("form"), loadGoal);
    await Promise.all([loadGoal(), loadIdeas(), loadVias()]);
  }

  async function route(refresh = false) {
    const requested = location.hash.slice(1);
    const section = ["ideas", "clientes", "mensajes", "estadisticas", "presu", "qr"].includes(requested) ? requested : "hoy";
    for (const link of nav.querySelectorAll("a")) {
      if (link.hash === "#" + section) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (!sections.has(section)) sections.set(section, document.createElement("div"));
    const panel = sections.get(section);
    if (refresh && section === "qr") delete panel.dataset.ready;
    view.replaceChildren(panel);
    toast("");
    if (!panel.firstChild) panel.innerHTML = "<p class=muted>Cargando…</p>";
    try {
      if (section === "hoy") return await hoy(panel);
      if (section === "estadisticas") return await renderCuentas(panel);
      if (section === "clientes" || section === "presu") {
        prospectos ||= post("clientes/iniciar", {}).catch(error => { prospectos = null; throw error; });
        await prospectos;
      }
      if (section === "ideas") return await renderIdeas(panel);
      await BUSINESS[section](panel);
    } catch (error) {
      report(panel, error, () => route(true));
    }
  }

  document.querySelector("#refresh").onclick = () => route(true);
  window.addEventListener("hashchange", () => route());
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey ||
        document.querySelector(".form-overlay") || event.target.closest?.("input,textarea,select,[contenteditable]")) return;
    const sections = ["hoy", "ideas", "clientes", "mensajes", "estadisticas"];
    const shortcut = sections[Number(event.code?.replace("Digit", "")) - 1];
    if (event.altKey && shortcut) {
      event.preventDefault();
      location.hash = shortcut;
      nav.querySelector(`a[href="#${shortcut}"]`).focus();
    }
    const search = view.querySelector('input[type="search"]');
    if (!event.altKey && event.key === "/" && search) {
      event.preventDefault();
      search.focus();
    }
  });
  setInterval(updateCountdown, 15000);
  route();
})();
