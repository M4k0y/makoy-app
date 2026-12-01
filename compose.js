/* Compositor MIDI: elección de emoción/estilo, preescucha con sintes de WebAudio, piano roll y guardado */
const NOTE = ["C","C#","D","Eb","E","F","F#","G","Ab","A","Bb","B"];
const PCOL = {chords:"#5e5ce6", melody:"#ff375f", arp:"#30b0c7", bass:"#ff9f0a", drums:"#8e8e93"};
const PORDER = ["melody","chords","arp","bass","drums"];
const DRUM_ROWS = [49,46,42,70,45,39,38,37,36];
const C = {emotion:"triste", genre:"trap", opts:null, song:null, synth:null, lib:[]};

async function compInit() {
  if (C.opts) return;
  if (window.ME?.role === "friend") { const h = [...document.querySelectorAll("#tab-comp .hint")].find(x => x.textContent.includes("Stem Lab"));
    if (h) h.textContent = "Solo los ves tú. Descárgalos y arrástralos al Channel Rack o al Piano Roll de FL Studio."; }
  C.opts = await (await fetch("/api/compose/options")).json();
  $("#emos").innerHTML = Object.entries(C.opts.emotions).map(([k, v]) => `<button data-k="${k}">${esc(v.label)}</button>`).join("");
  $("#genres").innerHTML = Object.entries(C.opts.genres).map(([k, v]) => `<button data-k="${k}">${esc(v.label)}</button>`).join("");
  $("#cRoot").innerHTML += NOTE.map((nm, i) => `<option value="${i}">${nm}</option>`).join("");
  const pick = (box, key) => { box.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.k === C[key])); };
  $("#emos").onclick = e => { if (!e.target.dataset.k) return; C.emotion = e.target.dataset.k; pick($("#emos"), "emotion"); $("#emodesc").textContent = C.opts.emotions[C.emotion].desc; syncFrom(); };
  $("#genres").onclick = e => { if (!e.target.dataset.k) return; C.genre = e.target.dataset.k; pick($("#genres"), "genre"); };
  pick($("#emos"), "emotion"); pick($("#genres"), "genre"); $("#emodesc").textContent = C.opts.emotions[C.emotion].desc;
  $("#cGen").onclick = () => generate({});
  $("#cFrom").onchange = syncFrom;
  $("#cUse").onchange = loadChords;
  $("#cSong").onchange = () => { $("#cBars").disabled = $("#cSong").checked; };
  const d = await fetch("/api/library").then(r => r.ok ? r.json() : {items: []}).catch(() => ({items: []}));
  C.lib = d.items.filter(i => i.analysis);
  $("#cFrom").innerHTML = `<option value="">—</option>` + C.lib.map((i, k) => `<option value="${k}">${esc((i.meta?.title || i.folder).slice(0, 40))} · ${i.analysis.bpm} · ${esc(i.analysis.key_short)}</option>`).join("");
  loadMidis();
}

async function loadChords() {
  const it = C.lib[$("#cFrom").value];
  if (!$("#cUse").checked || !it) { C.custom = null; return; }
  $("#cMsg").textContent = "Detectando acordes…";
  try {
    C.custom = await (await fetch("/api/chords/" + encodeURIComponent(it.folder))).json();
    $("#cMsg").textContent = `Acordes del tema: ${C.custom.loop_names.join(" – ")}` + (C.custom.loop_repeats > 1 ? ` (se repite ${C.custom.loop_repeats} veces)` : "");
  } catch { C.custom = null; $("#cMsg").textContent = "No se pudieron detectar los acordes."; }
}

/* Toma tonalidad y BPM de un tema analizado; si el modo no cuadra con la emoción, usa la relativa */
function syncFrom() {
  const it = C.lib[$("#cFrom").value];
  $("#cUseWrap").hidden = !it;
  if (!it) { $("#cUse").checked = false; C.custom = null; return; }
  if ($("#cUse").checked) loadChords();
  const ks = it.analysis.key_short, minor = ks.endsWith("m");
  const nm = minor ? ks.slice(0, -1) : ks;
  const SH = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
  let pc = SH.indexOf(nm); if (pc < 0) pc = NOTE.indexOf(nm);
  const wantMinor = !["feliz","euforica","romantica","sonadora","melancolica"].includes(C.emotion);
  if (minor && !wantMinor) pc = (pc + 3) % 12;
  if (!minor && wantMinor) pc = (pc + 9) % 12;
  $("#cRoot").value = pc; $("#cBpm").value = Math.round(it.analysis.bpm);
  $("#cMsg").textContent = (minor !== wantMinor) ? `Uso la relativa (${NOTE[pc]} ${wantMinor ? "menor" : "mayor"}): mismas notas que el tema.` : "";
}

function params(extra) {
  return Object.assign({
    emotion: C.emotion, genre: C.genre, bars: +$("#cBars").value, force_arp: $("#cArp").checked,
    root: $("#cRoot").value === "" ? null : +$("#cRoot").value,
    bpm: $("#cBpm").value ? +$("#cBpm").value : null,
    structure: $("#cSong").checked,
    custom_chords: $("#cUse").checked && C.custom ? C.custom.loop : null,
  }, extra);
}

async function generate(extra) {
  $("#cGen").disabled = true;
  try {
    const r = await fetch("/api/compose", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(params(extra))});
    const d = await r.json();
    if (!r.ok) throw new Error(d.detail || "Error");
    const wasPlaying = C.synth?.playing;
    C.song = d; renderSong();
    if (wasPlaying) C.synth.play();
  } catch (e) { $("#cMsg").textContent = e.message; }
  $("#cGen").disabled = false;
}

function rerollPart(part) {
  const s = C.song; const seeds = Object.assign({}, s.seeds);
  seeds[part] = Math.floor(Math.random() * 1e6);
  // misma tonalidad y BPM, solo cambia esa parte
  generate({emotion: s.emotion, genre: s.genre, root: s.root, bpm: s.bpm, bars: s.structure ? 8 : s.bars, seed: s.seeds.melody, seeds, structure: s.structure, custom_chords: s.custom_chords});
}

function renderSong() {
  const s = C.song;
  if (C.synth) C.synth.stop();
  const parts = PORDER.filter(p => s.parts[p]?.length);
  $("#compres").innerHTML = `
  <div class="card detail fade">
    <div class="head"><div class="t">
      <h3>${esc(C.opts.emotions[s.emotion].label)} · ${esc(C.opts.genres[s.genre].label)}</h3>
      <div class="meta">${esc(s.key)} (${esc(s.scale)}) · ${s.bpm} BPM · ${s.bars} compases</div>
      <div class="meta">Preescucha: ${TIMBRE_LABEL[TIMBRE.chords(s.emotion)]} en los acordes, ${TIMBRE_LABEL[TIMBRE.melody(s.emotion)]} en la melodía</div>
      ${s.chord_rows.map(r => `<div class="chordrow">${s.chord_rows.length > 1 || s.custom_chords ? `<b>${esc(s.custom_chords && r.name === "Loop" ? "Acordes del tema" : r.name)}</b>` : ""}${r.chords.map(c => `<span>${esc(c)}</span>`).join("")}</div>`).join("")}
    </div></div>
    <div class="transport" style="margin-top:18px">
      <button id="cPlay">▶︎ Escuchar</button>
      <button class="ghost" id="cAgain">Otra variación</button>
      <button class="ghost" id="cSave">Guardar MIDI</button>
      <button class="ghost" id="cWav">Bounce WAV</button>
      <span id="cPos"></span>
    </div>
    <div class="mixer" style="margin-top:14px">${s.sections.length ? `<div class="prow" style="background:none;padding:0 10px"><span></span><div class="secs">${s.sections.map(x => `<span style="flex:${x.bars}">${esc(x.name)}</span>`).join("")}</div><span style="width:120px"></span></div>` : ""}${parts.map(p => `
      <div class="prow" data-p="${p}">
        <div class="nm"><span class="dot" style="width:10px;height:10px;border-radius:50%;background:${PCOL[p]}"></span>${esc(C.opts.parts[p])}</div>
        <canvas data-roll="${p}"></canvas>
        <div class="bt"><button data-m="${p}">M</button><button data-s="${p}">S</button><button data-r="${p}" title="Generar otra versión solo de esta parte">Otra</button></div>
      </div>`).join("")}</div>
    <div id="cFiles"></div>
    <details open><summary>Cómo llevarlo a FL Studio</summary><ul style="margin:8px 0 0;padding-left:18px">${s.tips.map(t => `<li style="margin:4px 0">${esc(t)}</li>`).join("")}</ul></details>
    <p class="hint">La preescucha y el bounce usan sintes del navegador elegidos según la emoción: sirven para juzgar la idea y enseñarla, no como sonido final. El bounce respeta los mute y solo.</p>
  </div>`;
  C.synth = new Synth(s);
  $("#cPlay").onclick = () => C.synth.playing ? C.synth.stop() : C.synth.play();
  $("#cAgain").onclick = () => generate({});
  $("#cSave").onclick = saveSong;
  $("#cWav").onclick = async () => {
    const b = $("#cWav"); b.disabled = true; b.textContent = "Renderizando…";
    try {
      const blob = await C.synth.render(s.structure ? 1 : 2), a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Boceto ${C.opts.emotions[s.emotion].label} ${C.opts.genres[s.genre].label} ${s.key} ${s.bpm}bpm.wav`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { $("#cMsg").textContent = "No se pudo renderizar: " + e.message; }
    b.disabled = false; b.textContent = "Bounce WAV";
  };
  document.querySelectorAll(".prow .bt").forEach(bt => bt.onclick = e => {
    const b = e.target;
    if (b.dataset.r) return rerollPart(b.dataset.r);
    const p = b.dataset.m || b.dataset.s; if (!p) return;
    const k = b.dataset.m ? "mute" : "solo";
    C.synth[k][p] = !C.synth[k][p]; b.classList.toggle("on", C.synth[k][p]); C.synth.applyMix();
  });
  drawRolls();
}

function drawRolls(pos = -1) {
  const s = C.song, total = s.bars * 4;
  document.querySelectorAll("canvas[data-roll]").forEach(cv => {
    const p = cv.dataset.roll, notes = s.parts[p];
    const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const css = getComputedStyle(document.documentElement);
    g.fillStyle = css.getPropertyValue("--line");
    for (let b = 1; b < s.bars; b++) g.fillRect(b * 4 / total * w, 0, 1, h);
    g.fillStyle = css.getPropertyValue("--mute");
    (s.sections || []).forEach(x => x.start && g.fillRect(x.start * 4 / total * w, 0, 2, h));
    let rowOf, rows;
    if (p === "drums") { rows = DRUM_ROWS.length; rowOf = x => Math.max(0, DRUM_ROWS.indexOf(x)); }
    else { const ps = notes.map(x => x[2]); const lo = Math.min(...ps), hi = Math.max(...ps); rows = hi - lo + 1; rowOf = x => hi - x; }
    const rh = Math.max(1.5, (h - 4) / rows);
    g.fillStyle = PCOL[p];
    for (const [st, du, pi, ve] of notes) {
      g.globalAlpha = 0.45 + 0.55 * ve / 127;
      g.fillRect(st / total * w, 2 + rowOf(pi) * (h - 4) / rows, Math.max(2, du / total * w - 1), Math.min(rh, 6));
    }
    g.globalAlpha = 1;
    if (pos >= 0) { g.fillStyle = css.getPropertyValue("--ink"); g.fillRect(pos / total * w, 0, 1.5, h); }
  });
}

async function saveSong() {
  const s = C.song;
  $("#cSave").disabled = true;
  const r = await fetch("/api/compose/save", {method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({emotion: s.emotion, genre: s.genre, root: s.root, bpm: s.bpm, bars: s.structure ? 8 : s.bars, seed: s.seeds.melody, seeds: s.seeds, force_arp: $("#cArp").checked, structure: s.structure, custom_chords: s.custom_chords})});
  const d = await r.json();
  $("#cSave").disabled = false;
  if (!r.ok) return $("#cMsg").textContent = d.detail || "Error al guardar";
  const lbl = {full: "Completo (todas las pistas)", ...C.opts.parts};
  $("#cFiles").innerHTML = `<div class="files">${Object.entries(d.files).map(([k, f]) => `<a href="${fileUrl(f)}" download>${esc(lbl[k] || k)} ↓</a>`).join("")}
    ${window.ME?.role !== "friend" ? `<a href="#" id="cReveal">Mostrar en Finder</a>` : ""}</div>`;
  if ($("#cReveal")) $("#cReveal").onclick = e => { e.preventDefault(); fetch("/api/reveal/" + d.folder.split("/").map(encodeURIComponent).join("/"), {method:"POST"}); };
  loadMidis();
}

async function loadMidis() {
  let list = [];
  try { const r = await fetch("/api/compose/midis"); if (r.ok) list = await r.json(); } catch {}
  let box = $("#midilist");
  if (!box) { box = document.createElement("div"); box.id = "midilist"; box.className = "lib"; $("#tab-comp").appendChild(box); }
  box.innerHTML = list.length ? list.map((m, i) => `<div class="li" data-i="${i}"><div class="t"><b>${esc(m.title)}</b><small>${esc(m.chords.join(" · "))}</small></div><span class="pill">${m.bpm} BPM</span><span class="pill">${esc(m.key)}</span></div>`).join("")
    : `<div class="empty">Todavía no has guardado ninguno.</div>`;
  box.querySelectorAll(".li").forEach(li => li.onclick = () => {
    const m = list[li.dataset.i];
    C.emotion = m.emotion; C.genre = m.genre;
    document.querySelectorAll("#emos button").forEach(b => b.classList.toggle("on", b.dataset.k === m.emotion));
    document.querySelectorAll("#genres button").forEach(b => b.classList.toggle("on", b.dataset.k === m.genre));
    generate({emotion: m.emotion, genre: m.genre, root: m.root, bpm: m.bpm, bars: m.structure ? 8 : m.bars, seed: m.seeds.melody, seeds: m.seeds, structure: !!m.structure, custom_chords: m.custom_chords || null});
    $("#compres").scrollIntoView({behavior: "smooth"});
  });
}

/* ---------------- sintes de preescucha ---------------- */
/* El timbre de cada parte depende de la emoción: piano eléctrico, pad, campana, supersaw, pluck y 808 */
const TIMBRE = {
  chords: e => ["sensual","romantica","chill","melancolica"].includes(e) ? "ep" : "pad",
  melody: e => ["oscura","triste","tensa","sonadora"].includes(e) ? "bell" : ["epica","euforica","feliz","agresiva"].includes(e) ? "supersaw" : "soft",
};
const TIMBRE_LABEL = {ep: "piano eléctrico", pad: "pad", bell: "campana", supersaw: "supersaw", soft: "lead suave"};

class Synth {
  constructor(song) {
    this.song = song; this.mute = {}; this.solo = {}; this.playing = false;
    this.spb = 60 / song.bpm;
    this.tChords = TIMBRE.chords(song.emotion); this.tMelody = TIMBRE.melody(song.emotion);
  }
  setup(ctx) {
    this.ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    this.nodes = [];
    const comp = this.ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4; comp.attack.value = 0.005;
    this.master = this.ctx.createGain(); this.master.gain.value = 0.75;
    this.master.connect(comp); comp.connect(this.ctx.destination);
    // reverb (impulso sintético) y delay a corchea con puntillo
    const sr = this.ctx.sampleRate, len = Math.floor(sr * 2.6), ir = this.ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    this.rev = this.ctx.createConvolver(); this.rev.buffer = ir;
    const revOut = this.ctx.createGain(); revOut.gain.value = 0.5; this.rev.connect(revOut); revOut.connect(this.master);
    this.dly = this.ctx.createDelay(2); this.dly.delayTime.value = this.spb * 0.75;
    const fb = this.ctx.createGain(); fb.gain.value = 0.32; const dlf = this.ctx.createBiquadFilter(); dlf.type = "lowpass"; dlf.frequency.value = 3000;
    this.dly.connect(dlf); dlf.connect(fb); fb.connect(this.dly); dlf.connect(this.master);
    const SENDS = {chords: [0.35, 0], melody: [0.25, 0.22], arp: [0.3, 0.25], bass: [0, 0], drums: [0.06, 0]};
    this.bus = {};
    PORDER.forEach(p => {
      const g = this.ctx.createGain(); g.connect(this.master);
      const [r, d] = SENDS[p];
      if (r) { const s = this.ctx.createGain(); s.gain.value = r; g.connect(s); s.connect(this.rev); }
      if (d) { const s = this.ctx.createGain(); s.gain.value = d; g.connect(s); s.connect(this.dly); }
      this.bus[p] = g;
    });
    this.noise = this.ctx.createBuffer(1, sr, sr);
    const nd = this.noise.getChannelData(0); for (let i = 0; i < sr; i++) nd[i] = Math.random() * 2 - 1;
    this.shaper = this.ctx.createWaveShaper(); const cv = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) { const x = i / 1024 - 1; cv[i] = Math.tanh(2.6 * x); } this.shaper.curve = cv;
    this.shaper.connect(this.bus.bass);
    this.applyMix();
  }
  applyMix() {
    if (!this.ctx) return;
    const any = Object.values(this.solo).some(Boolean);
    PORDER.forEach(p => this.bus[p].gain.setTargetAtTime(this.mute[p] || (any && !this.solo[p]) ? 0 : 1, this.ctx.currentTime, 0.02));
  }
  play() {
    if (!this.ctx) this.setup();
    this.ctx.resume(); this.playing = true;
    this.t0 = this.ctx.currentTime + 0.08; this.loopIdx = 0;
    this.scheduleLoop(); $("#cPlay").textContent = "■ Parar"; this.tick();
  }
  stop() {
    this.playing = false; clearTimeout(this.timer);
    (this.nodes || []).forEach(n => { try { n.stop(); } catch {} }); this.nodes = [];
    const b = $("#cPlay"); if (b) b.textContent = "▶︎ Escuchar"; drawRolls();
  }
  scheduleNotes(base) {
    const s = this.song;
    let prevBass = null;
    for (const p of PORDER) for (const [st, du, pi, ve] of s.parts[p] || []) {
      const t = base + st * this.spb, d = du * this.spb, v = ve / 127;
      if (p === "drums") this.drum(t, pi, v);
      else if (p === "bass") { this.bass(t, d, pi, v, prevBass && prevBass.end > st + 0.01 ? prevBass.pi : null); prevBass = {end: st + du, pi}; }
      else if (p === "chords") this.chordNote(t, d, pi, v);
      else if (p === "melody") this.lead(t, d, pi, v);
      else this.pluck(t, d, pi, v);
    }
  }
  scheduleLoop() {
    const loopLen = this.song.bars * 4 * this.spb;
    this.nodes = this.nodes.filter(n => n._end > this.ctx.currentTime);
    this.scheduleNotes(this.t0 + this.loopIdx * loopLen);
    this.loopIdx++;
    const next = this.t0 + this.loopIdx * loopLen;
    this.timer = setTimeout(() => this.playing && this.scheduleLoop(), Math.max(0, (next - this.ctx.currentTime - 0.6) * 1000));
  }
  /* Bounce del boceto a WAV con OfflineAudioContext (2 vueltas + cola de reverb) */
  async render(loops = 2) {
    const len = this.song.bars * 4 * this.spb * loops + 2.5, sr = 44100;
    const off = new OfflineAudioContext(2, Math.ceil(len * sr), sr);
    const r = new Synth(this.song); r.mute = {...this.mute}; r.solo = {...this.solo}; r.setup(off);
    for (let i = 0; i < loops; i++) r.scheduleNotes(0.02 + i * this.song.bars * 4 * this.spb);
    return wavBlob(await off.startRendering());
  }
  hz(p) { return 440 * Math.pow(2, (p - 69) / 12); }
  env(g, t, a, peak, d, rel) {
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, d)); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a, d) + rel);
  }
  osc(type, f, t, end, dest, detune = 0) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune;
    if (dest) o.connect(dest); o.start(t); o.stop(end); o._end = end; this.nodes.push(o); return o;
  }
  fm(t, d, pi, v, ratio, index, decay, dest, vol) {   // FM de 2 operadores: piano eléctrico o campana
    const g = this.ctx.createGain(); g.connect(dest);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * v, t + 0.005);
    g.gain.exponentialRampToValueAtTime(vol * v * 0.35, t + decay); g.gain.setValueAtTime(vol * v * 0.35, t + Math.max(decay, d));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(decay, d) + 0.35);
    const end = t + Math.max(decay, d) + 0.4, f = this.hz(pi);
    const car = this.osc("sine", f, t, end, g);
    const mod = this.osc("sine", f * ratio, t, end, null), mg = this.ctx.createGain();
    mg.gain.setValueAtTime(f * index, t); mg.gain.exponentialRampToValueAtTime(f * index * 0.08, t + decay * 1.5);
    mod.connect(mg); mg.connect(car.frequency);
  }
  chordNote(t, d, pi, v) {
    if (this.tChords === "ep") return this.fm(t, d, pi, v, 1, 1.6, 0.9, this.bus.chords, 0.09);
    const g = this.ctx.createGain(), f = this.ctx.createBiquadFilter(); f.type = "lowpass"; f.Q.value = 0.8;
    f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1900, t + Math.min(1.2, d));
    g.connect(this.bus.chords); f.connect(g); this.env(g, t, 0.35, 0.045 * v, d, 0.7);
    [-12, 0, 11].forEach(dt => this.osc("sawtooth", this.hz(pi), t, t + d + 0.8, f, dt));
  }
  lead(t, d, pi, v) {
    if (this.tMelody === "bell") return this.fm(t, d, pi, v, 3.5, 2.2, 0.5, this.bus.melody, 0.11);
    const g = this.ctx.createGain(), f = this.ctx.createBiquadFilter(); f.type = "lowpass";
    g.connect(this.bus.melody); f.connect(g);
    if (this.tMelody === "supersaw") {
      f.frequency.value = 4500; this.env(g, t, 0.01, 0.05 * v, d, 0.18);
      [-18, -7, 0, 7, 18].forEach(dt => this.osc("sawtooth", this.hz(pi), t, t + d + 0.25, f, dt));
    } else {
      f.frequency.value = 2600; this.env(g, t, 0.02, 0.09 * v, d, 0.15);
      this.osc("triangle", this.hz(pi), t, t + d + 0.2, f); this.osc("square", this.hz(pi) * 2, t, t + d + 0.2, f, 4);
    }
  }
  pluck(t, d, pi, v) {
    const g = this.ctx.createGain(), f = this.ctx.createBiquadFilter(); f.type = "lowpass"; f.Q.value = 3;
    f.frequency.setValueAtTime(5000, t); f.frequency.exponentialRampToValueAtTime(400, t + 0.25);
    g.connect(this.bus.arp); f.connect(g); this.env(g, t, 0.003, 0.08 * v, 0.01, 0.3);
    this.osc("sawtooth", this.hz(pi), t, t + 0.35, f); this.osc("square", this.hz(pi), t, t + 0.35, f, 6);
  }
  bass(t, d, pi, v, fromPi) {
    const g = this.ctx.createGain(); g.connect(this.shaper);
    this.env(g, t, 0.003, 0.55 * v, d, 0.1);
    const o = this.osc("sine", this.hz(fromPi ?? pi), t, t + d + 0.12, g);
    if (fromPi != null) o.frequency.exponentialRampToValueAtTime(this.hz(pi), t + 0.09);  // glide
    else { o.frequency.setValueAtTime(this.hz(pi) * 1.9, t); o.frequency.exponentialRampToValueAtTime(this.hz(pi), t + 0.03); } // golpe inicial
    const h = this.ctx.createGain(); h.connect(this.shaper); this.env(h, t, 0.003, 0.12 * v, d, 0.1);
    this.osc("triangle", this.hz(pi) * 2, t, t + d + 0.12, h);  // armónico para oírlo en altavoces pequeños
  }
  noiseHit(t, dur, type, freq, vol, q = 0.7) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); s.connect(f); f.connect(g); g.connect(this.bus.drums);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.start(t); s.stop(t + dur + 0.02); s._end = t + dur; this.nodes.push(s);
  }
  drum(t, pi, v) {
    const g = this.ctx.createGain(); g.connect(this.bus.drums);
    if (pi === 36) {
      const o = this.osc("sine", 160, t, t + 0.5, g); o.frequency.exponentialRampToValueAtTime(45, t + 0.1);
      g.gain.setValueAtTime(1.0 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      this.noiseHit(t, 0.012, "highpass", 3000, 0.25 * v);  // click
    } else if (pi === 38) {
      this.noiseHit(t, 0.2, "highpass", 1500, 0.4 * v);
      const o = this.osc("triangle", 220, t, t + 0.12, g); o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
      g.gain.setValueAtTime(0.35 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    }
    else if (pi === 39) { [0, 0.011, 0.023].forEach(o => this.noiseHit(t + o, o ? 0.03 : 0.2, "bandpass", 1200, 0.5 * v, 1.1)); }
    else if (pi === 37) { this.noiseHit(t, 0.035, "bandpass", 2600, 0.45 * v, 3); }
    else if (pi === 42) { this.noiseHit(t, 0.04, "highpass", 8500, 0.2 * v); }
    else if (pi === 46) { this.noiseHit(t, 0.3, "highpass", 7500, 0.16 * v); }
    else if (pi === 70) { this.noiseHit(t, 0.06, "highpass", 6000, 0.09 * v); }
    else if (pi === 49) { this.noiseHit(t, 1.4, "highpass", 5000, 0.16 * v); }
    else { const o = this.osc("sine", 230, t, t + 0.25, g); o.frequency.exponentialRampToValueAtTime(140, t + 0.2); g.gain.setValueAtTime(0.4 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24); }
  }
  tick() {
    if (!this.playing) return;
    const loopLen = this.song.bars * 4;
    const beats = ((this.ctx.currentTime - this.t0) / this.spb) % loopLen;
    if (beats >= 0) { drawRolls(beats); const p = $("#cPos"); if (p) p.textContent = `Compás ${Math.floor(beats / 4) + 1} / ${this.song.bars}`; }
    requestAnimationFrame(() => this.tick());
  }
}

function wavBlob(buf) {  // WAV 16 bits estéreo
  const ch = [buf.getChannelData(0), buf.getChannelData(1)], n = buf.length;
  let peak = 0; for (const c of ch) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(c[i]));
  const gain = peak > 0.89 ? 0.89 / peak : 1;  // deja ~1 dB de margen
  const out = new DataView(new ArrayBuffer(44 + n * 4));
  const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); out.setUint32(4, 36 + n * 4, true); w(8, "WAVE"); w(12, "fmt "); out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true);
  w(36, "data"); out.setUint32(40, n * 4, true);
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < 2; c++, o += 2) out.setInt16(o, Math.max(-1, Math.min(1, ch[c][i] * gain)) * 32767, true);
  return new Blob([out], {type: "audio/wav"});
}

document.addEventListener("tab", e => { if (e.detail === "comp") compInit(); else if (C.synth?.playing) C.synth.stop(); });
if (!$("#tab-comp").hidden) compInit();
