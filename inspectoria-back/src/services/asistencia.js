const xlsx = require('xlsx');
const Database = require('better-sqlite3');
const { DB_PATH } = require('../db/ruta');
const { SIN_JUSTIFICAR, sqlJustificado, normalizarJustificativos } = require('./justificativos');
const { diaNoCuenta, quitarRegistrosSinClases, quitarRegistrosFuturos } = require('./feriados');

const MESES = { enero:1, febrero:2, marzo:3, abril:4, mayo:5, junio:6, julio:7,
  agosto:8, septiembre:9, setiembre:9, octubre:10, noviembre:11, diciembre:12 };
// Helpers compartidos con atrasos.js: ambas fuentes deben normalizar IGUAL
const normalizarRut = r => String(r).replace(/\./g, '').replace(/\s/g, '').trim(); // 25.534.846-9 -> 25534846-9
const normalizarCurso = c => String(c).replace(/\s+/g, ' ').trim();
// '25990754-3' → '25.990.754-3' (igual que formatearRut del front; así lo muestra el portal)
function formatearRut(rut) {
  const [cuerpo, dv] = String(rut).split('-');
  if (!dv || !/^\d+$/.test(cuerpo)) return rut;
  return `${cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}
function separarNombre(n) {                                              // "Aravena Ruiz, Trinidad"
  const [apellidos, ...resto] = String(n).split(',');
  return { apellidos: apellidos.trim(), nombres: resto.join(',').trim() };
}

// "Sí" / "Presente" -> "si" / "presente" (sin tildes ni mayúsculas)
const normalizarTexto = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

/** Índice de cada columna requerida de una tabla del portal, buscada por el nombre del encabezado. */
function columnasPorNombre(headers, requeridas, origen) {
  const idx = {};
  headers.forEach((h, i) => { idx[normalizarTexto(h).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()] = i; });
  const faltan = requeridas.filter((k) => !(k in idx));
  if (faltan.length) throw new Error(`Columnas no encontradas en ${origen}: ${faltan.join(', ')}`);
  return idx;
}

const ESTADOS = { '●': 'P', '✕': 'A', '✗': 'A', '×': 'A', 'X': 'A', 'x': 'A' };
// "F" en el Excel del portal es Feriado (así lo dice su leyenda): un día sin clases para el portal,
// también las vacaciones que el portal tenga como no lectivas. No es una falta y no se guarda.
const FERIADO_PORTAL = 'F';

/** Convierte el Buffer del xlsx en un objeto estructurado. */
function parsearAsistencia(buffer) {
  const wb = xlsx.read(buffer, { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  // header:1 -> matriz de filas; el archivo es un reporte, NO una tabla plana
  const filas = xlsx.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });

  // Fila 2: "Curso 7°A · Julio 2026 · Etapa: Cerrada"
  const meta = String(filas[1]?.[0] ?? '').match(/Curso\s+(.+?)\s*·\s*(\p{L}+)\s+(\d{4})(?:\s*·\s*Etapa:\s*(.+))?/u);
  if (!meta) throw new Error('No pude leer curso/mes/año en A2: ' + filas[1]?.[0]);
  const [, curso, mesNombre, anio, etapa] = meta;
  const mes = MESES[mesNombre.toLowerCase()];
  if (!mes) throw new Error('Mes desconocido: ' + mesNombre);

  // Encabezado: la fila cuya primera celda es "Alumno" (no asumimos que sea la 3)
  const iHead = filas.findIndex(f => f[0] === 'Alumno');
  if (iHead < 0) throw new Error('No encontré la fila de encabezado');
  const head = filas[iHead];

  // Columnas de días: "M 1", "J 2", ... -> número de día
  const dias = [];
  head.forEach((h, col) => {
    const m = typeof h === 'string' && h.trim().match(/^[LMJVSD]\s+(\d{1,2})$/);
    if (m) dias.push({ col, dia: +m[1] });
  });
  const colPresentes = head.indexOf('Presentes');
  const colAusentes = head.indexOf('Ausentes');

  const alumnos = [];
  for (let i = iHead + 1; i < filas.length; i++) {
    const f = filas[i];
    if (!f[0] || !f[1]) break; // fin de la tabla (después vienen leyenda y notas)
    const rut = normalizarRut(f[1]);
    const registros = dias.flatMap(({ col, dia }) => {
      const raw = String(f[col] ?? '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
      if (raw === '' || raw === FERIADO_PORTAL) return []; // día sin clases o sin registro: no se guarda
      const estado = ESTADOS[raw];
      if (!estado) throw new Error(`Simbolo desconocido "${raw}" (${f[0]}, día ${dia})`);
      return [{ fecha: `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`, estado }];
    });
    // Control de integridad contra los totales del propio reporte
    const p = registros.filter(r => r.estado === 'P').length;
    const a = registros.filter(r => r.estado === 'A').length;
    if (p !== f[colPresentes] || a !== f[colAusentes])
      throw new Error(`Totales no cuadran para ${f[0]}: calculado ${p}/${a}, reporte ${f[colPresentes]}/${f[colAusentes]}`);
    alumnos.push({ rut, ...separarNombre(f[0]), registros });
  }
  return { curso: normalizarCurso(curso), anio: +anio, mes, etapa: etapa?.trim() ?? null, alumnos };
}

/** Ejecuta fn() dentro de una transacción: todo o nada. Devuelve lo que devuelva fn. */
function transaccion(db, fn) {
  db.exec('BEGIN');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function abrirDb(ruta = DB_PATH) {
  const db = new Database(ruta);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS curso (
      id_curso INTEGER PRIMARY KEY,
      nombre   TEXT NOT NULL UNIQUE                 -- ej. '7°A'
    );

    CREATE TABLE IF NOT EXISTS alumno (
      rut       TEXT PRIMARY KEY,                   -- sin puntos: 25534846-9
      nombres   TEXT NOT NULL,
      apellidos TEXT NOT NULL
    );

    -- Un alumno puede estar en cursos distintos en años distintos
    CREATE TABLE IF NOT EXISTS matricula (
      id_matricula INTEGER PRIMARY KEY,
      rut_alumno   TEXT    NOT NULL REFERENCES alumno(rut),
      id_curso     INTEGER NOT NULL REFERENCES curso(id_curso),
      anio         INTEGER NOT NULL,
      UNIQUE (rut_alumno, id_curso, anio)
    );

    CREATE TABLE IF NOT EXISTS asistencia (
      id_asistencia INTEGER PRIMARY KEY,
      id_matricula  INTEGER NOT NULL REFERENCES matricula(id_matricula),
      fecha         TEXT    NOT NULL,               -- YYYY-MM-DD
      estado        TEXT    NOT NULL CHECK (estado IN ('P','A','F')),
      UNIQUE (id_matricula, fecha)
    );
    CREATE INDEX IF NOT EXISTS idx_asistencia_fecha ON asistencia(fecha);

    -- No se llena con el importador: lo usarás cuando tengas los justificativos
    CREATE TABLE IF NOT EXISTS justificativo (
      id_justificativo INTEGER PRIMARY KEY,
      rut_alumno       TEXT NOT NULL REFERENCES alumno(rut),
      tipo_documento   TEXT NOT NULL,
      fecha_inicio     TEXT NOT NULL,
      fecha_fin        TEXT NOT NULL,
      estado_documento TEXT NOT NULL DEFAULT 'PENDIENTE'
        CHECK (estado_documento IN ('PENDIENTE','APROBADO','RECHAZADO')),
      duracion_ms      INTEGER,
      creado_en        TEXT,
      aplica_a         TEXT,                       -- 'inasistencia' | 'atraso' | NULL (ambos)
      observacion      TEXT,                       -- columna OBS del Master de registro
      CHECK (fecha_fin >= fecha_inicio)
    );
    CREATE INDEX IF NOT EXISTS idx_just_alumno ON justificativo(rut_alumno, fecha_inicio, fecha_fin);
  `);
  const columnasJustificativo = db.pragma('table_info(justificativo)');
  if (!columnasJustificativo.some((columna) => columna.name === 'duracion_ms')) {
    db.exec('ALTER TABLE justificativo ADD COLUMN duracion_ms INTEGER');
  }
  if (!columnasJustificativo.some((columna) => columna.name === 'creado_en')) {
    db.exec('ALTER TABLE justificativo ADD COLUMN creado_en TEXT');
  }
  if (!columnasJustificativo.some((columna) => columna.name === 'aplica_a')) {
    db.exec('ALTER TABLE justificativo ADD COLUMN aplica_a TEXT');
  }
  if (!columnasJustificativo.some((columna) => columna.name === 'observacion')) {
    db.exec('ALTER TABLE justificativo ADD COLUMN observacion TEXT');
  }
  // Quién lo registró (para la línea de tiempo de la bitácora); los antiguos e importados quedan en NULL
  if (!columnasJustificativo.some((columna) => columna.name === 'creado_por')) {
    db.exec('ALTER TABLE justificativo ADD COLUMN creado_por TEXT');
  }
  // Las vistas creadas con una regla de justificación anterior se recrean una sola vez
  for (const vista of ['v_asistencia', 'v_atraso']) {
    const fila = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'view' AND name = ?").get(vista);
    if (fila && !fila.sql.includes(SIN_JUSTIFICAR)) db.exec(`DROP VIEW ${vista}`);
  }
  db.exec(`
    -- Vista cómoda: cada fila de asistencia con su alumno, curso y si la ausencia está justificada
    CREATE VIEW IF NOT EXISTS v_asistencia AS
    SELECT a.id_asistencia, al.rut, al.apellidos, al.nombres, c.nombre AS curso,
           m.anio, a.fecha, a.estado,
           CASE WHEN a.estado IN ('A','F') AND ${sqlJustificado('al.rut', 'a.fecha', 'inasistencia')}
                THEN 1 ELSE 0 END AS justificada
    FROM asistencia a
    JOIN matricula m ON m.id_matricula = a.id_matricula
    JOIN alumno al   ON al.rut = m.rut_alumno
    JOIN curso c     ON c.id_curso = m.id_curso;

    -- Atrasos marcados en portería; se extraen de la tabla HTML del portal
    CREATE TABLE IF NOT EXISTS atraso (
      id_atraso          INTEGER PRIMARY KEY,
      id_matricula       INTEGER NOT NULL REFERENCES matricula(id_matricula),
      fecha              TEXT    NOT NULL,          -- YYYY-MM-DD
      hora_llegada       TEXT    NOT NULL,          -- HH:MM
      justificado_portal INTEGER NOT NULL CHECK (justificado_portal IN (0,1)),
      UNIQUE (id_matricula, fecha, hora_llegada)
    );
    CREATE INDEX IF NOT EXISTS idx_atraso_fecha ON atraso(fecha);

    -- Asistencia por bloque horario ("Asistencia por clase" del portal), extraída de su tabla HTML
    CREATE TABLE IF NOT EXISTS asistencia_clase (
      id_asistencia_clase INTEGER PRIMARY KEY,
      id_matricula INTEGER NOT NULL REFERENCES matricula(id_matricula),
      fecha        TEXT    NOT NULL,              -- YYYY-MM-DD
      hora_inicio  TEXT    NOT NULL,              -- HH:MM
      hora_fin     TEXT    NOT NULL,              -- HH:MM
      estado       TEXT    NOT NULL CHECK (estado IN ('P','A','T')),
      UNIQUE (id_matricula, fecha, hora_inicio)
    );
    CREATE INDEX IF NOT EXISTS idx_asistencia_clase_fecha ON asistencia_clase(fecha);

    -- Observaciones del libro de clases del portal (Libro de clases → Observaciones)
    CREATE TABLE IF NOT EXISTS observacion (
      id_observacion INTEGER PRIMARY KEY,
      id_matricula   INTEGER NOT NULL REFERENCES matricula(id_matricula),
      fecha          TEXT    NOT NULL,            -- YYYY-MM-DD
      fecha_ingreso  TEXT,                        -- YYYY-MM-DD HH:MM:SS
      ingresada_por  TEXT,
      asignatura     TEXT,
      tipo           TEXT    NOT NULL,
      texto          TEXT    NOT NULL,
      etapa          TEXT,
      revisado       INTEGER NOT NULL DEFAULT 0 CHECK (revisado IN (0,1))
    );
    CREATE INDEX IF NOT EXISTS idx_observacion_matricula ON observacion(id_matricula);

    CREATE TABLE IF NOT EXISTS sync_ejecucion (
      id_ejecucion INTEGER PRIMARY KEY,
      fecha        TEXT    NOT NULL,
      exitosa      INTEGER NOT NULL CHECK (exitosa IN (0,1))
    );
    CREATE INDEX IF NOT EXISTS idx_sync_ejecucion_fecha ON sync_ejecucion(fecha);

    -- Gestión de alertas de patrones (Auditar → Alertas). NO se borra al cerrar la app:
    -- solo guarda qué se hizo con cada alerta, no la asistencia. Sin FK a alumno porque
    -- esa tabla sí se vacía. clave = rut:tipo:variante
    CREATE TABLE IF NOT EXISTS alerta_gestion (
      clave          TEXT PRIMARY KEY,
      rut            TEXT NOT NULL,
      estado         TEXT NOT NULL CHECK (estado IN ('revisada','citado','descartada')),
      nota           TEXT,
      actualizado_en TEXT NOT NULL,
      usuario        TEXT
    );

    -- Casos y citaciones (Fase 4): seguimiento de un alumno por un motivo y las citaciones al
    -- apoderado. NO se borran al cerrar la app. Sin FK a alumno (esa tabla se vacía): el caso
    -- guarda una copia del nombre y el curso. No hay datos del apoderado (carta genérica).
    CREATE TABLE IF NOT EXISTS caso (
      id_caso        INTEGER PRIMARY KEY,
      rut            TEXT NOT NULL,
      nombres        TEXT NOT NULL,
      apellidos      TEXT NOT NULL,
      curso          TEXT,
      motivo         TEXT NOT NULL CHECK (motivo IN ('inasistencias','atrasos','patron','otro')),
      descripcion    TEXT,
      estado         TEXT NOT NULL DEFAULT 'abierto'
                     CHECK (estado IN ('abierto','citado','seguimiento','cerrado')),
      clave_alerta   TEXT,                       -- si nació de una alerta de patrones
      cierre         TEXT,                       -- comentario al cerrar
      creado_en      TEXT NOT NULL,
      creado_por     TEXT,
      actualizado_en TEXT NOT NULL,
      cerrado_en     TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_caso_rut ON caso(rut);

    CREATE TABLE IF NOT EXISTS citacion (
      id_citacion    INTEGER PRIMARY KEY,
      id_caso        INTEGER NOT NULL REFERENCES caso(id_caso),
      fecha          TEXT NOT NULL,              -- YYYY-MM-DD
      hora           TEXT NOT NULL,              -- HH:MM
      lugar          TEXT,
      estado         TEXT NOT NULL DEFAULT 'agendada'
                     CHECK (estado IN ('agendada','realizada','no_asistio','cancelada')),
      acuerdos       TEXT,
      compromiso     INTEGER CHECK (compromiso IN (0,1)),
      revisar_el     TEXT,                       -- fecha de revisión del compromiso
      creado_en      TEXT NOT NULL,
      creado_por     TEXT,
      actualizado_en TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_citacion_fecha ON citacion(fecha);
    CREATE INDEX IF NOT EXISTS idx_citacion_caso ON citacion(id_caso);

    -- Bitácora del alumno: observaciones, entrevistas y contactos que anota Inspectoría.
    -- NO se borra al cerrar la app. Sin FK a alumno (esa tabla se vacía). creado_por_id permite
    -- reconocer al autor aunque cambie su nombre de usuario (solo el autor edita; el admin borra).
    CREATE TABLE IF NOT EXISTS bitacora (
      id_bitacora    INTEGER PRIMARY KEY,
      rut            TEXT NOT NULL,
      fecha          TEXT NOT NULL,              -- YYYY-MM-DD del hecho
      tipo           TEXT NOT NULL CHECK (tipo IN
                     ('observacion','entrevista_alumno','entrevista_apoderado','contacto_apoderado','otro')),
      texto          TEXT NOT NULL,              -- máx. 2000
      creado_en      TEXT NOT NULL,
      creado_por     TEXT,
      creado_por_id  INTEGER,
      editado_en     TEXT,
      editado_por    TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_bitacora_rut ON bitacora(rut, fecha);

    -- Documento adjunto a un justificativo (foto o PDF del certificado, correo, etc.).
    -- Va ligado al alumno y a su propio rango de fechas, no a la fila del justificativo:
    -- recortarSuperpuestos parte o borra justificativos y el documento debe seguir.
    -- El archivo está cifrado en DATA_DIR/evidencias/<archivo>; nunca se guarda el texto del OCR.
    -- Sobrevive a la limpieza al cerrar (y su alumno también) y no va en los respaldos.
    CREATE TABLE IF NOT EXISTS evidencia (
      id_evidencia   INTEGER PRIMARY KEY,
      rut_alumno     TEXT NOT NULL REFERENCES alumno(rut),
      fecha_inicio   TEXT NOT NULL,               -- YYYY-MM-DD
      fecha_fin      TEXT NOT NULL,
      aplica_a       TEXT,                        -- 'inasistencia' | 'atraso' | NULL (ambos)
      tipo_documento TEXT NOT NULL,
      nombre_archivo TEXT NOT NULL,
      mime           TEXT NOT NULL,
      tamano         INTEGER NOT NULL,
      sha256         TEXT NOT NULL,
      archivo        TEXT NOT NULL UNIQUE,        -- nombre del .bin cifrado
      medico_nombre  TEXT,
      medico_rut     TEXT,
      creado_en      TEXT NOT NULL,
      creado_por     TEXT,
      CHECK (fecha_fin >= fecha_inicio)
    );
    CREATE INDEX IF NOT EXISTS idx_evidencia_rut ON evidencia(rut_alumno);

    -- Cada atraso con: estado de asistencia ese día, justificado según el portal
    -- y justificado según TUS justificativos aprobados (para detectar desacuerdos)
    CREATE VIEW IF NOT EXISTS v_atraso AS
    SELECT t.id_atraso, al.rut, al.apellidos, al.nombres, c.nombre AS curso, m.anio,
           t.fecha, t.hora_llegada, t.justificado_portal,
           ${sqlJustificado('al.rut', 't.fecha', 'atraso')} AS justificado_doc,
           (SELECT s.estado FROM asistencia s
            WHERE s.id_matricula = m.id_matricula AND s.fecha = t.fecha) AS estado_dia
    FROM atraso t
    JOIN matricula m ON m.id_matricula = t.id_matricula
    JOIN alumno al   ON al.rut = m.rut_alumno
    JOIN curso c     ON c.id_curso = m.id_curso;
  `);
  // Foto del acta de una reunión (evidencia ligada a una citación, no a un justificativo): NULL = documento
  // de justificativo. Sin FK: la citación nunca se borra. No cuenta como "documento adjunto" de unas faltas.
  if (!db.pragma('table_info(evidencia)').some((columna) => columna.name === 'id_citacion')) {
    db.exec('ALTER TABLE evidencia ADD COLUMN id_citacion INTEGER');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_evidencia_citacion ON evidencia(id_citacion)');
  // Limpia duplicados de justificativos guardados antes de que se sobrescribieran (solo si hay)
  transaccion(db, () => normalizarJustificativos(db));
  // Antes el "F" (Feriado) del Excel del portal se guardaba como estado 'F' y contaba como falta
  // (así aparecían las vacaciones de invierno como inasistencias). Nada más escribe 'F': se quita.
  db.prepare("DELETE FROM asistencia WHERE estado = 'F'").run();
  // Un feriado o unas vacaciones (Ajustes → Año escolar) no cuentan en la asistencia (services/feriados.js)
  quitarRegistrosSinClases(db);
  // Ni días que todavía no ocurren (el portal de prueba publica el mes completo)
  quitarRegistrosFuturos(db);
  return db;
}

/** Crea curso, alumno y matrícula si no existen y devuelve sus ids (lo usan los guardar*). */
function preparadorMatricula(db) {
  const upCurso = db.prepare(`INSERT INTO curso (nombre) VALUES (?) ON CONFLICT(nombre) DO NOTHING`);
  const getCurso = db.prepare(`SELECT id_curso FROM curso WHERE nombre = ?`);
  const upAlumno = db.prepare(`INSERT INTO alumno (rut, nombres, apellidos) VALUES (@rut, @nombres, @apellidos)
    ON CONFLICT(rut) DO UPDATE SET nombres = excluded.nombres, apellidos = excluded.apellidos`);
  const upMat = db.prepare(`INSERT INTO matricula (rut_alumno, id_curso, anio) VALUES (?, ?, ?)
    ON CONFLICT(rut_alumno, id_curso, anio) DO NOTHING`);
  const getMat = db.prepare(`SELECT id_matricula FROM matricula WHERE rut_alumno = ? AND id_curso = ? AND anio = ?`);
  return {
    curso: (nombre) => {
      upCurso.run(nombre);
      return getCurso.get(nombre).id_curso;
    },
    matricula: (al, idCurso, anio) => {
      upAlumno.run({ rut: al.rut, nombres: al.nombres, apellidos: al.apellidos });
      upMat.run(al.rut, idCurso, anio);
      return getMat.get(al.rut, idCurso, anio).id_matricula;
    },
  };
}

function guardar(db, data, { transaccionar = true } = {}) {
  const ids = preparadorMatricula(db);
  const upAsis = db.prepare(`INSERT INTO asistencia (id_matricula, fecha, estado) VALUES (?, ?, ?)
    ON CONFLICT(id_matricula, fecha) DO UPDATE SET estado = excluded.estado`);
  const desde = `${data.anio}-${String(data.mes).padStart(2, '0')}-01`;
  const hasta = `${data.anio}-${String(data.mes).padStart(2, '0')}-${new Date(data.anio, data.mes, 0).getDate()}`;
  const borrar = db.prepare(`DELETE FROM asistencia
    WHERE fecha BETWEEN ? AND ? AND id_matricula IN (
      SELECT m.id_matricula FROM matricula m
      JOIN curso c ON c.id_curso = m.id_curso
      WHERE c.nombre = ? AND m.anio = ?
    )`);

  const ejecutar = () => {
    // El reporte mensual es la fuente completa del alcance: elimina días
    // que ya no aparecen antes de insertar la versión actual.
    borrar.run(desde, hasta, data.curso, data.anio);
    const idCurso = ids.curso(data.curso);
    let n = 0;
    for (const al of data.alumnos) {
      const id_matricula = ids.matricula(al, idCurso, data.anio);
      for (const r of al.registros) {
        if (diaNoCuenta(r.fecha)) continue; // un feriado, vacaciones o un día futuro no cuentan en la asistencia
        upAsis.run(id_matricula, r.fecha, r.estado);
        n++;
      }
    }
    return n;
  };
  return transaccionar ? transaccion(db, ejecutar) : ejecutar();
}

module.exports = {
  parsearAsistencia, abrirDb, guardar, transaccion, preparadorMatricula, normalizarRut, normalizarCurso, separarNombre,
  normalizarTexto, columnasPorNombre, formatearRut,
};