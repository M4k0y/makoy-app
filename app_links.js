(() => {
  const bar = document.querySelector("#app-links");
  if (!bar) return;

  const links = [["Makoy", "/"], ["Sede", "/sede"], ["Arena", "/app/juegos"], ["Bóveda", "/app/archivos"], ["Caja", "/app/caja"]];
  if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) && /Macintosh/.test(navigator.userAgent)) {
    links.push(["Dev Hub", "devhub://"]);
  }

  for (const [label, href] of links) {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = label;
    if (location.pathname === href) link.setAttribute("aria-current", "page");
    bar.append(link);
  }

  const style = document.createElement("style");
  style.textContent = `
    .app-links:not([hidden]){display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:0;margin:0 0 14px;border:0;font:500 .82rem system-ui;color:var(--mute,var(--muted,currentColor))}
    .app-links a{color:inherit;text-decoration:none;padding-block:4px}
    .app-links a+a::before{content:"·";display:inline-block;margin-inline-end:10px;opacity:.65}
    .app-links a:hover,.app-links a:focus-visible{text-decoration:underline}
    .app-links a[aria-current]{color:var(--ink,var(--text,currentColor));font-weight:700}
  `;
  document.head.append(style);
})();
