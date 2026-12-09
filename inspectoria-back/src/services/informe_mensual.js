// Informe mensual (Gráficos → "Informe mensual"): resumen de un mes en PDF para la dirección.
// Asistencia, inasistencias y atrasos (con su % justificado) comparados con el mes anterior,
// asistencia por curso, alumnos bajo el 85 % o en riesgo (asistencia del año hasta el fin del mes)
// y casos y citaciones del mes. Con un curso elegido, todo es solo de ese curso.
// Usa las mismas fuentes que Gráficos (services/incidentes.js) y la alerta temprana
// (asistenciaEnRiesgo). Solo lee la base; consultas parametrizadas. Fechas DD-MM-YYYY.
const PDFDocument = require('pdfkit');
const { obtenerRegistrosAsistencia, obtenerIncidentes } = require('./incidentes');
const { asistenciaEnRiesgo } = require('./alertas');
const { textoPorcentaje } = require('./riesgo_asistencia');
const { tabla, titulo, MARGEN } = require('./ficha_pdf');

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre',
  'Octubre', 'Noviembre', 'Diciembre'];
// Textos de otros módulos (iguales a los del front)
const MOTIVOS_CASO = {
  inasistencias: 'Inasistencias', atrasos: 'Atrasos', patron: 'Patrón de inasistencias', otro: 'Otro motivo',
};
const RESULTADOS = {
  realizada: 'Realizada', no_asistio: 'No asistió', cancelada: 'Cancelada', agendada: 'Pendiente',
};

class ErrorInforme extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const pad = (n) => String(n).padStart(2, '0');
// Fecha local del PC en YYYY-MM-DD (sin pasar por UTC, que en Chile puede cambiar el día)
const fechaLocal = (fecha = new Date()) => `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
// Momento ISO guardado (creado_en, cerrado_en) → día local YYYY-MM-DD
const diaDe = (iso) => fechaLocal(new Date(iso));
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
const partesMes = (mes) => mes.split('-').map(Number);
const ultimoDia = (mes) => {
  const [a, m] = partesMes(mes);
  return fechaLocal(new Date(a, m, 0));
};
const mesAnterior = (mes) => {
  const [a, m] = partesMes(mes);
  return fechaLocal(new Date(a, m - 2, 1)).slice(0, 7);
};
// '2026-11' → 'Noviembre 2026'
const nombreMes = (mes) => {
  const [a, m] = partesMes(mes);
  return `${MESES[m - 1]} ${a}`;
};
// Porcentaje con un decimal (como Gráficos) y entero (como el % justificado del front)
const pctDecimal = (parte, total) => (total ? Number((parte / total * 100).toFixed(1)) : null);
const pctEntero = (parte, total) => (total ? Math.round(parte / total * 100) : null);
const enRango = (dia, desde, hasta) => dia >= desde && dia <= hasta;

// Casos y citaciones del mes (desde y fin: primer y último día). Los casos guardan una copia
// del curso, que es la que se usa para filtrar (la tabla de alumnos se vacía al cerrar la app).
function casosDelMes(db, { desde, fin, curso }) {
  const filtro = curso ? ' WHERE curso = ?' : '';
  const casos = db.prepare(`SELECT id_caso, motivo, creado_en, cerrado_en FROM caso${filtro}`)
    .all(...(curso ? [curso] : []));
  const abiertos = casos.filter((c) => enRango(diaDe(c.creado_en), desde, fin));
  const porMotivo = {};
  for (const c of abiertos) porMotivo[c.motivo] = (porMotivo[c.motivo] || 0) + 1;
  const citaciones = db.prepare(`
    SELECT ci.fecha, ci.hora, ci.estado, ci.compromiso, c.nombres, c.apellidos, c.curso
    FROM citacion ci
    JOIN caso c ON c.id_caso = ci.id_caso
    WHERE ci.fecha BETWEEN ? AND ?${curso ? ' AND c.curso = ?' : ''}
    ORDER BY ci.fecha, ci.hora
  `).all(desde, fin, ...(curso ? [curso] : []));
  return {
    abiertos: abiertos.length,
    porMotivo,
    cerrados: casos.filter((c) => c.cerrado_en && enRango(diaDe(c.cerrado_en), desde, fin)).length,
    // Al cierre del mes: abiertos hasta esa fecha y no cerrados antes (un caso reabierto cuenta
    // según su último cierre)
    abiertosAlCierre: casos.filter((c) => diaDe(c.creado_en) <= fin && (!c.cerrado_en || diaDe(c.cerrado_en) > fin)).length,
    citaciones,
  };
}

// Cifras de un mes; null si no hay asistencia descargada de ese mes (o es un mes futuro).
// detalle: además, las filas por curso, los alumnos en riesgo y las citaciones (solo el mes pedido).
function resumenMes(db, { mes, curso, hoy, detalle = false }) {
  const desde = `${mes}-01`;
  const fin = ultimoDia(mes);
  const hasta = fin < hoy ? fin : hoy;
  if (desde > hoy) return null;
  const registros = obtenerRegistrosAsistencia(db, { desde, hasta, curso });
  if (!registros.length) return null;
  const fechas = [...new Set(registros.map((r) => r.fecha))].sort();
  const inasistencias = obtenerIncidentes(db, { desde, hasta, curso, tipo: 'inasistencias' });
  const atrasos = obtenerIncidentes(db, { desde, hasta, curso, tipo: 'atrasos' });
  const justificadas = inasistencias.filter((i) => i.justificado).length;
  const justificados = atrasos.filter((a) => a.justificado).length;
  // Asistencia del año hasta el último día con datos del mes (la misma regla de la alerta temprana)
  const riesgo = asistenciaEnRiesgo(db, { hasta, curso });
  const casos = casosDelMes(db, { desde, fin, curso });

  const resumen = {
    mes,
    nombre: nombreMes(mes),
    desde,
    hasta,
    enCurso: hasta < fin,
    dias: fechas.length,
    primera: fechas[0],
    ultima: fechas.at(-1),
    asistencia: pctDecimal(registros.filter((r) => r.estado === 'P').length, registros.length),
    inasistencias: inasistencias.length,
    pctInasistenciasJustificadas: pctEntero(justificadas, inasistencias.length),
    atrasos: atrasos.length,
    pctAtrasosJustificados: pctEntero(justificados, atrasos.length),
    bajo85: riesgo.alumnos.filter((a) => a.riesgo.nivel === 'bajo').length,
    enRiesgo: riesgo.alumnos.filter((a) => a.riesgo.nivel === 'riesgo').length,
    casosAbiertos: casos.abiertos,
    citaciones: casos.citaciones.length,
  };
  if (!detalle) return resumen;

  // Por curso (Gráficos usa el mismo cálculo: días P sobre días registrados)
  const cursos = new Map();
  const delCurso = (nombre) => {
    if (!cursos.has(nombre)) {
      cursos.set(nombre, {
        curso: nombre, registros: 0, presentes: 0, inasistencias: 0, inasistenciasSinJustificar: 0, atrasos: 0, atrasosSinJustificar: 0,
      });
    }
    return cursos.get(nombre);
  };
  for (const r of registros) {
    const c = delCurso(r.curso);
    c.registros += 1;
    if (r.estado === 'P') c.presentes += 1;
  }
  for (const i of inasistencias) {
    const c = delCurso(i.curso);
    c.inasistencias += 1;
    if (!i.justificado) c.inasistenciasSinJustificar += 1;
  }
  for (const a of atrasos) {
    const c = delCurso(a.curso);
    c.atrasos += 1;
    if (!a.justificado) c.atrasosSinJustificar += 1;
  }
  return {
    ...resumen,
    porCurso: [...cursos.values()].map(({ registros: total, presentes, ...c }) => ({ ...c, asistencia: pctDecimal(presentes, total) })),
    riesgo: riesgo.alumnos.map((a) => ({
      nombres: a.nombres,
      apellidos: a.apellidos,
      curso: a.curso,
      faltas: a.faltas,
      sinJustificar: a.faltas - a.justificadas,
      nivel: a.riesgo.nivel,
      porcentaje: a.riesgo.porcentaje,
    })),
    faltanMeses: riesgo.faltanMeses,
    casos,
  };
}

// Datos del informe: { curso, mes: resumen con detalle, anterior: resumen del mes anterior | null }
// porCurso viene sin ordenar (la ruta lo ordena igual que Gráficos).
function datosInforme(db, { mes, curso, hoy = fechaLocal() }) {
  const actual = resumenMes(db, { mes, curso, hoy, detalle: true });
  if (!actual) {
    throw new ErrorInforme(404, `No hay asistencia descargada de ${nombreMes(mes).toLowerCase()}${curso ? ` en ${curso}` : ''}.`);
  }
  return { curso: curso || null, mes: actual, anterior: resumenMes(db, { mes: mesAnterior(mes), curso, hoy }) };
}

// ---------- PDF ----------
// Solo caracteres de la fuente del PDF (Helvetica): sin ▲▼ ni otros símbolos especiales.
const textoPct = (n, decimales = true) => (n == null ? '—' : `${decimales ? textoPorcentaje(n) : n} %`);
const diferencia = (actual, anterior, sufijo = '') => {
  if (actual == null || anterior == null) return '—';
  const d = Math.round((actual - anterior) * 10) / 10;
  if (d === 0) return 'Sin cambio';
  return `${d > 0 ? '+' : '-'}${textoPorcentaje(Math.abs(d))}${sufijo}`;
};

function generarInformePdf({ curso, mes, anterior }) {
  const doc = new PDFDocument({
    size: 'A4', margin: MARGEN, bufferPages: true,
    info: { Title: `Informe mensual ${mes.nombre}${curso ? ` ${curso}` : ''}`, Author: 'Inspectoría' },
  });
  const partes = [];
  doc.on('data', (p) => partes.push(p));
  const terminado = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });
  const ancho = doc.page.width - MARGEN * 2;
  const ahora = new Date();
  const emitido = `${pad(ahora.getDate())}-${pad(ahora.getMonth() + 1)}-${ahora.getFullYear()} a las ${pad(ahora.getHours())}:${pad(ahora.getMinutes())}`;
  const parrafo = (texto, opciones = {}) => doc.font(opciones.negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(10)
    .fillColor(opciones.color || '#000').text(texto, MARGEN, doc.y, { width: ancho });

  // Encabezado
  doc.font('Helvetica').fontSize(9).fillColor('#444').text('Colegio De La Salle · Inspectoría');
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#000').text('Informe mensual');
  doc.font('Helvetica-Bold').fontSize(12).text(`${mes.nombre} · ${curso || 'Todos los cursos'}`);
  doc.font('Helvetica').fontSize(9).fillColor('#444').text(`Emitido el ${emitido}`);
  doc.text(`Datos: ${mes.dias} ${mes.dias === 1 ? 'día' : 'días'} con registro, del ${fechaCorta(mes.primera)} al ${fechaCorta(mes.ultima)}`
    + `${mes.enCurso ? ' (mes en curso)' : ''}.`);
  doc.moveDown(0.5);
  doc.moveTo(MARGEN, doc.y).lineTo(MARGEN + ancho, doc.y).strokeColor('#999').lineWidth(0.8).stroke();

  // Resumen comparado con el mes anterior
  titulo(doc, 'Resumen');
  const nombreAnterior = anterior ? anterior.nombre.split(' ')[0] : 'Mes anterior';
  const filaResumen = (indicador, campo, formato, sufijoDif = '') => [
    indicador,
    formato(mes[campo]),
    anterior ? formato(anterior[campo]) : '—',
    diferencia(mes[campo], anterior?.[campo], sufijoDif),
  ];
  const numero = (n) => String(n ?? '—');
  const anchoValor = 95;
  tabla(doc, [
    { titulo: 'Indicador', ancho: ancho - anchoValor * 3 }, { titulo: mes.nombre.split(' ')[0], ancho: anchoValor },
    { titulo: nombreAnterior, ancho: anchoValor }, { titulo: 'Diferencia', ancho: anchoValor },
  ], [
    filaResumen('Asistencia (días presentes)', 'asistencia', (n) => textoPct(n), ' pts'),
    filaResumen('Inasistencias', 'inasistencias', numero),
    filaResumen('Inasistencias justificadas', 'pctInasistenciasJustificadas', (n) => textoPct(n, false), ' pts'),
    filaResumen('Atrasos', 'atrasos', numero),
    filaResumen('Atrasos justificados', 'pctAtrasosJustificados', (n) => textoPct(n, false), ' pts'),
    filaResumen('Alumnos bajo el 85 % (año)', 'bajo85', numero),
    filaResumen('Alumnos en riesgo, 85 a 90 % (año)', 'enRiesgo', numero),
    filaResumen('Casos abiertos en el mes', 'casosAbiertos', numero),
    filaResumen('Citaciones del mes', 'citaciones', numero),
  ]);
  if (!anterior) parrafo('No hay datos descargados del mes anterior para comparar.', { color: '#444' });

  // Por curso (solo con todos los cursos)
  if (!curso && mes.porCurso.length) {
    titulo(doc, 'Asistencia por curso');
    const col = (ancho - 80) / 5;
    tabla(doc, [
      { titulo: 'Curso', ancho: 80 }, { titulo: 'Asistencia', ancho: col }, { titulo: 'Inasistencias', ancho: col },
      { titulo: 'Sin justificar', ancho: col }, { titulo: 'Atrasos', ancho: col }, { titulo: 'Sin justificar', ancho: col },
    ], mes.porCurso.map((c) => [
      c.curso, textoPct(c.asistencia), c.inasistencias,
      c.inasistenciasSinJustificar ? { texto: String(c.inasistenciasSinJustificar), negrita: true } : '0',
      c.atrasos, c.atrasosSinJustificar ? { texto: String(c.atrasosSinJustificar), negrita: true } : '0',
    ]));
  }

  // Alumnos bajo el 85 % o en riesgo (asistencia del año hasta el fin del mes)
  titulo(doc, 'Alumnos bajo el 85 % o en riesgo');
  parrafo(`Asistencia del año hasta el ${fechaCorta(mes.hasta)}. El 85 % es el mínimo de asistencia para la promoción.`
    + `${mes.faltanMeses ? ' El % considera solo los meses descargados.' : ''}`, { color: '#444' });
  doc.moveDown(0.3);
  if (mes.riesgo.length) {
    tabla(doc, [
      { titulo: 'Alumno', ancho: ancho - 320 }, { titulo: 'Curso', ancho: 55 }, { titulo: 'Asistencia del año', ancho: 90 },
      { titulo: 'Faltas (sin justificar)', ancho: 105 }, { titulo: 'Situación', ancho: 70 },
    ], mes.riesgo.map((a) => [
      `${a.apellidos}, ${a.nombres}`, a.curso, `${textoPorcentaje(a.porcentaje)} %`, `${a.faltas} (${a.sinJustificar})`,
      a.nivel === 'bajo' ? { texto: 'Bajo 85 %', negrita: true } : 'En riesgo',
    ]));
  } else {
    parrafo('Ningún alumno bajo el 85 % ni en riesgo.');
  }

  // Casos y citaciones del mes
  titulo(doc, 'Casos y citaciones');
  const { casos } = mes;
  const motivos = Object.entries(casos.porMotivo).map(([m, n]) => `${MOTIVOS_CASO[m] || m} ${n}`).join(', ');
  parrafo(`Casos abiertos en el mes: ${casos.abiertos}${motivos ? ` (${motivos})` : ''} · Cerrados en el mes: ${casos.cerrados}`
    + ` · Abiertos al cierre del mes: ${casos.abiertosAlCierre}`);
  // '2 realizadas', '1 pendiente'… (solo los estados que tienen alguna)
  const cuenta = (estado, uno, varios) => {
    const n = casos.citaciones.filter((c) => c.estado === estado).length;
    return n ? `${n} ${n === 1 ? uno : varios}` : '';
  };
  const detalleCitaciones = [
    cuenta('realizada', 'realizada', 'realizadas'), cuenta('no_asistio', 'no asistió', 'no asistieron'),
    cuenta('cancelada', 'cancelada', 'canceladas'), cuenta('agendada', 'pendiente', 'pendientes'),
  ].filter(Boolean).join(', ');
  parrafo(`Citaciones del mes: ${casos.citaciones.length}${detalleCitaciones ? ` (${detalleCitaciones})` : ''}`);
  doc.moveDown(0.3);
  if (casos.citaciones.length) {
    tabla(doc, [
      { titulo: 'Fecha', ancho: 70 }, { titulo: 'Hora', ancho: 45 }, { titulo: 'Alumno', ancho: ancho - 345 },
      { titulo: 'Curso', ancho: 60 }, { titulo: 'Resultado', ancho: 90 }, { titulo: 'Compromiso', ancho: 80 },
    ], casos.citaciones.map((c) => [
      fechaCorta(c.fecha), c.hora, `${c.apellidos}, ${c.nombres}`, c.curso || '', RESULTADOS[c.estado] || c.estado,
      c.estado === 'realizada' && c.compromiso !== null ? (c.compromiso ? 'Firmado' : 'Sin firmar') : '',
    ]));
  }

  // Pie en cada página (margen inferior en 0 mientras se escribe, para que no agregue otra página)
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    const margenInferior = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor('#666')
      .text(`Documento generado por el Sistema de Apoyo para Inspectoría · Página ${i - start + 1} de ${count}`,
        MARGEN, doc.page.height - MARGEN + 14, { width: ancho, align: 'center', lineBreak: false });
    doc.page.margins.bottom = margenInferior;
  }

  doc.end();
  return terminado;
}

const nombreInforme = ({ curso, mes }) => `Informe mensual ${mes.nombre}${curso ? ` ${curso}` : ''}.pdf`;

module.exports = {
  ErrorInforme, datosInforme, generarInformePdf, nombreInforme,
};
