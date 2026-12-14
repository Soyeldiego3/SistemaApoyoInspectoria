// "Completar meses anteriores" (Ajustes → Datos de demostración, solo admin).
// El portal de prueba entrega todas las inasistencias sin justificar (y atrasos viejos sin
// justificar), así que para una demo los meses anteriores aparecen llenos de pendientes. Esto deja
// pendiente solo lo de los últimos N meses (contando el actual):
//  - inasistencias (A/F) sin justificar antes del corte → justificativos APROBADO por racha de días;
//  - atrasos sin justificar (ni por el portal ni por un justificativo) → justificativos de atraso;
//  - opcional: alertas pendientes con evidencia antigua → "revisada" el día antes del corte (las que
//    tengan evidencia desde el corte vuelven solas a pendiente: aplicarGestion en alertas.js);
//  - opcional: citaciones agendadas antes del corte → "realizada" y casos sin movimiento desde el
//    corte → cerrados.
// Todo lo que crea o cambia lleva la marca MARCA, para que deshacer() lo revierta. Es idempotente:
// una segunda ejecución solo toca lo que siga pendiente. Con `simular` hace lo mismo y al final
// deshace los cambios (vista previa con los conteos exactos).
const { transaccion } = require('./asistencia');
const { CODIGOS, recortarSuperpuestos } = require('./justificativos');
const { esFeriado } = require('./feriados');
const { detectarAlertas, aplicarGestion } = require('./alertas');
const { actualizarCaso, estadoSegunCitaciones } = require('./casos');
const { semestresDelAnio } = require('./calendario_escolar');

const MARCA = 'Completado automáticamente (meses anteriores)';
const MESES_MIN = 1;
const MESES_MAX = 12;
// Rachas de 3 o más días: licencia médica; el resto alterna apoderado en persona / correo
const DIAS_LICENCIA = 3;

const pad = (n) => String(n).padStart(2, '0');
const fechaLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const aFecha = (iso, hora = 0) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d, hora);
};

// Primer día del mes (actual − (meses − 1)), en fecha local: lo anterior se completa
function calcularCorte(meses, ahora = new Date()) {
  return fechaLocal(new Date(ahora.getFullYear(), ahora.getMonth() - (meses - 1), 1));
}

// Día hábil siguiente (sin fines de semana ni feriados)
function diaHabilSiguiente(fecha) {
  const dia = aFecha(fecha);
  do dia.setDate(dia.getDate() + 1);
  while (dia.getDay() === 0 || dia.getDay() === 6 || esFeriado(fechaLocal(dia)));
  return fechaLocal(dia);
}

// Rachas: fechas objetivo seguidas dentro de los días con registro del alumno (un día con
// registro que no es objetivo corta la racha; fines de semana y feriados no la cortan porque no
// tienen registro). objetivos y registrados: fechas ordenadas. → [{ desde, hasta, dias }]
function agruparRachas(objetivos, registrados) {
  const posicion = new Map(registrados.map((fecha, i) => [fecha, i]));
  const rachas = [];
  for (const fecha of objetivos) {
    const ultima = rachas.at(-1);
    if (ultima && posicion.get(fecha) === posicion.get(ultima.hasta) + 1) {
      ultima.hasta = fecha;
      ultima.dias += 1;
    } else {
      rachas.push({ desde: fecha, hasta: fecha, dias: 1 });
    }
  }
  return rachas;
}

// Tipo de justificativo de una racha de inasistencias. Alterna 3/4 de forma determinista
// (mismos datos → mismo resultado) según el RUT y la fecha.
function tipoInasistencia(rut, racha) {
  if (racha.dias >= DIAS_LICENCIA) return CODIGOS[2];
  const suma = [...`${rut}${racha.desde}`].reduce((total, c) => total + c.charCodeAt(0), 0);
  return CODIGOS[suma % 2 === 0 ? 3 : 4];
}

// Agrupa filas { rut, fecha } por alumno → Map(rut → fechas ordenadas)
function porAlumno(filas) {
  const mapa = new Map();
  for (const { rut, fecha } of filas) {
    if (!mapa.has(rut)) mapa.set(rut, []);
    mapa.get(rut).push(fecha);
  }
  return mapa;
}

// Justificativos de un tipo para las rachas de cada alumno. → { justificativos, dias }
function justificarRachas(db, { pendientes, registrados, aplicaA, tipo, usuario, ahora }) {
  const insertar = db.prepare(`
    INSERT INTO justificativo
      (rut_alumno, tipo_documento, fecha_inicio, fecha_fin, estado_documento, duracion_ms, creado_en,
       aplica_a, creado_por, observacion)
    VALUES (?, ?, ?, ?, 'APROBADO', NULL, ?, ?, ?, ?)
  `);
  const porId = db.prepare('SELECT * FROM justificativo WHERE id_justificativo = ?');
  let justificativos = 0;
  let dias = 0;
  for (const [rut, fechas] of porAlumno(pendientes)) {
    for (const racha of agruparRachas(fechas, registrados.get(rut) || fechas)) {
      // Registrado el día hábil siguiente a la racha, a media mañana (nunca en el futuro)
      const registro = aFecha(diaHabilSiguiente(racha.hasta), 10);
      const creadoEn = (registro > ahora ? ahora : registro).toISOString();
      const { lastInsertRowid } = insertar.run(rut, tipo(rut, racha), racha.desde, racha.hasta,
        creadoEn, aplicaA, usuario, MARCA);
      recortarSuperpuestos(db, porId.get(lastInsertRowid));
      justificativos += 1;
      dias += racha.dias;
    }
  }
  return { justificativos, dias };
}

function completarInasistencias(db, corte, usuario, ahora) {
  const pendientes = db.prepare(`
    SELECT rut, fecha FROM v_asistencia
    WHERE fecha < ? AND estado IN ('A','F') AND justificada = 0
    ORDER BY rut, fecha
  `).all(corte);
  const registrados = porAlumno(db.prepare(`
    SELECT DISTINCT rut, fecha FROM v_asistencia WHERE fecha < ? ORDER BY rut, fecha
  `).all(corte));
  return justificarRachas(db, {
    pendientes, registrados, aplicaA: 'inasistencia', tipo: tipoInasistencia, usuario, ahora,
  });
}

function completarAtrasos(db, corte, usuario, ahora) {
  const pendientes = db.prepare(`
    SELECT DISTINCT rut, fecha FROM v_atraso
    WHERE fecha < ? AND justificado_portal = 0 AND justificado_doc = 0
    ORDER BY rut, fecha
  `).all(corte);
  // Días con registro del alumno: asistencia o atraso
  const registrados = porAlumno(db.prepare(`
    SELECT rut, fecha FROM v_asistencia WHERE fecha < @corte
    UNION SELECT rut, fecha FROM v_atraso WHERE fecha < @corte
    ORDER BY rut, fecha
  `).all({ corte }));
  return justificarRachas(db, {
    pendientes, registrados, aplicaA: 'atraso', tipo: () => CODIGOS[3], usuario, ahora,
  });
}

// Alertas de cada período que ofrece Auditoría → Alertas: todas las fechas descargadas, "Últimos
// 30 días" y los semestres ya empezados (con su % y su clave '…-s1'/'-s2'). Los patrones se calculan
// dentro del período, así que una misma clave puede traer otra evidencia en cada uno (p. ej.
// "Faltando más" del 1.er semestre: faltas de junio; con todas las fechas, las de diciembre): por eso
// se devuelven todas, sin juntar por clave. ("Este mes" empieza después del corte: sus alertas nunca
// tienen evidencia anterior.)
function alertasDeLosPeriodos(db, desde, ahora) {
  const hoy = fechaLocal(ahora);
  const hace30 = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 29);
  const periodos = [{ desde, hasta: hoy }, { desde: fechaLocal(hace30), hasta: hoy }];
  for (const semestre of semestresDelAnio(ahora.getFullYear())) {
    if (semestre.desde > hoy) continue;
    periodos.push({ desde: semestre.desde, hasta: semestre.hasta < hoy ? semestre.hasta : hoy, semestre });
  }
  return periodos.flatMap((periodo) => detectarAlertas(db, periodo).alertas);
}

// Alertas pendientes sin gestión con evidencia anterior al corte → "revisada" el día antes del
// corte (aplicarGestion compara la evidencia con la fecha local de actualizado_en), en todos los
// períodos de Auditoría (alertasDeLosPeriodos): basta que lo sea en uno; cada clave se guarda una
// vez. Las que también tienen evidencia desde el corte vuelven a pendiente en los períodos que la
// incluyen; las que solo tienen evidencia reciente no se tocan. Las que ya tenían una gestión del
// usuario tampoco (deshacer() borraría su nota).
function completarAlertas(db, corte, usuario, ahora) {
  const desde = db.prepare('SELECT MIN(fecha) FROM asistencia').pluck().get();
  if (!desde) return { revisadas: 0, siguenPendientes: 0 };
  const alertas = alertasDeLosPeriodos(db, desde, ahora);
  const gestiones = () => db.prepare('SELECT * FROM alerta_gestion').all();
  const candidatas = new Map(); // clave → rut
  for (const a of aplicarGestion(alertas, gestiones())) {
    if (a.estado === 'nueva' && !a.gestion && a.evidencia.some((fecha) => fecha < corte)) candidatas.set(a.clave, a.rut);
  }
  const vispera = aFecha(corte, 20);
  vispera.setDate(vispera.getDate() - 1);
  const guardar = db.prepare(`
    INSERT INTO alerta_gestion (clave, rut, estado, nota, actualizado_en, usuario)
    VALUES (?, ?, 'revisada', ?, ?, ?)
  `);
  for (const [clave, rut] of candidatas) guardar.run(clave, rut, MARCA, vispera.toISOString(), usuario);
  // Marcadas que siguen pendientes en algún período (por faltas desde el corte), una vez por clave
  const siguenPendientes = new Set(aplicarGestion(alertas, gestiones())
    .filter((a) => candidatas.has(a.clave) && a.estado === 'nueva').map((a) => a.clave)).size;
  return { revisadas: candidatas.size, siguenPendientes };
}

// Citaciones agendadas antes del corte → "realizada"; casos abiertos sin movimiento desde el corte
// → cerrados. Los casos a cerrar se eligen antes de tocar las citaciones (eso cambia actualizado_en).
function completarCasos(db, corte) {
  const corteIso = aFecha(corte).toISOString();
  const aCerrar = db.prepare(`
    SELECT c.id_caso FROM caso c
    WHERE c.estado <> 'cerrado' AND c.actualizado_en < @corteIso
      AND NOT EXISTS (SELECT 1 FROM citacion t WHERE t.id_caso = c.id_caso
                      AND (t.fecha >= @corte OR t.actualizado_en >= @corteIso))
  `).pluck().all({ corte, corteIso });

  const citaciones = db.prepare(`
    SELECT id_citacion, id_caso FROM citacion WHERE estado = 'agendada' AND fecha < ?
  `).all(corte);
  const momento = new Date().toISOString();
  const marcar = db.prepare(`
    UPDATE citacion SET estado = 'realizada', acuerdos = COALESCE(acuerdos, @marca), actualizado_en = @momento
    WHERE id_citacion = @id
  `);
  const estadoCaso = db.prepare(`
    UPDATE caso SET estado = @estado, actualizado_en = @momento WHERE id_caso = @id AND estado <> 'cerrado'
  `);
  for (const { id_citacion: id, id_caso: idCaso } of citaciones) {
    marcar.run({ marca: MARCA, momento, id });
    estadoCaso.run({ estado: estadoSegunCitaciones(db, idCaso), momento, id: idCaso });
  }
  for (const id of aCerrar) actualizarCaso(db, id, { estado: 'cerrado', cierre: MARCA });
  return { citaciones: citaciones.length, casos: aCerrar.length };
}

// Revisión sin guardar (mismo cálculo, y al final se deshace todo)
function simulado(db, fn) {
  db.exec('BEGIN');
  try {
    return fn();
  } finally {
    db.exec('ROLLBACK');
  }
}

function mesesValidos(meses) {
  return Number.isInteger(meses) && meses >= MESES_MIN && meses <= MESES_MAX;
}

// → { corte, meses, inasistencias: { justificativos, dias }, atrasos: { justificativos, dias },
//     alertas: { revisadas, siguenPendientes } | null, citaciones, casos (null si no se pidió), simulado }
function completarMesesAnteriores(db, {
  meses = 2, alertas = false, casos = false, simular = false, usuario = null, ahora = new Date(),
} = {}) {
  if (!mesesValidos(meses)) throw new RangeError(`Los meses deben ser un número entre ${MESES_MIN} y ${MESES_MAX}.`);
  const corte = calcularCorte(meses, ahora);
  const ejecutar = simular ? simulado : transaccion;
  return ejecutar(db, () => {
    const inasistencias = completarInasistencias(db, corte, usuario, ahora);
    const atrasos = completarAtrasos(db, corte, usuario, ahora);
    // Las alertas se calculan después de justificar (algunas dependen de lo justificado)
    const resultadoAlertas = alertas ? completarAlertas(db, corte, usuario, ahora) : null;
    const resultadoCasos = casos ? completarCasos(db, corte) : null;
    return {
      corte,
      meses,
      inasistencias,
      atrasos,
      alertas: resultadoAlertas,
      citaciones: resultadoCasos ? resultadoCasos.citaciones : null,
      casos: resultadoCasos ? resultadoCasos.casos : null,
      simulado: simular,
    };
  });
}

// Revierte todo lo que lleva la marca: borra los justificativos y las gestiones de alertas,
// devuelve las citaciones a "agendada" y reabre los casos.
// → { justificativos, alertas, citaciones, casos, simulado }
function deshacer(db, { simular = false } = {}) {
  const ejecutar = simular ? simulado : transaccion;
  return ejecutar(db, () => {
    const justificativos = db.prepare('DELETE FROM justificativo WHERE observacion = ?').run(MARCA).changes;
    const alertas = db.prepare('DELETE FROM alerta_gestion WHERE nota = ?').run(MARCA).changes;
    const citaciones = db.prepare(`
      SELECT id_citacion, id_caso FROM citacion WHERE estado = 'realizada' AND acuerdos = ?
    `).all(MARCA);
    const momento = new Date().toISOString();
    for (const { id_citacion: id, id_caso: idCaso } of citaciones) {
      db.prepare(`UPDATE citacion SET estado = 'agendada', acuerdos = NULL, actualizado_en = ? WHERE id_citacion = ?`)
        .run(momento, id);
      db.prepare(`UPDATE caso SET estado = ?, actualizado_en = ? WHERE id_caso = ? AND estado <> 'cerrado'`)
        .run(estadoSegunCitaciones(db, idCaso), momento, idCaso);
    }
    const casos = db.prepare(`SELECT id_caso FROM caso WHERE estado = 'cerrado' AND cierre = ?`).pluck().all(MARCA);
    for (const id of casos) actualizarCaso(db, id, { estado: 'abierto' });
    return {
      justificativos, alertas, citaciones: citaciones.length, casos: casos.length, simulado: simular,
    };
  });
}

module.exports = {
  completarMesesAnteriores, deshacer, calcularCorte, agruparRachas, mesesValidos, MARCA, MESES_MIN, MESES_MAX,
};
