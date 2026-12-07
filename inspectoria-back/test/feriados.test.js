// Feriados de Chile calculados sin internet (services/feriados.js). Un día feriado no cuenta
// para la asistencia ni se puede agendar una citación.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const { esFeriado, feriadosEntre } = require('../src/services/feriados');

test('feriados fijos', () => {
  for (const fecha of ['2026-01-01', '2026-05-01', '2026-05-21', '2026-09-18', '2026-09-19', '2026-12-25']) {
    assert.ok(esFeriado(fecha), fecha);
  }
});

test('Semana Santa depende de la Pascua (2026: 5 de abril)', () => {
  assert.ok(esFeriado('2026-04-03'), 'Viernes Santo');
  assert.ok(esFeriado('2026-04-04'), 'Sábado Santo');
  assert.equal(esFeriado('2026-04-02'), null);
});

test('días hábiles comunes no son feriado', () => {
  for (const fecha of ['2026-03-10', '2026-06-02', '2026-10-06']) {
    assert.equal(esFeriado(fecha), null, fecha);
  }
});

test('entradas inválidas devuelven null', () => {
  assert.equal(esFeriado('18-09-2026'), null);
  assert.equal(esFeriado(undefined), null);
});

test('feriadosEntre lista en orden y dentro del rango', () => {
  const lista = feriadosEntre('2026-09-01', '2026-09-30');
  assert.ok(lista.length >= 2);
  assert.deepEqual(lista.map((f) => f.fecha), [...lista.map((f) => f.fecha)].sort());
  assert.ok(lista.every((f) => f.fecha >= '2026-09-01' && f.fecha <= '2026-09-30'));
});
