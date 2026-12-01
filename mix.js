/* Mezcla vs referencia: subida, informe, gráfica, consejos, A/B y máster */
const BAND_NAMES = {sub:"Sub", bass:"Graves", lowmid:"Med-graves", mid:"Medios", highmid:"Med-agudos", presence:"Presencia", air:"Aire"};
const COLORS = {mine:"var(--accent)", ref:"#ff9f0a", master:"#34c759"};
let mineFile = null, refFile = null, ab = null;
const watchingMix = new Set();

/* --- pestañas: la navegación vive en nav.js, aquí solo se reacciona --- */
document.addEventListener("tab", e => {
  if (e.detail === "mix") { loadRefs(); loadCompares(); }
  else if (ab) ab.pause();
});

/* --- selección de archivos --- */
const zm = $("#zmine");
zm.onclick = e => { if (e.target.tagName !== "INPUT") $("#minefile").click(); };
$("#minefile").onchange = e => setMine(e.target.files[0]);
["dragover","dragenter"].forEach(ev => zm.addEventListener(ev, e => { e.preventDefault(); zm.classList.add("over"); }));
["dragleave","drop"].forEach(ev => zm.addEventListener(ev, e => { e.preventDefault(); zm.classList.remove("over"); }));
zm.addEventListener("drop", e => e.dataTransfer.files[0] && setMine(e.dataTransfer.files[0]));
function setMine(f) { mineFile = f; $("#minename").textContent = f ? f.name : "Arrastra tu bounce o haz clic"; }
$("#reffile").onchange = e => { refFile = e.target.files[0] || null; $("#refname").textContent = refFile ? "· " + refFile.name : ""; if (refFile) $("#refsel").value = ""; };
$("#refsel").onchange = () => { if ($("#refsel").value) { refFile = null; $("#reffile").value = ""; $("#refname").textContent = ""; } };

async function loadRefs() {
  const d = await (await fetch("/api/library")).json();
  const cur = $("#refsel").value;
  $("#refsel").innerHTML = `<option value="">Elige de tu biblioteca…</option>` + d.items.filter(i => i.files?.mix).map(i =>
    `<option value="${esc(i.folder)}">${esc(i.meta?.title || i.folder)}${i.analysis ? ` · ${i.analysis.bpm} BPM · ${esc(i.analysis.key_short)}` : ""}</option>`).join("");
  $("#refsel").value = cur;
}

$("#cmpgo").onclick = async () => {
  if (!mineFile) return $("#cmpmsg").textContent = "Falta tu mezcla.";
  if (!refFile && !$("#refsel").value) return $("#cmpmsg").textContent = "Falta la referencia.";
  const fd = new FormData();
  fd.append("mine", mineFile);
  if (refFile) fd.append("ref_file", refFile); else fd.append("ref_folder", $("#refsel").value);
  $("#cmpgo").disabled = true; $("#cmpmsg").textContent = "Subiendo…";
  try {
    const r = await fetch("/api/compare", {method:"POST", body:fd});
    const j = await r.json();
    if (!r.ok) throw new Error(j.detail || "Error");
    $("#cmpmsg").textContent = ""; watchMix(j.id);
  } catch (e) { $("#cmpmsg").textContent = e.message; }
  $("#cmpgo").disabled = false;
};

function watchMix(id) {
  if (watchingMix.has(id)) return;
  watchingMix.add(id);
  const el = document.createElement("div");
  el.className = "job card fade"; el.style.background = "var(--soft)";
  $("#mixjobs").prepend(el);
  const tick = async () => {
    let j;
    try { j = await (await fetch("/api/jobs/" + id)).json(); } catch { return setTimeout(tick, 2000); }
    el.innerHTML = `<div class="row"><b>${esc(j.name)}</b><span>${j.status === "done" ? "✓" : ""}</span></div>
      <div class="row" style="color:var(--mute);font-size:13px"><span>${esc(j.status === "error" ? "Error" : j.message)}</span></div>
      ${j.status === "error" ? `<div class="err">${esc(j.error)}</div>` : `<div class="bar ${j.status === "done" ? "" : "indet"}"><i style="width:${j.status === "done" ? 100 : 0}%"></i></div>`}`;
    if (j.status === "done") { setTimeout(() => el.remove(), 1200); loadCompares(); openCompare(j.folder); }
    else if (j.status !== "error") setTimeout(tick, 1000);
  };
  tick();
}

async function loadCompares() {
  const list = await (await fetch("/api/compares")).json();
  $("#cmplist").innerHTML = list.length ? list.map(c => `
    <div class="li fade" data-c="${esc(c.id)}"><div class="t"><b>${esc(c.name)}</b><small>vs ${esc(c.ref_name)} · ${c.created.slice(0,10)}${c.mastered ? " · masterizado" : ""}</small></div>
    <span class="pill">${c.lufs} LUFS</span>${c.issues ? `<span class="pill" style="color:var(--err)">${c.issues} a revisar</span>` : `<span class="pill" style="color:var(--ok)">OK</span>`}</div>`).join("")
    : `<div class="empty">Aún no has comparado ninguna mezcla.</div>`;
  document.querySelectorAll("#cmplist .li").forEach(li => li.onclick = () => openCompare(li.dataset.c));
}

/* --- informe --- */
const sign = v => (v > 0 ? "+" : "") + v.toFixed(1);
async function openCompare(cid) {
  if (ab) ab.stop();
  const d = await (await fetch("/api/compare/" + encodeURIComponent(cid))).json();
  const M = d.mine.m, R = d.ref.m, X = d.master?.m;
  const cols = [["Tu mezcla", M], ["Referencia", R]].concat(X ? [["Máster", X]] : []);
  const row = (label, key, fmt = v => v, hint = "") => `<tr><td>${label}${hint ? `<br><small>${hint}</small>` : ""}</td>${cols.map(([, m]) => `<td>${fmt(m[key])}</td>`).join("")}</tr>`;
  const tips = (X ? d.master.tips : d.tips);
  const diffs = X ? d.master.diffs : d.diffs;
  $("#mixres").innerHTML = `
  <div class="card detail fade">
    <div class="head"><div class="t">
      <h3>${esc(d.name)}</h3>
      <div class="meta">vs ${esc(d.ref_name)} · ${d.mine.info.bpm} BPM · ${esc(d.mine.info.key)} (${d.mine.info.camelot})</div>
      <div class="actions">
        <button id="mstbtn">${X ? "Volver a masterizar" : "Masterizar como la referencia"}</button>
        ${X ? `<a href="${fileUrl(d.master.path)}" download><button class="ghost">Descargar máster (WAV 24 bits)</button></a>` : ""}
        <button class="ghost" id="cmpreveal">Mostrar en Finder</button>
      </div>
      <p class="hint">El máster automático (Matchering) iguala volumen, tono y anchura a la referencia. Es un buen punto de partida, no sustituye a revisar la mezcla.</p>
    </div></div>

    <div class="ab">
      <div class="seg" id="abseg">${cols.map(([n], i) => `<button data-i="${i}" class="${i === 0 ? "on" : ""}">${n}</button>`).join("")}</div>
      <button id="abplay">▶︎</button>
      <label><input type="checkbox" id="abmatch" checked> Igualar volumen</label>
      <span id="abtime" style="font:13px ui-monospace,monospace;color:var(--mute)">0:00</span>
    </div>
    <p class="hint">Teclas: espacio = play/pausa, 1/2/3 = cambiar de pista sin perder la posición. Con «Igualar volumen» comparas el sonido, no quién suena más fuerte.</p>

    <h2 style="margin-top:26px">${X ? "Máster vs referencia" : "Qué cambiar"}</h2>
    <div class="tips">${tips.map(t => `<div class="tip"><span class="lv ${t.level}"></span><div><div class="area">${esc(t.area)}</div><p>${esc(t.text)}</p>${t.fl ? `<div class="fl">En FL Studio: ${esc(t.fl)}</div>` : ""}</div></div>`).join("")}</div>
    ${X ? `<details><summary>Ver consejos sobre la mezcla original</summary><div class="tips">${d.tips.map(t => `<div class="tip"><span class="lv ${t.level}"></span><div><div class="area">${esc(t.area)}</div><p>${esc(t.text)}</p>${t.fl ? `<div class="fl">En FL Studio: ${esc(t.fl)}</div>` : ""}</div></div>`).join("")}</div></details>` : ""}

    <h2>Balance de frecuencias</h2>
    <div class="hint" style="margin:0">Ambas pistas igualadas a −14 LUFS. Diferencia ${X ? "del máster" : "de tu mezcla"} frente a la referencia:</div>
    <div class="bands">${Object.entries(diffs).map(([k, v]) => `<div>${BAND_NAMES[k]}<b style="color:${Math.abs(v) >= 3 ? "var(--err)" : Math.abs(v) >= 1.5 ? "#ff9f0a" : "var(--ok)"}">${sign(v)}</b></div>`).join("")}</div>
    <div class="chart">${spectrumSvg([["mine", M]].concat([["ref", R]], X ? [["master", X]] : []))}</div>
    <div class="legend"><span><i style="background:${COLORS.mine}"></i>Tu mezcla</span><span><i style="background:${COLORS.ref}"></i>Referencia</span>${X ? `<span><i style="background:${COLORS.master}"></i>Máster</span>` : ""}</div>

    <h2>Medidas</h2>
    <table class="tbl"><tr><th></th>${cols.map(([n]) => `<th>${n}</th>`).join("")}</tr>
      ${row("Loudness integrado", "lufs", v => v + " LUFS", "Spotify/YouTube normalizan a ≈ −14")}
      ${row("Loudness máx. (3 s)", "lufs_short_max", v => v + " LUFS")}
      ${row("True peak", "true_peak", v => `<span style="color:${v > -1 ? "var(--err)" : "inherit"}">${v} dBTP</span>`, "Ideal ≤ −1 para streaming")}
      ${row("PLR (pico vs loudness)", "plr", v => v + " dB", "Más bajo = más comprimido")}
      ${row("Rango de loudness (LRA)", "lra", v => v + " LU")}
      ${row("Anchura estéreo", "width", v => v + " %")}
      ${row("Graves en estéreo (60–250 Hz)", "bands", v => v.bass.width + " %", "Mejor < 10 %")}
      ${row("Correlación L/R", "correlation", v => v)}
      ${row("Pérdida en mono", "mono_loss", v => v + " LU", "Mejor < 1,5")}
      ${row("Muestras recortadas", "clip_samples", v => num(v))}
    </table>
  </div>`;

  $("#cmpreveal").onclick = () => fetch("/api/reveal/" + encodeURIComponent("Comparaciones/" + cid), {method:"POST"});
  $("#mstbtn").onclick = async () => {
    $("#mstbtn").disabled = true;
    const r = await fetch(`/api/compare/${encodeURIComponent(cid)}/master`, {method:"POST"});
    const j = await r.json();
    if (r.ok) { watchMix(j.id); $("#mixjobs").scrollIntoView({behavior:"smooth", block:"center"}); }
  };
  ab = new AB([d.mine.path, d.ref.path].concat(X ? [d.master.path] : []), cols.map(([, m]) => m.lufs));
  $("#mixres").scrollIntoView({behavior:"smooth", block:"start"});
}

function spectrumSvg(series) {
  const W = 900, H = 300, P = {l:40, r:10, t:10, b:26};
  const freqs = series[0][1].curve_freqs;
  const all = series.flatMap(([, m]) => m.curve.filter(v => v != null));
  const top = Math.ceil(Math.max(...all) / 10) * 10, bot = top - 60;
  const x = f => P.l + (Math.log10(f / 20) / Math.log10(1000)) * (W - P.l - P.r);
  const y = v => P.t + (top - Math.max(bot, v)) / (top - bot) * (H - P.t - P.b);
  let g = "";
  [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach(f => {
    g += `<line x1="${x(f)}" x2="${x(f)}" y1="${P.t}" y2="${H - P.b}" stroke="var(--line)"/><text x="${x(f)}" y="${H - 8}" fill="var(--mute)" font-size="11" text-anchor="middle">${f >= 1000 ? f / 1000 + "k" : f}</text>`;
  });
  for (let v = bot; v <= top; v += 10) g += `<text x="${P.l - 6}" y="${y(v) + 4}" fill="var(--mute)" font-size="11" text-anchor="end">${v}</text>`;
  const lines = series.map(([k, m]) => {
    const pts = m.curve.map((v, i) => v == null ? null : `${x(freqs[i]).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean).join(" ");
    return `<polyline points="${pts}" fill="none" stroke="${COLORS[k]}" stroke-width="${k === "ref" ? 2 : 2.4}" stroke-linejoin="round" ${k === "ref" ? 'stroke-dasharray="6 4"' : ""}/>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Espectro comparado">${g}${lines}<text x="${P.l}" y="${P.t + 10}" fill="var(--mute)" font-size="11">dB</text></svg>`;
}

/* --- A/B sincronizado --- */
class AB {
  constructor(paths, lufs) {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.lufs = lufs; this.cur = 0; this.offset = 0; this.playing = false;
    this.gains = paths.map(() => { const g = this.ctx.createGain(); g.connect(this.ctx.destination); return g; });
    this.bufs = [];
    $("#abplay").disabled = true; $("#abplay").textContent = "Cargando…";
    this.ready = Promise.all(paths.map(async (p, i) => {
      this.bufs[i] = await this.ctx.decodeAudioData(await (await fetch(fileUrl(p))).arrayBuffer());
    })).then(() => { $("#abplay").disabled = false; $("#abplay").textContent = "▶︎"; this.dur = Math.max(...this.bufs.map(b => b.duration)); });
    $("#abplay").onclick = () => this.playing ? this.pause() : this.play();
    $("#abseg").onclick = e => e.target.dataset.i != null && this.select(+e.target.dataset.i);
    $("#abmatch").onchange = () => this.apply();
    this.key = e => {
      if (e.target.tagName === "INPUT" && e.target.type !== "checkbox") return;
      if ($("#tab-mix").hidden) return;
      if (e.code === "Space") { e.preventDefault(); this.playing ? this.pause() : this.play(); }
      const n = parseInt(e.key); if (n >= 1 && n <= this.gains.length) this.select(n - 1);
    };
    document.addEventListener("keydown", this.key);
    this.apply(); this.loop();
  }
  target(i) {
    if (!$("#abmatch").checked) return 1;
    const quietest = Math.min(...this.lufs);
    return Math.pow(10, (quietest - this.lufs[i]) / 20);
  }
  apply() { this.gains.forEach((g, i) => g.gain.setTargetAtTime(i === this.cur ? this.target(i) : 0, this.ctx.currentTime, 0.01)); }
  select(i) { this.cur = i; document.querySelectorAll("#abseg button").forEach((b, j) => b.classList.toggle("on", j === i)); this.apply(); }
  now() { return this.playing ? this.offset + this.ctx.currentTime - this.t0 : this.offset; }
  async play() {
    await this.ready; await this.ctx.resume();
    if (this.offset >= this.dur) this.offset = 0;
    this.t0 = this.ctx.currentTime + 0.05;
    this.srcs = this.bufs.map((b, i) => { const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.gains[i]); if (this.offset < b.duration) s.start(this.t0, this.offset); return s; });
    this.playing = true; $("#abplay").textContent = "❚❚";
  }
  pause() { if (!this.playing) return; this.offset = this.now(); this.srcs.forEach(s => { try { s.stop(); } catch {} }); this.playing = false; const b = $("#abplay"); if (b) b.textContent = "▶︎"; }
  stop() { this.pause(); this.dead = true; document.removeEventListener("keydown", this.key); this.ctx.close(); }
  loop() {
    if (this.dead) return;
    if (this.playing && this.now() >= this.dur) { this.pause(); this.offset = 0; }
    const t = $("#abtime"); if (t) t.textContent = fmtT(this.now()) + (this.dur ? " / " + fmtT(this.dur) : "");
    requestAnimationFrame(() => this.loop());
  }
}
