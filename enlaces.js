(() => {
  const container = document.querySelector("[data-enlace-movil]");
  if (!container) return;

  const style = document.createElement("style");
  style.textContent = `
    .enlace-movil > summary { cursor: pointer; padding-block: 4px; }
    .enlace-movil-panel { max-width: 100%; font: .9rem/1.5 system-ui; }
    .enlace-movil-panel img { display: block; width: 176px; height: 176px; margin-block: .75rem; background: white; padding: 8px; }
    .enlace-movil-panel input { display: block; box-sizing: border-box; width: min(100%, 27rem); font: inherit; margin-block: .5rem; }
    .enlace-movil-panel button { font: inherit; cursor: pointer; }
    #app-links > .enlace-movil { flex-basis: 100%; }
  `;
  document.head.append(style);

  const panel = document.createElement("div");
  panel.className = "enlace-movil-panel";
  const note = document.createElement("p");
  note.textContent = "Necesita la app Tailscale activa en el móvil (funciona con datos móviles, sin estar en tu wifi)";
  const content = document.createElement("div");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  panel.append(note, content, status);

  async function load() {
    content.replaceChildren();
    status.textContent = "Buscando el enlace…";
    try {
      const response = await fetch("/api/enlaces", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const links = await response.json();
      const { nombre, url } = links[container.dataset.enlaceMovil];
      if (!url) {
        status.textContent = "Conecta Tailscale en el Mac para obtener el enlace.";
        return;
      }

      const field = document.createElement("input");
      field.type = "text";
      field.readOnly = true;
      field.value = url;
      field.setAttribute("aria-label", `Enlace de ${nombre} para el móvil`);
      const copy = document.createElement("button");
      copy.type = "button";
      copy.textContent = "Copiar enlace";
      copy.addEventListener("click", async () => {
        try {
          if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
          else {
            field.focus();
            field.select();
            if (!document.execCommand("copy")) throw new Error();
          }
          status.textContent = "Enlace copiado.";
        } catch {
          field.focus();
          field.select();
          status.textContent = "El enlace está seleccionado para copiarlo manualmente.";
        }
      });

      const qr = document.createElement("img");
      qr.src = "/api/qr?data=" + encodeURIComponent(url);
      qr.alt = `QR para abrir ${nombre} en el móvil`;
      qr.addEventListener("error", () => {
        status.textContent = "No se pudo cargar el QR.";
      });
      content.append(field, copy, qr);
      status.textContent = "";
    } catch {
      status.textContent = "No se pudo obtener el enlace para el móvil.";
    }
  }

  if (container.id === "enlace-movil") {
    container.append(panel);
    load();
  } else {
    const details = document.createElement("details");
    details.className = "enlace-movil";
    const summary = document.createElement("summary");
    summary.textContent = "Abrir en el móvil…";
    details.append(summary, panel);
    container.append(details);
    details.addEventListener("toggle", () => {
      if (details.open) load();
    });
  }
})();
