const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function setup() {
  const calls = []; let time = 10000;
  const context = vm.createContext({
    Player2: {toggle() {}, next() {}, prev() {}, go() {}},
    document: {addEventListener() {}}, navigator: {}, nowStrip() {},
    Date: {now: () => time},
    esApi: (url, options) => new Promise((resolve, reject) => calls.push({url, options, resolve, reject})),
  });
  vm.runInContext(fs.readFileSync('jam.js', 'utf8') + '\nglobalThis.state = JAM;', context);
  context.state.id = 'jam-ficticia'; context.state.last = {idx: 0, started: 100};
  context.jamTick = () => {};
  return {context, calls, advance(ms) {time += ms;}};
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('un error temporal permite volver a pedir avance sin inundar la conexión', async () => {
  const {context, calls, advance} = setup();
  context.jamFin(); context.jamFin(); assert.equal(calls.length, 1);
  calls[0].reject(Error('Sin conexión')); await settle();
  context.jamFin(); assert.equal(calls.length, 1, 'espera breve entre reintentos');
  advance(2000); context.jamFin(); assert.equal(calls.length, 2, 'no queda bloqueado permanentemente');
  assert.equal(calls[1].options.body.action, 'next'); assert.equal(calls[1].options.body.value, 0);
});

test('avance confirmado solo se pide una vez por tema; cambiar tema permite otro', async () => {
  const {context, calls} = setup();
  context.jamFin(); calls[0].resolve({}); await settle();
  context.jamFin(); assert.equal(calls.length, 1);
  context.state.last = {idx: 1, started: 200}; context.jamFin(); assert.equal(calls.length, 2);
});

test('petición antigua fallida no desbloquea la pendiente nueva ni confunde sesiones', async () => {
  const {context, calls} = setup();
  context.jamFin(); context.state.id = 'otra-jam'; context.jamFin(); assert.equal(calls.length, 2);
  calls[0].reject(Error('Tarde')); await settle();
  context.jamFin(); assert.equal(calls.length, 2);
});
