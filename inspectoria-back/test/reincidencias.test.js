// KPI TADR (obtenerReincidenciasPorMes en routes/dashboard.js): alumnos con 3+ atrasos sin justificar en el mes
// (elegibles y detectados) y cuántos de ellos tienen un caso vigente ese mes (atendidos).
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');

const { abrirDb } = require('../src/services/asistencia');
const { obtenerReincidenciasPorMes } = require('../src/routes/dashboard');

// Datos ficticios. Días hábiles pasados y sin feriados (abrirDb quita los futuros y los feriados).
const DIAS = ['2026-11-10', '2026-11-11', '2026-11-12'];
// Momento ISO a mediodía local: el mes no cambia por el desfase UTC
const momento = (fecha) => {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(a, m - 1, d, 12).toISOString();
};

function sembrar(db) {
  const idCurso = db.prepare("INSERT INTO curso (nombre) VALUES ('7°A')").run().lastInsertRowid;
  const alumno = db.prepare('INSERT INTO alumno (rut, nombres, apellidos) VALUES (?, ?, ?)');
  const matricula = db.prepare('INSERT INTO matricula (rut_alumno, id_curso, anio) VALUES (?, ?, 2026)');
  const atraso = db.prepare(`INSERT INTO atraso (id_matricula, fecha, hora_llegada, justificado_portal)
    VALUES (?, ?, '08:20', ?)`);
  const caso = db.prepare(`INSERT INTO caso (rut, nombres, apellidos, curso, motivo, estado, creado_en, actualizado_en, cerrado_en)
    VALUES (?, 'Alumno', 'Prueba', '7°A', 'atrasos', ?, ?, ?, ?)`);

  // rut → [atrasos justificados por el portal, caso { desde, hasta? } o null]
  const alumnos = {
    '11111111-1': [0, { desde: '2026-11-11' }], // caso abierto → atendido
    '22222222-2': [0, { desde: '2026-10-05', hasta: '2026-10-20' }], // cerrado el mes anterior
    '33333333-3': [0, { desde: '2026-11-13', hasta: '2026-11-20' }], // creado y cerrado en el mes
    '44444444-4': [0, { desde: '2026-12-02' }], // el caso es posterior al mes
    '55555555-5': [1, null], // un atraso justificado: solo 2 sin justificar, no es reincidente
  };
  for (const [rut, [justificados, datosCaso]] of Object.entries(alumnos)) {
    alumno.run(rut, 'Alumno', 'Prueba');
    const idMatricula = matricula.run(rut, idCurso).lastInsertRowid;
    DIAS.forEach((dia, i) => atraso.run(idMatricula, dia, i < justificados ? 1 : 0));
    if (datosCaso) {
      caso.run(rut, datosCaso.hasta ? 'cerrado' : 'abierto', momento(datosCaso.desde), momento(datosCaso.desde),
        datosCaso.hasta ? momento(datosCaso.hasta) : null);
    }
  }
}

test('reincidencias: elegibles, detectados y atendidos por mes', () => {
  const db = abrirDb();
  sembrar(db);

  const { elegibles, detectados, atendidos } = obtenerReincidenciasPorMes(db, { desde: '2026-10-01', hasta: '2026-11-30' });
  assert.equal(elegibles.get('2026-11'), 4);
  assert.equal(detectados.get('2026-11'), 4);
  assert.equal(atendidos.get('2026-11'), 2);
  // Octubre no tiene atrasos: nada que contar
  assert.equal(elegibles.has('2026-10'), false);
  assert.equal(detectados.has('2026-10'), false);
});
