const {
  normalizarRut, normalizarCurso, separarNombre, transaccion, preparadorMatricula, normalizarTexto, columnasPorNombre,
} = require('./asistencia');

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
// Tipo que cuenta para la alerta "Muchas anotaciones negativas" (así queda tras `oracion`)
const TIPO_NEGATIVA = 'Anotación negativa';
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

/** Reemplaza todas las observaciones guardadas (el portal no entrega un id estable). */
function guardarObservaciones(db, observaciones, { transaccionar = true } = {}) {
  const ids = preparadorMatricula(db);
  const insertar = db.prepare(`INSERT INTO observacion
    (id_matricula, fecha, fecha_ingreso, ingresada_por, asignatura, tipo, texto, etapa, revisado)
    VALUES (@id_matricula, @fecha, @fecha_ingreso, @ingresada_por, @asignatura, @tipo, @texto, @etapa, @revisado)`);
  const ejecutar = () => {
    db.prepare('DELETE FROM observacion').run();
    for (const o of observaciones) {
      insertar.run({ ...o, id_matricula: ids.matricula(o, ids.curso(o.curso), Number(o.fecha.slice(0, 4))) });
    }
    return observaciones.length;
  };
  return transaccionar ? transaccion(db, ejecutar) : ejecutar();
}

module.exports = { parsearObservaciones, guardarObservaciones, TIPO_NEGATIVA };
