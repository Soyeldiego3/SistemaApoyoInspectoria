// Master de registro de inasistencias justificadas: el código 7 ("Otro") con el tipo escrito a
// mano. Exportar → COD 7 y el texto en OBS; importar → vuelve el mismo tipo y sigue justificado.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { abrirDb, transaccion } = require('../src/services/asistencia');
const {
  CODIGOS, codigoDeTipo, textoOtro, sqlJustificado,
} = require('../src/services/justificativos');
const { exportarMaster, importarMaster, textoPeriodo } = require('../src/services/registroMaster');

const RUT = '11111111-1';
const CURSO = '7°A';

function sembrar() {
  const db = abrirDb();
  db.exec('DELETE FROM justificativo; DELETE FROM asistencia; DELETE FROM matricula; DELETE FROM alumno; DELETE FROM curso;');
  const idCurso = db.prepare('INSERT INTO curso (nombre) VALUES (?)').run(CURSO).lastInsertRowid;
  db.prepare('INSERT INTO alumno (rut, nombres, apellidos) VALUES (?, ?, ?)').run(RUT, 'Ana', 'Prueba');
  const idMatricula = db.prepare('INSERT INTO matricula (rut_alumno, id_curso, anio) VALUES (?, ?, 2026)')
    .run(RUT, idCurso).lastInsertRowid;
  const falta = db.prepare("INSERT INTO asistencia (id_matricula, fecha, estado) VALUES (?, ?, 'A')");
  for (const fecha of ['2026-11-10', '2026-11-11', '2026-11-12']) falta.run(idMatricula, fecha);
  const justificar = db.prepare(`INSERT INTO justificativo
    (rut_alumno, tipo_documento, fecha_inicio, fecha_fin, estado_documento, creado_en, aplica_a, observacion)
    VALUES (?, ?, ?, ?, 'APROBADO', '2026-11-13T12:00:00.000Z', 'inasistencia', ?)`);
  justificar.run(RUT, 'TRÁMITE EN EL REGISTRO CIVIL', '2026-11-10', '2026-11-10', null);
  justificar.run(RUT, 'VIAJE FAMILIAR', '2026-11-11', '2026-11-11', 'Avisó la abuela');
  justificar.run(RUT, CODIGOS[3], '2026-11-12', '2026-11-12', null);
  return db;
}

const tipos = (db) => db.prepare(`SELECT fecha_inicio AS fecha, tipo_documento AS tipo, observacion
  FROM justificativo ORDER BY fecha_inicio, id_justificativo DESC`).all();

test('codigoDeTipo y textoOtro: un tipo que no es de la lista es el código 7', () => {
  assert.equal(CODIGOS[7], 'OTRO');
  assert.equal(codigoDeTipo(''), 1);
  assert.equal(codigoDeTipo(null), 1);
  assert.equal(codigoDeTipo('el apoderado justifica con licencia medica'), 2);
  assert.equal(codigoDeTipo('Trámite en el Registro Civil'), 7);
  assert.equal(codigoDeTipo('OTRO'), 7);
  assert.equal(textoOtro('  Trámite en el Registro Civil '), 'Trámite en el Registro Civil');
  assert.equal(textoOtro('otro'), null);
  assert.equal(textoOtro(CODIGOS[2]), null);
});

test('un tipo "Otro" cuenta como justificado', () => {
  const db = sembrar();
  const fila = db.prepare(`SELECT ${sqlJustificado('@rut', '@fecha', 'inasistencia')} AS j`);
  assert.equal(fila.get({ rut: RUT, fecha: '2026-11-10' }).j, 1);
});

test('exportar: COD 7, el texto escrito en OBS (antes de la observación) y "OTRO" en la fórmula', async () => {
  const db = sembrar();
  const { buffer } = await exportarMaster(db, CURSO);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const hoja = wb.getWorksheet('Hoja1');
  assert.equal(hoja.getCell('C3').value, 7);
  assert.equal(hoja.getCell('O3').value, 'TRÁMITE EN EL REGISTRO CIVIL');
  assert.equal(hoja.getCell('D3').result, 'OTRO');
  assert.equal(hoja.getCell('C4').value, 7);
  assert.equal(hoja.getCell('O4').value, 'VIAJE FAMILIAR — Avisó la abuela');
  assert.equal(hoja.getCell('C5').value, 3);
  assert.equal(hoja.getCell('O5').value, null);
  // La plantilla cuenta los "OTRO" y los suma a los justificados
  assert.equal(hoja.getCell('A161').value, 'OTRO');
  assert.match(hoja.getCell('H161').formula, /COUNTIF\(D3:N152,"OTRO"\)/);
  assert.match(hoja.getCell('H162').formula, /SUM\(H156:I161\)/);
  assert.match(wb.getWorksheet('MASTER').getCell('H4').formula, /Hoja1!H162/);
});

test('importar lo exportado: no cambia nada; con COD 7 escrito a mano toma el tipo de OBS', async () => {
  const db = sembrar();
  const antes = tipos(db);
  const { buffer } = await exportarMaster(db, CURSO);

  const igual = importarMaster(db, CURSO, buffer, { transaccion });
  assert.equal(igual.registros, 3);
  assert.equal(igual.sinCambios, 3, 'el tipo escrito y la observación vuelven tal cual');
  assert.deepEqual(tipos(db), antes);

  // A mano: COD 7 sin OBS → "OTRO"; COD 7 con OBS → ese texto en mayúsculas
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const hoja = wb.getWorksheet('Hoja1');
  hoja.getCell('C3').value = 7;
  hoja.getCell('O3').value = null;
  hoja.getCell('C5').value = 7;
  hoja.getCell('O5').value = 'Cita en el hospital';
  hoja.getCell('O4').value = 'Viaje — ';
  const r = importarMaster(db, CURSO, Buffer.from(await wb.xlsx.writeBuffer()), { transaccion });
  assert.deepEqual(r.filasInvalidas, []);
  const final = tipos(db);
  assert.equal(final.find((f) => f.fecha === '2026-11-10').tipo, 'OTRO');
  assert.equal(final.find((f) => f.fecha === '2026-11-12').tipo, 'CITA EN EL HOSPITAL');
  assert.equal(final.find((f) => f.fecha === '2026-11-12').observacion, null);
  assert.deepEqual(final.find((f) => f.fecha === '2026-11-11'), { fecha: '2026-11-11', tipo: 'VIAJE', observacion: null });
});

test('exportar por período: solo las inasistencias y los días del rango, y el período en el nombre', async () => {
  const db = sembrar();
  const { buffer, nombreArchivo, advertencias } = await exportarMaster(db, CURSO, { desde: '2026-11-11', hasta: '2026-11-30' });
  assert.match(nombreArchivo, / 11-11 a 30-11\.xlsx$/);
  assert.deepEqual(advertencias, []);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const master = wb.getWorksheet('MASTER');
  assert.equal(master.getCell('D1').value, 2, 'días trabajados del período');
  const hoja = wb.getWorksheet('Hoja1');
  const fecha = (ref) => hoja.getCell(ref).value?.toISOString().slice(0, 10);
  assert.equal(fecha('B3'), '2026-11-11');
  assert.equal(fecha('B4'), '2026-11-12');
  assert.equal(hoja.getCell('B5').value, null);
  assert.equal(hoja.getCell('O3').value, 'VIAJE FAMILIAR — Avisó la abuela');

  // Sin período: todo el año, como antes
  const todo = await exportarMaster(db, CURSO);
  assert.doesNotMatch(todo.nombreArchivo, /\d{2}-\d{2}/);
  const wbTodo = new ExcelJS.Workbook();
  await wbTodo.xlsx.load(todo.buffer);
  assert.equal(wbTodo.getWorksheet('MASTER').getCell('D1').value, 3);

  // Un período sin asistencia avisa
  const vacio = await exportarMaster(db, CURSO, { desde: '2026-03-01', hasta: '2026-03-31' });
  assert.deepEqual(vacio.advertencias, ['No hay asistencia registrada en el período elegido.']);
});

test('textoPeriodo', () => {
  assert.equal(textoPeriodo({}), '');
  assert.equal(textoPeriodo({ desde: '2026-03-01', hasta: '2026-07-10' }), ' 01-03 a 10-07');
  assert.equal(textoPeriodo({ desde: '2026-07-27' }), ' desde 27-07');
  assert.equal(textoPeriodo({ hasta: '2026-07-10' }), ' hasta 10-07');
});
