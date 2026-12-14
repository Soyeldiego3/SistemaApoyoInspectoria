// Agenda de citaciones para imprimir (services/agenda_impresion.js): por días y como calendario
// semanal, con el historial de la semana (realizadas / no asistió) y sin las canceladas.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const { abrirDb } = require('../src/services/asistencia');
const casos = require('../src/services/casos');
const { BLOQUES, datosAgenda, generarAgendaPdf } = require('../src/services/agenda_impresion');

const AHORA = new Date(2026, 11, 9, 10, 5);

function sembrar() {
  const db = abrirDb();
  db.exec('DELETE FROM citacion; DELETE FROM caso;');
  const caso = db.prepare(`INSERT INTO caso (rut, nombres, apellidos, curso, motivo, estado, creado_en, actualizado_en)
    VALUES (?, ?, ?, ?, ?, 'citado', '2026-12-01', '2026-12-01')`);
  const ana = caso.run('11111111-1', 'Ana', 'Prueba', '7°A', 'inasistencias').lastInsertRowid;
  const beto = caso.run('22222222-2', 'Beto', 'Ensayo', '8°B', 'atrasos').lastInsertRowid;
  const cita = db.prepare(`INSERT INTO citacion (id_caso, fecha, hora, lugar, estado, creado_en, actualizado_en)
    VALUES (?, ?, ?, 'Oficina de Inspectoría', ?, '2026-12-01', '2026-12-01')`);
  cita.run(ana, '2026-12-07', '09:00', 'realizada');
  cita.run(beto, '2026-12-07', '09:30', 'cancelada');
  cita.run(beto, '2026-12-08', '17:30', 'no_asistio'); // 08-12: feriado (Inmaculada Concepción)
  cita.run(ana, '2026-12-10', '10:00', 'agendada');
  cita.run(beto, '2026-12-14', '08:00', 'agendada'); // la semana siguiente
  return db;
}

test('agenda con historial: trae realizadas y "no asistió", nunca las canceladas; sin historial, solo agendadas', () => {
  const db = sembrar();
  const con = casos.agenda(db, { desde: '2026-12-07', hasta: '2026-12-11', historial: '1' });
  assert.deepEqual(con.citaciones.map((c) => c.estado), ['realizada', 'no_asistio', 'agendada']);
  const sin = casos.agenda(db, { desde: '2026-12-07', hasta: '2026-12-11' });
  assert.deepEqual(sin.citaciones.map((c) => c.estado), ['agendada']);
});

test('por días: lunes a viernes del período, con feriado, citaciones en orden y totales', () => {
  const db = sembrar();
  const d = datosAgenda(db, { desde: '2026-12-07', hasta: '2026-12-11', vista: 'dias' }, AHORA);
  assert.equal(d.vista, 'dias');
  assert.equal(d.subtitulo, 'Del 07-12-2026 al 11-12-2026');
  assert.equal(d.emitida, 'Emitido el 09-12-2026 a las 10:05');
  assert.deepEqual(d.totales, { citaciones: 3, agendadas: 1, realizadas: 1, noAsistio: 1 });
  assert.deepEqual(d.dias.map((x) => x.etiqueta),
    ['Lunes 07-12-2026', 'Martes 08-12-2026', 'Miércoles 09-12-2026', 'Jueves 10-12-2026', 'Viernes 11-12-2026']);
  assert.match(d.dias[1].sinClases, /^Feriado: /);
  assert.equal(d.dias[2].cabecera, 'Miércoles 09-12');
  assert.deepEqual(d.dias[0].citaciones, [{
    hora: '09:00', horaFin: '09:30', alumno: 'Prueba, Ana', curso: '7°A', motivo: 'Inasistencias',
    lugar: 'Oficina de Inspectoría', estado: 'realizada', textoEstado: 'Realizada',
  }]);
  assert.equal(d.dias[1].citaciones[0].horaFin, '18:00');
  assert.equal(d.dias[2].citaciones.length, 0);
  assert.equal(d.nombreArchivo, 'Agenda de citaciones Del 07-12-2026 al 11-12-2026.pdf');
});

test('calendario: una grilla por semana con los bloques de 08:00 a 17:30 y cada citación en su bloque', () => {
  const db = sembrar();
  // Del miércoles 09 al martes 15: dos semanas; lunes y martes de la primera quedan fuera
  const d = datosAgenda(db, { desde: '2026-12-09', hasta: '2026-12-15', vista: 'calendario' }, AHORA);
  assert.equal(d.vista, 'calendario');
  assert.equal(BLOQUES.length, 20);
  assert.deepEqual(BLOQUES[0], { hora: '08:00', horaFin: '08:30' });
  assert.deepEqual(BLOQUES.at(-1), { hora: '17:30', horaFin: '18:00' });
  assert.deepEqual(d.semanas.map((s) => s.etiqueta),
    ['Semana del 07-12-2026 al 11-12-2026', 'Semana del 14-12-2026 al 18-12-2026']);
  const [primera, segunda] = d.semanas;
  assert.deepEqual(primera.dias.map((x) => Boolean(x.fuera)), [true, true, false, false, false]);
  // El "no asistió" del martes 08 queda fuera del período
  assert.equal(primera.filas.flatMap((f) => f.celdas.flat()).length, 1);
  const fila10 = primera.filas.find((f) => f.hora === '10:00');
  assert.equal(fila10.celdas[3][0].alumno, 'Prueba, Ana');
  assert.equal(primera.dias[3].cantidad, 1);
  assert.equal(segunda.filas[0].celdas[0][0].alumno, 'Ensayo, Beto');
  assert.deepEqual(segunda.dias.map((x) => Boolean(x.fuera)), [false, false, true, true, true]);
});

test('el PDF se genera en los dos formatos', async () => {
  const db = sembrar();
  for (const vista of ['dias', 'calendario']) {
    const pdf = await generarAgendaPdf(datosAgenda(db, { desde: '2026-12-07', hasta: '2026-12-18', vista }, AHORA));
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  }
});
