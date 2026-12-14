// Calendario escolar (services/calendario_escolar.js): valores por defecto, validación al guardar
// desde Ajustes y su efecto en los días de clases (feriados.diasDeClase), el riesgo por asistencia
// y los registros del portal en vacaciones (no se guardan ni cuentan: feriados.diaNoCuenta).
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');

const calendario = require('../src/services/calendario_escolar');
const {
  diasDeClase, diaNoCuenta, quitarRegistrosSinClases, vacacionesEntre, motivoSinClases,
} = require('../src/services/feriados');
const { abrirDb, guardar } = require('../src/services/asistencia');
const { diasDeClaseRestantes } = require('../src/services/riesgo_asistencia');

const INVIERNO_2026 = { tipo: 'vacaciones', nombre: 'Vacaciones de invierno', desde: '2026-06-22', hasta: '2026-07-03' };

test.afterEach(() => calendario.restablecer(2026));

test('valores por defecto: 2026 y 2027 del calendario MINEDUC, otros años con la regla general', () => {
  assert.deepEqual(calendario.calendarioDelAnio(2026), {
    anio: 2026, fin: '2026-12-18', vacaciones: [INVIERNO_2026], porDefecto: true,
  });
  const c2027 = calendario.calendarioDelAnio(2027);
  assert.equal(c2027.fin, '2027-12-17'); // el 18-12-2027 es sábado: último viernes
  assert.deepEqual(c2027.vacaciones, [{ tipo: 'vacaciones', nombre: 'Vacaciones de invierno', desde: '2027-07-05', hasta: '2027-07-16' }]);
  // 2028: primer lunes desde el 22-06 (26-06), dos semanas; fin el viernes 15-12
  const c2028 = calendario.calendarioDelAnio(2028);
  assert.equal(c2028.fin, '2028-12-15');
  assert.deepEqual(c2028.vacaciones, [{ tipo: 'vacaciones', nombre: 'Vacaciones de invierno', desde: '2028-06-26', hasta: '2028-07-07' }]);
});

test('semestres: el 1.º termina antes del invierno y el 2.º va de después del invierno al último día', () => {
  // Invierno del lunes 22-06 al viernes 03-07: el 1.º termina el viernes antes y el 2.º empieza el lunes después
  assert.deepEqual(calendario.semestresDelAnio(2026), [
    { numero: 1, desde: '2026-03-01', hasta: '2026-06-19' },
    { numero: 2, desde: '2026-07-06', hasta: '2026-12-18' },
  ]);
  // Siguen lo guardado en Ajustes (un receso antes no cuenta como invierno)
  calendario.guardarCalendario(2026, {
    fin: '2026-12-11',
    vacaciones: [{ tipo: 'receso', nombre: '', desde: '2026-05-04', hasta: '2026-05-08' }, { ...INVIERNO_2026, desde: '2026-07-13', hasta: '2026-07-24' }],
  });
  assert.deepEqual(calendario.semestresDelAnio(2026), [
    { numero: 1, desde: '2026-03-01', hasta: '2026-07-10' },
    { numero: 2, desde: '2026-07-27', hasta: '2026-12-11' },
  ]);
  // Sin vacaciones de invierno en Ajustes: las de la regla general
  calendario.guardarCalendario(2026, { fin: '2026-12-18', vacaciones: [] });
  assert.equal(calendario.semestresDelAnio(2026)[0].hasta, '2026-06-19');
});

test('días que quedan hasta otra fecha (fin del semestre)', () => {
  assert.equal(diasDeClaseRestantes('2026-06-15', '2026-06-21'), 4); // 16 a 19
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

test('tipos de período: se guardan, la descripción es opcional y sin tipo se deduce del nombre', () => {
  const guardado = calendario.guardarCalendario(2026, {
    fin: '2026-12-18',
    vacaciones: [
      INVIERNO_2026,
      { tipo: 'receso', nombre: '', desde: '2026-09-14', hasta: '2026-09-17' },
      { tipo: 'interferiado', desde: '2026-10-30', hasta: '2026-10-30' }, // sin nombre
      { nombre: 'Suspensión por elecciones', desde: '2026-11-13', hasta: '2026-11-13' }, // sin tipo (formato antiguo)
    ],
  });
  assert.deepEqual(guardado.vacaciones.map((v) => [v.tipo, v.nombre]), [
    ['vacaciones', 'Vacaciones de invierno'], ['receso', ''], ['interferiado', ''], ['suspension', 'Suspensión por elecciones'],
  ]);
  // Lo que se muestra: la descripción o, si no hay, el nombre del tipo
  assert.deepEqual(calendario.periodoEn('2026-09-15'), { tipo: 'receso', nombre: '', etiqueta: 'Receso' });
  assert.equal(calendario.vacacionesEn('2026-10-30'), 'Interferiado');
  assert.equal(calendario.vacacionesEn('2026-11-13'), 'Suspensión por elecciones');
  assert.equal(calendario.periodoEn('2026-09-18'), null);
  // Un receso o interferiado tampoco cuenta como día de clases
  assert.equal(diaNoCuenta('2026-10-30'), true);
  assert.deepEqual(vacacionesEntre('2026-10-29', '2026-10-30'), [{ fecha: '2026-10-30', tipo: 'interferiado', nombre: null }]);
  assert.deepEqual(motivoSinClases('2026-09-15', '2026-12-31'), { tipo: 'vacaciones', nombre: 'Receso', periodo: 'receso' });
  assert.deepEqual(motivoSinClases('2026-12-21', '2026-12-31'),
    { tipo: 'vacaciones', nombre: 'Vacaciones de verano', periodo: 'vacaciones' });
});

test('tipo deducido del nombre (períodos guardados antes de los tipos)', () => {
  const guardado = calendario.guardarCalendario(2026, {
    fin: '2026-12-18',
    vacaciones: ['Receso septiembre', 'Sándwich', 'Interferiado', 'Semana libre'].map((nombre, i) => (
      { nombre, desde: `2026-0${i + 3}-02`, hasta: `2026-0${i + 3}-03` })),
  });
  assert.deepEqual(guardado.vacaciones.map((v) => v.tipo), ['receso', 'interferiado', 'interferiado', 'vacaciones']);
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
    [{ vacaciones: [periodo('2026-06-22', '2026-07-03', 'x'.repeat(41))] }, /como máximo 40 caracteres/],
    [{ vacaciones: [{ tipo: 'paseo', nombre: '', desde: '2026-06-22', hasta: '2026-07-03' }] }, /tipo del período 1 no es válido/],
    [{ vacaciones: [periodo('2026-06-31', '2026-07-03')] }, /no son válidas/],
    [{ vacaciones: Array.from({ length: 13 }, (_, i) => periodo(`2026-${String(Math.floor(i / 2) + 3).padStart(2, '0')}-${i % 2 ? '10' : '01'}`,
      `2026-${String(Math.floor(i / 2) + 3).padStart(2, '0')}-${i % 2 ? '11' : '02'}`)) }, /máximo 12/],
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

test('diaNoCuenta: las vacaciones de Año escolar no cuentan, aunque el portal traiga asistencia', () => {
  assert.equal(diaNoCuenta('2026-06-24'), true); // invierno por defecto
  assert.equal(diaNoCuenta('2026-09-15'), false);
  const receso = { nombre: 'Receso septiembre', desde: '2026-09-14', hasta: '2026-09-17' };
  calendario.guardarCalendario(2026, { fin: '2026-12-18', vacaciones: [INVIERNO_2026, receso] });
  assert.equal(diaNoCuenta('2026-09-15'), true);
  // Si el colegio decide que esos días sí cuentan, se quitan las vacaciones en Ajustes
  calendario.guardarCalendario(2026, { fin: '2026-12-18', vacaciones: [] });
  assert.equal(diaNoCuenta('2026-06-24'), false);
  assert.equal(diaNoCuenta('2026-09-15'), false);
});

test('guardar omite las vacaciones y quitarRegistrosSinClases borra lo ya guardado en ellas', () => {
  const db = abrirDb();
  db.exec('DELETE FROM asistencia; DELETE FROM atraso; DELETE FROM asistencia_clase');
  const alumno = { rut: '22222222-2', nombres: 'Beto', apellidos: 'Prueba' }; // ficticio
  const registros = ['2026-09-10', '2026-09-15'].map((fecha) => ({ fecha, estado: 'P' }));
  guardar(db, { curso: '7°A', anio: 2026, mes: 9, alumnos: [{ ...alumno, registros }] });
  guardar(db, { curso: '7°A', anio: 2026, mes: 6, alumnos: [{ ...alumno, registros: [{ fecha: '2026-06-24', estado: 'A' }] }] });
  const fechas = () => db.prepare('SELECT fecha FROM asistencia ORDER BY fecha').pluck().all();
  assert.deepEqual(fechas(), ['2026-09-10', '2026-09-15']); // el 24-06 (invierno) no se guardó

  // Se agrega un receso en Ajustes: lo guardado en esos días (asistencia, atrasos, bloques) se quita
  const idMat = db.prepare('SELECT id_matricula FROM matricula').pluck().get();
  db.prepare("INSERT INTO atraso (id_matricula, fecha, hora_llegada, justificado_portal) VALUES (?, '2026-09-15', '08:15', 0)").run(idMat);
  db.prepare("INSERT INTO asistencia_clase (id_matricula, fecha, hora_inicio, hora_fin, estado) VALUES (?, '2026-09-15', '08:00', '08:45', 'P')").run(idMat);
  calendario.guardarCalendario(2026, {
    fin: '2026-12-18', vacaciones: [INVIERNO_2026, { nombre: 'Receso', desde: '2026-09-14', hasta: '2026-09-17' }],
  });
  assert.equal(quitarRegistrosSinClases(db), 3);
  assert.deepEqual(fechas(), ['2026-09-10']);
  assert.equal(quitarRegistrosSinClases(db), 0);
  db.close();
});

test('abrirDb quita el estado F (el "Feriado" del Excel del portal que antes contaba como falta)', () => {
  const db = abrirDb();
  db.exec('DELETE FROM asistencia');
  const alumno = { rut: '33333333-3', nombres: 'Caro', apellidos: 'Prueba' }; // ficticio
  guardar(db, { curso: '7°B', anio: 2026, mes: 9, alumnos: [{ ...alumno, registros: [{ fecha: '2026-09-10', estado: 'A' }] }] });
  const idMat = db.prepare("SELECT id_matricula FROM matricula WHERE rut_alumno = '33333333-3'").pluck().get();
  db.prepare("INSERT INTO asistencia (id_matricula, fecha, estado) VALUES (?, '2026-09-09', 'F')").run(idMat);
  db.close();
  const otra = abrirDb();
  assert.deepEqual(otra.prepare('SELECT fecha, estado FROM asistencia').all().map((r) => ({ ...r })),
    [{ fecha: '2026-09-10', estado: 'A' }]);
  otra.close();
});

test('vacacionesEntre: días de semana en vacaciones, para los calendarios (sin el verano)', () => {
  const dias = vacacionesEntre('2026-06-20', '2026-07-05');
  assert.equal(dias.length, 10); // 22-06 a 03-07, lunes a viernes
  assert.deepEqual(dias[0], { fecha: '2026-06-22', tipo: 'vacaciones', nombre: 'Vacaciones de invierno' });
  assert.equal(dias.at(-1).fecha, '2026-07-03');
  assert.deepEqual(vacacionesEntre('2026-12-19', '2026-12-31'), []);
});

test('diasLiberados: días pasados que dejaron de ser vacaciones (hay que volver a traerlos)', () => {
  const receso = { nombre: 'Receso', desde: '2026-09-14', hasta: '2026-09-17' };
  const antes = { fin: '2026-12-18', vacaciones: [INVIERNO_2026, receso] };
  const sinReceso = { fin: '2026-12-18', vacaciones: [INVIERNO_2026] };
  assert.deepEqual(calendario.diasLiberados(2026, antes, sinReceso, '2026-12-12'), { desde: '2026-09-14', hasta: '2026-09-17' });
  // Días que todavía no ocurren no hace falta traerlos
  assert.equal(calendario.diasLiberados(2026, antes, sinReceso, '2026-09-01'), null);
  assert.deepEqual(calendario.diasLiberados(2026, antes, sinReceso, '2026-09-15'), { desde: '2026-09-14', hasta: '2026-09-15' });
  // Agregar vacaciones no libera nada; acortarlas libera solo lo quitado
  assert.equal(calendario.diasLiberados(2026, sinReceso, antes, '2026-12-12'), null);
  const corto = { fin: '2026-12-18', vacaciones: [{ ...INVIERNO_2026, hasta: '2026-06-26' }] };
  assert.deepEqual(calendario.diasLiberados(2026, sinReceso, corto, '2026-12-12'), { desde: '2026-06-29', hasta: '2026-07-03' });
  // Correr el último día de clases hacia adelante libera los días del medio que ya pasaron
  const finTarde = { fin: '2026-12-23', vacaciones: [INVIERNO_2026] };
  assert.deepEqual(calendario.diasLiberados(2026, sinReceso, finTarde, '2026-12-22'), { desde: '2026-12-21', hasta: '2026-12-22' });
});
