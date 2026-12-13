/* Compatibilidad: las páginas que aún cargan app_links.js reciben el Ecosistema común (eco.js). */
(() => {
  if (window.MakoyEco || document.querySelector('script[src^="/eco.js"]')) return;
  const s = document.createElement("script");
  s.src = "/eco.js";
  document.head.append(s);
})();
