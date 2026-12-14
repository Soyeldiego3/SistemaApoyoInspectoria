// Qué meses se descargan del portal (routes/sync.js → calcularMeses).
// Los meses van en índice 0-based: 2 = marzo, inicio del año escolar.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const { calcularMeses } = require('../src/routes/sync');

const db = null; // solo se usa con soloFaltantes
const el = (anio, mes, dia = 15) => new Date(anio, mes, dia, 10, 0);

test('por defecto: mes anterior y actual', () => {
  assert.deepEqual(calcularMeses(db, {}, el(2026, 5)).meses, [4, 5]); // mayo y junio
});

test('por defecto en abril no baja de marzo; en marzo solo marzo', () => {
  assert.deepEqual(calcularMeses(db, {}, el(2026, 3)).meses, [2, 3]);
  assert.deepEqual(calcularMeses(db, {}, el(2026, 2)).meses, [2]);
});

test('antes de marzo (vacaciones) solo el mes actual', () => {
  assert.deepEqual(calcularMeses(db, {}, el(2026, 0)).meses, [0]);
  assert.deepEqual(calcularMeses(db, { periodo: 'anio' }, el(2026, 1)).meses, [1]);
});

test("periodo 'anio': de marzo al mes actual", () => {
  const r = calcularMeses(db, { periodo: 'anio' }, el(2026, 7));
  assert.equal(r.modo, 'anio');
  assert.deepEqual(r.meses, [2, 3, 4, 5, 6, 7]);
});

// Calendario 2026 por defecto: invierno del 22-06 al 03-07 → 2.º semestre desde el 06-07
test("periodo 'semestre': desde el mes en que empezó el semestre actual", () => {
  const segundo = calcularMeses(db, { periodo: 'semestre' }, el(2026, 11, 6));
  assert.equal(segundo.modo, 'semestre');
  assert.deepEqual(segundo.meses, [6, 7, 8, 9, 10, 11]); // julio a diciembre
  // En el 1.er semestre (y en las vacaciones de invierno) es desde marzo
  assert.deepEqual(calcularMeses(db, { periodo: 'semestre' }, el(2026, 4)).meses, [2, 3, 4]);
  assert.deepEqual(calcularMeses(db, { periodo: 'semestre' }, el(2026, 6, 1)).meses, [2, 3, 4, 5, 6]);
});

test('rango desde/hasta: se recorta al año escolar y al mes actual, con advertencia', () => {
  const r = calcularMeses(db, { desde: '2025-11-01', hasta: '2026-12-31' }, el(2026, 5));
  assert.equal(r.modo, 'rango');
  assert.deepEqual(r.meses, [2, 3, 4, 5]);
  assert.ok(r.advertencias.length > 0);
});

test('rango dentro del año sin advertencias', () => {
  const r = calcularMeses(db, { desde: '2026-04-01', hasta: '2026-05-31' }, el(2026, 7));
  assert.deepEqual(r.meses, [3, 4]);
  assert.deepEqual(r.advertencias, []);
});

// Fase 2 al iniciar (front: rangoRelleno): de marzo hasta dos meses atrás, solo lo que falta
test('relleno del año: rango marzo..octubre con soloFaltantes omite los meses ya guardados', () => {
  const conDatos = { prepare: () => ({ all: () => [{ mes: '2026-03' }, { mes: '2026-05' }, { mes: '2026-11' }] }) };
  const plan = calcularMeses(conDatos, { desde: '2026-03-01', hasta: '2026-10-31', soloFaltantes: true }, el(2026, 11, 6));
  assert.equal(plan.modo, 'rango');
  assert.deepEqual(plan.meses, [3, 5, 6, 7, 8, 9]); // abril, junio..octubre
  assert.deepEqual(plan.advertencias, []);
});
