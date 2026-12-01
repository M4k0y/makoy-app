/* Reproductor de Makoy (estilo Apple Music, pensado para iPhone):
   mini + pantalla completa, cola, aleatorio/repetir, pantalla de bloqueo, precarga del siguiente tema,
   Radio Lylium (todo el grupo en aleatorio con fundido) y música de otros sitios. */
const srcOf = t => t.href || (t.ext ? `/externo-files/${t.ext}` : fileHref(t.pid, t.name, "aac"));
const IC = {
  play: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 4.8v14.4c0 .8.9 1.3 1.6.9l11.3-7.2c.6-.4.6-1.4 0-1.8L8.6 3.9C7.9 3.5 7 4 7 4.8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect fill="currentColor" x="5.5" y="4" width="4.5" height="16" rx="1.4"/><rect fill="currentColor" x="14" y="4" width="4.5" height="16" rx="1.4"/></svg>',
  next: '<svg viewBox="0 0 32 24"><path fill="currentColor" d="M2 5.2v13.6c0 .9 1 1.4 1.7.9L13 13c.6-.4.6-1.4 0-1.8L3.7 4.3C3 3.8 2 4.3 2 5.2zm14 0v13.6c0 .9 1 1.4 1.7.9L27 13c.6-.4.6-1.4 0-1.8l-9.3-6.9C17 3.8 16 4.3 16 5.2z"/></svg>',
  prev: '<svg viewBox="0 0 32 24" style="transform:scaleX(-1)"><path fill="currentColor" d="M2 5.2v13.6c0 .9 1 1.4 1.7.9L13 13c.6-.4.6-1.4 0-1.8L3.7 4.3C3 3.8 2 4.3 2 5.2zm14 0v13.6c0 .9 1 1.4 1.7.9L27 13c.6-.4.6-1.4 0-1.8l-9.3-6.9C17 3.8 16 4.3 16 5.2z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle fill="currentColor" cx="5" cy="12" r="2"/><circle fill="currentColor" cx="12" cy="12" r="2"/><circle fill="currentColor" cx="19" cy="12" r="2"/></svg>',
  radio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2"/></svg>',
};
const XFADE = 0;   // fundido desactivado (daba problemas): la Radio pasa de tema directamente

Object.assign(Player2, {
  shuffle: false, repeat: "off", radio: false, b: new Audio(),
  play(q, i, opts = {}) { this.radio = !!opts.radio; this.q = q.slice(); this.orig = q.slice(); this.go(i); },
  /* añadir a la cola sin cortar lo que suena: «siguiente» lo pone justo después; si no, al final */
  encolar(t, siguiente) {
    if (!this.q?.length || this.q[this.i] == null) { this.play([t], 0); return toast("Reproduciendo «" + t.title + "»"); }
    let at = siguiente ? this.i + 1 : this.q.length;
    if (siguiente) while (this.q[at]?._sig) at++;   // varias «a continuación» suenan en el orden en que se añadieron
    const x = {...t, _sig: !!siguiente}; this.q.splice(at, 0, x);
    if (this.orig) {   // también en el orden que se recupera al quitar el aleatorio: tras la actual (y tras otras «a continuación») o al final
      if (siguiente) { let k = this.orig.indexOf(this.q[this.i]); k = k < 0 ? this.orig.length - 1 : k; while (this.orig[k + 1]?._sig) k++; this.orig.splice(k + 1, 0, x); }
      else this.orig.push(x);
    }
    this.radio = false;
    if (this.full) this.renderFull();
    toast(siguiente ? `«${t.title}» sonará a continuación` : `«${t.title}» añadido a la cola`);
  },
  load(t, el = this.a) {
    if (el === this.a) { this.resetRecovery?.(); el.onloadedmetadata = null; this.setPlaybackState("loading"); }
    el.src = srcOf(t); el.preload = "auto";
  },
  setPlaybackState(state, message = "") {
    this.playbackState = state; this.playbackMessage = message;
    const t = this.q[this.i];
    const status = state === "loading" ? "Cargando audio…" : state === "error" ? message : "";
    [$("#mini"), $("#fullp")].forEach(el => {
      if (!el) return;
      el.classList.toggle("cargando", state === "loading");
      el.classList.toggle("error-audio", state === "error");
      el.setAttribute("aria-busy", String(state === "loading"));
    });
    [$("#miniPP"), $("#fpPP")].forEach(button => {
      if (!button) return;
      button.innerHTML = state === "error" || this.a.paused ? IC.play : IC.pause;
      button.setAttribute("aria-label", state === "error" ? "Reintentar reproducción" : this.a.paused ? "Reproducir" : "Pausar");
    });
    [["#mini small", (this.radio ? "Radio Lylium · " : "") + (t?.sub || "")], ["#fullp .fp-meta p", t?.sub || ""]].forEach(([selector, original]) => {
      const el = $(selector); if (!el) return;
      el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
      el.textContent = status || original;
    });
  },
  playAudio() {
    const a = this.a, source = a.src;
    return a.play().catch(err => {
      if (a !== this.a || a.src !== source || err.name === "AbortError") return;
      this.setPlaybackState("error", err.name === "NotAllowedError" ? "Pulsa reproducir para escuchar." : "No carga. Pulsa reproducir.");
    });
  },
  go(i, keepFade) {
    if (!this.q.length) return;
    if (i >= this.q.length) { if (this.repeat === "all" || this.radio) i = 0; else { this.a.pause(); return; } }
    if (i < 0) i = 0;
    this.i = i; const t = this.q[i];
    marcaSonando(t);
    if (t.pid && t.name && !this.radio) try {   // «Seguir escuchando» en Inicio (solo en este dispositivo)
      const k = t.pid + "|" + t.name, r = JSON.parse(localStorage.getItem("recientes") || "[]").filter(x => x.pid + "|" + x.name !== k);
      localStorage.setItem("recientes", JSON.stringify([{pid: t.pid, name: t.name, title: t.title, sub: t.sub, cover: t.cover || null, ext: t.ext || ""}, ...r].slice(0, 12)));
    } catch {}
    if (!keepFade) { this.cancelFade(); this.load(t); this.playAudio(); }
    this.prefetch(); this.render(); this.full && this.renderFull(); this.meta(t);
  },
  meta(t) {
    nowPost({title: t.title, sub: t.sub, pid: t.pid});
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = new MediaMetadata({title: t.title, artist: t.sub || "",
      album: this.radio ? "Radio Lylium" : "Makoy", artwork: [{src: t.cover || "/icon.png", sizes: "512x512"}]});
  },
  /* el siguiente tema se pide ya al servidor, para que empiece al instante */
  prefetch() { const n = this.q[this.i + 1]; if (!n) return; this._pre = this._pre || new Audio(); this._pre.preload = "auto"; this._pre.src = srcOf(n); },
  toggle() {
    this.ensureCtx();
    if (this.playbackState === "error") { const t = this.q[this.i]; if (t) this.load(t); return this.playAudio(); }
    this.a.paused ? this.playAudio() : this.a.pause();
  },
  next() { this.repeat === "one" ? (this.a.currentTime = 0, this.playAudio()) : this.go(this.i + 1); },
  prev() { this.a.currentTime > 3 ? (this.a.currentTime = 0) : this.go(this.i - 1); },
  setShuffle(on) {
    this.shuffle = on; const cur = this.q[this.i];
    if (on) { const sig = this.q.filter((x, k) => k > this.i && x._sig), rest = this.q.filter((x, k) => k !== this.i && !sig.includes(x)).sort(() => Math.random() - .5); this.q = [cur, ...sig, ...rest]; this.i = 0; }
    else { this.q = this.orig.slice(); this.i = Math.max(0, this.q.indexOf(cur)); }
    this.prefetch(); this.renderFull();
  },
  /* fundido con Web Audio (en iPhone el volumen del <audio> es de solo lectura) */
  ensureCtx() {
    if (!XFADE || this.ctx || !this.radio) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.gA = this.ctx.createGain(); this.gB = this.ctx.createGain();
      this.ctx.createMediaElementSource(this.a).connect(this.gA).connect(this.ctx.destination);
      this.ctx.createMediaElementSource(this.b).connect(this.gB).connect(this.ctx.destination);
      this.gainOf = new Map([[this.a, this.gA], [this.b, this.gB]]);
    } catch { this.ctx = null; }
  },
  cancelFade() { if (this.fading) { this.fading = false; this.b.pause(); if (this.gainOf) { this.gainOf.get(this.a).gain.value = 1; } } },
  maybeFade() {
    const a = this.a, d = a.duration;
    if (!XFADE || !this.radio || !this.ctx || this.fading || document.hidden || !d || d - a.currentTime > XFADE || this.repeat === "one") return;
    const n = this.i + 1 < this.q.length ? this.i + 1 : 0; if (!this.q[n]) return;
    this.fading = true; this.ctx.resume();
    const nb = this.b, ga = this.gainOf.get(a), gb = this.gainOf.get(nb), now = this.ctx.currentTime;
    this.load(this.q[n], nb); nb.currentTime = 0;
    gb.gain.setValueAtTime(0, now); gb.gain.linearRampToValueAtTime(1, now + XFADE);
    ga.gain.setValueAtTime(ga.gain.value, now); ga.gain.linearRampToValueAtTime(0, now + XFADE);
    nb.play().catch(() => {});
    this.a = nb; this.b = a; bindAudio(nb); this.i = n; this.meta(this.q[n]); this.render(); this.full && this.renderFull();   // la interfaz ya muestra el nuevo
    setTimeout(() => {   // al acabar el fundido se para el anterior
      a.pause(); ga.gain.value = 1; this.fading = false; this.prefetch();
    }, XFADE * 1000);
  },
  render() {
    let el = $("#mini");
    if (!el) { el = document.createElement("div"); el.id = "mini"; el.className = "mini"; document.body.appendChild(el); }
    const t = this.q[this.i]; if (!t) return;
    el.innerHTML = `<div class="mini-open" role="button" tabindex="0" aria-label="Abrir reproductor">${t.cover ? `<img src="${t.cover}">` : `<div class="mini-ph">${IC.play}</div>`}
      <div class="grow" style="min-width:0"><b>${esc(t.title)}</b><small>${this.radio ? "Radio Lylium · " : ""}${esc(t.sub || "")}</small></div></div>
      <button class="pbtn" id="miniPP" aria-label="${this.a.paused ? "Reproducir" : "Pausar"}">${this.a.paused ? IC.play : IC.pause}</button><button class="pbtn" id="miniNext" aria-label="Siguiente">${IC.next}</button>
      <div class="mini-line"><i id="miniPos"></i></div>`;
    el.querySelector(".mini-open").onclick = () => this.openFull();
    el.querySelector(".mini-open").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.openFull(); } };
    $("#miniPP").onclick = () => this.toggle();
    $("#miniNext").onclick = () => this.next();
    this.setPlaybackState(this.playbackState, this.playbackMessage);
  },
  openFull() { this.full = true; this.renderFull(); },
  closeFull() { this.full = false; $("#fullp")?.classList.add("bye"); setTimeout(() => $("#fullp")?.remove(), 280); },
  renderFull() {
    if (!this.full) return;
    const t = this.q[this.i]; if (!t) return;
    let el = $("#fullp");
    if (!el) { el = document.createElement("div"); el.id = "fullp"; el.className = "fullp"; document.body.appendChild(el); }
    el.innerHTML = `<div class="fp-bg" style="${t.cover ? `background-image:url('${t.cover}')` : ""}"></div>
      <div class="fp-in"><button class="fp-grab" id="fpClose" aria-label="Cerrar"></button>
        ${this.radio ? `<div class="fp-tag">${IC.radio} Radio Lylium · aleatorio</div>` : ""}
        ${t.cover ? `<img class="fp-cover ${this.a.paused ? "paused" : ""}" src="${t.cover}">` : `<div class="fp-cover fp-ph ${this.a.paused ? "paused" : ""}">${IC.play}</div>`}
        <div class="fp-meta"><div style="min-width:0"><h2>${esc(t.title)}</h2><p>${esc(t.sub || "")}</p></div>
          <button class="pbtn fp-more" id="fpMore" aria-label="Más">${IC.more}</button></div>
        <input type="range" class="fp-seek" id="fpSeek" aria-label="Posición de reproducción" min="0" max="1000" value="0">
        <div class="fp-times"><span id="fpT0">0:00</span><span id="fpT1">-0:00</span></div>
        <div class="fp-ctl"><button class="pbtn sm ${this.shuffle ? "on" : ""}" id="fpShuf" aria-label="Aleatorio">${IC.shuffle}</button>
          <button class="pbtn lg" id="fpPrev" aria-label="Anterior">${IC.prev}</button><button class="pbtn xl" id="fpPP" aria-label="${this.a.paused ? "Reproducir" : "Pausar"}">${this.a.paused ? IC.play : IC.pause}</button>
          <button class="pbtn lg" id="fpNext" aria-label="Siguiente">${IC.next}</button>
          <button class="pbtn sm ${this.repeat !== "off" ? "on" : ""}" id="fpRep" aria-label="Repetir">${IC.repeat}${this.repeat === "one" ? "<i>1</i>" : ""}</button></div>
        ${t.pid && t.name ? `<div class="fp-lyr" id="fpLyr" hidden></div><div class="fp-lyr fp-cm" id="fpCm" hidden></div>` : ""}
        <h4 class="fp-qh">A continuación${this.q.length - this.i > 2 ? `<button class="fq-b fq-clear" id="fqClear">Vaciar</button>` : ""}</h4>
        <div class="fp-queue">${this.q.slice(this.i + 1, this.i + 41).map((x, k) => `<div class="fq-row"><button data-k="${this.i + 1 + k}">${x.cover ? `<img src="${x.cover}">` : `<span class="mini-ph">${IC.play}</span>`}<span class="grow" style="min-width:0;text-align:left"><b>${esc(x.title)}</b><small>${esc(x.sub || "")}</small></span></button>${k ? `<button class="fq-b" data-up="${this.i + 1 + k}" aria-label="Que suene a continuación" title="A continuación">⤒</button>` : `<span class="fq-b" aria-hidden="true"></span>`}<button class="fq-b" data-rmq="${this.i + 1 + k}" aria-label="Quitar de la cola" title="Quitar">✕</button></div>`).join("") || '<p class="fp-empty">No hay más temas en la cola. Mantén pulsado cualquier tema (o clic derecho en el Mac) para añadirlo.</p>'}</div>
      </div>`;
    $("#fpClose").onclick = () => this.closeFull();
    $("#fpPP").onclick = () => this.toggle();
    $("#fpPrev").onclick = () => this.prev();
    $("#fpNext").onclick = () => this.next();
    $("#fpShuf").onclick = () => this.setShuffle(!this.shuffle);
    $("#fpRep").onclick = () => { this.repeat = {off: "all", all: "one", one: "off"}[this.repeat]; this.renderFull(); };
    el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => this.go(+b.dataset.k));
    const quita = k => { const x = this.q[k]; this.q.splice(k, 1); if (this.orig) { const j = this.orig.indexOf(x); if (j >= 0) this.orig.splice(j, 1); } };
    el.querySelectorAll("[data-rmq]").forEach(b => b.onclick = () => { quita(+b.dataset.rmq); this.renderFull(); });
    el.querySelectorAll("[data-up]").forEach(b => b.onclick = () => { const k = +b.dataset.up, x = this.q[k]; quita(k); this.encolar({...x}, true); this.renderFull(); });
    $("#fqClear")?.addEventListener("click", () => { const keep = this.q[this.i]; this.q = [keep]; this.orig = [keep]; this.i = 0; this.renderFull(); toast("Cola vaciada"); });
    const s = $("#fpSeek"); s.oninput = () => { this._drag = true; $("#fpT0").textContent = fmtT(s.value / 1000 * (this.a.duration || 0)); };
    s.onchange = () => { if (this.a.duration) this.a.currentTime = s.value / 1000 * this.a.duration; this._drag = false; };
    $("#fpMore").onclick = () => trackMenu(t);
    let y0 = null; el.addEventListener("touchstart", e => { y0 = e.touches[0].clientY; }, {passive: true});
    el.addEventListener("touchend", e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 120 && el.querySelector(".fp-in").scrollTop < 5) this.closeFull(); y0 = null; });
    this.setPlaybackState(this.playbackState, this.playbackMessage);
    this.tick(); this.lyrics(t); this.comentarios(t);
  },
  /* comentarios del tema con su minuto (los mismos del proyecto en Estudio); comentar no corta la reproducción */
  _cmDraft: {},
  async comentarios(t) {
    const box = $("#fpCm"); if (!box) return;
    let p; try { p = await esApi(`/api/estudio/projects/${encodeURIComponent(t.pid)}`); } catch { if ($("#fpCm") === box) box.hidden = true; return; }
    if ($("#fpCm") !== box) return;   // ya se cambió de tema
    const k = t.pid + "|" + t.name, cs = (p.comments || []).filter(c => c.track === t.name).sort((a, b) => (a.t ?? 1e9) - (b.t ?? 1e9));
    box.hidden = false;
    box.innerHTML = `<div class="fp-lyr-h"><h4>Comentarios${cs.length ? ` · ${cs.length}` : ""}</h4><button class="ghost sm" id="fpCmGo">💬 Comentar aquí</button></div>
      ${cs.map(c => `<div class="fp-cmr">${c.t != null ? `<button class="ghost fp-cmt" data-t="${c.t}" aria-label="Ir al minuto ${fmtT(c.t)}">${fmtT(c.t)}</button>` : ""}<span><b>${esc(c.name)}</b> ${esc(c.text)}</span></div>`).join("") || '<p class="meta" style="margin:8px 0 0">Nadie ha comentado este tema. Comenta en el minuto que suena.</p>'}`;
    box.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { if (this.a.duration) this.a.currentTime = +b.dataset.t; });
    box.querySelector("#fpCmGo").onclick = () => {
      const seg = Math.floor(this.a.currentTime || 0);   // el minuto se fija al abrir, aunque la canción siga
      const m = modal(`<h3 style="margin:0 0 4px">Comentar en ${fmtT(seg)}</h3><p class="meta" style="margin:0 0 10px">${esc(t.title)} · la canción sigue sonando</p>
        <textarea id="cmT" rows="3" maxlength="1000" style="width:100%" placeholder="Qué te parece esta parte…">${esc(this._cmDraft[k] || "")}</textarea><div class="actions"><button id="cmOk">Enviar</button></div>`);
      const ta = m.querySelector("#cmT"); ta.oninput = () => this._cmDraft[k] = ta.value; setTimeout(() => ta.focus(), 200);
      m.querySelector("#cmOk").onclick = async e => { const b = e.currentTarget, txt = ta.value.trim(); if (!txt || b.disabled) return;
        b.disabled = true; b.textContent = "Enviando…";
        try { await esApi(`/api/estudio/projects/${encodeURIComponent(t.pid)}/comments`, {method: "POST", body: {text: txt, track: t.name, t: seg}});
          delete this._cmDraft[k]; m.remove(); toast("Comentario enviado"); if (this.q[this.i] === t) this.comentarios(t); }
        catch (err) { b.disabled = false; b.textContent = "Enviar"; toast("No se ha enviado (tu texto se guarda): " + err.message); } }; };
  },
  /* letra manual del tema (Estudio): se pide una vez por tema y se descarta si ya cambió */
  _lyr: {},
  async lyrics(t) {
    const box = $("#fpLyr"); if (!box) return;
    const k = t.pid + "|" + t.name, url = `/api/estudio/projects/${encodeURIComponent(t.pid)}/lyrics/${encodeURIComponent(t.name)}`;
    const pinta = d => { if ($("#fpLyr") !== box || !d) return;
      box.hidden = !d.text && !d.can_edit;
      box.innerHTML = `<div class="fp-lyr-h"><h4>Letra</h4>${d.can_edit ? `<button class="ghost sm" id="fpLyrEd">${d.text ? "Editar" : "Añadir letra"}</button>` : ""}</div>${d.text ? `<p class="fp-lyr-t">${esc(d.text)}</p>` : ""}`;
      $("#fpLyrEd") && ($("#fpLyrEd").onclick = () => {
        const m = modal(`<h3 style="margin:0 0 10px">Letra · ${esc(t.title)}</h3><textarea id="lyT" rows="14" maxlength="50000" style="width:100%">${esc(d.text || "")}</textarea><div class="actions"><button id="lyOk">Guardar</button></div>`);
        m.querySelector("#lyOk").onclick = async e => { const b = e.target; b.disabled = true; b.textContent = "Guardando…";
          try { const r = await esApi(url, {method: "PUT", body: {text: m.querySelector("#lyT").value}}); this._lyr[k] = {...d, ...r, can_edit: d.can_edit}; m.remove(); toast("Letra guardada"); pinta(this._lyr[k]); }
          catch (err) { toast("No se ha guardado: " + err.message); b.disabled = false; b.textContent = "Guardar"; } }; }); };
    if (this._lyr[k]) pinta(this._lyr[k]);   // se enseña lo último visto y se revalida al abrir (sin sondeo)
    try { this._lyr[k] = await esApi(url); pinta(this._lyr[k]); } catch (err) { if ([401, 403, 404].includes(err.status)) { delete this._lyr[k]; if ($("#fpLyr") === box) { box.hidden = true; box.innerHTML = ""; } } else if (!this._lyr[k] && $("#fpLyr") === box) box.hidden = true; }
  },
  tick() {
    const a = this.a, d = a.duration || 0;
    const mp = $("#miniPos"); if (mp && d) mp.style.width = a.currentTime / d * 100 + "%";
    if (this.full && d && !this._drag) { const s = $("#fpSeek"); if (s) { s.value = a.currentTime / d * 1000; $("#fpT0").textContent = fmtT(a.currentTime); $("#fpT1").textContent = "-" + fmtT(d - a.currentTime); } }
  },
});
function bindAudio(el) {
  el.ontimeupdate = () => { if (el !== Player2.a) return; Player2.tick(); Player2.maybeFade(); typeof esWaveTick === "function" && esWaveTick(); };
  el.onplay = el.onpause = () => {
    if (el !== Player2.a) return;
    const p = el.paused;
    [$("#miniPP"), $("#fpPP")].forEach(b => { if (b) { b.innerHTML = p ? IC.play : IC.pause; b.setAttribute("aria-label", p ? "Reproducir" : "Pausar"); } });
    $(".fp-cover")?.classList.toggle("paused", p);
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = p ? "paused" : "playing";
    if (p) nowPost(null); else { const t = Player2.q[Player2.i]; t && nowPost({title: t.title, sub: t.sub, pid: t.pid}); }
  };
  el.onended = () => { if (el === Player2.a && !Player2.fading) (Player2.onEnd ? Player2.onEnd() : Player2.next()); };
}
bindAudio(Player2.a);
if ("mediaSession" in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => { if (Player2.a.paused || Player2.playbackState === "error") Player2.toggle(); });
  ms.setActionHandler("pause", () => Player2.a.pause());
  ms.setActionHandler("previoustrack", () => Player2.prev());
  ms.setActionHandler("nexttrack", () => Player2.next());
  try { ms.setActionHandler("seekto", e => { Player2.a.currentTime = e.seekTime; }); } catch {}
}

/* Radio Lylium: todas las canciones del grupo en aleatorio, sin repetir artista seguido, con fundido */
async function radioLylium() {
  const ps = await esApi("/api/estudio/projects?scope=all").catch(() => []);
  let pool = ps.filter(p => p.shared || p.mine).flatMap(p => p.files.filter(f => f.audio).map(f => ({pid: p.id, name: f.name,
    title: f.name.replace(/\.[^.]+$/, ""), sub: `${p.owner_name} · ${p.title}`, owner: p.owner, cover: p.cover ? fileHref(p.id, p.cover) : null})));
  if (!pool.length) return toast("Aún no hay canciones compartidas en el grupo");
  pool.sort(() => Math.random() - .5);
  const q = [];
  while (pool.length) { const k = pool.findIndex(x => x.owner !== q.at(-1)?.owner); q.push(pool.splice(k < 0 ? 0 : k, 1)[0]); }
  Player2.repeat = "off"; Player2.shuffle = true;
  Player2.play(q, 0, {radio: true}); Player2.ensureCtx(); Player2.ctx?.resume(); Player2.openFull();
}

/* menú de un tema: añadir a playlist / compartir en el muro */
async function trackMenu(t) {
  const pls = (await esApi("/api/escucha/playlists").catch(() => [])).filter(p => p.owner === ME.id || ME.role === "admin");
  const m = modal(`<h3 style="margin:0">${esc(t.title)}</h3><p class="meta">${esc(t.sub || "")}</p><div class="sheetlist">
    <button id="tmNext">Reproducir a continuación</button><button id="tmQueue">Añadir a la cola</button>
    <button id="tmShare">Compartir en el Muro</button>${pls.map(p => `<button data-pl="${p.id}">Añadir a «${esc(p.name)}»</button>`).join("")}</div>`);
  m.querySelector("#tmNext").onclick = () => { m.remove(); Player2.encolar(t, true); };
  m.querySelector("#tmQueue").onclick = () => { m.remove(); Player2.encolar(t, false); };
  m.querySelector("#tmShare").onclick = async () => { m.remove(); try { await esApi("/api/lylium/feed", {method: "POST", body: {text: `Escuchando «${t.title}»${t.sub ? " · " + t.sub : ""}`}}); toast("Compartido en el Muro"); } catch (e) { toast("No se ha compartido: " + e.message); } };
  m.querySelectorAll("[data-pl]").forEach(b => b.onclick = async () => { m.remove();
    try { await esApi("/api/escucha/playlists/" + b.dataset.pl, {method: "PUT", body: {add: {pid: t.pid || "", name: t.name || "", title: t.title, sub: t.sub || "", ext: t.ext || "", cover: t.cover || ""}}}); toast("Añadido a la playlist"); }
    catch (e) { toast("No se ha añadido: " + e.message); } });
}

/* música de otros sitios: pegar enlace → suena dentro de Makoy */
async function playLink(url) {
  url = typeof soloEnlace === "function" ? soloEnlace(url) : (url || "").trim(); if (!url) return;
  toast("Preparando el tema…", 6000);
  try {
    const e = await esApi("/api/escucha/externo", {method: "POST", body: {url}});
    Player2.play([{ext: e.id, title: e.title, sub: e.artist, cover: e.cover}], 0); Player2.openFull();
  } catch (err) { toast(err.message, 5000); }
}

/* «escuchando ahora» + notas tipo Instagram, con acceso a Radio Lylium */
nowStrip = async function (el) {
  const [ns, notas, sts] = await Promise.all([fetch("/api/escucha/now").then(r => r.ok ? r.json() : []).catch(() => []),
    fetch("/api/escucha/notas").then(r => r.ok ? r.json() : []).catch(() => []),
    fetch("/api/lylium/feed-stories").then(r => r.ok ? r.json() : []).catch(() => [])]);
  /* notas + historias en un solo círculo, como en Instagram */
  const by = {}; sts.forEach(s => (by[s.user] = by[s.user] || []).push(s));
  const seen = new Set(typeof seenStories === "function" ? seenStories() : []), allSeen = u => by[u].every(s => seen.has(s.id));
  const sUsers = Object.keys(by).sort((a, b) => (a === ME.id ? -1 : b === ME.id ? 1 : 0) || (allSeen(a) - allSeen(b)));
  const ids = [...new Set([ME.id, ...sUsers, ...notas.map(n => n.user), ...ns.map(n => n.user)])];
  const name = uid => (typeof displayName === "function" && SOC.people[uid]) ? displayName(uid) : (ns.find(n => n.user === uid) || notas.find(n => n.user === uid) || {}).name || "Tú";
  let box = el.querySelector(".nowstrip");
  if (!box) { box = document.createElement("div"); box.className = "nowstrip"; el.prepend(box); }
  box.innerHTML = `<button class="radio-cta" id="radioGo">${IC.radio}<span><b>Radio Lylium</b><small>Todas vuestras canciones en aleatorio</small></span>${IC.play}</button>
    <div class="notes-row">${ids.map(uid => { const n = notas.find(x => x.user === uid), p = ns.find(x => x.user === uid), me_ = uid === ME.id;
    return `<button class="nt" data-u="${uid}">${n ? `<span class="nt-b">${n.song ? `<i class="nt-song">♪</i>` : ""}${esc(n.text || (n.song ? n.song.name.replace(/\.[^.]+$/, "") : ""))}</span>` : me_ ? `<span class="nt-b add">+ Tu nota</span>` : ""}
      <span class="nt-av ${by[uid] ? (allSeen(uid) ? "st seen" : "st") : p ? "live" : ""}">${avatar(name(uid), 58, uid)}${me_ ? '<i class="nt-plus">+</i>' : ""}</span><b>${me_ ? "Tú" : esc(name(uid))}</b>
      ${p ? `<small>${esc(p.title)}</small>` : ""}</button>`; }).join("")}</div>`;
  box.querySelector("#radioGo").onclick = radioLylium;
  const sonar = (n, uid) => { const sg = n.song; Player2.play([{pid: sg.pid, name: sg.name, title: sg.name.replace(/\.[^.]+$/, ""), sub: "Nota de " + name(uid)}], 0); };
  box.querySelectorAll(".nt").forEach(b => b.onclick = ev => {
    const uid = b.dataset.u, n = notas.find(x => x.user === uid), p = ns.find(x => x.user === uid);
    // tocar la burbuja de la nota pone su canción, aunque esa persona también tenga historia (tocar la foto abre la historia)
    if (n?.song && ev.target.closest(".nt-b")) return sonar(n, uid);
    const verHist = () => storyViewer(sUsers.slice(), sUsers.indexOf(uid), by, () => nowStrip(el));
    if (uid === ME.id) {
      const sh = modal(`<div class="sheetlist">${by[uid] ? '<button id="shVer">Ver mi historia</button>' : ""}<label class="btnlike" id="shUp" style="display:block;text-align:center">Subir historia<input type="file" accept="image/*,video/*,audio/*" hidden></label>
        ${n?.song ? '<button id="shSon">♪ Escuchar la canción de mi nota</button>' : ""}<button id="shNota">${n ? "Cambiar mi nota" : "Escribir una nota"}</button></div>`);
      sh.querySelector("#shSon")?.addEventListener("click", () => { sh.remove(); sonar(n, uid); });
      sh.querySelector("#shVer")?.addEventListener("click", () => { sh.remove(); verHist(); });
      sh.querySelector("#shUp input").onchange = e => { const f = e.target.files[0]; sh.remove(); if (f) storyComposer(f, () => nowStrip(el)); };
      sh.querySelector("#shNota").onclick = () => { sh.remove(); nota(); };
      return;
    }
    if (n?.song && !by[uid]) return sonar(n, uid);
    if (by[uid]) return verHist();
    if (p) toast(`${name(uid)} está escuchando «${p.title}»`);
    else if (typeof openProfile === "function") openProfile(uid);
  });
  const nota = () => { const n = notas.find(x => x.user === ME.id);
    {
      const m = modal(`<h3 style="margin:0">Tu nota</h3><p class="meta">Algo corto que verá el grupo durante 24 h. Puedes añadir un tema.</p>
        <input id="ntT" maxlength="60" value="${esc(n?.text || "")}" placeholder="En el estudio toda la noche" style="width:100%;padding:12px">
        <select id="ntS" style="width:100%;margin-top:8px"><option value="">Sin canción</option>${n?.song ? `<option value="${esc(n.song.pid)}|${esc(n.song.name)}" selected>${esc(n.song.name.replace(/\.[^.]+$/, ""))}</option>` : ""}</select>
        <div class="actions"><button id="ntOk" disabled>Cargando temas…</button>${n ? '<button class="ghost" id="ntDel">Quitar</button>' : ""}</div>`);
      // la canción que ya tenía la nota se conserva aunque la lista tarde o falle; «Compartir» se activa al terminar de cargar
      const listo = () => { const b = m.querySelector("#ntOk"); if (b) { b.disabled = false; b.textContent = "Compartir"; } };
      esApi("/api/estudio/projects?scope=all").then(ps => { const sel = m.querySelector("#ntS"); if (!sel) return;
        const ya = n?.song ? `${n.song.pid}|${n.song.name}` : "";
        sel.insertAdjacentHTML("beforeend", ps.filter(p => p.shared || p.mine).flatMap(p => p.files.filter(f => f.audio).map(f => `${p.id}|${f.name}` === ya ? "" :
          `<option value="${esc(p.id)}|${esc(f.name)}">${esc(f.name.replace(/\.[^.]+$/, ""))} · ${esc(p.title)}</option>`)).join("")); })
        .catch(err => { const sel = m.querySelector("#ntS"); sel?.insertAdjacentHTML("afterend", `<p class="meta" style="margin:6px 0 0">⚠︎ No se han podido cargar tus temas (${esc(err.message)}). Cierra y vuelve a abrir para reintentar.</p>`); }).finally(listo);
      const save = async (txt, quitar) => { const b = m.querySelector("#ntOk"); b.disabled = true;
        const v = quitar ? "" : m.querySelector("#ntS").value, [pid, ...nm] = v.split("|");
        try { await esApi("/api/escucha/notas", {method: "POST", body: v ? {text: txt, pid, name: nm.join("|")} : {text: txt}}); m.remove(); nowStrip(el); }
        catch (err) { b.disabled = false; b.textContent = "Compartir"; toast("No se ha guardado la nota: " + err.message); } };
      m.querySelector("#ntOk").onclick = () => save(m.querySelector("#ntT").value);
      m.querySelector("#ntDel")?.addEventListener("click", () => save("", true));
      m.querySelector("#ntT").focus();
    }
  };
};

/* un solo reproductor por dispositivo: si suena en otra pestaña o en la app, esta se calla */
(() => {
  let bc; try { bc = new BroadcastChannel("makoy-player"); } catch { return; }
  const me_ = Math.random().toString(36).slice(2);
  bc.onmessage = e => { if (e.data?.playing && e.data.from !== me_) { Player2.a.pause(); Player2.b.pause(); } };
  [Player2.a, Player2.b].forEach(el => el.addEventListener("play", () => bc.postMessage({playing: true, from: me_})));
  addEventListener("pagehide", () => { Player2.a.pause(); Player2.b.pause(); });
})();
/* el precargador nunca suena: solo descarga */
Player2.prefetch = function () { const n = this.q[this.i + 1]; if (!n) return; this._pre = this._pre || new Audio(); this._pre.muted = true; this._pre.preload = "auto"; this._pre.src = srcOf(n); };

/* Estado y recuperación del audio activo; la precarga nunca cambia la interfaz. */
(() => {
  const a = Player2.a; let tries = 0, stallT;
  Player2.resetRecovery = () => { clearTimeout(stallT); tries = 0; };
  const failed = () => { clearTimeout(stallT); Player2.setPlaybackState("error", "No carga. Pulsa reproducir."); };
  const retry = () => {
    if (a !== Player2.a) return;
    const t = Player2.q[Player2.i]; if (!t) return;
    if (t.ext || t.href || ++tries > 2) return failed();
    const pos = a.currentTime || 0;
    Player2.setPlaybackState("loading");
    a.src = tries === 2 ? fileHref(t.pid, t.name, "mp3") : srcOf(t) + "&r=" + Date.now();
    a.onloadedmetadata = () => { a.onloadedmetadata = null; a.currentTime = pos; Player2.playAudio(); };
  };
  const waiting = () => {
    if (a !== Player2.a || a.paused || Player2.playbackState === "error") return;
    Player2.setPlaybackState("loading"); clearTimeout(stallT);
    stallT = setTimeout(() => { if (a === Player2.a && a.readyState < 3 && !a.paused) retry(); }, 9000);
  };
  a.addEventListener("error", retry);
  a.addEventListener("waiting", waiting);
  a.addEventListener("stalled", waiting);
  a.addEventListener("playing", () => { if (a !== Player2.a) return; Player2.resetRecovery(); Player2.setPlaybackState("ready"); });
  a.addEventListener("pause", () => { if (a !== Player2.a) return; clearTimeout(stallT); if (Player2.playbackState === "loading") Player2.setPlaybackState("ready"); });
  a.addEventListener("ended", () => { if (a === Player2.a && a.paused && Player2.playbackState !== "loading") Player2.setPlaybackState("ready"); });
})();

/* cualquier lista de temas: mantener pulsado (o clic derecho) abre el menú con «a continuación», cola y playlists;
   además se resalta la fila que está sonando */
const tkKey = t => t ? (t.pid ? t.pid + "|" + t.name : t.ext ? "x|" + t.ext : t.href || t.name || "") : "";
function marcaSonando(t) { const k = tkKey(t); document.querySelectorAll("[data-tk]").forEach(e => e.classList.toggle("sonando", !!k && e.dataset.tk === k)); }
function pistas(root, sel, getT) {
  root.querySelectorAll(sel).forEach((el, i) => {
    const t = getT(el, i); if (!t) return;
    el.dataset.tk = tkKey(t);
    let timer = null, x0 = 0, y0 = 0, largo = false;
    el.addEventListener("contextmenu", e => { e.preventDefault(); trackMenu(t); });
    el.addEventListener("touchstart", e => { largo = false; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
      timer = setTimeout(() => { largo = true; navigator.vibrate?.(10); trackMenu(t); }, 480); }, {passive: true});
    el.addEventListener("touchmove", e => { if (Math.hypot(e.touches[0].clientX - x0, e.touches[0].clientY - y0) > 10) clearTimeout(timer); }, {passive: true});
    el.addEventListener("touchend", e => { clearTimeout(timer); if (largo) e.preventDefault(); });
    el.addEventListener("click", e => { if (largo) { e.stopImmediatePropagation(); e.preventDefault(); largo = false; } }, true);
  });
  marcaSonando(window.Player2?.q?.[Player2.i]);
}
