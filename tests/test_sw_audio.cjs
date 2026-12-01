const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');

function worker({data = '0123456789', cached = true} = {}) {
  const handlers = [];
  const requests = [];
  const ctx = {
    self: {addEventListener(name, fn) { if (name === 'fetch') handlers.push(fn); }},
    URL, Response, location: {origin: 'https://makoy.invalid'},
    caches: {open: async () => ({match: async () => cached
      ? new Response(data, {headers: {'content-type': 'audio/mp4'}}) : undefined})},
    fetch: async req => { requests.push(req); return new Response('red ficticia'); }
  };
  vm.runInNewContext(source, ctx, {filename: 'sw.js'});
  return {
    requests,
    async get(range, fmt = 'aac', origin = 'https://makoy.invalid') {
      let result;
      handlers[0]({
        request: new Request(origin + '/estudio-files/demo/tema.wav?fmt=' + fmt,
          {headers: range ? {range} : {}}),
        respondWith(promise) { result = promise; }
      });
      return result;
    }
  };
}

for (const [label, range, text, contentRange] of [
  ['fragmento normal', 'bytes=2-4', '234', 'bytes 2-4/10'],
  ['últimos bytes', 'bytes=-4', '6789', 'bytes 6-9/10'],
  ['hasta el final', 'bytes=7-', '789', 'bytes 7-9/10'],
  ['final fuera de límite', 'bytes=8-999', '89', 'bytes 8-9/10'],
  ['sufijo mayor que archivo', 'bytes=-999', '0123456789', 'bytes 0-9/10']
]) {
  test('audio sin conexión: ' + label, async () => {
    const w = worker();
    for (const fmt of ['aac', 'mp3']) {
      const r = await w.get(range, fmt);
      assert.equal(r.status, 206);
      assert.equal(r.headers.get('content-range'), contentRange);
      assert.equal(r.headers.get('content-length'), String(text.length));
      assert.equal(r.headers.get('accept-ranges'), 'bytes');
      assert.equal(await r.text(), text);
    }
    assert.equal(w.requests.length, 0);
  });
}

test('audio sin conexión: rangos imposibles responden 416', async () => {
  for (const range of ['bytes=10-', 'bytes=99-100', 'bytes=8-2', 'bytes=-0']) {
    const r = await worker().get(range);
    assert.equal(r.status, 416, range);
    assert.equal(r.headers.get('content-range'), 'bytes */10');
    assert.equal(await r.text(), '');
  }
  const r = await worker({data: ''}).get('bytes=0-');
  assert.equal(r.status, 416);
  assert.equal(r.headers.get('content-range'), 'bytes */0');
});

test('audio sin conexión: sin rango o rango no admitido devuelve archivo completo', async () => {
  for (const range of [undefined, 'bytes=0-1,5-6', 'bytes=-', 'no-es-un-rango']) {
    const r = await worker().get(range);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '0123456789');
  }
});

test('audio no descargado: conserva la petición de red y su rango', async () => {
  const w = worker({cached: false});
  const r = await w.get('bytes=-4');
  assert.equal(await r.text(), 'red ficticia');
  assert.equal(w.requests.length, 1);
  assert.equal(w.requests[0].headers.get('range'), 'bytes=-4');
});

test('audio externo no se sustituye por la caché local de Makoy', async () => {
  const w = worker();
  for (const fmt of ['aac', 'mp3']) {
    assert.equal(await w.get('bytes=-4', fmt, 'https://externo.invalid'), undefined);
  }
  assert.equal(w.requests.length, 0, 'el navegador debe gestionar la petición no interceptada');
});
