const express = require('express');
const db = require('../db/conexion');
const { abrirDb, normalizarRut, transaccion } = require('../services/asistencia');
const {
  sqlJustificado, sqlUltimoTipo, recortarSuperpuestos, SIN_JUSTIFICAR, codigoDeTipo,
} = require('../services/justificativos');
const auditoriaSistema = require('../services/auditoria_sistema');
const { generarFichaPdf, nombreFichaPdf } = require('../services/ficha_pdf');
const { riesgoAsistencia } = require('../services/riesgo_asistencia');
const { lineaDeTiempo } = require('../services/bitacora');
const { diasDeClase } = require('../services/feriados');
const { TIPO_NEGATIVA } = require('../services/observaciones');
const { mesesSinAsistencia } = require('../services/incidentes');
const { semestresDelAnio } = require('../services/calendario_escolar');

const router = express.Router();
let dbWritable;

function obtenerDbWritable() {
  if (!dbWritable) dbWritable = abrirDb();
  return dbWritable;
}

// Un justificativo cubre inasistencias, atrasos o ambos (aplica_a NULL = justificativos antiguos)
const APLICA_A = ['inasistencia', 'atraso'];

// Pendientes por alumno. Con ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD (opcionales) `atrasos` y
// `pendientes` cuentan solo ese rango; sin ellos, todo lo descargado.
// `atrasosTotal` y `pendientesTotal` siempre cuentan todo lo descargado del año (los muestra la
// búsqueda rápida, Ctrl K). "Al día" en Alumnos usa los del período. `observaciones` y
// `observacionesNegativas`: libro de clases del período (chip "Con observaciones").
// `faltantes`: { meses, desde, hasta } si faltan meses de asistencia del período, o null.
const sqlAtrasosSinJustificar = (conRango) => `(SELECT COUNT(*) FROM atraso t
  WHERE t.id_matricula = m.id_matricula
    AND t.justificado_portal = 0
    ${conRango ? 'AND (@desde IS NULL OR t.fecha >= @desde) AND (@hasta IS NULL OR t.fecha <= @hasta)' : ''}
    AND NOT ${sqlJustificado('a.rut', 't.fecha', 'atraso')})`;
const sqlInasistenciasSinJustificar = (conRango) => `(SELECT COUNT(*) FROM asistencia s
  WHERE s.id_matricula = m.id_matricula
    AND s.estado IN ('A', 'F')
    ${conRango ? 'AND (@desde IS NULL OR s.fecha >= @desde) AND (@hasta IS NULL OR s.fecha <= @hasta)' : ''}
    AND NOT ${sqlJustificado('a.rut', 's.fecha', 'inasistencia')})`;

const sqlObservaciones = (soloNegativas) => `(SELECT COUNT(*) FROM observacion o
  WHERE o.id_matricula = m.id_matricula
    AND (@desde IS NULL OR o.fecha >= @desde) AND (@hasta IS NULL OR o.fecha <= @hasta)
    ${soloNegativas ? 'AND o.tipo = @negativa' : ''})`;

router.get('/alumnos', (req, res) => {
  const fecha = (valor) => (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : null);
  const rango = { desde: fecha(req.query.desde), hasta: fecha(req.query.hasta) };
  try {
    const alumnos = db.prepare(`
      SELECT a.rut, a.nombres, a.apellidos, c.nombre AS curso,
        ${sqlAtrasosSinJustificar(true)} AS atrasos,
        ${sqlInasistenciasSinJustificar(true)} AS pendientes,
        ${sqlAtrasosSinJustificar(false)} AS atrasosTotal,
        ${sqlInasistenciasSinJustificar(false)} AS pendientesTotal,
        ${sqlObservaciones(false)} AS observaciones,
        ${sqlObservaciones(true)} AS observacionesNegativas
      FROM alumno a
      JOIN matricula m ON m.rut_alumno = a.rut
      JOIN curso c ON c.id_curso = m.id_curso
      WHERE m.anio = (SELECT MAX(anio) FROM matricula)
      ORDER BY c.nombre, a.apellidos, a.nombres
    `).all({ ...rango, negativa: TIPO_NEGATIVA });

    // Meses del período sin asistencia descargada (p. ej. "1.er semestre" en diciembre): el front
    // ofrece descargarlos aparte. null si no falta nada o no se pidió un período.
    const meses = rango.desde && rango.hasta ? mesesSinAsistencia(db, rango) : [];
    const faltantes = meses.length ? { meses, desde: `${meses[0]}-01`, hasta: rango.hasta } : null;

    res.json({ alumnos, faltantes });
  } catch (error) {
    console.error('Error al consultar alumnos:', error.message);
    res.status(500).json({ error: 'No se pudieron cargar los alumnos.' });
  }
});

// 1 si el día tiene un documento adjunto (evidencia) que lo cubre. `fecha` y `tipo` son constantes del código.
const sqlAdjunto = (fecha, tipo) => `EXISTS (SELECT 1 FROM evidencia e
      WHERE e.rut_alumno = @rut AND ${fecha} BETWEEN e.fecha_inicio AND e.fecha_fin
        AND e.id_citacion IS NULL AND (e.aplica_a IS NULL OR e.aplica_a = '${tipo}'))`;

// Ficha del alumno: { alumno, resumen, inasistencias, atrasos, fechasRegistradas }, o null si no
// existe. La usan la ficha (GET /alumnos/:rut) y su PDF (GET /alumnos/:rut/ficha.pdf).
function datosFicha(rutUrl) {
  const rut = normalizarRut(rutUrl);
  const alumno = db.prepare(`
    SELECT a.rut, a.nombres, a.apellidos, c.nombre AS curso, m.anio, m.id_matricula
    FROM alumno a
    JOIN matricula m ON m.rut_alumno = a.rut
    JOIN curso c ON c.id_curso = m.id_curso
    WHERE a.rut = ? AND m.anio = (SELECT MAX(anio) FROM matricula)
    LIMIT 1
  `).get(rut);

  if (!alumno) return null;
  const parametros = { rut: alumno.rut, id_matricula: alumno.id_matricula };

  // Solo los días con inasistencia (A o F); los días presentes no se listan
  const inasistencias = db.prepare(`
    SELECT s.fecha, s.estado,
      ${sqlJustificado('@rut', 's.fecha', 'inasistencia')} AS justificado,
      ${sqlUltimoTipo('@rut', 's.fecha', 'inasistencia')} AS motivo,
      ${sqlAdjunto('s.fecha', 'inasistencia')} AS adjunto
    FROM asistencia s
    WHERE s.id_matricula = @id_matricula AND s.estado IN ('A', 'F')
    ORDER BY s.fecha DESC
  `).all(parametros);

  // Cada atraso por separado (puede haber más de uno el mismo día)
  const atrasos = db.prepare(`
    SELECT id_atraso, fecha, hora_llegada, justificado_portal, justificado_doc, motivo, adjunto,
      CASE WHEN justificado_portal = 1 OR justificado_doc = 1 THEN 1 ELSE 0 END AS justificado
    FROM (
      SELECT t.id_atraso, t.fecha, t.hora_llegada, t.justificado_portal,
        ${sqlJustificado('@rut', 't.fecha', 'atraso')} AS justificado_doc,
        ${sqlUltimoTipo('@rut', 't.fecha', 'atraso')} AS motivo,
        ${sqlAdjunto('t.fecha', 'atraso')} AS adjunto
      FROM atraso t
      WHERE t.id_matricula = @id_matricula
    )
    ORDER BY fecha DESC, hora_llegada DESC
  `).all(parametros);

  // Días con asistencia cargada (la vista calendario distingue "presente" de "sin registro")
  const fechasRegistradas = db.prepare(
    'SELECT DISTINCT fecha FROM asistencia WHERE id_matricula = @id_matricula ORDER BY fecha',
  ).pluck().all(parametros);
  const diasRegistrados = fechasRegistradas.length;

  // Riesgo de cada semestre (la ficha muestra el del período elegido): { semestre1, semestre2 }
  const riesgoSemestres = Object.fromEntries(semestresDelAnio(alumno.anio).map(({ numero, desde, hasta }) => {
    const enRango = (fecha) => fecha >= desde && fecha <= hasta;
    const dias = fechasRegistradas.filter(enRango);
    const faltas = inasistencias.filter((d) => enRango(d.fecha)).length;
    return [`semestre${numero}`, riesgoAsistencia({
      dias: dias.length, presentes: dias.length - faltas, ultimaFecha: dias.at(-1), fin: hasta,
    })];
  }));

  const resumen = {
    diasRegistrados,
    inasistencias: inasistencias.length,
    inasistenciasSinJustificar: inasistencias.filter((d) => !d.justificado).length,
    atrasos: atrasos.length,
    atrasosSinJustificar: atrasos.filter((t) => !t.justificado).length,
    porcentajeAsistencia: diasRegistrados
      ? (diasRegistrados - inasistencias.length) / diasRegistrados
      : null,
    // Alerta temprana: bajo el 85 % o en riesgo (85–90 %), con su margen (services/riesgo_asistencia.js)
    riesgo: riesgoAsistencia({
      dias: diasRegistrados, presentes: diasRegistrados - inasistencias.length, ultimaFecha: fechasRegistradas.at(-1),
    }),
    riesgoSemestres,
  };

  const observaciones = db.prepare(`
    SELECT o.id_observacion AS id, o.fecha, o.fecha_ingreso, o.ingresada_por, o.asignatura,
      o.tipo, o.texto, o.etapa, o.revisado
    FROM observacion o
    JOIN matricula m ON m.id_matricula = o.id_matricula
    WHERE m.rut_alumno = @rut
    ORDER BY o.fecha DESC, o.fecha_ingreso DESC
  `).all(parametros);

  delete alumno.id_matricula;
  return {
    alumno, resumen, inasistencias, atrasos, fechasRegistradas, observaciones,
  };
}

router.get('/alumnos/:rut', (req, res) => {
  try {
    const ficha = datosFicha(req.params.rut);
    if (!ficha) return res.status(404).json({ error: 'No se encontró el alumno.' });
    res.json(ficha);
  } catch (error) {
    console.error('Error al consultar detalle del alumno:', error.message);
    res.status(500).json({ error: 'No se pudo cargar el detalle del alumno.' });
  }
});

// Ficha del alumno en PDF (mismo contenido que la impresión de la ficha).
// ?bitacora=1 agrega la bitácora (va solo si se pide: puede tener información sensible)
router.get('/alumnos/:rut/ficha.pdf', async (req, res) => {
  try {
    const ficha = datosFicha(req.params.rut);
    if (!ficha) return res.status(404).json({ error: 'No se encontró el alumno.' });
    const bitacora = req.query.bitacora === '1'
      ? lineaDeTiempo(obtenerDbWritable(), ficha.alumno.rut, req.usuario)
      : null;
    const buffer = await generarFichaPdf({ ...ficha, bitacora });
    const nombre = nombreFichaPdf(ficha.alumno);
    const ascii = nombre.normalize('NFD').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    res.send(buffer);
  } catch (error) {
    console.error('Error al generar la ficha en PDF:', error.message);
    res.status(500).json({ error: 'No se pudo generar la ficha en PDF.' });
  }
});

// Rango { desde, hasta } con fechas válidas y en orden
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const rangoValido = (r) => Boolean(r) && FECHA.test(r.desde) && FECHA.test(r.hasta) && r.hasta >= r.desde;
const MAX_RANGOS = 60;
// Tipos que corresponden a un solo tipo de registro (por su código del Master, justificativos.js):
// "el alumno ingresa tarde" es de atrasos y "suspendido" es de inasistencias
const TIPO_SOLO_PARA = { 5: 'atraso', 6: 'inasistencia' };

// Justificar (o marcar como no justificado). Con rangos: [{ desde, hasta }] se justifican solo los
// días elegidos (un justificativo por tramo); con desde/hasta, un solo rango (como antes).
router.post('/alumnos/:rut/justificativos', (req, res) => {
  try {
    const {
      tipo, desde, hasta, duracionMs, aplicaA, rangos: rangosPedidos,
    } = req.body ?? {};
    const rangos = Array.isArray(rangosPedidos) ? rangosPedidos : [{ desde, hasta }];
    if (typeof tipo !== 'string' || !tipo.trim() || tipo.length > 100
      || !rangos.length || rangos.length > MAX_RANGOS || !rangos.every(rangoValido)) {
      return res.status(400).json({ error: 'Tipo y rango de fechas inválidos.' });
    }
    if (duracionMs !== undefined && duracionMs !== null && (!Number.isSafeInteger(duracionMs) || duracionMs < 0)) {
      return res.status(400).json({ error: 'La duración del registro no es válida.' });
    }
    if (aplicaA !== undefined && aplicaA !== null && !APLICA_A.includes(aplicaA)) {
      return res.status(400).json({ error: 'El justificativo debe aplicar a inasistencias o atrasos.' });
    }
    const soloPara = TIPO_SOLO_PARA[codigoDeTipo(tipo)];
    if (soloPara && aplicaA && aplicaA !== soloPara) {
      return res.status(400).json({
        error: soloPara === 'atraso'
          ? 'Ese tipo de justificativo es solo para atrasos.'
          : 'Ese tipo de justificativo es solo para inasistencias.',
      });
    }

    const rut = normalizarRut(req.params.rut);
    const alumno = db.prepare('SELECT rut FROM alumno WHERE rut = ?').get(rut);
    if (!alumno) return res.status(404).json({ error: 'No se encontró el alumno.' });

    // Cada nuevo justificativo sobrescribe a los anteriores del mismo tipo en esas fechas.
    // Todo en una transacción: o se guardan todos los tramos o ninguno.
    const dbw = obtenerDbWritable();
    const insertar = dbw.prepare(`
      INSERT INTO justificativo
        (rut_alumno, tipo_documento, fecha_inicio, fecha_fin, estado_documento, duracion_ms, creado_en, aplica_a, creado_por)
      VALUES (?, ?, ?, ?, 'APROBADO', ?, ?, ?, ?)
    `);
    const porId = dbw.prepare('SELECT * FROM justificativo WHERE id_justificativo = ?');
    const creadoEn = new Date().toISOString();
    const ids = transaccion(dbw, () => rangos.map((r, i) => {
      // La duración (KPI RTO) va solo en el primero: fue un solo registro del inspector
      // creado_por: quién lo registró, para la línea de tiempo de la bitácora
      const { lastInsertRowid } = insertar.run(alumno.rut, tipo.trim(), r.desde, r.hasta,
        i === 0 ? duracionMs ?? null : null, creadoEn, aplicaA ?? null, req.usuario?.nombre || null);
      recortarSuperpuestos(dbw, porId.get(lastInsertRowid));
      return Number(lastInsertRowid);
    }));

    // PR-04: días de los rangos con asistencia cargada que no son la falta que se justifica
    // (presente, o sin atraso si es un justificativo de atrasos). Se guarda igual, pero
    // se avisa y queda registrado como inconsistencia en sistema.log.
    const consultaSinRegistro = dbw.prepare(aplicaA === 'atraso'
      ? `SELECT s.fecha FROM asistencia s
          JOIN matricula m ON m.id_matricula = s.id_matricula
          WHERE m.rut_alumno = ? AND s.fecha BETWEEN ? AND ?
            AND NOT EXISTS (SELECT 1 FROM atraso t WHERE t.id_matricula = s.id_matricula AND t.fecha = s.fecha)
          ORDER BY s.fecha`
      : `SELECT s.fecha FROM asistencia s
          JOIN matricula m ON m.id_matricula = s.id_matricula
          WHERE m.rut_alumno = ? AND s.fecha BETWEEN ? AND ? AND s.estado = 'P'
          ORDER BY s.fecha`).pluck();
    const fechasSinRegistro = tipo.trim() === SIN_JUSTIFICAR ? []
      : [...new Set(rangos.flatMap((r) => consultaSinRegistro.all(alumno.rut, r.desde, r.hasta)))].sort();
    const id = ids[0];
    if (fechasSinRegistro.length) {
      try {
        auditoriaSistema.registrar('justificativo.inconsistencia', req.usuario?.nombre, {
          id, ids, rut: alumno.rut, aplicaA: aplicaA ?? null, fechas: fechasSinRegistro,
        });
      } catch (error) {
        console.error('No se pudo registrar la inconsistencia del justificativo:', error.message);
      }
    }
    res.status(201).json({ id, ids, fechasSinRegistro });
  } catch (error) {
    console.error('Error al crear justificativo:', error.message);
    res.status(500).json({ error: 'No se pudo guardar el justificativo.' });
  }
});

// Agrupa filas (ordenadas por hora_inicio) en bloques: [{ hora_inicio, hora_fin, alumnos }]
function agruparBloques(filas) {
  const bloques = [];
  for (const { hora_inicio, hora_fin, ...alumno } of filas) {
    let bloque = bloques.at(-1);
    if (!bloque || bloque.hora_inicio !== hora_inicio) {
      bloque = { hora_inicio, hora_fin, alumnos: [] };
      bloques.push(bloque);
    }
    bloque.alumnos.push(alumno);
  }
  return bloques;
}

// Varios días (vista semanal): [{ curso, alumnos: [{ rut, apellidos, nombres, dias: { fecha: [bloques] } }] }]
// a partir de filas ordenadas por curso, alumno, fecha y hora.
function agruparSemana(filas) {
  const cursos = new Map();
  for (const { curso, rut, apellidos, nombres, fecha, ...bloque } of filas) {
    if (!cursos.has(curso)) cursos.set(curso, new Map());
    const alumnos = cursos.get(curso);
    if (!alumnos.has(rut)) alumnos.set(rut, { rut, apellidos, nombres, dias: {} });
    (alumnos.get(rut).dias[fecha] ||= []).push(bloque);
  }
  return [...cursos].map(([curso, alumnos]) => ({ curso, alumnos: [...alumnos.values()] }));
}

const MAX_DIAS_CLASE = 14;
const diasEntre = (desde, hasta) => {
  const fecha = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); };
  return Math.round((fecha(hasta) - fecha(desde)) / 86400000);
};

// Asistencia por clase guardada, agrupada por bloque.
// ?curso=7°A&fecha=2026-11-25 -> { curso, fecha, bloques }
// ?fecha=2026-11-25 (todos los cursos) -> { fecha, cursos: [{ curso, bloques }] }
// ?desde&hasta[&curso][&rut] (máx. 14 días) -> { desde, hasta, dias, faltantes, cursos: [{ curso, alumnos }] }
//   rut: solo ese alumno (pestaña "Por clase" de la ficha); dias y faltantes siguen siendo del colegio.
//   dias: días de clases del rango (sin fines de semana, feriados ni futuros); faltantes: los que no
//   tienen nada guardado (se ofrecen descargar con POST /sync/asistencia-clase { desde, hasta }).
router.get('/clase', (req, res) => {
  const curso = typeof req.query.curso === 'string' ? req.query.curso.trim() : '';
  const fecha = typeof req.query.fecha === 'string' ? req.query.fecha : '';
  const { desde, hasta } = req.query;
  const rut = typeof req.query.rut === 'string' && req.query.rut.trim() ? normalizarRut(req.query.rut) : '';
  if (typeof desde === 'string' || typeof hasta === 'string') {
    if (!FECHA.test(desde || '') || !FECHA.test(hasta || '') || hasta < desde || diasEntre(desde, hasta) >= MAX_DIAS_CLASE) {
      return res.status(400).json({ error: `Indica desde y hasta (YYYY-MM-DD), de ${MAX_DIAS_CLASE} días como máximo.` });
    }
    try {
      const filas = db.prepare(`
        SELECT c.nombre AS curso, al.rut, al.apellidos, al.nombres, ac.fecha, ac.hora_inicio, ac.hora_fin, ac.estado
        FROM asistencia_clase ac
        JOIN matricula m ON m.id_matricula = ac.id_matricula
        JOIN alumno al   ON al.rut = m.rut_alumno
        JOIN curso c     ON c.id_curso = m.id_curso
        WHERE ac.fecha BETWEEN ? AND ? AND (? = '' OR c.nombre = ?) AND (? = '' OR al.rut = ?)
        ORDER BY c.nombre, al.apellidos, al.nombres, al.rut, ac.fecha, ac.hora_inicio
      `).all(desde, hasta, curso, curso, rut, rut);
      const conDatos = new Set(db.prepare('SELECT DISTINCT fecha FROM asistencia_clase WHERE fecha BETWEEN ? AND ?')
        .pluck().all(desde, hasta));
      const dias = diasDeClase(desde, hasta);
      return res.json({
        desde, hasta, dias, faltantes: dias.filter((dia) => !conDatos.has(dia)), cursos: agruparSemana(filas),
      });
    } catch (error) {
      console.error('Error al consultar asistencia por clase:', error.message);
      return res.status(500).json({ error: 'No se pudo cargar la asistencia por clase.' });
    }
  }
  if (!FECHA.test(fecha)) {
    return res.status(400).json({ error: 'Indica la fecha (YYYY-MM-DD).' });
  }
  try {
    const filas = db.prepare(`
      SELECT c.nombre AS curso, ac.hora_inicio, ac.hora_fin, al.rut, al.apellidos, al.nombres, ac.estado
      FROM asistencia_clase ac
      JOIN matricula m ON m.id_matricula = ac.id_matricula
      JOIN alumno al   ON al.rut = m.rut_alumno
      JOIN curso c     ON c.id_curso = m.id_curso
      WHERE ac.fecha = ? AND (? = '' OR c.nombre = ?)
      ORDER BY c.nombre, ac.hora_inicio, al.apellidos, al.nombres
    `).all(fecha, curso, curso);

    if (curso) {
      return res.json({ curso, fecha, bloques: agruparBloques(filas.map(({ curso: _c, ...fila }) => fila)) });
    }
    const porCurso = new Map();
    for (const { curso: nombre, ...fila } of filas) {
      if (!porCurso.has(nombre)) porCurso.set(nombre, []);
      porCurso.get(nombre).push(fila);
    }
    res.json({
      fecha,
      cursos: [...porCurso].map(([nombre, filasCurso]) => ({ curso: nombre, bloques: agruparBloques(filasCurso) })),
    });
  } catch (error) {
    console.error('Error al consultar asistencia por clase:', error.message);
    res.status(500).json({ error: 'No se pudo cargar la asistencia por clase.' });
  }
});

module.exports = router;
