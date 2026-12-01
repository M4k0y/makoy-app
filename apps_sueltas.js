export const $ = (selector, root = document) => root.querySelector(selector);
export const esc = value => String(value ?? "").replace(/[&<>"\x27]/g, c =>
  ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "\x27": "&#39;"})[c]);

export async function api(path, body) {
  const options = {cache: "no-store"};
  if (body !== undefined) {
    Object.assign(options, {
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
    if (!(body instanceof FormData)) options.headers = {"Content-Type": "application/json"};
  }
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    const detail = typeof data?.detail === "string" ? data.detail : null;
    throw new Error(detail || (response.status === 401 || response.status === 403
      ? "Entra en Makoy con la cuenta de administrador."
      : `No se pudo completar la petición (${response.status}).`));
  }
  return data;
}

export const url = (path, params) => `${path}?${new URLSearchParams(params)}`;
export const status = (message, error = false) => {
  const box = $("#notice");
  box.textContent = message;
  box.classList.toggle("error", error);
};
export const problem = error => `<p class="error">${esc(error.message)}</p>`;
export const percent = (done, total) => total ? Math.max(0, Math.min(100, 100 * done / total)) : 0;
export function bytes(value) {
  let n = Number(value) || 0;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let unit = 0;
  while (n >= 1024 && unit < units.length - 1) {
    n /= 1024;
    unit++;
  }
  return `${n.toLocaleString("es-ES", {maximumFractionDigits: 1})} ${units[unit]}`;
}
