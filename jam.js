/* Jams: escuchar juntos y sincronizados. Se une con un toque; cualquiera añade temas y controla. */
const JAM = {id: null, v: 0, off: 0, timer: null};
const jamApi = (id, body) => esApi(`/api/jam/${id}`, body ? {method: "POST", body} : {});

/* iOS solo deja sonar audio si play() se llama dentro del toque: lo «desbloqueamos» al momento,
   antes de cualquier petición de red, y luego la sincronización ya puede darle a play cuando quiera. */
function jamUnlock(t) {
  const a = Player2.a;
  try {
    if (t && !a.src) a.src = srcOf(t);
    if (!a.src) a.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
    a.muted = true;
    const p = a.play();
    const back = () => { a.pause(); a.muted = false; };
    p && p.then ? p.then(back, back) : back();
  } catch { a.muted = false; }
}

async function jamStart() {
  const ps = await esApi("/api/estudio/projects?scope=all").catch(() => []);
  const q = ps.filter(p => p.shared || p.mine).flatMap(p => p.files.filter(f => f.audio).map(f => ({pid: p.id, name: f.name,
    title: f.name.replace(/\.[^.]+$/, ""), sub: `${p.owner_name} · ${p.title}`, cover: p.cover ? fileHref(p.id, p.cover) : ""}))).sort(() => Math.random() - .5).slice(0, 30);
  if (!q.length) return toast("Aún no hay temas compartidos en el grupo para la Jam");
  formModal("Empezar una Jam", [{k: "name", label: "Nombre de la sesión", wide: true, ph: `Jam de ${ME.name}`}], {}, async o => {
    jamUnlock(q[0]);
    const j = await esApi("/api/jam", {method: "POST", body: {name: o.name, queue: q}});
    toast("Jam creada: el grupo ya la ve en el Muro"); jamJoin(j.id);
  });
}

/* reloj común: varias mediciones, nos quedamos con la de menor ida y vuelta (estilo NTP) */
async function jamClock() {
  let best = null;
  for (let k = 0; k < 6; k++) {
    const t0 = performance.now(), r = await fetch("/api/jam/time").then(x => x.json()).catch(() => null), t1 = performance.now();
    if (!r) continue;
    const rtt = (t1 - t0) / 1000, local = (performance.timeOrigin + (t0 + t1) / 2) / 1000;
    if (!best || rtt < best.rtt) best = {rtt, off: r.now - local};
  }
  if (best) { JAM.off = best.off; JAM.rtt = best.rtt; }
}
const srvNow = () => (performance.timeOrigin + performance.now()) / 1000 + (JAM.off || 0);
const jamLat = () => (+localStorage.getItem("jamLat") || 0) / 1000;   // ajuste por cascos (ms)

async function jamJoin(id) {
  if (JAM.id && JAM.id !== id) await jamLeave(true);
  JAM.id = id; JAM.v = 0; Player2.radio = false;
  await jamClock();
  await jamTick(true);
  clearInterval(JAM.timer); clearInterval(JAM.sync); clearInterval(JAM.clk);
  JAM.timer = setInterval(() => jamTick(), 1000);   // estado (cola, play/pausa)
  JAM.sync = setInterval(jamSync, 250);              // ajuste fino del segundo exacto
  JAM.clk = setInterval(jamClock, 30000);            // recalibrar el reloj
  Player2.openFull();
}

async function jamTick(force) {
  if (!JAM.id) return;
  let j;
  try { j = await jamApi(JAM.id); } catch { toast("La Jam ha terminado"); return jamLeave(true); }
  JAM.last = j;
  const t = j.queue[j.idx];
  if (!t) { Player2.a.pause(); return; }
  const want = j.queue.map(x => ({...x, sub: x.sub + (x.added_by ? ` · puesto por ${x.added_by}` : "")}));
  const changed = force || Player2.q.length !== want.length || Player2.i !== j.idx || srcOf(Player2.q[Player2.i] || {}) !== srcOf(t);
  if (changed) {
    const same = srcOf(Player2.q[Player2.i] || {}) === srcOf(t);
    Player2.q = want; Player2.orig = want.slice(); Player2.i = j.idx;
    if (!same) Player2.load(t);
    Player2.meta(t); Player2.render(); Player2.full && Player2.renderFull();
  }
  jamSync(); jamBar(j);
}

/* cada 250 ms: ¿dónde debería ir la canción ahora mismo? Corregir sin saltos */
function jamSync() {
  const j = JAM.last, a = Player2.a; if (!JAM.id || !j || !j.queue[j.idx]) return;
  if (!j.playing) { if (!a.paused) a.pause(); a.playbackRate = 1; if (a.readyState >= 1 && Math.abs(a.currentTime - j.paused_at) > 0.3) a.currentTime = j.paused_at; return; }
  const target = srvNow() - j.started ;
  if (target < 0) {   // arranque programado: esperar al instante exacto
    if (!a.paused) a.pause();
    if (a.readyState >= 1 && a.currentTime > 0.05) a.currentTime = 0;
    clearTimeout(JAM.startT); JAM.startT = setTimeout(() => { if (!JAM.id) return; a.currentTime = Math.max(0, srvNow() - j.started ); a.play().catch(() => {}); }, -target * 1000);
    return;
  }
  if (a.readyState < 2) { if (a.paused) a.play().catch(() => {}); return; }
  if (a.duration && target > a.duration + 0.5) return jamFin();   // el tema ya debería haber acabado (p. ej. el que lo puso se fue)
  const drift = a.currentTime - target;
  a.playbackRate = 1;   // cambiar la velocidad en iPhone hace que suene entrecortado
  if (Math.abs(drift) > 0.35 && Date.now() - (JAM.seekT || 0) > 4000) { JAM.seekT = Date.now(); a.currentTime = target + 0.15; }
  if (a.paused) a.play().catch(jamBlocked);
  JAM.drift = drift;
}

/* fin del tema: cualquiera de la Jam pide el siguiente (antes solo el anfitrión, y si se iba la Jam se quedaba parada).
   Se manda el número del tema que acaba: si otro móvil ya lo pasó, el servidor no salta dos. */
function jamFin() {
  const j = JAM.last, id = JAM.id; if (!id || !j) return;
  const key = `${id}:${j.idx}@${j.started}`;
  if (JAM.finPedido === key || (JAM.finRetry?.key === key && Date.now() < JAM.finRetry.after)) return;
  JAM.finPedido = key;
  jamApi(id, {action: "next", value: j.idx}).then(() => { if (JAM.id === id) return jamTick(); }).catch(() => {
    if (JAM.id !== id || JAM.finPedido !== key) return;
    // Un corte de red no debe bloquear para siempre el fin del tema.
    JAM.finPedido = null; JAM.finRetry = {key, after: Date.now() + 1500};
  });
}

/* iOS bloqueó el audio: el siguiente toque en cualquier parte lo arranca */
function jamBlocked() {
  if (JAM.wait) return; JAM.wait = true; toast("Toca la pantalla para escuchar la Jam");
  const go = () => { JAM.wait = false; document.removeEventListener("touchend", go, true); document.removeEventListener("click", go, true);
    if (JAM.id && JAM.last && JAM.last.playing) { Player2.a.muted = false; Player2.a.play().catch(() => {}); } };
  document.addEventListener("touchend", go, true); document.addEventListener("click", go, true);
}

async function jamLeave(silent) {
  clearInterval(JAM.timer); clearInterval(JAM.sync); clearInterval(JAM.clk); clearTimeout(JAM.startT); Player2.a.playbackRate = 1;
  if (JAM.id && !silent) await jamApi(JAM.id, {action: "leave"}).catch(() => {});
  JAM.id = null; JAM.last = null; $("#jamBar")?.remove();
  Player2.a.pause();   // salir de una Jam siempre para la música (antes podía seguir sonando sola)
  if (!silent) toast("Has salido de la Jam");
}

/* banda de la Jam dentro del reproductor a pantalla completa */
function jamBar(j) {
  const host = $("#fullp .fp-in"); if (!host) return;
  if (JAM.touching) return;   // no redibujar mientras mueves el ajuste de cascos
  let b = $("#jamBar");
  if (!b) { b = document.createElement("div"); b.id = "jamBar"; b.className = "jambar"; host.insertBefore(b, host.querySelector(".fp-cover")); }
  b.innerHTML = `<span class="live-dot"></span><b>${esc(j.name)}</b><small>${Object.keys(j.members).length} escuchando</small>
    <button class="ghost" id="jamAdd">Añadir</button><button class="ghost" id="jamOut">${j.host === ME.id ? "Terminar" : "Salir"}</button>`;
  $("#jamOut").onclick = async () => { if (j.host === ME.id) { await jamApi(j.id, {action: "end"}).catch(() => {}); } jamLeave(j.host === ME.id); toast(j.host === ME.id ? "Jam terminada" : "Has salido"); };
  $("#jamAdd").onclick = async () => {
    const ps = await esApi("/api/estudio/projects?scope=all");
    const tracks = ps.flatMap(pr => pr.files.filter(f => f.audio).map(f => ({pid: pr.id, name: f.name, title: f.name.replace(/\.[^.]+$/, ""), sub: `${pr.owner_name} · ${pr.title}`, cover: pr.cover ? fileHref(pr.id, pr.cover) : ""})));
    const m = modal(`<h3 style="margin:0">Añadir a la Jam</h3><input id="jq" placeholder="Buscar…" style="width:100%;margin-top:12px;padding:10px 12px"><div class="sheetlist" id="jl" style="max-height:55vh;overflow:auto"></div>`);
    const draw = () => { const q = m.querySelector("#jq").value.toLowerCase();
      m.querySelector("#jl").innerHTML = tracks.filter(t => (t.title + t.sub).toLowerCase().includes(q)).slice(0, 60).map(t => `<button data-t="${tracks.indexOf(t)}"><span class="grow" style="text-align:left"><b style="font-weight:500">${esc(t.title)}</b><br><small style="color:var(--mute)">${esc(t.sub)}</small></span>+</button>`).join("");
      m.querySelectorAll("[data-t]").forEach(x => x.onclick = async () => { await jamApi(JAM.id, {action: "add", track: tracks[x.dataset.t]}); x.disabled = true; x.style.opacity = .4; toast("Añadido a la cola de la Jam"); jamTick(); }); };
    m.querySelector("#jq").oninput = draw; draw();
  };
}

/* en una Jam, los controles mandan la orden a todos */
(() => {
  const tog = Player2.toggle.bind(Player2), nx = Player2.next.bind(Player2), pv = Player2.prev.bind(Player2), go = Player2.go.bind(Player2);
  // en la Jam manda el estado común, no el del móvil (si iOS bloqueó el audio, «play» no debe pausar a todos)
  Player2.toggle = () => { if (!JAM.id) return tog(); const playing = JAM.last ? JAM.last.playing : !Player2.a.paused;
    if (playing && Player2.a.paused) { jamUnlock(); Player2.a.play().catch(() => {}); return; }   // estaba sonando para todos menos aquí: solo engancharse
    jamApi(JAM.id, {action: playing ? "pause" : "play"}).then(() => jamTick()).catch(e => toast(e.message)); };
  Player2.next = () => JAM.id ? jamApi(JAM.id, {action: "next"}).then(() => jamTick()) : nx();
  Player2.prev = () => JAM.id ? jamApi(JAM.id, {action: "prev"}).then(() => jamTick()) : pv();
  Player2.go = (i, k) => (JAM.id && !k) ? jamApi(JAM.id, {action: "goto", value: i}).then(() => jamTick()) : go(i, k);
  document.addEventListener("change", e => { if (JAM.id && e.target.id === "fpSeek" && Player2.a.duration) jamApi(JAM.id, {action: "seek", value: e.target.value / 1000 * Player2.a.duration}); }, true);
  // Al acabar un tema, el servidor deduplica las peticiones de todos los móviles.
  Player2.onEnd = () => JAM.id ? jamFin() : nx();
})();

/* invitaciones: Jams activas arriba de «Escuchando ahora», con un toque para unirse */
(() => {
  const base = nowStrip;
  nowStrip = async el => {
    await base(el);
    const js = await fetch("/api/jam").then(r => r.ok ? r.json() : []).catch(() => []);
    const box = el.querySelector(".nowstrip"); if (!box) return;
    box.querySelector(".jams")?.remove();
    const d = document.createElement("div"); d.className = "jams";
    d.innerHTML = js.map(j => { const t = j.queue[j.idx];
      return `<div class="jam-card"><span class="live-dot"></span><span class="grow" style="min-width:0"><b>${esc(j.name)}</b><small>${Object.keys(j.members).length} dentro${t ? " · " + esc(t.title) : ""}</small></span>
      <button data-j="${j.id}">${JAM.id === j.id ? "Dentro" : "Unirme"}</button></div>`; }).join("") +
      `<button class="ghost jam-new" id="jamNew">${IC.radio} Empezar una Jam</button>`;
    box.querySelector(".radio-cta").after(d);
    d.querySelectorAll("[data-j]").forEach(b => b.onclick = () => { const j = js.find(x => x.id === b.dataset.j); jamUnlock(j?.queue[j.idx]); jamJoin(b.dataset.j); });
    d.querySelector("#jamNew").onclick = jamStart;
  };
})();

/* pantalla de bloqueo / auriculares: en una Jam también mandan la orden a todos */
if ("mediaSession" in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => JAM.id ? Player2.toggle() : Player2.a.play());
  ms.setActionHandler("pause", () => JAM.id ? Player2.toggle() : Player2.a.pause());
}
