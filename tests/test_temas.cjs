/* Ejecutar: node --test tests/test_temas.cjs
 * Solo funciones puras reales: sin DOM, IA, red ni preferencias del usuario.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'menu.js'), 'utf8');
const marker = source.indexOf('const TEMA0 =');
assert.ok(marker > 0, 'No se encuentra el límite de las funciones puras de temas');
const context = vm.createContext({});
vm.runInContext(source.slice(0, marker), context);
const validate = p => {
  context.input = p;
  return vm.runInContext('palValida(input)', context);
};
const ratio = (a, b) => {
  context.foreground = a; context.background = b;
  return vm.runInContext('contraste(foreground, background)', context);
};
const fixture = extra => ({nombre: 'Prueba', bg: '#000000', card: '#ffffff', soft: '#ffffff',
  ink: '#777777', mute: '#777777', accent: '#55703c', ...extra});
function readable(p) {
  for (const key of ['bg', 'card', 'soft']) {
    const value = ratio(p.ink, p[key]);
    assert.ok(Number.isFinite(value) && value >= 4.5, `${key}: ${value}:1, inferior al objetivo 4,5:1`);
  }
}

test('La medición reconoce negro/blanco y colores iguales', () => {
  assert.equal(ratio('#000000', '#ffffff'), 21);
  assert.equal(ratio('#55703c', '#55703c'), 1);
});

test('Aguacate fijo alcanza el objetivo en las tres superficies', () => {
  readable(vm.runInContext('PALETAS.aguacate', context));
});

test('La regresión de tarjetas blancas sobre fondo negro está corregida', () => {
  readable(validate(fixture()));
});

test('También corrige tarjetas negras sobre fondo blanco', () => {
  readable(validate(fixture({bg: '#ffffff', card: '#000000', soft: '#111114'})));
});

test('Rechaza colores ausentes, incompletos o contenido que no sea un color', () => {
  for (const p of [null, {}, fixture({card: '#fff'}), fixture({bg: 'red'}),
    fixture({accent: '#zzzzzz'}), fixture({soft: 'url(https://example.invalid)'})]) {
    assert.equal(validate(p), null);
  }
});

test('Normaliza una copia sin alterar la paleta original', () => {
  const original = fixture({ink: '#FFFFFF', accent: '#ABCDEF'});
  const before = JSON.stringify(original);
  const result = validate(original);
  assert.equal(result.accent, '#abcdef');
  assert.equal(JSON.stringify(original), before);
  assert.notEqual(result, original);
});

test('El gris medio uniforme conserva contraste en las tres superficies', () => {
  readable(validate(fixture({bg: '#777777', card: '#777777', soft: '#777777'})));
});

test('Todas las paletas de la biblioteca son legibles y conservan su texto al validar', () => {
  const palettes = vm.runInContext('Object.entries(PALETAS)', context);
  assert.ok(palettes.length >= 16, 'La biblioteca debe conservar sus 16 temas');
  for (const [id, palette] of palettes) {
    try {
      readable(palette);
      const validated = validate(palette);
      readable(validated);
      assert.equal(validated.ink, palette.ink.toLowerCase());
    } catch (error) {
      error.message = id + ': ' + error.message;
      throw error;
    }
  }
});
