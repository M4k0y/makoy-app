/* Makoy Corp · Ecosistema: lo que une todas las apps.
   - Rellena <nav id="app-links"> (si la página lo tiene) con el selector de apps.
   - ⌘K / Ctrl+K abre la paleta: saltar a cualquier app o sección y lanzar acciones.
   - Botón flotante «Apps» (oculto con <body data-eco-sin-boton> o en móvil si la app tiene barra propia).
   Cada app puede añadir sus secciones/acciones: window.MakoyEco.add([{t:"Agenda", g:"Clientes", href:"/app/clientes#agenda"}, {t:"Buscar", run(){…}}]).
   Contrato en REDISENO.md. Sustituye a app_links.js (que ahora solo carga este archivo). */
(() => {
  if (window.MakoyEco) return;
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
  const extra = [];
  const here = APPS.filter(a => a.href !== "/" ? location.pathname.startsWith(a.href) : location.pathname === "/")[0];
  const svg = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c]);

  const css = document.createElement("style");
  css.textContent = `
  .app-links:not([hidden]){display:flex;flex-wrap:wrap;gap:2px;padding:3px;margin:0 0 16px;border:1px solid var(--line,#ffffff12);border-radius:12px;background:var(--surface,#141416);width:max-content;max-width:100%;font:550 .8rem var(--font,system-ui)}
  .app-links a{display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:9px;color:var(--muted,#a3a2a0);text-decoration:none;transition:background .15s,color .15s}
  .app-links a svg{width:15px;height:15px}
  .app-links a:hover{color:var(--text,#f2f1ee);background:var(--surface-2,#1b1b1e)}
  .app-links a[aria-current]{color:var(--text,#f2f1ee);background:var(--surface-3,#242427);box-shadow:inset 0 0 0 1px var(--line-strong,#ffffff22)}
  .app-links a[aria-current] svg{color:var(--accent,#ff7a45)}
  .eco-fab{position:fixed;z-index:9000;right:max(16px,env(safe-area-inset-right));bottom:calc(16px + env(safe-area-inset-bottom));display:flex;align-items:center;gap:8px;height:40px;padding:0 14px 0 12px;border-radius:99px;border:1px solid var(--line-strong,#ffffff22);background:var(--glass,rgba(20,20,22,.8));-webkit-backdrop-filter:blur(18px) saturate(170%);backdrop-filter:blur(18px) saturate(170%);color:var(--text,#f2f1ee);font:600 .82rem var(--font,system-ui);box-shadow:0 14px 34px -14px #000;cursor:pointer}
  .eco-fab kbd{font:600 .7rem var(--mono,monospace);color:var(--faint,#6f6e6c);border:1px solid var(--line,#ffffff12);border-radius:5px;padding:1px 5px;background:none}
  .eco-fab .dot{width:8px;height:8px;border-radius:3px;background:var(--grad,#ff7a45)}
  @media (max-width:760px){.eco-fab kbd{display:none}body[data-eco-movil-oculto] .eco-fab{display:none}}
  body[data-eco-sin-boton] .eco-fab{display:none}
  .eco-ov{position:fixed;inset:0;z-index:9500;display:grid;place-items:start center;padding:12vh 14px 14px;background:rgba(0,0,0,.5);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
  .eco-ov[hidden]{display:none}
  .eco-pal{width:min(620px,100%);max-height:70vh;display:flex;flex-direction:column;border-radius:18px;border:1px solid var(--line-strong,#ffffff22);background:var(--surface,#141416);box-shadow:0 40px 100px -20px #000,0 1px 0 #ffffff12 inset;overflow:hidden;font:15px/1.4 var(--font,system-ui);color:var(--text,#f2f1ee)}
  @media (prefers-reduced-motion:no-preference){.eco-pal{animation:eco-in .2s cubic-bezier(.2,.8,.2,1)}@keyframes eco-in{from{opacity:0;transform:translateY(-6px) scale(.985)}}}
  .eco-pal input{all:unset;box-sizing:border-box;width:100%;padding:18px 20px;font-size:1.05rem;border-bottom:1px solid var(--line,#ffffff12)}
  .eco-pal input::placeholder{color:var(--faint,#6f6e6c)}
  .eco-list{overflow:auto;padding:6px}
  .eco-g{padding:10px 12px 4px;font:650 .66rem var(--font,system-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--faint,#6f6e6c)}
  .eco-it{display:flex;align-items:center;gap:12px;padding:9px 12px;border-radius:10px;color:inherit;text-decoration:none;cursor:pointer}
  .eco-it .ic{display:grid;place-items:center;width:32px;height:32px;border-radius:9px;background:var(--surface-2,#1b1b1e);border:1px solid var(--line,#ffffff12);color:var(--muted,#a3a2a0);flex:none}
  .eco-it b{font-weight:600;display:block}.eco-it small{color:var(--muted,#a3a2a0);font-size:.8rem}
  .eco-it .here{margin-left:auto;font-size:.72rem;color:var(--faint,#6f6e6c)}
  .eco-it[aria-selected=true]{background:var(--surface-2,#1b1b1e)}
  .eco-it[aria-selected=true] .ic{color:var(--accent,#ff7a45);border-color:color-mix(in srgb,var(--accent,#ff7a45) 40%,transparent)}
  .eco-foot{display:flex;gap:14px;padding:10px 16px;border-top:1px solid var(--line,#ffffff12);font-size:.74rem;color:var(--faint,#6f6e6c)}
  .eco-foot kbd{font:600 .7rem var(--mono,monospace);border:1px solid var(--line,#ffffff12);border-radius:5px;padding:0 5px;margin-right:4px}
  .eco-none{padding:26px;text-align:center;color:var(--muted,#a3a2a0)}`;
  document.head.append(css);

  function links() {
    const bar = document.querySelector("#app-links");
    if (!bar || bar.dataset.eco) return;
    bar.dataset.eco = "1";
    bar.classList.add("app-links");
    for (const a of APPS.filter(x => x.g !== "Trabajo" || x.id === "sede")) {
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
      <input type="text" placeholder="Ir a una app, sección o acción…" aria-label="Buscar" autocomplete="off" spellcheck="false">
      <div class="eco-list" role="listbox"></div>
      <div class="eco-foot"><span><kbd>↑↓</kbd>moverse</span><span><kbd>↵</kbd>abrir</span><span><kbd>esc</kbd>cerrar</span><span style="margin-left:auto">Makoy Corp</span></div></div>`;
    document.body.append(ov);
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
    const all = [...APPS.map(a => ({...a, g: "Apps · " + a.g})), ...extra];
    items = all.filter(x => !q || norm(`${x.t} ${x.d || ""} ${x.g || ""}`).includes(q));
    if (!items.length) { list.innerHTML = `<div class="eco-none">Nada con «${esc(input.value)}»</div>`; return; }
    let g = null, html = "";
    items.forEach((x, n) => {
      if (x.g !== g) { g = x.g; html += `<div class="eco-g">${esc(g || "Acciones")}</div>`; }
      html += `<a class="eco-it" role="option" data-n="${n}" ${x.href ? `href="${esc(x.href)}"` : ""}>
        <span class="ic">${svg(x.i || "M5 12h14M13 6l6 6-6 6")}</span><span><b>${esc(x.t)}</b>${x.d ? `<small>${esc(x.d)}</small>` : ""}</span>
        ${x === here || (x.id && here && x.id === here.id) ? '<span class="here">Estás aquí</span>' : ""}</a>`;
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
  function open() {
    if (!ov) build();
    ov.hidden = false; input.value = ""; sel = 0; render();
    requestAnimationFrame(() => input.focus());
  }
  function close() { if (ov) ov.hidden = true; }

  function fab() {
    if (document.querySelector(".eco-fab")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "eco-fab"; b.setAttribute("aria-label", "Abrir apps de Makoy");
    b.innerHTML = `<span class="dot"></span>Apps <kbd>⌘K</kbd>`;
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
  const start = () => { links(); fab(); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})();
