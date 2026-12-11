// "Completar meses anteriores" (services/demo_meses.js): justifica lo pendiente antes del corte,
// cierra casos y citaciones viejas, es idempotente, simula sin guardar y se puede deshacer.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const { abrirDb, guardar } = require('../src/services/asistencia');
const { CODIGOS } = require('../src/services/justificativos');
const {
  completarMesesAnteriores, deshacer, calcularCorte, agruparRachas, MARCA,
} = require('../src/services/demo_meses');

// "Hoy" fijo: 11 de diciembre de 2026 → con 2 meses el corte es el 1 de noviembre
const AHORA = new Date(2026, 11, 11, 12);
const RUT = '11111111-1'; // ficticio

function sembrar() {
  const db = abrirDb();
  const alumno = { rut: RUT, nombres: 'Ana', apellidos: 'Prueba' };
  // Septiembre: una falta ya justificada por el inspector (no se toca)
  guardar(db, { curso: '7°A', anio: 2026, mes: 9, alumnos: [{ ...alumno, registros: [{ fecha: '2026-09-14', estado: 'A' }] }] });
  // Octubre: racha de 3 faltas (lun–mié), presente el jueves y otra falta el viernes
  guardar(db, {
    curso: '7°A', anio: 2026, mes: 10,
    alumnos: [{
      ...alumno,
      registros: [
        { fecha: '2026-10-05', estado: 'A' }, { fecha: '2026-10-06', estado: 'A' }, { fecha: '2026-10-07', estado: 'A' },
        { fecha: '2026-10-08', estado: 'P' }, { fecha: '2026-10-09', estado: 'A' },
      ],
    }],
  });
  // Noviembre (después del corte): queda pendiente
  guardar(db, { curso: '7°A', anio: 2026, mes: 11, alumnos: [{ ...alumno, registros: [{ fecha: '2026-11-03', estado: 'A' }] }] });
  const idMat = db.prepare('SELECT id_matricula FROM matricula WHERE rut_alumno = ?').pluck().get(RUT);
  db.prepare(`INSERT INTO justificativo (rut_alumno, tipo_documento, fecha_inicio, fecha_fin, estado_documento, creado_en, aplica_a)
    VALUES (?, ?, '2026-09-14', '2026-09-14', 'APROBADO', '2026-09-15T13:00:00.000Z', 'inasistencia')`).run(RUT, CODIGOS[3]);
  // Atrasos: uno sin justificar en octubre, uno justificado por el portal y uno de noviembre
  const atraso = db.prepare('INSERT INTO atraso (id_matricula, fecha, hora_llegada, justificado_portal) VALUES (?, ?, ?, ?)');
  atraso.run(idMat, '2026-10-08', '08:20', 0);
  atraso.run(idMat, '2026-10-20', '08:15', 1);
  atraso.run(idMat, '2026-11-05', '08:30', 0);
  // Caso viejo con una citación agendada en octubre (se cierra) y uno con citación en noviembre (no)
  const caso = db.prepare(`INSERT INTO caso (rut, nombres, apellidos, curso, motivo, estado, creado_en, actualizado_en)
    VALUES (?, 'Ana', 'Prueba', '7°A', 'inasistencias', 'citado', ?, ?)`);
  const citacion = db.prepare(`INSERT INTO citacion (id_caso, fecha, hora, estado, creado_en, actualizado_en)
    VALUES (?, ?, '10:00', 'agendada', ?, ?)`);
  const viejo = Number(caso.run(RUT, '2026-10-10T12:00:00.000Z', '2026-10-10T12:00:00.000Z').lastInsertRowid);
  citacion.run(viejo, '2026-10-16', '2026-10-10T12:00:00.000Z', '2026-10-10T12:00:00.000Z');
  const reciente = Number(caso.run(RUT, '2026-10-20T12:00:00.000Z', '2026-10-20T12:00:00.000Z').lastInsertRowid);
  citacion.run(reciente, '2026-11-20', '2026-10-20T12:00:00.000Z', '2026-10-20T12:00:00.000Z');
  return { db, viejo, reciente };
}

test('corte y rachas', () => {
  assert.equal(calcularCorte(2, AHORA), '2026-11-01');
  assert.equal(calcularCorte(1, AHORA), '2026-12-01');
  assert.equal(calcularCorte(3, new Date(2026, 0, 15)), '2025-11-01');
  // Un día con registro que no es falta corta la racha; el fin de semana no
  assert.deepEqual(
    agruparRachas(['2026-10-09', '2026-10-13', '2026-10-15'], ['2026-10-09', '2026-10-13', '2026-10-14', '2026-10-15']),
    [{ desde: '2026-10-09', hasta: '2026-10-13', dias: 2 }, { desde: '2026-10-15', hasta: '2026-10-15', dias: 1 }],
  );
});

test('completar, simular, repetir y deshacer', () => {
  const { db, viejo, reciente } = sembrar();
  const contar = () => db.prepare('SELECT COUNT(*) FROM justificativo').pluck().get();
  const opciones = { meses: 2, alertas: true, casos: true, usuario: 'admin', ahora: AHORA };

  // Simular: mismos conteos, nada guardado
  const vista = completarMesesAnteriores(db, { ...opciones, simular: true });
  assert.equal(vista.corte, '2026-11-01');
  assert.deepEqual(vista.inasistencias, { justificativos: 2, dias: 4 });
  assert.deepEqual(vista.atrasos, { justificativos: 1, dias: 1 });
  assert.equal(vista.citaciones, 1);
  assert.equal(vista.casos, 1);
  assert.equal(contar(), 1);

  const hecho = completarMesesAnteriores(db, opciones);
  assert.deepEqual(hecho.inasistencias, vista.inasistencias);
  const creados = db.prepare('SELECT * FROM justificativo WHERE observacion = ? ORDER BY fecha_inicio').all(MARCA);
  assert.equal(creados.length, 3);
  const [licencia, falta, atraso] = [creados.find((j) => j.fecha_inicio === '2026-10-05'),
    creados.find((j) => j.fecha_inicio === '2026-10-09'), creados.find((j) => j.aplica_a === 'atraso')];
  assert.equal(licencia.fecha_fin, '2026-10-07');
  assert.equal(licencia.tipo_documento, CODIGOS[2]);
  assert.ok([CODIGOS[3], CODIGOS[4]].includes(falta.tipo_documento));
  assert.equal(atraso.fecha_inicio, '2026-10-08');
  assert.equal(atraso.tipo_documento, CODIGOS[3]);
  for (const j of creados) {
    assert.equal(j.estado_documento, 'APROBADO');
    assert.equal(j.duracion_ms, null); // no cuenta en el KPI RTO
    assert.equal(j.creado_por, 'admin');
  }
  // Registrado el día hábil siguiente a la racha (jueves 8)
  const registro = new Date(licencia.creado_en);
  assert.equal(`${registro.getFullYear()}-${registro.getMonth() + 1}-${registro.getDate()}`, '2026-10-8');

  // Lo de noviembre sigue pendiente
  const pendientes = db.prepare("SELECT fecha FROM v_asistencia WHERE estado IN ('A','F') AND justificada = 0").pluck().all();
  assert.deepEqual(pendientes, ['2026-11-03']);
  const atrasosPendientes = db.prepare('SELECT fecha FROM v_atraso WHERE justificado_portal = 0 AND justificado_doc = 0').pluck().all();
  assert.deepEqual(atrasosPendientes, ['2026-11-05']);

  // Casos: el viejo cerrado y su citación realizada; el reciente sin cambios
  const caso = (id) => db.prepare('SELECT * FROM caso WHERE id_caso = ?').get(id);
  assert.equal(caso(viejo).estado, 'cerrado');
  assert.equal(caso(viejo).cierre, MARCA);
  assert.equal(caso(reciente).estado, 'citado');
  assert.deepEqual(db.prepare('SELECT estado FROM citacion ORDER BY fecha').pluck().all(), ['realizada', 'agendada']);

  // Alertas: cada una revisada lleva la marca
  const gestiones = db.prepare('SELECT COUNT(*) FROM alerta_gestion WHERE nota = ?').pluck().get(MARCA);
  assert.equal(gestiones, hecho.alertas.revisadas);

  // Idempotente: una segunda vez no queda nada que completar
  const otra = completarMesesAnteriores(db, opciones);
  assert.deepEqual(otra.inasistencias, { justificativos: 0, dias: 0 });
  assert.deepEqual(otra.atrasos, { justificativos: 0, dias: 0 });
  assert.equal(otra.citaciones, 0);
  assert.equal(otra.casos, 0);
  assert.equal(otra.alertas.revisadas, 0);

  // Deshacer (primero simulado)
  const previa = deshacer(db, { simular: true });
  assert.equal(previa.justificativos, 3);
  assert.equal(contar(), 4);
  const deshecho = deshacer(db);
  assert.deepEqual({ ...deshecho, alertas: 0 }, { justificativos: 3, alertas: 0, citaciones: 1, casos: 1, simulado: false });
  assert.equal(contar(), 1); // queda solo el del inspector
  assert.equal(db.prepare('SELECT COUNT(*) FROM alerta_gestion WHERE nota = ?').pluck().get(MARCA), 0);
  assert.equal(caso(viejo).estado, 'citado');
  assert.equal(caso(viejo).cierre, null);
  assert.deepEqual(db.prepare('SELECT estado FROM citacion ORDER BY fecha').pluck().all(), ['agendada', 'agendada']);
  db.close();
});
