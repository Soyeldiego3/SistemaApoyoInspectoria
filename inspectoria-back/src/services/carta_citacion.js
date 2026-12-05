// Carta de citación al apoderado (PDF A4 vertical, pdfkit). Carta genérica: solo nombre, curso y
// RUT del alumno; no se guardan ni imprimen datos del apoderado (Ley 19.628, lo mínimo necesario).
// Incluye una colilla desprendible para que el apoderado firme el recibo.
const PDFDocument = require('pdfkit');

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MOTIVOS = {
  inasistencias: 'las inasistencias del alumno(a)',
  atrasos: 'los atrasos del alumno(a)',
  patron: 'un patrón de inasistencias detectado en los registros',
  otro: 'un tema relacionado con el alumno(a)',
};
const MARGEN = 56;

const pad = (n) => String(n).padStart(2, '0');
const hoyIso = () => {
  const f = new Date();
  return `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}`;
};
// '2026-12-09' → 'miércoles 9 de diciembre de 2026' (sin pasar por UTC)
const fechaLarga = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  return `${DIAS[new Date(a, m - 1, d).getDay()]} ${d} de ${MESES[m - 1]} de ${a}`;
};
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// { caso, citacion, faltas, inspector } → Buffer del PDF
function generarCarta({ caso, citacion, faltas, inspector }) {
  const nombre = `${caso.nombres} ${caso.apellidos}`;
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGEN,
    info: { Title: `Citación de apoderado(a) · ${nombre}`, Author: 'Inspectoría' },
  });
  const partes = [];
  doc.on('data', (p) => partes.push(p));
  const terminado = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });
  const ancho = doc.page.width - MARGEN * 2;
  // Alineado a la izquierda: justificado deja espacios desparejos en los tramos en negrita
  const parrafo = { width: ancho, align: 'left', lineGap: 3 };

  // Encabezado
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#111').text('Colegio De La Salle · Inspectoría');
  doc.font('Helvetica').fontSize(9).fillColor('#555').text(`Emitida el ${fechaLarga(hoyIso())}`);
  doc.moveDown(2);
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#111').text('Citación de apoderado(a)');
  doc.moveDown(1.2);

  // Destinatario y cuerpo
  doc.font('Helvetica').fontSize(11).fillColor('#111')
    .text('Sr(a). Apoderado(a) de ', { continued: true })
    .font('Helvetica-Bold').text(nombre, { continued: true })
    .font('Helvetica').text(`, curso ${caso.curso || 'sin curso registrado'}:`);
  doc.moveDown();
  doc.text('Por medio de la presente, se le cita a una reunión con Inspectoría el ', { ...parrafo, continued: true })
    // El espacio va al final del tramo en negrita: pdfkit quita los espacios al inicio de un tramo
    .font('Helvetica-Bold').text(`${fechaLarga(citacion.fecha)} a las ${citacion.hora} horas `, { continued: true })
    .font('Helvetica').text(`en ${citacion.lugar || 'la oficina de Inspectoría'}, para conversar sobre ${MOTIVOS[caso.motivo] || MOTIVOS.otro}.`);
  if (caso.descripcion) {
    doc.moveDown(0.6);
    doc.font('Helvetica-Oblique').text(`Detalle: ${caso.descripcion}`, parrafo).font('Helvetica');
  }
  if (faltas && (faltas.inasistencias || faltas.atrasos)) {
    doc.moveDown(0.6);
    doc.text('Según los registros del establecimiento, en los últimos 30 días el alumno(a) registra '
      + `${plural(faltas.inasistencias, 'inasistencia', 'inasistencias')} y ${plural(faltas.atrasos, 'atraso', 'atrasos')} sin justificar.`, parrafo);
  }
  doc.moveDown(0.6);
  doc.text('Se solicita su asistencia puntual. Si no puede asistir, por favor comuníquese con Inspectoría '
    + 'para acordar otra fecha.', parrafo);
  doc.moveDown(0.6);
  doc.text('Saluda atentamente,', parrafo);

  // Firma de Inspectoría
  doc.moveDown(3.5);
  const xFirma = MARGEN + ancho / 2 - 110;
  doc.moveTo(xFirma, doc.y).lineTo(xFirma + 220, doc.y).strokeColor('#999').lineWidth(0.8).stroke();
  doc.moveDown(0.3);
  doc.font('Helvetica-Bold').fontSize(10).text('Inspectoría', MARGEN, doc.y, { width: ancho, align: 'center' });
  if (inspector) doc.font('Helvetica').fontSize(9).fillColor('#555').text(inspector, { width: ancho, align: 'center' });

  // Colilla desprendible al pie de la página (si el cuerpo se alargó, va en otra página)
  const altoColilla = 150;
  let yColilla = doc.page.height - MARGEN - altoColilla;
  if (doc.y > yColilla - 20) {
    doc.addPage();
    yColilla = MARGEN;
  }
  doc.moveTo(MARGEN, yColilla).lineTo(MARGEN + ancho, yColilla)
    .dash(4, { space: 4 }).strokeColor('#999').lineWidth(0.8).stroke().undash();
  doc.font('Helvetica').fontSize(8).fillColor('#777')
    .text('Cortar aquí y devolver firmada a Inspectoría', MARGEN, yColilla + 4, { width: ancho, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#111')
    .text('Recibí la citación', MARGEN, yColilla + 22);
  doc.font('Helvetica').fontSize(10)
    .text(`Alumno(a): ${nombre} · Curso: ${caso.curso || '—'}`, MARGEN, yColilla + 40, { width: ancho })
    .text(`Reunión: ${fechaCorta(citacion.fecha)} a las ${citacion.hora} horas`, MARGEN, yColilla + 56, { width: ancho })
    .text('Nombre y firma del apoderado(a): ____________________________________', MARGEN, yColilla + 86, { width: ancho })
    .text('Fecha: ________________', MARGEN, yColilla + 108, { width: ancho });

  // Pie (margen inferior en 0 mientras se escribe, para que no agregue otra página)
  const margenInferior = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(7).fillColor('#777')
    .text(`Generado por el Sistema de Apoyo para Inspectoría · Caso N° ${caso.id_caso}`,
      MARGEN, doc.page.height - MARGEN + 16, { width: ancho, align: 'right', lineBreak: false });
  doc.page.margins.bottom = margenInferior;

  doc.end();
  return terminado;
}

const nombreCarta = ({ caso, citacion }) => `Citación ${caso.apellidos} ${caso.nombres} ${fechaCorta(citacion.fecha)}.pdf`;

module.exports = { generarCarta, nombreCarta };
