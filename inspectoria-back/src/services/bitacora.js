// Bitácora del alumno (ficha → pestaña "Bitácora"): entradas que escribe Inspectoría
// (observaciones, entrevistas, contactos con el apoderado) y una línea de tiempo que las junta con
// lo que ya registra la app: justificativos, documentos adjuntos, casos y citaciones, y alertas
// atendidas. Solo el autor edita su entrada; solo el administrador la borra.
// Cada entrada se valida antes de escribir y todas las consultas son parametrizadas (OWASP, PR-05).
// Las fechas se guardan YYYY-MM-DD (para ordenar) y se muestran DD-MM-YYYY.
const { normalizarRut } = require('./asistencia');
const { SIN_JUSTIFICAR, motivoCorto } = require('./justificativos');

const TIPOS = {
  observacion: 'Observación',
  entrevista_alumno: 'Entrevista con el alumno',
  entrevista_apoderado: 'Entrevista con el apoderado',
  contacto_apoderado: 'Contacto con el apoderado',
  otro: 'Otro',
};
const RUT = /^[0-9kK.-]{3,15}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXTO = 2000;
const MAX_RANGOS_TEXTO = 6; // en un justificativo de muchos tramos (p. ej. importado) se muestran los primeros

// Textos de otros módulos, para los títulos de la línea de tiempo (iguales a los del front)
const MOTIVOS_CASO = {
  inasistencias: 'Inasistencias', atrasos: 'Atrasos', patron: 'Patrón de inasistencias', otro: 'Otro motivo',
};
const RESULTADOS_CITACION = { realizada: 'realizada', no_asistio: 'el apoderado no asistió', cancelada: 'cancelada' };
const ALERTAS = {
  mismo_dia: 'Falta siempre el mismo día',
  fin_de_semana: 'Falta junto a fines de semana o feriados',
  licencias: 'Muchas licencias médicas',
  caida: 'Está faltando más que antes',
  falta_bloque: 'Falta a clases estando en el colegio',
  asistencia_riesgo: 'Asistencia bajo o cerca del 85 %',
  anotaciones: 'Muchas anotaciones negativas',
};
const ESTADOS_ALERTA = { revisada: 'Revisada', citado: 'Apoderado citado', descartada: 'Descartada' };

class ErrorBitacora extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const pad = (n) => String(n).padStart(2, '0');
// Fecha y hora locales del PC (sin pasar por UTC, que en Chile puede cambiar el día)
const fechaLocal = (fecha = new Date()) => `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
const horaLocal = (fecha) => `${pad(fecha.getHours())}:${pad(fecha.getMinutes())}`;
// 'YYYY-MM-DD' → 'DD-MM-YYYY' y 'DD-MM'
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
const diaMes = (iso) => fechaCorta(iso).slice(0, 5);
// Rango de un justificativo o documento: '03-11-2026' o '03-11 al 05-11-2026'
const textoRango = (desde, hasta) => (desde === hasta ? fechaCorta(desde) : `${diaMes(desde)} al ${fechaCorta(hasta)}`);

function validarRut(rut) {
  if (typeof rut !== 'string' || !RUT.test(rut)) throw new ErrorBitacora(400, 'RUT no válido.');
  return normalizarRut(rut);
}

// { fecha, tipo, texto } de una entrada escrita. La fecha es la del hecho y no puede ser futura.
function validarEntrada({ fecha, tipo, texto } = {}) {
  if (typeof fecha !== 'string' || !FECHA.test(fecha) || Number.isNaN(Date.parse(fecha))) {
    throw new ErrorBitacora(400, 'La fecha no es válida.');
  }
  if (fecha > fechaLocal()) throw new ErrorBitacora(400, 'La fecha no puede ser futura.');
  if (!Object.hasOwn(TIPOS, tipo)) throw new ErrorBitacora(400, 'Tipo de entrada no válido.');
  const limpio = typeof texto === 'string' ? texto.trim() : '';
  if (!limpio) throw new ErrorBitacora(400, 'Escribe qué se observó o conversó.');
  if (limpio.length > MAX_TEXTO) throw new ErrorBitacora(400, `El texto admite como máximo ${MAX_TEXTO} caracteres.`);
  return { fecha, tipo, texto: limpio };
}

function obtenerEntrada(db, id) {
  const entrada = db.prepare('SELECT * FROM bitacora WHERE id_bitacora = ?').get(id);
  if (!entrada) throw new ErrorBitacora(404, 'La entrada no existe.');
  return entrada;
}

function crearEntrada(db, rut, datos, usuario = null) {
  const rutNormalizado = validarRut(rut);
  const { fecha, tipo, texto } = validarEntrada(datos);
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO bitacora (rut, fecha, tipo, texto, creado_en, creado_por, creado_por_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(rutNormalizado, fecha, tipo, texto, new Date().toISOString(), usuario?.nombre || null, usuario?.id ?? null);
  return obtenerEntrada(db, Number(lastInsertRowid));
}

// Solo quien escribió la entrada la corrige (se reconoce por su id de usuario, que no cambia)
function editarEntrada(db, id, datos, usuario = null) {
  const entrada = obtenerEntrada(db, id);
  if (entrada.creado_por_id == null || entrada.creado_por_id !== usuario?.id) {
    throw new ErrorBitacora(403, 'Solo quien escribió la entrada puede editarla.');
  }
  const { fecha, tipo, texto } = validarEntrada(datos);
  db.prepare(`
    UPDATE bitacora SET fecha = ?, tipo = ?, texto = ?, editado_en = ?, editado_por = ?
    WHERE id_bitacora = ?
  `).run(fecha, tipo, texto, new Date().toISOString(), usuario?.nombre || null, id);
  return obtenerEntrada(db, id);
}

// Solo el administrador borra (es un registro escolar: el resto corrige editando)
function eliminarEntrada(db, id, usuario = null) {
  if (usuario?.rol !== 'admin') {
    throw new ErrorBitacora(403, 'Solo el administrador puede borrar entradas de la bitácora.');
  }
  const entrada = obtenerEntrada(db, id);
  db.prepare('DELETE FROM bitacora WHERE id_bitacora = ?').run(id);
  return entrada;
}

// Un hito automático a partir de un momento ISO (creado_en, actualizado_en…): fecha y hora locales
function hito(origen, id, momentoIso, datos) {
  const momento = new Date(momentoIso);
  return {
    id: `${origen}-${id}`,
    origen,
    fecha: fechaLocal(momento),
    hora: horaLocal(momento),
    orden: `${fechaLocal(momento)}|${momentoIso}`,
    ...datos,
  };
}

// Línea de tiempo del alumno, de lo más reciente a lo más antiguo:
// [{ id, origen, fecha (YYYY-MM-DD), hora?, titulo, detalle, autor, ... }]
// origen: 'escrita' | 'justificativo' | 'documento' | 'caso' | 'alerta'.
// En las escritas: idEntrada, tipo, texto, editado ({ en, por } | null), puedeEditar y puedeBorrar.
function lineaDeTiempo(db, rut, usuario = null) {
  const rutNormalizado = validarRut(rut);
  const linea = [];

  // Entradas escritas: ordenadas por la fecha del hecho y, el mismo día, por cuándo se escribieron
  for (const e of db.prepare('SELECT * FROM bitacora WHERE rut = ?').all(rutNormalizado)) {
    linea.push({
      id: `escrita-${e.id_bitacora}`,
      origen: 'escrita',
      idEntrada: e.id_bitacora,
      fecha: e.fecha,
      hora: null,
      orden: `${e.fecha}|${e.creado_en}`,
      tipo: e.tipo,
      titulo: TIPOS[e.tipo] || e.tipo,
      detalle: e.texto,
      texto: e.texto,
      autor: e.creado_por,
      editado: e.editado_en ? { en: e.editado_en, por: e.editado_por } : null,
      puedeEditar: e.creado_por_id != null && e.creado_por_id === usuario?.id,
      puedeBorrar: usuario?.rol === 'admin',
    });
  }

  // Justificativos: los de un mismo registro (varios tramos, o un Master importado) van juntos
  const grupos = new Map();
  const justificativos = db.prepare(`
    SELECT * FROM justificativo
    WHERE rut_alumno = ? AND estado_documento = 'APROBADO' AND creado_en IS NOT NULL
    ORDER BY fecha_inicio
  `).all(rutNormalizado);
  for (const j of justificativos) {
    const clave = [j.creado_en, j.tipo_documento, j.aplica_a ?? '', j.creado_por ?? ''].join('|');
    if (!grupos.has(clave)) grupos.set(clave, { ...j, rangos: [] });
    grupos.get(clave).rangos.push(textoRango(j.fecha_inicio, j.fecha_fin));
  }
  for (const g of grupos.values()) {
    const que = g.aplica_a === 'atraso' ? 'atrasos' : g.aplica_a === 'inasistencia' ? 'inasistencias' : 'inasistencias y atrasos';
    const fechas = g.rangos.length > MAX_RANGOS_TEXTO
      ? `${g.rangos.slice(0, MAX_RANGOS_TEXTO - 1).join(', ')} y ${g.rangos.length - MAX_RANGOS_TEXTO + 1} fechas más`
      : g.rangos.join(', ');
    const sinJustificar = g.tipo_documento.trim() === SIN_JUSTIFICAR;
    const noJustificadas = g.aplica_a === 'inasistencia' ? 'no justificadas' : 'no justificados';
    linea.push(hito('justificativo', g.id_justificativo, g.creado_en, {
      titulo: sinJustificar ? `Marcó ${que} como ${noJustificadas}` : `Justificó ${que}: ${motivoCorto(g.tipo_documento)}`,
      detalle: fechas + (g.observacion ? ` · ${g.observacion}` : ''),
      autor: g.creado_por,
    }));
  }

  // Documentos adjuntos (nunca se incluye el documento, solo su nombre)
  for (const d of db.prepare('SELECT * FROM evidencia WHERE rut_alumno = ?').all(rutNormalizado)) {
    linea.push(hito('documento', d.id_evidencia, d.creado_en, {
      titulo: d.id_citacion
        ? `Adjuntó el acta firmada de la reunión del ${fechaCorta(d.fecha_inicio)}`
        : `Adjuntó un documento: ${motivoCorto(d.tipo_documento)}`,
      detalle: `${d.nombre_archivo} · ${textoRango(d.fecha_inicio, d.fecha_fin)}`,
      autor: d.creado_por,
    }));
  }

  // Casos y sus citaciones
  const casos = db.prepare('SELECT * FROM caso WHERE rut = ?').all(rutNormalizado);
  const citacionesDe = db.prepare('SELECT * FROM citacion WHERE id_caso = ? ORDER BY fecha, hora');
  for (const c of casos) {
    const base = { idCaso: c.id_caso };
    linea.push(hito('caso', `abierto-${c.id_caso}`, c.creado_en, {
      ...base,
      titulo: `Abrió el caso N° ${c.id_caso}: ${MOTIVOS_CASO[c.motivo] || c.motivo}`,
      detalle: c.descripcion || '',
      autor: c.creado_por,
    }));
    for (const cit of citacionesDe.all(c.id_caso)) {
      linea.push(hito('caso', `citacion-${cit.id_citacion}`, cit.creado_en, {
        ...base,
        titulo: `Citó al apoderado para el ${fechaCorta(cit.fecha)} a las ${cit.hora}`,
        detalle: cit.lugar || '',
        autor: cit.creado_por,
      }));
      if (cit.estado !== 'agendada') {
        const compromiso = cit.estado === 'realizada' && cit.compromiso !== null
          ? (cit.compromiso ? 'Firmó compromiso.' : 'Sin compromiso firmado.') : '';
        linea.push(hito('caso', `resultado-${cit.id_citacion}`, cit.actualizado_en, {
          ...base,
          titulo: `Reunión del ${fechaCorta(cit.fecha)}: ${RESULTADOS_CITACION[cit.estado] || cit.estado}`,
          // Los acuerdos terminan en punto para que no se peguen con "Firmó compromiso."
          detalle: [cit.acuerdos && cit.acuerdos.trim().replace(/[.\s]*$/, '.'), compromiso].filter(Boolean).join(' '),
          autor: null,
        }));
      }
    }
    if (c.estado === 'cerrado' && c.cerrado_en) {
      linea.push(hito('caso', `cerrado-${c.id_caso}`, c.cerrado_en, {
        ...base,
        titulo: `Cerró el caso N° ${c.id_caso}`,
        detalle: c.cierre || '',
        autor: null,
      }));
    }
  }

  // Alertas atendidas (se guarda la última gestión de cada una)
  for (const a of db.prepare('SELECT * FROM alerta_gestion WHERE rut = ?').all(rutNormalizado)) {
    const tipo = a.clave.split(':')[1];
    linea.push(hito('alerta', a.clave, a.actualizado_en, {
      titulo: `Alerta "${ALERTAS[tipo] || tipo}" marcada como ${ESTADOS_ALERTA[a.estado] || a.estado}`,
      detalle: a.nota || '',
      autor: a.usuario,
    }));
  }

  return linea.sort((x, y) => y.orden.localeCompare(x.orden));
}

module.exports = {
  ErrorBitacora, TIPOS, crearEntrada, editarEntrada, eliminarEntrada, lineaDeTiempo, fechaCorta,
};
