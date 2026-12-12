// Calendario escolar (services/calendario_escolar.js): valores por defecto, validación al guardar
// desde Ajustes y su efecto en los días de clases (feriados.diasDeClase) y el riesgo por asistencia.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');

const calendario = require('../src/services/calendario_escolar');
const { diasDeClase } = require('../src/services/feriados');
const { diasDeClaseRestantes } = require('../src/services/riesgo_asistencia');

const INVIERNO_2026 = { nombre: 'Vacaciones de invierno', desde: '2026-06-22', hasta: '2026-07-03' };

test.afterEach(() => calendario.restablecer(2026));

test('valores por defecto: 2026 y 2027 del calendario MINEDUC, otros años con la regla general', () => {
  assert.deepEqual(calendario.calendarioDelAnio(2026), {
    anio: 2026, fin: '2026-12-18', vacaciones: [INVIERNO_2026], porDefecto: true,
  });
  const c2027 = calendario.calendarioDelAnio(2027);
  assert.equal(c2027.fin, '2027-12-17'); // el 18-12-2027 es sábado: último viernes
  assert.deepEqual(c2027.vacaciones, [{ nombre: 'Vacaciones de invierno', desde: '2027-07-05', hasta: '2027-07-16' }]);
  // 2028: primer lunes desde el 22-06 (26-06), dos semanas; fin el viernes 15-12
  const c2028 = calendario.calendarioDelAnio(2028);
  assert.equal(c2028.fin, '2028-12-15');
  assert.deepEqual(c2028.vacaciones, [{ nombre: 'Vacaciones de invierno', desde: '2028-06-26', hasta: '2028-07-07' }]);
});

test('guardar y leer: ordena los períodos y quita espacios del nombre', () => {
  const receso = { nombre: '  Receso septiembre ', desde: '2026-09-14', hasta: '2026-09-17' };
  const guardado = calendario.guardarCalendario(2026, { fin: '2026-12-11', vacaciones: [receso, INVIERNO_2026] });
  assert.equal(guardado.porDefecto, false);
  assert.equal(guardado.fin, '2026-12-11');
  assert.deepEqual(guardado.vacaciones.map((v) => v.nombre), ['Vacaciones de invierno', 'Receso septiembre']);
  assert.deepEqual(calendario.calendarioDelAnio(2026), guardado);
  assert.equal(calendario.vacacionesEn('2026-09-15'), 'Receso septiembre');
  assert.equal(calendario.vacacionesEn('2026-09-18'), null);
});

test('restablecer vuelve a los valores por defecto', () => {
  calendario.guardarCalendario(2026, { fin: '2026-12-11', vacaciones: [] });
  const restablecido = calendario.restablecer(2026);
  assert.equal(restablecido.porDefecto, true);
  assert.equal(restablecido.fin, '2026-12-18');
});

test('valida lo que llega de Ajustes', () => {
  const guardar = (datos) => () => calendario.guardarCalendario(2026, { fin: '2026-12-18', vacaciones: [], ...datos });
  const periodo = (desde, hasta, nombre = 'Receso') => ({ nombre, desde, hasta });
  const casos = [
    [{ fin: '2026-05-01' }, /entre octubre y diciembre/],
    [{ fin: '2027-12-01' }, /entre octubre y diciembre/],
    [{ fin: '2026-02-30' }, /no es una fecha válida/],
    [{ vacaciones: 'no' }, /no son válidas/],
    [{ vacaciones: [periodo('2026-07-03', '2026-06-22')] }, /posterior/],
    [{ vacaciones: [periodo('2026-06-22', '2026-07-03'), periodo('2026-07-01', '2026-07-10', 'Otro')] }, /se solapan/],
    [{ vacaciones: [periodo('2026-12-14', '2026-12-31')] }, /antes del último día de clases/],
    [{ vacaciones: [periodo('2025-12-29', '2026-01-02')] }, /debe ser de 2026/],
    [{ vacaciones: [periodo('2026-06-22', '2026-07-03', '   ')] }, /nombre de 1 a 40/],
    [{ vacaciones: [periodo('2026-06-22', '2026-07-03', 'x'.repeat(41))] }, /nombre de 1 a 40/],
    [{ vacaciones: [periodo('2026-06-31', '2026-07-03')] }, /no son válidas/],
    [{ vacaciones: Array.from({ length: 7 }, (_, i) => periodo(`2026-0${i + 3}-01`, `2026-0${i + 3}-02`)) }, /máximo 6/],
  ];
  for (const [datos, mensaje] of casos) {
    assert.throws(guardar(datos), (error) => error instanceof calendario.ErrorCalendario && mensaje.test(error.message),
      JSON.stringify(datos));
  }
  assert.throws(() => calendario.guardarCalendario(1999, { fin: '1999-12-17', vacaciones: [] }), /año no es válido/);
  assert.equal(calendario.calendarioDelAnio(2026).porDefecto, true); // nada se guardó
});

test('diasDeClase no cuenta las vacaciones', () => {
  // Semana del 22-06-2026: vacaciones de invierno por defecto
  assert.deepEqual(diasDeClase('2026-06-22', '2026-06-26', '2026-12-31'), []);
  assert.deepEqual(diasDeClase('2026-07-03', '2026-07-07', '2026-12-31'), ['2026-07-06', '2026-07-07']);
  // Sin vacaciones guardadas, esa semana sí tiene clases
  calendario.guardarCalendario(2026, { fin: '2026-12-18', vacaciones: [] });
  assert.equal(diasDeClase('2026-06-22', '2026-06-26', '2026-12-31').length, 5);
});

test('días que quedan: se recalculan al cambiar el último día de clases', () => {
  assert.equal(diasDeClaseRestantes('2026-12-11'), 5);
  calendario.guardarCalendario(2026, { fin: '2026-12-15', vacaciones: [INVIERNO_2026] });
  assert.equal(diasDeClaseRestantes('2026-12-11'), 2); // 14 y 15
});
