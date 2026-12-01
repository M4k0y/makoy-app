/* Notificaciones: activar en este iPhone y elegir cuáles llegan */
const b64u = s => { const p = "=".repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});
navigator.serviceWorker?.addEventListener("message", e => { const u = e.data?.go; if (u && u.includes("#")) go(u.split("#")[1]); });
if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});

async function pushEnable() {
  if (location.protocol !== "https:") return toast("Abre Makoy desde la dirección https://…ts.net para activar avisos");
  if (/iPhone|iPad/.test(navigator.userAgent) && !standalone()) return toast("En iPhone primero añade Makoy a la pantalla de inicio y ábrela desde el icono");
  if (!("PushManager" in window)) return toast("Este dispositivo no admite avisos (necesitas iOS 16.4 o posterior)");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return toast("No has dado permiso. Puedes activarlo en Ajustes › Notificaciones › Makoy");
  const cfg = await esApi("/api/push/config"), reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64u(cfg.key)});
  await esApi("/api/push/sub", {method: "POST", body: {sub: sub.toJSON()}});
  toast("Avisos activados en este dispositivo"); return true;
}

async function notifSettings(box) {
  const cfg = await esApi("/api/push/config"), p = cfg.prefs;
  let active = false; try { active = !!(await (await navigator.serviceWorker?.ready)?.pushManager.getSubscription()); } catch {}
  box.innerHTML = `<div class="card"><h3 style="margin:0">Notificaciones</h3>
    <p class="meta" style="margin:6px 0 12px">${active ? "Activadas en este dispositivo." : "Desactivadas en este dispositivo."} ${cfg.devices ? `(${cfg.devices} dispositivo${cfg.devices > 1 ? "s" : ""} con avisos)` : ""}</p>
    <div class="actions" style="margin-top:0">${active ? `<button class="ghost" id="nfTest">Enviar una de prueba</button><button class="ghost" id="nfOff">Desactivar aquí</button>` : `<button id="nfOn">Activar notificaciones</button>`}</div>
    <div class="list" style="margin-top:14px">${Object.entries(cfg.kinds).map(([k, l]) => `<label class="lrow"><span class="grow">${l}</span><input type="checkbox" class="sw" data-k="${k}" ${p[k] ? "checked" : ""}></label>`).join("")}
      <label class="lrow"><span class="grow">No molestar por la noche<br><small>Sin avisos de ${p.quiet_from} a ${p.quiet_to}</small></span><input type="checkbox" class="sw" data-k="quiet" ${p.quiet ? "checked" : ""}></label></div>
    <div class="form"><label>Silencio desde<input type="time" id="nfA" value="${p.quiet_from}"></label><label>hasta<input type="time" id="nfB" value="${p.quiet_to}"></label></div>
    <p class="hint">Los avisos parecidos se agrupan en uno y hay un máximo por hora, para que no sea pesado.</p></div>`;
  box.querySelector("#nfOn")?.addEventListener("click", async () => { if (await pushEnable()) notifSettings(box); });
  box.querySelector("#nfTest")?.addEventListener("click", async () => { await esApi("/api/push/test", {method: "POST"}); toast("Enviada: debería llegarte en un segundo"); });
  box.querySelector("#nfOff")?.addEventListener("click", async () => { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); await s?.unsubscribe(); await esApi("/api/push/sub", {method: "DELETE"}); notifSettings(box); });
  box.querySelectorAll(".sw").forEach(c => c.onchange = () => esApi("/api/push/prefs", {method: "PUT", body: {[c.dataset.k]: c.checked}}));
  ["#nfA", "#nfB"].forEach((s, i) => box.querySelector(s).onchange = e => esApi("/api/push/prefs", {method: "PUT", body: {[i ? "quiet_to" : "quiet_from"]: e.target.value}}));
}

/* aparece en Mi perfil (miembros y Álvaro) */
document.addEventListener("tab", e => { if (e.detail !== "perfil") return;
  setTimeout(() => { const el = $("#tab-perfil"); if (!el || el.querySelector("#notifBox")) return;
    const b = document.createElement("div"); b.id = "notifBox"; b.style.marginTop = "14px"; el.appendChild(b); notifSettings(b); }, 700); });
/* recordatorio suave la primera vez que se abre la app instalada */
setTimeout(async () => { if (!standalone() || localStorage.getItem("nfAsked") || location.protocol !== "https:") return;
  try { if (await (await navigator.serviceWorker.ready).pushManager.getSubscription()) return; } catch { return; }
  localStorage.setItem("nfAsked", 1);
  const m = modal(`<h3 style="margin:0">¿Activar avisos?</h3><p class="meta">Te avisamos de mensajes, encargos, temas nuevos y Jams. Tú eliges cuáles en Lylium › Mi perfil.</p>
    <div class="actions"><button id="nfY">Activar</button><button class="ghost" id="nfN">Ahora no</button></div>`);
  m.querySelector("#nfY").onclick = async () => { m.remove(); await pushEnable(); }; m.querySelector("#nfN").onclick = () => m.remove();
}, 4000);
