const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../player.js'), 'utf8');
const method = source.slice(source.indexOf('  async comentarios(t)'), source.indexOf('  /* letra manual'));
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return {promise, resolve}; };

function harness(api) {
  const go = {}, textarea = {value: '', focus() {}}, send = {disabled: false};
  const modal = {querySelector: sel => sel === '#cmT' ? textarea : send, remove() { this.removed = true; }};
  const jump = {dataset: {t: '7'}};
  const box = {hidden: true, innerHTML: '', querySelector: () => go, querySelectorAll: () => [jump]};
  let currentBox = box;
  const notices = [];
  const context = {esApi: api, $: () => currentBox, modal: () => modal,
    esc: text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    fmtT: t => String(t), toast: msg => notices.push(msg), setTimeout: () => {}};
  const player = vm.runInNewContext(`({${method}})`, context);
  const track = {pid: 'demo', name: 'tema.wav', title: 'Ficticio'};
  Object.assign(player, {_cmDraft: {}, a: {currentTime: 17.8, duration: 180}, q: [track], i: 0});
  return {player, track, box, go, textarea, send, modal, jump, notices, replaceBox() { currentBox = {}; }};
}

test('filtra comentarios por tema, ordena minutos y escapa texto', async () => {
  const h = harness(async () => ({comments: [
    {track: 'otro.wav', text: 'No mostrar', name: 'Otro', t: 1},
    {track: 'tema.wav', text: '<script>ficticio</script>', name: '<autor>', t: 30},
    {track: 'tema.wav', text: 'Primero', name: 'Persona', t: 7},
  ]}));
  await h.player.comentarios(h.track);
  assert.equal(h.box.hidden, false);
  assert.ok(!h.box.innerHTML.includes('No mostrar'));
  assert.ok(!h.box.innerHTML.includes('<script>'));
  assert.ok(h.box.innerHTML.includes('&lt;script&gt;'));
  assert.ok(h.box.innerHTML.indexOf('Primero') < h.box.innerHTML.indexOf('&lt;script&gt;'));
  h.jump.onclick();
  assert.equal(h.player.a.currentTime, 7);
});

test('captura tema y minuto al abrir; doble toque envía una sola vez aunque cambie la pista', async () => {
  const pending = deferred(), sent = [];
  const h = harness(async (url, options) => {
    if (!options) return {comments: []};
    sent.push({url, body: JSON.parse(JSON.stringify(options.body))});
    await pending.promise;
  });
  await h.player.comentarios(h.track);
  h.go.onclick();
  h.textarea.value = 'Opinión ficticia'; h.textarea.oninput();
  h.player.q = [{pid: 'otro', name: 'otro.wav'}]; h.player.a.currentTime = 99;
  const first = h.send.onclick({currentTarget: h.send});
  await h.send.onclick({currentTarget: h.send});
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], {url: '/api/estudio/projects/demo/comments', body: {text: 'Opinión ficticia', track: 'tema.wav', t: 17}});
  pending.resolve(); await first;
  assert.equal(h.modal.removed, true);
  assert.equal(h.player._cmDraft['demo|tema.wav'], undefined);
  assert.equal(h.player.a.currentTime, 99);
});

test('fallo conserva borrador y permite reintentar sin anunciar éxito prematuro', async () => {
  let attempts = 0;
  const h = harness(async (url, options) => {
    if (!options) return {comments: []};
    if (++attempts === 1) throw new Error('Fallo ficticio');
  });
  await h.player.comentarios(h.track); h.go.onclick();
  h.textarea.value = 'Borrador ficticio'; h.textarea.oninput();
  await h.send.onclick({currentTarget: h.send});
  assert.equal(h.send.disabled, false);
  assert.equal(h.modal.removed, undefined);
  assert.equal(h.player._cmDraft['demo|tema.wav'], 'Borrador ficticio');
  assert.match(h.notices[0], /No se ha enviado/);
  await h.send.onclick({currentTarget: h.send});
  assert.equal(attempts, 2);
  assert.equal(h.modal.removed, true);
  assert.equal(h.player._cmDraft['demo|tema.wav'], undefined);
});

test('respuesta tardía no rellena la vista de otra pista; acceso denegado oculta el bloque', async () => {
  const pending = deferred();
  const h = harness(() => pending.promise);
  const call = h.player.comentarios(h.track);
  h.replaceBox(); pending.resolve({comments: []}); await call;
  assert.equal(h.box.innerHTML, '');
  const denied = harness(async () => { throw new Error('Sin permiso'); });
  await denied.player.comentarios(denied.track);
  assert.equal(denied.box.hidden, true);
});
