// Feriados de Chile calculados sin internet (services/feriados.js). Un día feriado no cuenta
// para la asistencia ni se puede agendar una citación.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  esFeriado, feriadosEntre, esFutura, diaNoCuenta, quitarRegistrosFuturos, diasDeClase,
  motivoSinClases, diaDeClasesAnterior,
} = require('../src/services/feriados');
const xlsx = require('xlsx');
const { abrirDb, guardar, parsearAsistencia } = require('../src/services/asistencia');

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

// Días que todavía no ocurren: un portal real no los tiene (el de prueba publica el mes completo).
// No se guardan, y los ya guardados se quitan al abrir la BD.
test('días futuros no cuentan', () => {
  assert.equal(esFutura('2026-12-07', '2026-12-06'), true);
  assert.equal(esFutura('2026-12-06', '2026-12-06'), false);
  assert.equal(esFutura('2026-12-05', '2026-12-06'), false);
  const proximoAnio = `${new Date().getFullYear() + 1}-03-10`;
  assert.ok(diaNoCuenta(proximoAnio), 'futuro');
  assert.ok(diaNoCuenta('2026-12-25'), 'feriado');
  assert.ok(!diaNoCuenta('2026-03-10'), 'día hábil pasado');
});

test('guardar omite los días futuros y quitarRegistrosFuturos borra los ya guardados', () => {
  const db = abrirDb();
  const proximoAnio = `${new Date().getFullYear() + 1}-03-10`;
  const alumno = { rut: '11111111-1', nombres: 'Ana', apellidos: 'Prueba' }; // ficticio
  guardar(db, {
    curso: '7°A', anio: 2026, mes: 3,
    alumnos: [{ ...alumno, registros: [{ fecha: '2026-03-10', estado: 'A' }, { fecha: proximoAnio, estado: 'A' }] }],
  });
  const fechas = () => db.prepare('SELECT fecha FROM asistencia ORDER BY fecha').pluck().all();
  assert.deepEqual(fechas(), ['2026-03-10']);

  // Registros futuros de antes de este control (asistencia, atrasos y bloques)
  const idMat = db.prepare('SELECT id_matricula FROM matricula').pluck().get();
  db.prepare("INSERT INTO asistencia (id_matricula, fecha, estado) VALUES (?, '2026-12-11', 'A')").run(idMat);
  db.prepare("INSERT INTO atraso (id_matricula, fecha, hora_llegada, justificado_portal) VALUES (?, '2026-12-11', '08:15', 0)").run(idMat);
  db.prepare("INSERT INTO asistencia_clase (id_matricula, fecha, hora_inicio, hora_fin, estado) VALUES (?, '2026-12-11', '08:00', '08:45', 'A')").run(idMat);
  assert.equal(quitarRegistrosFuturos(db, '2026-12-06'), 3);
  assert.deepEqual(fechas(), ['2026-03-10']);
  assert.equal(quitarRegistrosFuturos(db, '2026-12-06'), 0);
  db.close();
});

test('diasDeClase: lunes a viernes, sin feriados ni días futuros', () => {
  // Semana del 14 al 20 de septiembre de 2026: el 18 y 19 son feriado
  assert.deepEqual(diasDeClase('2026-09-14', '2026-09-20', '2026-12-31'),
    ['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17']);
  // Lo que viene después de "hoy" no cuenta
  assert.deepEqual(diasDeClase('2026-11-23', '2026-11-27', '2026-11-25'),
    ['2026-11-23', '2026-11-24', '2026-11-25']);
  assert.deepEqual(diasDeClase('2026-11-28', '2026-11-29', '2026-12-31'), []);
});

test('motivoSinClases: fin de semana, feriado, vacaciones (invierno y verano) y futuro', () => {
  const hoy = '2026-12-12';
  assert.deepEqual(motivoSinClases('2026-11-14', hoy), { tipo: 'fin_de_semana', nombre: 'sábado' });
  assert.deepEqual(motivoSinClases('2026-11-15', hoy), { tipo: 'fin_de_semana', nombre: 'domingo' });
  assert.deepEqual(motivoSinClases('2026-09-18', hoy), { tipo: 'feriado', nombre: 'Independencia Nacional' });
  const vacaciones = (nombre) => ({ tipo: 'vacaciones', nombre, periodo: 'vacaciones' });
  assert.deepEqual(motivoSinClases('2026-06-24', hoy), vacaciones('Vacaciones de invierno'));
  assert.deepEqual(motivoSinClases('2026-12-21', '2026-12-31'), vacaciones('Vacaciones de verano'));
  assert.deepEqual(motivoSinClases('2027-02-10', '2027-02-28'), vacaciones('Vacaciones de verano'));
  assert.equal(motivoSinClases('2026-12-14', hoy).tipo, 'futuro');
  assert.equal(motivoSinClases('2026-11-13', hoy), null);
});

test('diaDeClasesAnterior salta fines de semana, feriados y vacaciones', () => {
  const hoy = '2026-12-31';
  assert.equal(diaDeClasesAnterior('2026-11-14', hoy), '2026-11-13'); // sábado → viernes
  assert.equal(diaDeClasesAnterior('2026-11-16', hoy), '2026-11-13'); // lunes → viernes
  assert.equal(diaDeClasesAnterior('2026-09-21', hoy), '2026-09-17'); // después de Fiestas Patrias
  assert.equal(diaDeClasesAnterior('2026-06-24', hoy), '2026-06-19'); // en vacaciones de invierno
  assert.equal(diaDeClasesAnterior('2026-12-21', hoy), '2026-12-18'); // verano → último día de clases
});

// El Excel del portal marca con "F" (leyenda: "F Feriado") sus días no lectivos: feriados y también
// vacaciones. Antes se guardaba como estado 'F' y contaba como falta (las vacaciones de invierno
// aparecían como inasistencias de todo el colegio). Ahora es un día sin registro.
test('parsearAsistencia: la F (Feriado) del portal no es una falta y no se guarda', () => {
  const filas = [
    ['Asistencia mensual por curso'],
    ['Curso 7°A · Junio 2026 · Etapa: Cerrada'],
    ['Alumno', 'RUT', 'V 19', 'L 22', 'M 23', 'L 29', 'Presentes', 'Ausentes', '% mensual', '% anual'],
    ['Prueba Uno, Ana', '11.111.111-1', '✕', 'F', 'F', 'F', 0, 1, 0, 0.9], // ficticio
    ['Prueba Dos, Beto', '22.222.222-2', '●', 'F', 'F', 'F', 1, 0, 1, 0.95], // ficticio
  ];
  const wb = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(filas), 'Asistencia');
  const data = parsearAsistencia(xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  assert.deepEqual(data.alumnos.map((a) => a.registros), [
    [{ fecha: '2026-06-19', estado: 'A' }],
    [{ fecha: '2026-06-19', estado: 'P' }],
  ]);
});
