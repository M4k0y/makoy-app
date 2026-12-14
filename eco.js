/* Makoy Corp · Ecosistema: lo que une todas las apps.
   - Rellena <nav id="app-links"> (si la página lo tiene) con el selector de apps.
   - ⌘K / Ctrl+K abre la paleta: saltar a cualquier app o sección y lanzar acciones.
   - Botón flotante «Apps» (oculto con <body data-eco-sin-boton> o en móvil si la app tiene barra propia).
   Cada app puede añadir sus secciones/acciones: window.MakoyEco.add([{t:"Agenda", g:"Clientes", href:"/app/clientes#agenda"}, {t:"Buscar", run(){…}}]).
   Contrato en REDISENO.md. Sustituye a app_links.js (que ahora solo carga este archivo). */
(() => {
  if (window.MakoyEco) return;
  /* tus ajustes de apariencia de Makoy (modo, color, tema) también en las demás apps */
  if (typeof aplicaTema !== "function") try {
    const A = JSON.parse(localStorage.getItem("temaAplicado") || "null"), T = JSON.parse(localStorage.getItem("tema") || "{}");
    const acc = A?.acc || (T.color && !["#9fb3d9", "#ff7a45"].includes(T.color) ? T.color : "#d6d6d8");
    const light = A ? A.light : (T.modo === "light" || (T.modo === "auto" && matchMedia("(prefers-color-scheme: light)").matches));
    const r = document.documentElement, set = (k, v) => r.style.setProperty(k, v, "important");
    const lum = h => { const n = parseInt(h.slice(1, 7), 16), c = [n >> 16, n >> 8 & 255, n & 255].map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
    const ink = A?.ink || (lum(acc) > .4 ? "#111114" : "#ffffff");
    for (const k of ["--accent", "--accent2", "--accent-2", "--grad", "--a"]) set(k, acc);
    set("--accent-ink", ink); set("--onaccent", ink);
    for (const k of ["--tint", "--accent-soft"]) set(k, `color-mix(in srgb, ${acc} 14%, transparent)`);
    const P = A?.pal, L = {bg: "#f5f5f7", s1: "#ffffff", s2: "#f0f0f2", s3: "#e6e6ea", t: "#1d1d1f", m: "#6e6e73", f: "#a1a1a6", l: "rgba(0,0,0,.08)", l2: "rgba(0,0,0,.14)", g: "rgba(255,255,255,.78)"};
    const C = P ? {bg: P.bg, s1: P.card, s2: P.soft, s3: `color-mix(in srgb, ${P.soft} 80%, ${P.ink})`, t: P.ink, m: P.mute, f: `color-mix(in srgb, ${P.mute} 70%, ${P.bg})`,
      l: `color-mix(in srgb, ${P.ink} 9%, transparent)`, l2: `color-mix(in srgb, ${P.ink} 16%, transparent)`, g: `color-mix(in srgb, ${P.bg} 80%, transparent)`} : light ? L : null;
    if (C) {
      const map = {bg: ["--bg", "--bg-2"], s1: ["--surface", "--card", "--s"], s2: ["--surface-2", "--card2", "--soft", "--field", "--s2"], s3: ["--surface-3", "--soft2", "--s3"],
        t: ["--text", "--ink", "--t"], m: ["--muted", "--mute", "--m"], f: ["--faint", "--f"], l: ["--line", "--l"], l2: ["--line-strong", "--line2", "--l2"], g: ["--glass", "--side", "--bar"]};
      for (const [k, vs] of Object.entries(map)) for (const v of vs) set(v, C[k]);
      r.style.colorScheme = light && !P ? "light" : (P && lum(P.bg) > .4 ? "light" : "dark");
      r.dataset.theme = P ? "custom" : "light";
      document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute("content", C.bg));
    }
  } catch {}
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const APPS = [
    {id: "makoy", t: "Makoy", d: "Música, casa y tu día", href: "/", g: "Personal", i: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"},
    {id: "sede", t: "Sede", d: "Agentes, encargos e ideas", href: "/sede", g: "Trabajo", i: "M4 21V8l8-5 8 5v13M9 21v-6h6v6M8 11h.01M12 11h.01M16 11h.01"},
    {id: "clientes", t: "Clientes", d: "Prospectos, llamadas y propuestas", href: "/app/clientes", g: "Negocio", i: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"},
    {id: "caja", t: "Caja", d: "Dinero, cobros y gastos", href: "/app/caja", g: "Negocio", i: "M3 7h18v13H3zM3 7l2-4h14l2 4M12 11v5M9.5 13.5h5"},
    {id: "demos", t: "Demos", d: "Webs de muestra para clientes", href: "/demos", g: "Negocio", i: "M3 4h18v12H3zM8 20h8M12 16v4"},
    {id: "arena", t: "Arena", d: "Juegos y rendimiento", href: "/app/juegos", g: "Mac", i: "M6 12h4M8 10v4M15 13h.01M18 11h.01M17.3 5H6.7a4 4 0 0 0-4 3.6L2 15a3 3 0 0 0 5.1 2.2L9 15h6l1.9 2.2A3 3 0 0 0 22 15l-.7-6.4A4 4 0 0 0 17.3 5"},
    {id: "boveda", t: "Bóveda", d: "Archivos y disco EXT", href: "/app/archivos", g: "Mac", i: "M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"},
    {id: "instalador", t: "Instalador", d: "Suelta y se instala", href: "/app/instalador", g: "Mac", i: "M12 3v12M7 10l5 5 5-5M4 21h16"},
    {id: "optimizador", t: "Optimizador", d: "Memoria, CPU y limpieza", href: "/app/optimizador", g: "Mac", i: "M13 2 3 14h9l-1 8 10-12h-9z"},
    {id: "actividad", t: "Actividad", d: "Progreso de las IAs", href: "/actividad", g: "Trabajo", i: "M22 12h-4l-3 9L9 3l-3 9H2"},
    {id: "chat", t: "Chat", d: "IAs gratuitas", href: "/app/chat", g: "Trabajo", i: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"},
  ];
  if (local && /Macintosh/.test(navigator.userAgent)) APPS.push({id: "devhub", t: "Dev Hub", d: "Repos y skills", href: "devhub://", g: "Trabajo", i: "m8 9-4 3 4 3M16 9l4 3-4 3M14 5l-4 14"});
  // módulos elegidos en la bienvenida (perfil): lo que no se elige no aparece
  const MOD_APP = {clientes: "negocio", caja: "negocio", demos: "negocio", sede: ["ia", "empleo"], actividad: "ia", chat: "ia",
    arena: "juegos", boveda: "mac", instalador: "mac", optimizador: "mac"};
  if (!window.PERFIL) try { const x = new XMLHttpRequest(); x.open("GET", "/yo.js", false); x.send(); if (x.status === 200) (0, eval)(x.responseText); } catch {}
  const mods = window.PERFIL?.modulos;
  if (Array.isArray(mods)) for (let i = APPS.length - 1; i >= 0; i--) {
    const m = MOD_APP[APPS[i].id];
    if (m && ![].concat(m).some(x => mods.includes(x)) && !location.pathname.startsWith(APPS[i].href)) APPS.splice(i, 1);
  }
  const extra = [];
  const here = APPS.filter(a => a.href !== "/" ? location.pathname.startsWith(a.href) : location.pathname === "/")[0];
  const svg = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c]);

  const css = document.createElement("style");
  css.textContent = `
  .app-links:not([hidden]){display:flex;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:2px;padding:3px;margin:0 0 16px;border:1px solid var(--line,#ffffff12);border-radius:12px;background:var(--surface,var(--card,#141416));width:max-content;max-width:min(100%,calc(100vw - 32px));min-width:0;font:550 .8rem var(--font,system-ui)}
  .app-links::-webkit-scrollbar{display:none}
  :has(> .app-links){min-width:0}
  .app-links a{flex:none;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:9px;color:var(--muted,var(--mute,#a3a2a0));text-decoration:none;transition:background .15s,color .15s}
  .app-links a svg{width:15px;height:15px}
  .app-links a:hover{color:var(--text,var(--ink,#f2f1ee));background:var(--surface-2,var(--soft,#1b1b1e))}
  .app-links a[aria-current]{color:var(--text,var(--ink,#f2f1ee));background:var(--surface-3,var(--soft2,var(--soft,#242427)));box-shadow:inset 0 0 0 1px var(--line-strong,var(--line2,#ffffff22))}
  .app-links a[aria-current] svg{color:var(--accent,#d6d6d8)}
  .eco-fab{position:fixed;z-index:9000;right:max(16px,env(safe-area-inset-right));bottom:calc(16px + env(safe-area-inset-bottom));display:flex;align-items:center;gap:8px;height:40px;padding:0 14px 0 12px;border-radius:99px;border:1px solid var(--line-strong,var(--line2,#ffffff22));background:var(--glass,rgba(20,20,22,.8));-webkit-backdrop-filter:blur(18px) saturate(170%);backdrop-filter:blur(18px) saturate(170%);color:var(--text,var(--ink,#f2f1ee));font:600 .82rem var(--font,system-ui);box-shadow:0 14px 34px -14px #000;cursor:pointer}
  .eco-fab kbd{font:600 .7rem var(--mono,monospace);color:var(--faint,#6f6e6c);border:1px solid var(--line,#ffffff12);border-radius:5px;padding:1px 5px;background:none}
  .eco-fab .dot{width:8px;height:8px;border-radius:3px;background:var(--grad,#d6d6d8)}
  .eco-fab .vivo{display:none;min-width:18px;height:18px;padding:0 5px;border-radius:99px;background:var(--accent,#d6d6d8);color:var(--accent-ink,#111114);font:700 .68rem/18px var(--font,system-ui);text-align:center}
  .eco-fab.trabajando .vivo{display:inline-block}
  .eco-fab.trabajando .dot{animation:eco-pulso 1.6s ease-in-out infinite}
  @keyframes eco-pulso{50%{opacity:.35}}
  .eco-it .pct{margin-left:auto;font:600 .74rem var(--mono,monospace);color:var(--accent-2,var(--accent))}
  @media (max-width:760px){.eco-fab kbd{display:none}body[data-eco-movil-oculto] .eco-fab{display:none}}
  body[data-eco-sin-boton] .eco-fab{display:none}
  .eco-ov{position:fixed;inset:0;z-index:9500;display:grid;place-items:start center;padding:12vh 14px 14px;background:rgba(0,0,0,.5);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
  .eco-ov[hidden]{display:none}
  .eco-pal{width:min(620px,100%);max-height:70vh;display:flex;flex-direction:column;border-radius:18px;border:1px solid var(--line-strong,var(--line2,#ffffff22));background:var(--surface,var(--card,#141416));box-shadow:0 40px 100px -20px #000,0 1px 0 #ffffff12 inset;overflow:hidden;font:15px/1.4 var(--font,system-ui);color:var(--text,var(--ink,#f2f1ee))}
  @media (prefers-reduced-motion:no-preference){.eco-pal{animation:eco-in .2s cubic-bezier(.2,.8,.2,1)}@keyframes eco-in{from{opacity:0;transform:translateY(-6px) scale(.985)}}}
  .eco-pal input{all:unset;box-sizing:border-box;width:100%;padding:18px 20px;font-size:1.05rem;border-bottom:1px solid var(--line,#ffffff12)}
  .eco-pal input::placeholder{color:var(--faint,#6f6e6c)}
  .eco-list{overflow:auto;padding:6px}
  .eco-g{padding:10px 12px 4px;font:650 .66rem var(--font,system-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--faint,#6f6e6c)}
  .eco-it{display:flex;align-items:center;gap:12px;padding:9px 12px;border-radius:10px;color:inherit;text-decoration:none;cursor:pointer}
  .eco-it .ic{display:grid;place-items:center;width:32px;height:32px;border-radius:9px;background:var(--surface-2,var(--soft,#1b1b1e));border:1px solid var(--line,#ffffff12);color:var(--muted,var(--mute,#a3a2a0));flex:none}
  .eco-it b{font-weight:600;display:block}.eco-it small{color:var(--muted,var(--mute,#a3a2a0));font-size:.8rem}
  .eco-it .here{margin-left:auto;font-size:.72rem;color:var(--faint,#6f6e6c)}
  .eco-it[aria-selected=true]{background:var(--surface-2,var(--soft,#1b1b1e))}
  .eco-it[aria-selected=true] .ic{color:var(--accent,#d6d6d8);border-color:color-mix(in srgb,var(--accent,#d6d6d8) 40%,transparent)}
  .eco-foot{display:flex;gap:14px;padding:10px 16px;border-top:1px solid var(--line,#ffffff12);font-size:.74rem;color:var(--faint,#6f6e6c)}
  .eco-foot kbd{font:600 .7rem var(--mono,monospace);border:1px solid var(--line,#ffffff12);border-radius:5px;padding:0 5px;margin-right:4px}
  .eco-none{padding:26px;text-align:center;color:var(--muted,var(--mute,#a3a2a0))}`;
  css.textContent += `
  .eco-mobile{display:none}
  @media(max-width:760px){
    .eco-ov{padding:max(12px,env(safe-area-inset-top)) 0 0;place-items:end center}
    .eco-pal{width:100%;height:90dvh;max-height:100%;border-radius:24px 24px 0 0;padding-bottom:env(safe-area-inset-bottom);box-sizing:border-box}
    .eco-mobile{display:flex;align-items:center;justify-content:space-between;padding:8px 18px 0;font-weight:650}
    .eco-mobile button{background:transparent;color:inherit;min-height:44px;border:0;font:inherit}
    .eco-pal .eco-foot{display:none}
    .eco-list{overscroll-behavior:contain;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;padding:12px}
    .eco-g,.eco-none,.eco-it:not(.eco-app){grid-column:1/-1}
    .eco-it{min-height:44px;box-sizing:border-box;overflow-wrap:anywhere}
    .eco-it.eco-app{flex-direction:column;align-items:flex-start;gap:6px;padding:14px;border:1px solid var(--line,#8884);border-radius:16px}
    .eco-app .here{margin:0}
    .eco-app small{display:block;margin-top:3px}
    .eco-fab{min-height:44px}
    #tabbar.igbar button{min-width:0;padding-inline:0}
    #tabbar.igbar button span:not(.ig-av){font-size:10px}
  }
  .eco-net{position:fixed;z-index:9800;top:calc(8px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);width:max-content;max-width:94vw;background:#232326;color:white;border:1px solid #ffffff33;border-radius:20px;box-shadow:0 6px 24px #0004;font:600 13px system-ui;padding:0 14px;min-height:44px}
  .eco-net[hidden]{display:none}`;
  // Ría · navegación y estados comunes a todas las aplicaciones.
  css.textContent += `
  @media screen {
    :root{--ria-tone:color-mix(in srgb,#ffac7e 75%,var(--accent,#ddd));--ria-fill:color-mix(in srgb,var(--ria-tone) 11%,transparent)}
    html:not(.mk2):has(.sidenav){--ria-tone:var(--accent)}
    body #app-links.app-links{
      border:0;background:transparent;box-shadow:none;padding:4px 0;
      border-radius:0;gap:3px;scroll-padding:12px;scroll-snap-type:x proximity
    }
    body #app-links.app-links a{
      font-size:13px;font-weight:550;letter-spacing:-.01em;min-height:34px;
      border-radius:10px;padding:6px 10px;box-sizing:border-box;scroll-snap-align:start
    }
    body #app-links.app-links a[aria-current],.marco .marco-nav a[aria-current],#side .nav.on,
    html.mk2 .sidenav .dr-tabs button.on,.eco-pal .eco-it.sel{
      color:var(--ria-tone)!important;background:var(--ria-fill)!important;
      box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ria-tone) 16%,transparent)!important
    }
    body #app-links a[aria-current] svg,#side .nav.on svg,.marco-nav a[aria-current] svg,
    html.mk2 .sidenav summary.on svg,.eco-pal .eco-app svg{color:var(--ria-tone)!important;stroke:currentColor}
    html.mk2 body .sidenav,#side,.marco .marco-side{
      background:linear-gradient(160deg,#191920,#101116 55%)!important;
      border-right:1px solid #ffffff0f
    }
    html.mk2 .sidenav .dr-me{background:transparent!important;border-color:transparent!important}
    html.mk2 .sidenav .dr-me:hover,html.mk2 .sidenav summary.on{background:#ffffff08!important}
    .marco .marco-head h1,#main .top h1,.caja h1,.wrap #ptitle{letter-spacing:-.04em;font-weight:680}
    .marco .marco-head .eyebrow,#side .navl,.caja .eyebrow{letter-spacing:.11em;font-size:11px;font-weight:650}
    .marco .mk-card,#main .card,.caja .card,html.mk2 .wrap .card{
      border-radius:16px;box-shadow:inset 0 1px #ffffff06,0 6px 18px #00000012
    }
    #main .stat .n,.caja .stat .n{font-variant-numeric:tabular-nums;letter-spacing:-.045em;font-size:30px}
    .marco .mk-card h2,#main .overview-panel h2,.caja .card h2{letter-spacing:-.025em}
    .eco-ov .eco-pal,dialog[open]{border:1px solid #ffffff24;box-shadow:0 24px 90px #0009}
    .eco-pal .eco-g{letter-spacing:.12em;font-size:11px}
    body :is(button,a,summary,input,textarea,select):focus-visible{outline:2px solid var(--ria-tone)!important;outline-offset:2px}
    @media(max-width:760px){body #app-links.app-links a{min-height:42px}}
    @media(prefers-reduced-motion:reduce){
      body :is(button,a,.card,.eco-pal,.alb-cover){transition:none!important;animation:none!important}
    }
  }`;
  document.head.append(css);

  function links() {
    const bar = document.querySelector("#app-links");
    if (!bar || bar.dataset.eco) return;
    bar.dataset.eco = "1";
    bar.classList.add("app-links");
    for (const a of APPS.filter(x => !x.href.includes("://"))) {
      const el = document.createElement("a");
      el.href = a.href;
      el.innerHTML = svg(a.i) + esc(a.t);
      if (a === here) el.setAttribute("aria-current", "page");
      bar.append(el);
    }
  }

  let ov, input, list, sel = 0, items = [];
  function build() {
    ov = document.createElement("div");
    ov.className = "eco-ov"; ov.hidden = true;
    ov.innerHTML = `<div class="eco-pal" role="dialog" aria-modal="true" aria-label="Ir a…">
      <div class="eco-mobile"><span>Makoy · Apps y secciones</span><button type="button">Cerrar</button></div>
      <input type="text" placeholder="Ir a una app, sección o acción…" aria-label="Buscar" autocomplete="off" spellcheck="false">
      <div class="eco-list" role="listbox"></div>
      <div class="eco-foot"><span><kbd>↑↓</kbd>moverse</span><span><kbd>↵</kbd>abrir</span><span><kbd>esc</kbd>cerrar</span><span style="margin-left:auto">Makoy Corp</span></div></div>`;
    document.body.append(ov);
    ov.querySelector(".eco-mobile button").onclick = close;
    input = ov.querySelector("input"); list = ov.querySelector(".eco-list");
    ov.addEventListener("click", e => { if (e.target === ov) close(); });
    input.addEventListener("input", () => { sel = 0; render(); });
    input.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); paint(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); paint(); e.preventDefault(); }
      else if (e.key === "Enter") { go(items[sel]); e.preventDefault(); }
      else if (e.key === "Escape") close();
    });
  }
  const norm = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  function render() {
    const q = norm(input.value.trim());
    const apps = APPS.map(a => ({...a, g: "Apps · " + a.g}));
    const all = mobile() ? [...apps.sort((a,b) => a.g.localeCompare(b.g)), ...sections, ...extra, ...vivas] : [...vivas, ...apps, ...extra];
    items = all.filter(x => !q || norm(`${x.t} ${x.d || ""} ${x.g || ""}`).includes(q));
    if (!items.length) { list.innerHTML = `<div class="eco-none">Nada con «${esc(input.value)}»</div>`; return; }
    let g = null, html = "";
    items.forEach((x, n) => {
      if (x.g !== g) { g = x.g; html += `<div class="eco-g">${esc(g || "Acciones")}</div>`; }
      html += `<a class="eco-it ${x.id ? "eco-app" : ""}" role="option" data-n="${n}" ${x.href ? `href="${esc(x.href)}"` : ""}>
        <span class="ic">${svg(x.i || "M5 12h14M13 6l6 6-6 6")}</span><span><b>${esc(x.t)}</b>${x.d ? `<small>${esc(x.d)}</small>` : ""}</span>
        ${x.pct != null ? `<span class="pct">${x.pct}%</span>` : ""}${x === here || (x.id && here && x.id === here.id) ? '<span class="here">Estás aquí</span>' : ""}</a>`;
    });
    list.innerHTML = html;
    list.querySelectorAll(".eco-it").forEach(el => {
      el.addEventListener("mousemove", () => { sel = +el.dataset.n; paint(); });
      el.addEventListener("click", e => { e.preventDefault(); go(items[+el.dataset.n]); });
    });
    paint();
  }
  function paint() {
    list.querySelectorAll(".eco-it").forEach(el => el.setAttribute("aria-selected", String(+el.dataset.n === sel)));
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({block: "nearest"});
  }
  function go(x) {
    if (!x) return;
    close();
    if (x.run) return x.run();
    if (x.href) location.href = x.href;
  }
  const mobile = () => matchMedia("(max-width:760px)").matches;
  let sections = [];
  function open(entries) {
    sections = Array.isArray(entries) ? entries : [];
    if (!ov) build();
    ov.hidden = false; input.value = ""; sel = 0; render();
    requestAnimationFrame(() => mobile() ? ov.querySelector(".eco-mobile button").focus() : input.focus());
  }
  function close() { if (ov) ov.hidden = true; }

  function fab() {
    if (document.querySelector(".eco-fab")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "eco-fab"; b.setAttribute("aria-label", "Abrir apps de Makoy");
    b.innerHTML = `<span class="dot"></span>Apps <span class="vivo" title="Tareas de IA en marcha"></span><kbd>⌘K</kbd>`;
    b.addEventListener("click", open);
    document.body.append(b);
  }

  document.addEventListener("keydown", e => {
    if (document.body?.hasAttribute("data-eco-sin-atajo")) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault(); ov && !ov.hidden ? close() : open();
    }
  });
  window.MakoyEco = {apps: APPS, open, close, add(list) { for (const x of list || []) extra.push({g: here ? here.t : "Acciones", ...x}); }};
  // Estado en vivo: tareas de las IAs (Sede, ChatGPT, Claude…) en el botón y en la paleta
  let vivas = [];
  async function vivo() {
    if (document.hidden || ["friend"].includes(window.ME?.role)) return;
    try {
      const r = await fetch("/api/actividad", {cache: "no-store"});
      if (!r.ok) return;
      const d = await r.json();
      vivas = (d.motores || []).flatMap(m => (m.tareas || []).filter(t => t.titulo !== "Sesión de Claude Code").map(t => ({
        t: t.titulo, d: `${m.nombre}${t.origen ? " · " + t.origen : ""}${t.restante ? ` · faltan ${Math.ceil(t.restante / 60)} min` : ""}`,
        g: "En curso", href: "/actividad", pct: t.progreso, i: "M22 12h-4l-3 9L9 3l-3 9H2"})));
      const f = document.querySelector(".eco-fab");
      if (f) { f.classList.toggle("trabajando", vivas.length > 0); f.querySelector(".vivo").textContent = vivas.length || ""; }
    } catch {}
  }
  function connection() {
    const notice = document.createElement("button");
    notice.className = "eco-net";
    notice.hidden = true;
    notice.setAttribute("aria-live", "polite");
    document.body.append(notice);
    let timer, pending, failures = 0;
    async function check() {
      clearTimeout(timer);
      pending?.abort();
      if (document.hidden) return;
      const controller = pending = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      let delay = 30000;
      try {
        const response = await fetch("/api/me", {cache:"no-store", signal:controller.signal});
        if (pending !== controller) return;
        if ([401,403].includes(response.status) || response.redirected) {
          notice.textContent = "Revisa tu sesión · Entrar";
          notice.onclick = () => location.assign("/");
          notice.hidden = false;
          return;
        }
        if (!response.ok || !(await response.json()).role) throw Error();
        if (pending !== controller) return;
        failures = 0;
        notice.hidden = true;
      } catch {
        if (pending !== controller) return;
        notice.hidden = false;
        notice.textContent = "Sin conexión con Makoy · Reintentar";
        notice.onclick = check;
        delay = Math.min(30000, 2000 * 2 ** Math.min(failures++, 4));
      } finally {
        clearTimeout(timeout);
        if (pending === controller && !document.hidden) timer = setTimeout(check, delay);
      }
    }
    for (const event of ["online","offline","pageshow"]) window.addEventListener(event, check);
    document.addEventListener("visibilitychange", check);
    check();
  }
  const start = () => { if (mobile()) connection(); links(); fab(); vivo(); setInterval(vivo, 20000); document.addEventListener("visibilitychange", vivo); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})();
