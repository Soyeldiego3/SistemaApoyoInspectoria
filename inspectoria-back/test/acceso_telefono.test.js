// Apagado automático del acceso desde el teléfono: se apaga con lo primero que ocurra,
// el temporizador o la hora de cierre (services/acceso_telefono.js).
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const { calcularApagado, proximaHoraCierre } = require('../src/services/acceso_telefono');

const a = (dia, hora, min = 0) => new Date(2026, 4, dia, hora, min).getTime(); // mayo 2026, hora local
const pref = { duracionHoras: 4, horaCierre: '18:00' };

test('encendido a las 10:00: manda el temporizador (14:00)', () => {
  assert.deepEqual(calcularApagado(a(12, 10), pref), { apagaA: a(12, 14), motivo: 'temporizador' });
});

test('encendido a las 16:00: manda la hora de cierre (18:00)', () => {
  assert.deepEqual(calcularApagado(a(12, 16), pref), { apagaA: a(12, 18), motivo: 'hora_cierre' });
});

test('encendido después del cierre (19:00): el cierre es mañana, manda el temporizador (23:00)', () => {
  assert.deepEqual(calcularApagado(a(12, 19), pref), { apagaA: a(12, 23), motivo: 'temporizador' });
});

test('proximaHoraCierre: hoy si todavía no pasa, mañana si ya pasó o es justo ahora', () => {
  assert.equal(proximaHoraCierre(a(12, 9), '18:00'), a(12, 18));
  assert.equal(proximaHoraCierre(a(12, 18), '18:00'), a(13, 18));
  assert.equal(proximaHoraCierre(a(12, 20), '18:30'), a(13, 18, 30));
});

test('otras duraciones y horas de cierre', () => {
  assert.equal(calcularApagado(a(12, 8), { duracionHoras: 8, horaCierre: '13:30' }).apagaA, a(12, 13, 30));
  assert.equal(calcularApagado(a(12, 8), { duracionHoras: 1, horaCierre: '18:00' }).apagaA, a(12, 9));
});
