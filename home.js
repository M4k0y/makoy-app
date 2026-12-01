/* Casa: gastos compartidos, menú semanal con lista de la compra y progreso físico */
const CATS = ["Compra", "Casa (luz, agua, internet)", "Alquiler", "Ocio", "Otros"];

MODULES.gastos = async el => {
  const [gs, st] = await Promise.all([DB.list("gastos"), settings()]);
  const people = st.compis.split(",").map(x => x.trim()).filter(Boolean);
  const bal = balances(gs, people), trans = settle(bal);
  const month = el.dataset.m || today().slice(0, 7);
  const ofMonth = gs.filter(g => (g.fecha || "").startsWith(month) && g.cat !== "Pago").sort((a, b) => b.fecha.localeCompare(a.fecha));
  const byCat = {}; ofMonth.forEach(g => byCat[g.cat || "Otros"] = (byCat[g.cat || "Otros"] || 0) + +g.importe);
  const total = ofMonth.reduce((s, g) => s + +g.importe, 0);
  el.innerHTML = `<div class="grid2">
    <div class="card"><h3 style="margin:0">Nuevo gasto</h3>
      <div class="form">
        <label class="wide">Concepto<input id="gD" placeholder="Compra Mercadona, luz…"></label>
        <label>Importe (€)<input id="gI" type="number" step="0.01" inputmode="decimal"></label>
        <label>Pagó<select id="gP">${people.map(p => `<option ${window.ME?.name === p ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
        <label>Categoría<select id="gC">${CATS.map(c => `<option>${c}</option>`).join("")}</select></label>
        <label>Fecha<input id="gF" type="date" value="${today()}"></label>
        <label class="wide">Entre quiénes<span style="display:flex;gap:12px;flex-wrap:wrap;color:var(--ink);font-size:14px">${people.map(p => `<label style="flex-direction:row;gap:5px;color:var(--ink);font-size:14px"><input type="checkbox" class="gW" value="${esc(p)}" checked>${esc(p)}</label>`).join("")}</span></label>
      </div>
      <div class="actions"><button id="gAdd">Añadir</button><span class="meta" id="gMsg"></span></div></div>
    <div class="card"><h3 style="margin:0">Quién debe a quién</h3>
      ${trans.length ? `<div class="list">${trans.map((t, i) => `<div class="lrow"><span class="grow">${esc(t.from)} → ${esc(t.to)}</span><b>${eur(t.amount)}</b><button class="ghost" data-pay="${i}" style="padding:6px 10px;font-size:13px">Saldado</button></div>`).join("")}</div>`
        : `<p class="meta">Todo saldado.</p>`}
      <div class="kpi" style="margin-top:12px">${people.map(p => `<div><small>${esc(p)}</small><strong style="font-size:18px;color:${bal[p] > 0.005 ? "var(--ok)" : bal[p] < -0.005 ? "var(--err)" : "inherit"}">${bal[p] > 0 ? "+" : ""}${eur(bal[p])}</strong></div>`).join("")}</div>
      <p class="hint">Positivo = le deben; negativo = debe. Al marcar «Saldado» se apunta el pago y se recalcula.</p></div>
  </div>
  <div class="card" style="margin-top:14px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <h3 style="margin:0">Gastos de <input type="month" id="gM" value="${month}" style="font:inherit;border:0;background:transparent;color:var(--ink)"></h3>
      <span class="meta">Total ${eur(total)}${st.comensales ? ` · ${eur(total / people.length)} por persona` : ""}</span></div>
    <div class="chordrow">${Object.entries(byCat).map(([c, v]) => `<span style="font-family:inherit;font-weight:500">${esc(c)}: ${eur(v)}</span>`).join("")}</div>
    <div class="list">${ofMonth.map(g => `<div class="lrow"><span class="grow">${esc(g.desc || g.cat)}<br><small>${fmtDate(g.fecha)} · pagó ${esc(g.pagador)}${g.para && g.para.length < people.length ? ` · entre ${g.para.map(esc).join(", ")}` : ""}</small></span><b>${eur(g.importe)}</b><button class="x" data-del="${g.id}">✕</button></div>`).join("") || '<div class="empty">Nada este mes.</div>'}</div>
  </div>`;
  const reload = () => MODULES.gastos(el);
  $("#gM").onchange = e => { el.dataset.m = e.target.value; reload(); };
  $("#gAdd").onclick = async () => {
    const imp = +$("#gI").value, para = [...el.querySelectorAll(".gW:checked")].map(x => x.value);
    if (!(imp > 0)) return $("#gMsg").textContent = "Pon un importe.";
    if (!para.length) return $("#gMsg").textContent = "Elige entre quiénes se reparte.";
    await DB.add("gastos", {desc: $("#gD").value, importe: Math.round(imp * 100) / 100, pagador: $("#gP").value, cat: $("#gC").value, fecha: $("#gF").value || today(), para});
    reload();
  };
  el.querySelectorAll("[data-pay]").forEach(b => b.onclick = async () => {
    const t = trans[b.dataset.pay];
    if (!confirm(`¿Apuntar que ${t.from} ha pagado ${eur(t.amount)} a ${t.to}?`)) return;
    await DB.add("gastos", {desc: `Pago de ${t.from} a ${t.to}`, importe: t.amount, pagador: t.from, para: [t.to], cat: "Pago", fecha: today()});
    reload();
  });
  el.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => { if (confirm("¿Borrar este gasto?")) { await DB.del("gastos", b.dataset.del); reload(); } });
};

/* --- menú semanal y lista de la compra --- */
const VASO_G = {"Arroz": 190, "Lentejas pardinas": 190, "Copos de avena": 90};  // gramos aproximados por vaso de 200 ml
const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const fmtQty = (q, u) => {
  const r = Math.round(q * 4) / 4, s = (r % 1 ? r.toLocaleString("es-ES") : String(r));
  const plural = {ud: "ud", vaso: r > 1 ? "vasos" : "vaso", cda: "cda", cdta: "cdta", lata: r > 1 ? "latas" : "lata", diente: r > 1 ? "dientes" : "diente", hoja: r > 1 ? "hojas" : "hoja", rebanada: r > 1 ? "rebanadas" : "rebanada"};
  if (u === "g" && q >= 1000) return `${(q / 1000).toLocaleString("es-ES", {maximumFractionDigits: 2})} kg`;
  if (u === "ml" && q >= 1000) return `${(q / 1000).toLocaleString("es-ES", {maximumFractionDigits: 2})} L`;
  return `${s} ${plural[u] || u}`;
};
MODULES.menu = async el => {
  const [menus, precios, st] = await Promise.all([DB.list("menu"), DB.list("precios"), settings()]);
  const plan = menus.find(m => m.id === "semana") || {id: "semana", dias: {}, comprado: []};
  const n = +st.comensales || 3, factor = n / 3;
  const price = Object.fromEntries(precios.map(p => [p.id, p]));
  const slots = ["desayuno", "comida", "cena"];
  const byId = Object.fromEntries(RECIPES.map(r => [r.id, r]));
  // lista de la compra agregada
  const agg = {};
  Object.values(plan.dias || {}).forEach(d => slots.forEach(s => { const r = byId[d?.[s]]; if (!r) return;
    r.ing.forEach(([name, q, u, pantry]) => {
      if (u === "vaso" && VASO_G[name]) { q = q * VASO_G[name]; u = "g"; }  // en la compra, mejor en gramos
      const k = `${name}|${u}`; agg[k] = agg[k] || {name, u, q: 0, pantry: !!pantry}; agg[k].q += q * factor; }); }));
  const items = Object.values(agg).sort((a, b) => a.pantry - b.pantry || a.name.localeCompare(b.name));
  const key = it => (it.name + "|" + it.u).toLowerCase().replace(/[^a-z0-9|áéíóúñ]+/g, "-");
  let total = 0, missing = 0;
  items.filter(i => !i.pantry).forEach(i => { const p = price[key(i)]; if (p && p.eur !== "" && p.eur != null) total += +p.eur * i.q / (+p.por || 1); else missing++; });
  const prot = Object.values(plan.dias || {}).reduce((s, d) => s + slots.reduce((x, sl) => x + (byId[d?.[sl]]?.p || 0), 0), 0);
  const nMeals = Object.values(plan.dias || {}).reduce((s, d) => s + slots.filter(sl => byId[d?.[sl]]).length, 0);
  el.innerHTML = `<div class="card">
    <div class="actions" style="margin-top:0;align-items:center"><button id="mnAuto">Rellenar la semana</button><button class="ghost" id="mnClear">Vaciar</button>
    <span class="meta">Para ${n} personas · ${nMeals} comidas planificadas · proteína aprox. ${nMeals ? Math.round(prot / 7) : 0} g por persona al día con estas comidas</span></div>
    <div style="overflow-x:auto;margin-top:12px"><table class="tbl" style="margin:0;min-width:640px"><tr><th></th>${slots.map(s => `<th style="text-align:left;text-transform:capitalize">${s}</th>`).join("")}</tr>
      ${DAYS.map((d, i) => `<tr><td><b style="font-weight:500">${d}</b></td>${slots.map(s => `<td style="text-align:left"><select data-d="${i}" data-s="${s}" style="font:inherit;font-size:13.5px;padding:7px;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--ink);width:100%">
        <option value="">—</option>${RECIPES.filter(r => s === "desayuno" ? r.tipo === "desayuno" : r.tipo !== "desayuno").map(r => `<option value="${r.id}" ${plan.dias?.[i]?.[s] === r.id ? "selected" : ""}>${esc(r.n)}</option>`).join("")}</select></td>`).join("")}</tr>`).join("")}
    </table></div></div>
  <div class="grid2" style="margin-top:14px">
    <div class="card"><h3 style="margin:0">Lista de la compra</h3>
      <div class="kpi" style="margin-top:10px"><div><small>Estimado</small><strong>${eur(total)}</strong></div><div><small>Presupuesto semanal</small><strong style="color:${total > +st.presupuesto ? "var(--err)" : "inherit"}">${eur(st.presupuesto)}</strong></div></div>
      ${missing ? `<p class="hint">Faltan precios en ${missing} productos: pon cuánto te cuesta (y para qué cantidad) y se recordará para las próximas semanas.</p>` : ""}
      <div class="list">${items.map(i => { const k = key(i), p = price[k] || {}, got = (plan.comprado || []).includes(k);
        return `<div class="lrow" style="${i.pantry ? "opacity:.7" : ""}"><input type="checkbox" data-buy="${k}" ${got ? "checked" : ""}>
          <span class="grow" style="${got ? "text-decoration:line-through;color:var(--mute)" : ""}">${esc(i.name)} <small>${fmtQty(i.q, i.u)}${i.pantry ? " · revisa si ya tienes" : ""}</small></span>
          ${i.pantry ? "" : `<input data-price="${k}" type="number" step="0.01" placeholder="€" value="${p.eur ?? ""}" title="Precio" style="width:66px;font:inherit;font-size:13px;padding:5px 7px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">
          <small>por</small><input data-por="${k}" type="number" step="any" value="${p.por ?? (i.u === "g" || i.u === "ml" ? 1000 : 1)}" title="Cantidad a la que corresponde el precio" style="width:58px;font:inherit;font-size:13px;padding:5px 7px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink)"><small>${esc(i.u)}</small>`}</div>`; }).join("") || '<div class="empty">Elige comidas arriba y aparecerá la lista.</div>'}</div>
      <div class="actions"><button class="ghost" id="mnCopy">Copiar lista</button></div></div>
    <div class="card"><h3 style="margin:0">Recetas de la semana</h3><div class="list">${[...new Set(Object.values(plan.dias || {}).flatMap(d => slots.map(s => d?.[s])).filter(Boolean))].map(id => byId[id] ? `<div class="lrow" style="cursor:pointer" data-rec="${id}"><span class="grow">${esc(byId[id].n)}<br><small>${byId[id].t} min · ~${byId[id].p} g de proteína por ración</small></span>›</div>` : "").join("") || '<div class="empty">—</div>'}</div>
      <p class="hint">Las cantidades se ajustan a ${n} comensales. 1 vaso ≈ 200 ml.</p></div>
  </div>`;
  const save = () => DB.add("menu", plan);
  el.querySelectorAll("select[data-d]").forEach(s => s.onchange = async () => { plan.dias = plan.dias || {}; plan.dias[s.dataset.d] = {...(plan.dias[s.dataset.d] || {}), [s.dataset.s]: s.value}; await save(); MODULES.menu(el); });
  $("#mnAuto").onclick = async () => {
    const main = RECIPES.filter(r => r.tipo !== "desayuno").sort(() => Math.random() - 0.5), bk = RECIPES.filter(r => r.tipo === "desayuno");
    plan.dias = {}; let k = 0;
    for (let i = 0; i < 7; i++) plan.dias[i] = {desayuno: bk[i % bk.length].id, comida: main[k++ % main.length].id, cena: main[k++ % main.length].id};
    plan.comprado = []; await save(); MODULES.menu(el);
  };
  $("#mnClear").onclick = async () => { if (!confirm("¿Vaciar el menú de la semana?")) return; plan.dias = {}; plan.comprado = []; await save(); MODULES.menu(el); };
  el.querySelectorAll("[data-buy]").forEach(c => c.onchange = async () => { plan.comprado = (plan.comprado || []).filter(x => x !== c.dataset.buy); if (c.checked) plan.comprado.push(c.dataset.buy); await save(); MODULES.menu(el); });
  el.querySelectorAll("[data-price],[data-por]").forEach(inp => inp.onchange = async () => {
    const k = inp.dataset.price || inp.dataset.por;
    const eurV = el.querySelector(`[data-price="${k}"]`).value, por = el.querySelector(`[data-por="${k}"]`).value;
    await DB.add("precios", {id: k, eur: eurV === "" ? null : +eurV, por: +por || 1}); MODULES.menu(el);
  });
  $("#mnCopy").onclick = () => {
    const txt = items.filter(i => !(plan.comprado || []).includes(key(i))).map(i => `- ${i.name}: ${fmtQty(i.q, i.u)}${i.pantry ? " (revisa en casa)" : ""}`).join("\n");
    navigator.clipboard.writeText("Lista de la compra\n" + txt).then(() => $("#mnCopy").textContent = "Copiada ✓");
  };
  el.querySelectorAll("[data-rec]").forEach(d => d.onclick = () => {
    const r = byId[d.dataset.rec];
    modal(`<h3 style="margin:0">${esc(r.n)}</h3><p class="meta">${r.t} min · para ${n} · ~${r.p} g de proteína por ración (aprox.)</p>
      <h4 style="margin:14px 0 6px">Ingredientes</h4><ul style="margin:0;padding-left:18px">${r.ing.map(([nm, q, u]) => `<li>${esc(nm)}: ${fmtQty(q * factor, u)}</li>`).join("")}</ul>
      <h4 style="margin:14px 0 6px">Pasos</h4><ol style="margin:0;padding-left:18px">${r.pasos.map(p => `<li style="margin:5px 0">${esc(p)}</li>`).join("")}</ol>`);
  });
};

/* --- progreso: peso y entrenos --- */
MODULES.progreso = async el => {
  const [peso, entrenos] = await Promise.all([DB.list("peso"), DB.list("entrenos")]);
  peso.sort((a, b) => a.fecha.localeCompare(b.fecha));
  entrenos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  const last = peso.at(-1), first = peso[0];
  const wk = entrenos.filter(e => daysTo(e.fecha) > -7).length;
  const chart = () => {
    if (peso.length < 2) return '<p class="meta">Con dos o más pesos verás la gráfica.</p>';
    const W = 600, H = 180, P = 30, xs = peso.map(p => new Date(p.fecha).getTime()), ys = peso.map(p => +p.kg);
    const x0 = Math.min(...xs), x1 = Math.max(...xs) || x0 + 1, y0 = Math.floor(Math.min(...ys) - 1), y1 = Math.ceil(Math.max(...ys) + 1);
    const X = t => P + (t - x0) / ((x1 - x0) || 1) * (W - P * 2), Y = v => H - P + (P * 2 - H) * (v - y0) / ((y1 - y0) || 1);
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;margin-top:10px">
      <text x="4" y="${Y(y1) + 4}" font-size="11" fill="var(--mute)">${y1}</text><text x="4" y="${Y(y0) + 4}" font-size="11" fill="var(--mute)">${y0}</text>
      <polyline fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" points="${peso.map((p, i) => `${X(xs[i])},${Y(ys[i])}`).join(" ")}"/>
      ${peso.map((p, i) => `<circle cx="${X(xs[i])}" cy="${Y(ys[i])}" r="3.5" fill="var(--accent)"><title>${fmtDate(p.fecha)}: ${p.kg} kg</title></circle>`).join("")}</svg>`;
  };
  el.innerHTML = `<div class="grid2">
    <div class="card"><h3 style="margin:0">Peso</h3>
      <div class="kpi" style="margin-top:10px"><div><small>Actual</small><strong>${last ? last.kg + " kg" : "—"}</strong></div>
      <div><small>Cambio total</small><strong>${last && first && last !== first ? ((last.kg - first.kg > 0 ? "+" : "") + (last.kg - first.kg).toFixed(1) + " kg") : "—"}</strong></div>
      <div><small>Proteína orientativa</small><strong>${last ? `${Math.round(last.kg * 1.6)}–${Math.round(last.kg * 2)} g` : "—"}</strong></div></div>
      ${chart()}
      <div class="form"><label>Fecha<input type="date" id="pF" value="${today()}"></label><label>Peso (kg)<input type="number" step="0.1" id="pK" inputmode="decimal"></label></div>
      <div class="actions"><button id="pAdd">Apuntar peso</button></div>
      <p class="hint">Para ganar masa, una referencia habitual es 1,6–2 g de proteína por kg al día y subir de forma gradual. Pésate siempre en las mismas condiciones (por la mañana, en ayunas).</p></div>
    <div class="card"><h3 style="margin:0">Entrenos</h3>
      <div class="kpi" style="margin-top:10px"><div><small>Últimos 7 días</small><strong>${wk}</strong></div><div><small>Total apuntados</small><strong>${entrenos.length}</strong></div></div>
      <div class="form"><label>Fecha<input type="date" id="eF" value="${today()}"></label>
        <label>Tipo<select id="eT"><option>Empuje (pecho, hombro, tríceps)</option><option>Tirón (espalda, bíceps)</option><option>Pierna</option><option>Cuerpo completo</option><option>Cardio</option><option>Otro</option></select></label>
        <label class="wide">Notas (ejercicios, pesos, series)<textarea id="eN" placeholder="Press banca 4×8 a 40 kg…"></textarea></label></div>
      <div class="actions"><button id="eAdd">Apuntar entreno</button></div>
      <div class="list">${entrenos.slice(0, 12).map(e => `<div class="lrow"><span class="grow">${esc(e.tipo)}<br><small>${fmtDate(e.fecha)}${e.notas ? " · " + esc(e.notas).slice(0, 90) : ""}</small></span><button class="x" data-de="${e.id}">✕</button></div>`).join("")}</div></div>
  </div>
  ${peso.length ? `<div class="card" style="margin-top:14px"><h3 style="margin:0">Historial de peso</h3><div class="list">${peso.slice().reverse().slice(0, 15).map(p => `<div class="lrow"><span class="grow">${fmtDate(p.fecha)}</span><b>${p.kg} kg</b><button class="x" data-dp="${p.id}">✕</button></div>`).join("")}</div></div>` : ""}`;
  const reload = () => MODULES.progreso(el);
  $("#pAdd").onclick = async () => { const kg = +$("#pK").value; if (!(kg > 30 && kg < 250)) return alert("Pon un peso válido en kg"); await DB.add("peso", {fecha: $("#pF").value || today(), kg}); reload(); };
  $("#eAdd").onclick = async () => { await DB.add("entrenos", {fecha: $("#eF").value || today(), tipo: $("#eT").value, notas: $("#eN").value}); reload(); };
  el.querySelectorAll("[data-de]").forEach(b => b.onclick = async () => { await DB.del("entrenos", b.dataset.de); reload(); });
  el.querySelectorAll("[data-dp]").forEach(b => b.onclick = async () => { if (confirm("¿Borrar este peso?")) { await DB.del("peso", b.dataset.dp); reload(); } });
};
