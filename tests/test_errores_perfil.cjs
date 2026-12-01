/* Pruebas de los scripts reales, con DOM mínimo y respuestas HTTP simuladas.
 * Ejecutar: node tests/test_errores_perfil.cjs
 * No conecta con Makoy ni modifica perfiles reales.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {test} = require("node:test");

function setup({loadError = false, saveError = true} = {}) {
  const nodes = new Map(), calls = [], messages = [];
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: selector.slice(1), checked: true, disabled: false, textContent: "", innerHTML: "",
      dataset: {edit: 1}, listeners: {},
      addEventListener(event, callback) { this.listeners[event] = callback; },
      querySelector: node, querySelectorAll: () => [], insertAdjacentHTML() {},
    });
    return nodes.get(selector);
  }
  const member = {id: "test-member", name: "Prueba"};
  const detail = "No se pueden leer los miembros. Los cambios en miembros están bloqueados.";
  const context = vm.createContext({
    MODULES: {}, ME: {...member, role: "friend"}, $: node,
    document: {addEventListener() {}, querySelector: node, querySelectorAll: () => []},
    addEventListener() {}, setTimeout() {}, setInterval() {}, navigator: {},
    Audio: class { addEventListener() {} },
    FormData, Blob, iaBtn: () => "", esc: value => String(value ?? ""),
    toast: message => messages.push(message),
    fetch: async (url, init = {}) => {
      calls.push({url, ...init});
      if ((init.method && init.method !== "GET") || (url === "/api/perfil" && loadError)) {
        return new Response(JSON.stringify(saveError || loadError ? {detail} : member),
          {status: saveError || loadError ? 503 : 200});
      }
      if (url === "/api/perfil") return new Response(JSON.stringify([member]));
      if (url === "/api/perfil/opciones") return new Response(JSON.stringify({roles: []}));
      throw new Error("Petición inesperada: " + url);
    },
  });
  context.window = context;
  for (const file of ["estudio.js", "social.js", "perfil.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context, {filename: file});
  }
  return {context, node, calls, messages};
}

test("503 al guardar: muestra el error, reactiva el botón y envía una sola vez", async () => {
  const {context, node, calls, messages} = setup();
  await context.MODULES.perfil(node("editor"));
  const button = node("#pfSave");
  await button.onclick({currentTarget: button});
  const writes = calls.filter(call => call.method === "PUT");
  assert.equal(writes.length, 1);
  const body = JSON.parse(writes[0].body);
  for (const field of ["bio", "artista", "ciudad", "generos", "equipo", "influencias", "colabora", "es_artista"])
    assert.ok(Object.hasOwn(body, field), "Falta el campo " + field);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "Guardar perfil");
  assert.ok(messages.some(message => message.startsWith("No se ha guardado:")));
  assert.ok(!messages.includes("Perfil guardado"));
});

test("503 al cargar: muestra el error y ofrece Reintentar", async () => {
  const {context, node} = setup({loadError: true});
  const box = node("profile");
  await context.renderProfile(box, "test-member", true);
  assert.match(box.innerHTML, /No se ha podido cargar el perfil/);
  assert.match(box.innerHTML, /Reintentar/);
  assert.doesNotMatch(box.innerHTML, /Este perfil ya no existe/);
  assert.equal(typeof node("#spRe").listeners.click, "function");
});

test("503 al subir foto: muestra el error sin anunciar foto actualizada", async () => {
  const {context, node, messages} = setup();
  await context.MODULES.perfil(node("editor"));
  await node("#pfFoto").onchange({target: {files: [new Blob(["test"], {type: "image/png"})]}});
  assert.ok(messages.some(message => message.startsWith("No se ha subido la foto:")));
  assert.ok(!messages.includes("Foto actualizada"));
});

test("guardado correcto: un único PUT con campos básicos y ampliados", async () => {
  const {context, node, calls, messages} = setup({saveError: false});
  await context.MODULES.perfil(node("editor"));
  let reloads = 0;
  context.MODULES.perfil = () => { reloads++; };
  const button = node("#pfSave");
  await button.onclick({currentTarget: button});
  assert.equal(calls.filter(call => call.method === "PUT").length, 1);
  assert.equal(reloads, 1);
  assert.deepEqual(messages, ["Perfil guardado"]);
});
