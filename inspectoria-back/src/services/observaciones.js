const {
  normalizarRut, normalizarCurso, separarNombre, transaccion, preparadorMatricula, normalizarTexto, columnasPorNombre,
} = require('./asistencia');
const { motivoSinClases } = require('./feriados');

const COLUMNAS = {
  alumno: 'alumno',
  curso: 'curso',
  fecha: 'fecha observacion',
  ingreso: 'fecha ingreso',
  autor: 'ingresada por',
  asignatura: 'asignatura',
  tipo: 'tipo observacion',
  texto: 'observacion',
  etapa: 'etapa',
  revisado: 'revisado',
};
// Tipos y etapas del formulario del portal, en la forma en que se guardan (tras `oracion`).
// El portal los muestra en MAYÚSCULAS: al escribir se eligen comparando sin tildes ni mayúsculas.
// Misma lista en el front (logica/observaciones.js).
const TIPOS = ['Anotación negativa', 'Anotación positiva', 'Observación general', 'Citación apoderado',
  'Entrevista estudiante', 'Entrevista apoderado'];
const ETAPAS = ['Ingreso', 'En seguimiento', 'Cerrada'];
// Tipo que cuenta para la alerta "Muchas anotaciones negativas"
const TIPO_NEGATIVA = TIPOS[0];
// Largos máximos que acepta el portal de prueba
const MAX = { asignatura: 120, ingresadaPor: 120, texto: 4000 };
const RUT_AL_FINAL = /(\d{1,2}\.?\d{3}\.?\d{3}-[\dkK])\s*$/;
const FECHA = /^(\d{2})[-/](\d{2})[-/](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

const limpio = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// "OBSERVACIÓN GENERAL" -> "Observación general"
const oracion = (s) => {
  const t = limpio(s).toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
// "PAULA ANDREA SALAZAR VIDAL" -> "Paula Andrea Salazar Vidal"
const nombrePropio = (s) => limpio(s).toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep, l) => sep + l.toUpperCase());

// "01-12-2026" -> "2026-12-01"; "11-12-2026 11:21:49" -> "2026-12-11 11:21:49"
function fechaIso(texto, { conHora = false } = {}) {
  const m = limpio(texto).match(FECHA);
  if (!m) return null;
  const fecha = `${m[3]}-${m[2]}-${m[1]}`;
  if (!conHora || !m[4]) return fecha;
  return `${fecha} ${m[4].padStart(2, '0')}:${m[5]}:${m[6] ?? '00'}`;
}

/** Tabla de Observaciones del portal ({ headers, filas, totalDeclarado }) -> registros normalizados. */
function parsearObservaciones({ headers, filas, totalDeclarado = null }) {
  if (totalDeclarado === 0 && !filas.length) return []; // sin observaciones el portal no dibuja la tabla
  const idx = columnasPorNombre(headers, Object.values(COLUMNAS), 'Observaciones');
  const col = (f, clave) => f[idx[COLUMNAS[clave]]];
  if (totalDeclarado !== null && filas.length !== totalDeclarado) {
    throw new Error(`La página declara ${totalDeclarado} observaciones pero se extrajeron ${filas.length}.`);
  }
  return filas.map((f, n) => {
    const fila = n + 1;
    if (f.length < headers.length) throw new Error(`Fila ${fila} incompleta: ${JSON.stringify(f)}`);
    const alumno = limpio(col(f, 'alumno'));
    const rut = alumno.match(RUT_AL_FINAL);
    if (!rut) throw new Error(`RUT no encontrado en la fila ${fila}: "${alumno}"`);
    const fecha = fechaIso(col(f, 'fecha'));
    if (!fecha) throw new Error(`Fecha inválida en la fila ${fila}: "${col(f, 'fecha')}"`);
    const texto = limpio(col(f, 'texto'));
    if (!texto) throw new Error(`Observación vacía en la fila ${fila}.`);
    return {
      rut: normalizarRut(rut[1]),
      ...separarNombre(alumno.slice(0, rut.index)),
      curso: normalizarCurso(col(f, 'curso')),
      fecha,
      fecha_ingreso: fechaIso(col(f, 'ingreso'), { conHora: true }),
      ingresada_por: nombrePropio(col(f, 'autor')) || null,
      asignatura: limpio(col(f, 'asignatura')) || null,
      tipo: oracion(col(f, 'tipo')) || 'Observación',
      texto,
      etapa: limpio(col(f, 'etapa')) || null,
      revisado: normalizarTexto(col(f, 'revisado')) === 'si' ? 1 : 0,
    };
  });
}

/**
 * ¿La fila leída del portal (ya parseada) es esta observación? Se compara RUT, fecha, fecha de
 * ingreso (si las dos la tienen) y texto, porque el portal no muestra un id. Si alguien cambió el
 * texto en el portal, ya no coincide: así no se edita ni se borra otra observación.
 */
function coincideObservacion(fila, buscada) {
  if (!fila || !buscada) return false;
  const rut = (r) => normalizarRut(r ?? '').toUpperCase();
  return rut(fila.rut) === rut(buscada.rut)
    && fila.fecha === buscada.fecha
    && (!fila.fecha_ingreso || !buscada.fecha_ingreso || fila.fecha_ingreso === buscada.fecha_ingreso)
    && limpio(fila.texto) === limpio(buscada.texto);
}

// Inserta observaciones ya parseadas (crea curso, alumno y matrícula si faltan)
function insertarObservaciones(db, observaciones) {
  const ids = preparadorMatricula(db);
  const insertar = db.prepare(`INSERT INTO observacion
    (id_matricula, fecha, fecha_ingreso, ingresada_por, asignatura, tipo, texto, etapa, revisado)
    VALUES (@id_matricula, @fecha, @fecha_ingreso, @ingresada_por, @asignatura, @tipo, @texto, @etapa, @revisado)`);
  for (const o of observaciones) {
    insertar.run({ ...o, id_matricula: ids.matricula(o, ids.curso(o.curso), Number(o.fecha.slice(0, 4))) });
  }
  return observaciones.length;
}

/** Reemplaza todas las observaciones guardadas (el portal no entrega un id estable). */
function guardarObservaciones(db, observaciones, { transaccionar = true } = {}) {
  const ejecutar = () => {
    db.prepare('DELETE FROM observacion').run();
    return insertarObservaciones(db, observaciones);
  };
  return transaccionar ? transaccion(db, ejecutar) : ejecutar();
}

/**
 * Reemplaza solo las observaciones de un alumno (tras ingresar, editar o eliminar una en el portal
 * se relee la lista de ese alumno). Las de los demás alumnos no se tocan.
 */
function guardarObservacionesAlumno(db, rut, observaciones) {
  const rutAlumno = normalizarRut(rut);
  const propias = observaciones.filter((o) => o.rut === rutAlumno);
  return transaccion(db, () => {
    db.prepare(`DELETE FROM observacion WHERE id_matricula IN
      (SELECT id_matricula FROM matricula WHERE rut_alumno = ?)`).run(rutAlumno);
    return insertarObservaciones(db, propias);
  });
}

/** Una observación guardada, con el RUT y el curso del alumno (null si ya no está). */
function obtenerObservacion(db, id) {
  return db.prepare(`
    SELECT o.id_observacion AS id, m.rut_alumno AS rut, c.nombre AS curso, o.fecha, o.fecha_ingreso,
      o.ingresada_por, o.asignatura, o.tipo, o.texto, o.etapa, o.revisado
    FROM observacion o
    JOIN matricula m ON m.id_matricula = o.id_matricula
    JOIN curso c ON c.id_curso = m.id_curso
    WHERE o.id_observacion = ?
  `).get(id) || null;
}

/** Curso más reciente del alumno según la matrícula guardada (null si no está). */
function cursoDeAlumno(db, rut) {
  return db.prepare(`
    SELECT c.nombre FROM matricula m JOIN curso c ON c.id_curso = m.id_curso
    WHERE m.rut_alumno = ? ORDER BY m.anio DESC, m.id_matricula DESC LIMIT 1
  `).pluck().get(normalizarRut(rut)) || null;
}

class ErrorObservacion extends Error {
  constructor(status, mensaje, codigo = 'DATOS_INVALIDOS') {
    super(mensaje);
    this.status = status;
    this.codigo = codigo;
  }
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const fechaReal = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  const fecha = new Date(a, m - 1, d);
  return fecha.getFullYear() === a && fecha.getMonth() === m - 1 && fecha.getDate() === d;
};
const MOTIVOS_SIN_CLASES = {
  fin_de_semana: (m) => `es ${m.nombre}`,
  feriado: (m) => `es feriado (${m.nombre})`,
  vacaciones: (m) => `está en ${m.nombre.toLowerCase()}`,
  futuro: () => 'todavía no ocurre',
};
// El tipo o la etapa tal como están en la lista, aceptando mayúsculas o sin tildes ("ANOTACIÓN NEGATIVA")
const deLista = (lista, valor) => lista.find((t) => normalizarTexto(t) === normalizarTexto(valor ?? '')) || null;
function textoRequerido(valor, campo, max) {
  const limpio = typeof valor === 'string' ? valor.replace(/\r\n/g, '\n').trim() : '';
  if (!limpio) throw new ErrorObservacion(400, `Falta ${campo}.`);
  if (limpio.length > max) throw new ErrorObservacion(400, `${campo[0].toUpperCase()}${campo.slice(1)} admite como máximo ${max} caracteres.`);
  return limpio;
}

/**
 * Valida los datos del formulario "Ingresar nueva observación" antes de abrir el portal.
 * `ingresadaPor` solo se exige al ingresar (al editar no se cambia el autor). La fecha debe ser un
 * día de clases (fin de semana, feriado, vacaciones o futuro no: el portal también lo rechaza).
 * Devuelve { fecha, asignatura, tipo, etapa, revisado, texto[, ingresadaPor] }.
 */
function validarObservacion(datos = {}, { nueva = true, hoy } = {}) {
  const { fecha } = datos;
  if (typeof fecha !== 'string' || !FECHA_ISO.test(fecha) || !fechaReal(fecha)) {
    throw new ErrorObservacion(400, 'La fecha de la observación no es válida.');
  }
  const motivo = motivoSinClases(fecha, ...(hoy ? [hoy] : []));
  if (motivo) {
    const porque = MOTIVOS_SIN_CLASES[motivo.tipo]?.(motivo) || 'no hay clases';
    throw new ErrorObservacion(400, `La fecha de la observación no es un día de clases: ${porque}.`);
  }
  const tipo = deLista(TIPOS, datos.tipo);
  if (!tipo) throw new ErrorObservacion(400, 'Tipo de observación no válido.');
  const etapa = datos.etapa === undefined || datos.etapa === null || datos.etapa === '' ? ETAPAS[0] : deLista(ETAPAS, datos.etapa);
  if (!etapa) throw new ErrorObservacion(400, 'Etapa no válida.');
  const resultado = {
    fecha,
    asignatura: textoRequerido(datos.asignatura, 'la asignatura', MAX.asignatura),
    tipo,
    etapa,
    revisado: datos.revisado === true,
    texto: textoRequerido(datos.texto, 'el texto de la observación', MAX.texto),
  };
  if (nueva) resultado.ingresadaPor = textoRequerido(datos.ingresadaPor, 'el nombre de quien la ingresa', MAX.ingresadaPor);
  return resultado;
}

module.exports = {
  parsearObservaciones, guardarObservaciones, guardarObservacionesAlumno, obtenerObservacion, cursoDeAlumno,
  coincideObservacion, validarObservacion, ErrorObservacion, TIPOS, ETAPAS, TIPO_NEGATIVA, MAX,
};
