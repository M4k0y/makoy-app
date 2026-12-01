const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function setup() {
  const timers = new Map(); let seq = 0;
  class Audio {
    constructor() { this.events = {}; this.paused = false; this.currentTime = 12; this.readyState = 1; this.src = 'original'; }
    addEventListener(name, fn) { (this.events[name] ||= []).push(fn); }
    emit(name) { for (const fn of this.events[name] || []) fn(); }
    play() { this.plays = (this.plays || 0) + 1; return this.reject ? Promise.reject(this.reject) : Promise.resolve(); }
    pause() { this.paused = true; this.emit('pause'); }
  }
  const nodes = new Map();
  for (const sel of ['#mini', '#fullp', '#mini small', '#fullp .fp-meta p', '#miniPP', '#fpPP']) {
    nodes.set(sel, { attrs: {}, classes: new Set(), textContent: '', setAttribute(k, v) { this.attrs[k] = v; }, classList: { toggle(k, on) { on ? nodes.get(sel).classes.add(k) : nodes.get(sel).classes.delete(k); } } });
  }
  const a = new Audio();
  const player = { a, q: [{pid: 'fake', name: 'demo.wav', title: 'Demo', sub: 'Artista ficticio'}], i: 0 };
  const ctx = vm.createContext({ Audio, Player2: player, navigator: {}, document: {}, window: {}, nowPost() {},
    $: s => nodes.get(s), fileHref: (pid, name, format) => `/fake/${pid}/${name}?format=${format}`,
    setTimeout: fn => { const id = ++seq; timers.set(id, fn); return id; }, clearTimeout: id => timers.delete(id),
    addEventListener() {}, BroadcastChannel: function() { throw Error('isolated'); },
  });
  vm.runInContext(fs.readFileSync('player.js', 'utf8'), ctx);
  return { player, a, nodes, timers, flush() { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); } };
}

test('waiting/stalled anuncian carga en ambas vistas; playing restaura artista y estado', () => {
  const {a, player, nodes} = setup();
  for (const event of ['waiting', 'stalled']) {
    a.emit(event);
    for (const sel of ['#mini', '#fullp']) { assert.ok(nodes.get(sel).classes.has('cargando')); assert.equal(nodes.get(sel).attrs['aria-busy'], 'true'); }
    assert.match(nodes.get('#mini small').textContent, /Cargando/);
    a.emit('playing');
    assert.equal(player.playbackState, 'ready');
    assert.equal(nodes.get('#fullp .fp-meta p').textContent, 'Artista ficticio');
    assert.equal(nodes.get('#mini').attrs['aria-busy'], 'false');
  }
});

test('dos reintentos y error persistente sin cambiar de pista; reproducción manual recupera', async () => {
  const {a, player, nodes} = setup();
  a.emit('error'); assert.match(a.src, /format=aac&r=/);
  a.emit('error'); assert.match(a.src, /format=mp3/);
  a.emit('error');
  assert.equal(player.playbackState, 'error');
  assert.match(nodes.get('#fullp .fp-meta p').textContent, /Pulsa reproducir/);
  assert.equal(player.i, 0);
  assert.equal(nodes.get('#miniPP').attrs['aria-label'], 'Reintentar reproducción');
  player.toggle(); await Promise.resolve();
  assert.equal(player.playbackState, 'loading'); assert.equal(a.plays, 1);
  a.emit('playing'); assert.equal(player.playbackState, 'ready');
});

test('URL externa fallida informa también; pausa cancela temporizador y carga', () => {
  const {a, player, timers, nodes} = setup();
  player.q[0].href = 'https://example.invalid/demo.mp3';
  a.emit('error'); assert.equal(player.playbackState, 'error');
  player.setPlaybackState('ready'); a.emit('waiting'); assert.equal(timers.size, 1);
  a.pause(); assert.equal(timers.size, 0); assert.equal(nodes.get('#mini').classes.has('cargando'), false);
});

test('cambiar tema cancela recuperación anterior y sus callbacks de metadatos', () => {
  const {a, player, timers} = setup();
  a.emit('waiting'); a.emit('error'); assert.equal(typeof a.onloadedmetadata, 'function');
  player.load({pid: 'new', name: 'otro.wav'});
  assert.equal(a.onloadedmetadata, null); assert.equal(timers.size, 0);
  a.emit('error'); assert.match(a.src, /format=aac&r=/);
});

test('bloqueo de reproducción informa, AbortError y promesa de pista anterior no pisan estado', async () => {
  const {a, player, nodes} = setup();
  a.reject = {name: 'NotAllowedError'}; await player.playAudio();
  assert.match(nodes.get('#mini small').textContent, /Pulsa reproducir para escuchar/);
  player.setPlaybackState('ready'); a.reject = {name: 'AbortError'}; await player.playAudio();
  assert.equal(player.playbackState, 'ready');
  a.reject = {name: 'NotSupportedError'}; const old = player.playAudio(); a.src = 'new-track'; await old;
  assert.equal(player.playbackState, 'ready');
});
