// Cuándo vuelve a pendientes una alerta de "Asistencia del año" ya atendida (services/alertas.js
// aplicarGestion + reabreCon): con una falta nueva SIN justificar o si el alumno bajó del 85 %
// después de atenderla. Una falta nueva ya justificada no la reabre.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');

const { abrirDb } = require('../src/services/asistencia');
const { detectarAlertas, aplicarGestion } = require('../src/services/alertas');
const { esFeriado } = require('../src/services/feriados');

// Días hábiles de noviembre de 2026 (21 días: con 3 faltas queda entre 85 y 90 %, con 4 bajo el 85 %)
const DIAS = [];
for (let d = 1; d <= 30; d += 1) {
  const fecha = `2026-11-${String(d).padStart(2, '0')}`;
  const dia = new Date(2026, 10, d).getDay();
  if (dia !== 0 && dia !== 6 && !esFeriado(fecha)) DIAS.push(fecha);
}
const ATENDIDA = '2026-11-20'; // día en que el inspector la marcó revisada

// Ficticios. justificadas: faltas cubiertas por un justificativo aprobado.
const ALUMNOS = {
  // Entre 85 y 90 %; la falta nueva (después de atenderla) está justificada
  '11111111-1': { faltas: [DIAS[2], DIAS[5], DIAS.at(-1)], justificadas: [DIAS.at(-1)] },
  // Igual, pero la falta nueva no está justificada
  '22222222-2': { faltas: [DIAS[2], DIAS[5], DIAS.at(-1)], justificadas: [] },
  // Todo justificado, pero con las dos últimas faltas baja del 85 % después de atenderla
  '33333333-3': { faltas: [DIAS[3], DIAS[8], DIAS.at(-2), DIAS.at(-1)], justificadas: [DIAS[3], DIAS[8], DIAS.at(-2), DIAS.at(-1)] },
};

function sembrar(db) {
  const idCurso = db.prepare("INSERT INTO curso (nombre) VALUES ('7°A')").run().lastInsertRowid;
  const asistencia = db.prepare('INSERT INTO asistencia (id_matricula, fecha, estado) VALUES (?, ?, ?)');
  const justificar = db.prepare(`
    INSERT INTO justificativo (rut_alumno, tipo_documento, fecha_inicio, fecha_fin, estado_documento, creado_en, aplica_a)
    VALUES (?, 'EL APODERADO JUSTIFICA PERSONALMENTE', ?, ?, 'APROBADO', ?, 'inasistencia')
  `);
  for (const [rut, { faltas, justificadas }] of Object.entries(ALUMNOS)) {
    db.prepare('INSERT INTO alumno (rut, nombres, apellidos) VALUES (?, ?, ?)').run(rut, 'Alumno', 'Prueba');
    const idMatricula = db.prepare('INSERT INTO matricula (rut_alumno, id_curso, anio) VALUES (?, ?, 2026)')
      .run(rut, idCurso).lastInsertRowid;
    for (const fecha of DIAS) asistencia.run(idMatricula, fecha, faltas.includes(fecha) ? 'A' : 'P');
    for (const fecha of justificadas) justificar.run(rut, fecha, fecha, `${fecha}T15:00:00.000Z`);
  }
}

// Gestión "revisada" del ATENDIDA a mediodía (hora local) para la alerta de asistencia de cada alumno
const gestionesDe = (alertas) => alertas.map((a) => ({
  clave: a.clave, rut: a.rut, estado: 'revisada', nota: '', usuario: 'admin',
  actualizado_en: new Date(2026, 10, 20, 12).toISOString(),
}));

test('asistencia del año atendida: solo vuelve con faltas sin justificar o al bajar del 85 %', () => {
  const db = abrirDb();
  sembrar(db);
  const { alertas } = detectarAlertas(db, { desde: DIAS[0], hasta: DIAS.at(-1) });
  const deAsistencia = alertas.filter((a) => a.tipo === 'asistencia_riesgo');
  assert.deepEqual(deAsistencia.map((a) => a.rut).sort(), Object.keys(ALUMNOS));
  assert.ok(ATENDIDA < DIAS.at(-2));

  const porRut = Object.fromEntries(aplicarGestion(deAsistencia, gestionesDe(deAsistencia)).map((a) => [a.rut, a]));

  // La falta nueva está justificada: sigue revisada
  assert.equal(porRut['11111111-1'].estado, 'revisada');
  assert.equal(porRut['11111111-1'].casosNuevos, 0);

  // La falta nueva no está justificada: vuelve a pendientes y la cuenta
  assert.equal(porRut['22222222-2'].estado, 'nueva');
  assert.equal(porRut['22222222-2'].casosNuevos, 1);
  assert.equal(porRut['22222222-2'].cayoBajoMinimo, false);

  // Todo justificado, pero bajó del 85 % con la última falta: vuelve a pendientes
  assert.equal(porRut['33333333-3'].fechaCruce, DIAS.at(-1));
  assert.equal(porRut['33333333-3'].estado, 'nueva');
  assert.equal(porRut['33333333-3'].casosNuevos, 0);
  assert.equal(porRut['33333333-3'].cayoBajoMinimo, true);
});
