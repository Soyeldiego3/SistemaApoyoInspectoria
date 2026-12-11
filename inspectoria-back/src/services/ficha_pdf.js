// Ficha del alumno en PDF (pdfkit, A4 vertical): el mismo contenido que se imprime desde la ficha
// (inspectoria-front/src/components/FichaImpresion.jsx): encabezado, alumno, resumen y las tablas
// de inasistencias y atrasos. Los datos vienen de datosFicha (routes/asistencia.js).
const PDFDocument = require('pdfkit');
// Nombres cortos de los motivos ("Licencia médica"…), los mismos de la ficha en pantalla
const { motivoCorto } = require('./justificativos');

const MARGEN = 48;
const ALTO_FILA = 16;
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

// Columna "Documento" (documento adjunto como evidencia): solo si alguna fila lo tiene.
// Igual que en FichaImpresion.jsx. Nunca se incluye el documento mismo.
const ANCHO_DOC = 62;
const conDocumento = (filas) => filas.some((r) => r.adjunto);

const pad = (n) => String(n).padStart(2, '0');
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
const diaSemana = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  return DIAS[new Date(a, m - 1, d).getDay()];
};
// '25990754-3' → '25.990.754-3' (igual que formatearRut del front)
function formatearRut(rut) {
  const [cuerpo, dv] = String(rut).split('-');
  if (!dv || !/^\d+$/.test(cuerpo)) return rut;
  return `${cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}

// Tabla con encabezado gris y bordes; si no cabe, sigue en otra página repitiendo el encabezado.
// columnas: [{ titulo, ancho }]; filas: [[texto | { texto, negrita }]]
function tabla(doc, columnas, filas) {
  const x0 = MARGEN;
  const anchoTotal = columnas.reduce((s, c) => s + c.ancho, 0);
  const limite = () => doc.page.height - MARGEN - 20;
  const celda = (texto, x, y, ancho, negrita = false) => {
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#000')
      .text(texto, x + 5, y + 4, { width: ancho - 10, lineBreak: false, ellipsis: true });
  };
  const encabezado = (y) => {
    doc.rect(x0, y, anchoTotal, ALTO_FILA).fillAndStroke('#eeeeee', '#bbbbbb');
    let x = x0;
    for (const col of columnas) {
      celda(col.titulo, x, y, col.ancho, true);
      x += col.ancho;
    }
    return y + ALTO_FILA;
  };
  let y = encabezado(doc.y);
  for (const fila of filas) {
    if (y + ALTO_FILA > limite()) {
      doc.addPage();
      y = encabezado(MARGEN);
    }
    let x = x0;
    fila.forEach((valor, i) => {
      doc.rect(x, y, columnas[i].ancho, ALTO_FILA).strokeColor('#bbbbbb').lineWidth(0.6).stroke();
      const texto = typeof valor === 'object' && valor ? valor.texto : String(valor ?? '');
      celda(texto, x, y, columnas[i].ancho, Boolean(valor?.negrita));
      x += columnas[i].ancho;
    });
    y += ALTO_FILA;
  }
  doc.x = MARGEN;
  doc.y = y + 6;
}

function titulo(doc, texto) {
  if (doc.y + 60 > doc.page.height - MARGEN) doc.addPage();
  doc.moveDown(0.8);
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#000').text(texto, MARGEN, doc.y);
  doc.moveDown(0.4);
}

// Bitácora (solo si se pidió): cada hito con fecha, título y autor en negrita y su detalle debajo,
// con salto de línea (los textos pueden ser largos). Fechas DD-MM-YYYY, como en la app.
function seccionBitacora(doc, bitacora, ancho) {
  titulo(doc, 'Bitácora');
  if (!bitacora.length) {
    doc.font('Helvetica').fontSize(10).fillColor('#000').text('Sin registros en la bitácora.', MARGEN, doc.y);
    return;
  }
  for (const h of bitacora) {
    if (doc.y + 40 > doc.page.height - MARGEN - 20) doc.addPage();
    const cabecera = `${fechaCorta(h.fecha)}${h.hora ? ` ${h.hora}` : ''} · ${h.titulo}${h.autor ? ` · ${h.autor}` : ''}`;
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#000').text(cabecera, MARGEN, doc.y, { width: ancho });
    if (h.detalle) {
      doc.font('Helvetica').fontSize(9.5).fillColor('#222').text(h.detalle, MARGEN + 10, doc.y, { width: ancho - 10 });
    }
    if (h.editado) {
      const d = new Date(h.editado.en);
      doc.font('Helvetica-Oblique').fontSize(8).fillColor('#666')
        .text(`Editada el ${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}${h.editado.por ? ` por ${h.editado.por}` : ''}`,
          MARGEN + 10, doc.y, { width: ancho - 10 });
    }
    doc.moveDown(0.6);
  }
}

// { alumno, resumen, inasistencias, atrasos, bitacora? } → Buffer del PDF
// bitacora: línea de tiempo (services/bitacora.js) solo si se pidió incluirla; si no, null
function generarFichaPdf({ alumno, resumen, inasistencias = [], atrasos = [], bitacora = null }) {
  const doc = new PDFDocument({
    size: 'A4', margin: MARGEN, bufferPages: true,
    info: { Title: `Ficha de ${alumno.nombres} ${alumno.apellidos}`, Author: 'Inspectoría' },
  });
  const partes = [];
  doc.on('data', (p) => partes.push(p));
  const terminado = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });
  const ancho = doc.page.width - MARGEN * 2;
  const ahora = new Date();
  const emitida = `${pad(ahora.getDate())}-${pad(ahora.getMonth() + 1)}-${ahora.getFullYear()} a las ${pad(ahora.getHours())}:${pad(ahora.getMinutes())}`;

  // Encabezado
  doc.font('Helvetica').fontSize(9).fillColor('#444').text('Colegio De La Salle · Inspectoría');
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#000').text('Ficha del alumno');
  doc.font('Helvetica').fontSize(9).fillColor('#444').text(`Emitida el ${emitida}`);
  doc.moveDown(0.5);
  doc.moveTo(MARGEN, doc.y).lineTo(MARGEN + ancho, doc.y).strokeColor('#999').lineWidth(0.8).stroke();
  doc.moveDown(0.8);

  // Alumno
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#000').text(`${alumno.nombres} ${alumno.apellidos}`);
  doc.font('Helvetica').fontSize(10).text(`RUT: ${formatearRut(alumno.rut)} · Curso: ${alumno.curso}`);

  // Resumen
  if (resumen) {
    titulo(doc, 'Resumen');
    const pct = resumen.porcentajeAsistencia;
    const reincidente = (resumen.atrasosSinJustificar ?? 0) >= 3;
    const lineas = [
      `Inasistencias: ${resumen.inasistencias} (${resumen.inasistenciasSinJustificar} sin justificar)`,
      `Atrasos: ${resumen.atrasos} (${resumen.atrasosSinJustificar} sin justificar)${reincidente ? ' · Reincidente' : ''}`,
      `Asistencia: ${pct == null ? '—' : `${Math.round(pct * 100)}%`}`
        + (resumen.diasRegistrados > 0
          ? ` (${resumen.diasRegistrados - resumen.inasistencias} de ${resumen.diasRegistrados} días cargados)` : ''),
    ];
    doc.font('Helvetica').fontSize(10).fillColor('#000');
    for (const linea of lineas) doc.text(`•  ${linea}`, MARGEN + 6, doc.y, { width: ancho - 6 });
  }

  // Estado: "Sin justificar" va en negrita, como en la impresión
  const estado = (r, justificadoTexto) => (r.justificado ? justificadoTexto : { texto: 'Sin justificar', negrita: true });

  titulo(doc, 'Inasistencias');
  if (inasistencias.length) {
    const conDoc = conDocumento(inasistencias);
    tabla(doc, [
      { titulo: 'Fecha', ancho: 80 }, { titulo: 'Día', ancho: 90 }, { titulo: 'Estado', ancho: 110 },
      { titulo: 'Motivo', ancho: ancho - 280 - (conDoc ? ANCHO_DOC : 0) },
      ...(conDoc ? [{ titulo: 'Documento', ancho: ANCHO_DOC }] : []),
    ], inasistencias.map((r) => [fechaCorta(r.fecha), diaSemana(r.fecha), estado(r, 'Justificada'),
      r.justificado ? motivoCorto(r.motivo) : '', ...(conDoc ? [r.adjunto ? 'Adjunto' : ''] : [])]));
  } else {
    doc.font('Helvetica').fontSize(10).text('Sin inasistencias registradas.');
  }

  titulo(doc, 'Atrasos');
  if (atrasos.length) {
    const conDoc = conDocumento(atrasos);
    // Con la columna "Documento" se angostan Día y Estado para que el motivo siga cabiendo
    const anchoDia = conDoc ? 75 : 90;
    const anchoEstado = conDoc ? 115 : 130;
    tabla(doc, [
      { titulo: 'Fecha', ancho: 80 }, { titulo: 'Día', ancho: anchoDia }, { titulo: 'Hora', ancho: 55 },
      { titulo: 'Estado', ancho: anchoEstado },
      { titulo: 'Motivo', ancho: ancho - 135 - anchoDia - anchoEstado - (conDoc ? ANCHO_DOC : 0) },
      ...(conDoc ? [{ titulo: 'Documento', ancho: ANCHO_DOC }] : []),
    ], atrasos.map((r) => [fechaCorta(r.fecha), diaSemana(r.fecha), r.hora_llegada,
      estado(r, r.justificado_portal ? 'Justificado (portal)' : 'Justificado'), r.justificado ? motivoCorto(r.motivo) : '',
      ...(conDoc ? [r.adjunto ? 'Adjunto' : ''] : [])]));
  } else {
    doc.font('Helvetica').fontSize(10).text('Sin atrasos registrados.');
  }

  if (bitacora) seccionBitacora(doc, bitacora, ancho);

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

const nombreFichaPdf = (alumno) => `Ficha ${alumno.apellidos} ${alumno.nombres}.pdf`;

// tabla, titulo y MARGEN también los usa el informe mensual (services/informe_mensual.js);
// titulo, MARGEN y formatearRut, la ficha del caso y el acta (services/documentos_caso.js)
module.exports = {
  generarFichaPdf, nombreFichaPdf, tabla, titulo, MARGEN, formatearRut,
};
