const BUSINESS = {};

/* Vista CRUD agrupada por un campo de estado (estilo tablero) */
async function crudBoard(el, cfg) {
  const stored = await DB.list(cfg.c);
  const items = cfg.normalize ? stored.map(cfg.normalize) : stored;
  const q = el.dataset.q || "";
  const shown = items.filter(i => !q || JSON.stringify(i).toLowerCase().includes(q.toLowerCase()));
  el.innerHTML = `<div class="card">
    <div class="actions" style="margin:0;align-items:center"><button id="cbAdd">${esc(cfg.addLabel)}</button>
    <input id="cbQ" aria-label="Buscar" placeholder="Buscar…" value="${esc(q)}" style="font:inherit;font-size:14px;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--ink);flex:1;min-width:140px">
    <span class="meta">${items.length} en total</span></div>
    ${cfg.intro ? `<p class="hint">${cfg.intro}</p>` : ""}
    <div class="cols">${cfg.groups.map(g => {
      const its = shown.filter(i => (i[cfg.groupBy] || cfg.groups[0]) === g).sort(cfg.sort || (() => 0));
      return `<div class="col"><h4>${esc(g)} · ${its.length}</h4>${its.map(i => `<button class="it" type="button" data-id="${esc(i.id)}">${cfg.card(i)}</button>`).join("") || '<div class="empty" style="font-size:13px">—</div>'}</div>`;
    }).join("")}</div></div>`;
  const reload = () => crudBoard(el, cfg);
  el.querySelector("#cbQ").oninput = e => { el.dataset.q = e.target.value; clearTimeout(el._t); el._t = setTimeout(() => { reload().then(() => { const i = el.querySelector("#cbQ"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 250); };
  el.querySelector("#cbAdd").onclick = () => formModal(cfg.addLabel, cfg.fields, cfg.defaults ? cfg.defaults() : {}, async o => { await DB.add(cfg.c, o); reload(); });
  el.querySelectorAll(".it").forEach(d => d.onclick = () => {
    const it = items.find(i => i.id === d.dataset.id);
    formModal("Editar", cfg.fields, it, async o => { await DB.put(cfg.c, it.id, o); reload(); }, async () => { await DB.del(cfg.c, it.id); reload(); });
  });
}

const dueTag = d => d ? `<span class="${daysTo(d) < 0 ? "due" : daysTo(d) <= 2 ? "soon" : ""}">${daysTo(d) < 0 ? "atrasado · " : ""}${fmtDate(d)}</span>` : "";
