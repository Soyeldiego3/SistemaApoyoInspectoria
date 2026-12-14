// Alerta "Asistencia bajo o cerca del 85 %" (services/alertas.js): el % es del año escolar,
// pero solo aparecen los alumnos que faltaron dentro del período elegido.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');

const { abrirDb } = require('../src/services/asistencia');
const { detectarAlertas } = require('../src/services/alertas');
const { esFeriado } = require('../src/services/feriados');

// Días hábiles de noviembre de 2026 (pasados y sin feriados: abrirDb quita los demás)
const DIAS = [];
for (let d = 1; d <= 30; d += 1) {
  const fecha = `2026-11-${String(d).padStart(2, '0')}`;
  const dia = new Date(2026, 10, d).getDay();
  if (dia !== 0 && dia !== 6 && !esFeriado(fecha)) DIAS.push(fecha);
}

// Datos ficticios: los dos quedan bajo el 85 % del año, pero solo uno falta a fin de mes
const ALUMNOS = {
  '11111111-1': DIAS.slice(0, 4), // faltó solo a comienzos de noviembre
  '22222222-2': [...DIAS.slice(0, 2), ...DIAS.slice(-2)], // también faltó en los últimos días
};

function sembrar(db) {
  const idCurso = db.prepare("INSERT INTO curso (nombre) VALUES ('7°A')").run().lastInsertRowid;
  const asistencia = db.prepare('INSERT INTO asistencia (id_matricula, fecha, estado) VALUES (?, ?, ?)');
  for (const [rut, faltas] of Object.entries(ALUMNOS)) {
    db.prepare('INSERT INTO alumno (rut, nombres, apellidos) VALUES (?, ?, ?)').run(rut, 'Alumno', 'Prueba');
    const idMatricula = db.prepare('INSERT INTO matricula (rut_alumno, id_curso, anio) VALUES (?, ?, 2026)')
      .run(rut, idCurso).lastInsertRowid;
    for (const fecha of DIAS) asistencia.run(idMatricula, fecha, faltas.includes(fecha) ? 'A' : 'P');
  }
}

const enRiesgo = (resultado) => resultado.alertas
  .filter((a) => a.tipo === 'asistencia_riesgo').map((a) => a.rut).sort();

test('asistencia en riesgo: solo los que faltaron dentro del período', () => {
  const db = abrirDb();
  sembrar(db);
  const hasta = DIAS.at(-1);

  // Últimos días de noviembre: solo quien sigue faltando
  assert.deepEqual(enRiesgo(detectarAlertas(db, { desde: DIAS.at(-5), hasta })), ['22222222-2']);
  // Todo noviembre (o el año escolar): los dos
  assert.deepEqual(enRiesgo(detectarAlertas(db, { desde: '2026-11-01', hasta })), ['11111111-1', '22222222-2']);

  // Filtrando por semestre el % es del semestre: con uno que empieza después de las faltas de
  // comienzos de mes, el primero ya no está en riesgo y el segundo queda entre 85 % y 90 %
  const semestre = { numero: 2, desde: DIAS[4], hasta: '2026-12-18' };
  const { alertas } = detectarAlertas(db, { desde: DIAS[4], hasta, semestre });
  const riesgo = alertas.filter((a) => a.tipo === 'asistencia_riesgo');
  assert.deepEqual(riesgo.map((a) => a.rut), ['22222222-2']);
  assert.match(riesgo[0].titulo, /^Asistencia del 2\.º semestre 88,2 %/);
  assert.equal(riesgo[0].clave, '22222222-2:asistencia_riesgo:2026-s2'); // gestión aparte de la del año
  // Sin semestre, el mismo alumno lleva el % del año (4 faltas en noviembre) y la clave del año
  const anual = detectarAlertas(db, { desde: DIAS[4], hasta }).alertas.find((a) => a.tipo === 'asistencia_riesgo');
  assert.match(anual.titulo, /^Asistencia del año 80,9 %/);
  assert.equal(anual.clave, '22222222-2:asistencia_riesgo:2026');
});
