// Certificado médico DE PRUEBA para la demostración (Ajustes → Demostración): un PDF con los datos de
// un alumno y sus últimas inasistencias, para adjuntarlo sin tener que editar uno a mano.
// Siempre va marcado "DOCUMENTO DE PRUEBA · SIN VALIDEZ" y con un médico inventado (RUT que no es de
// ninguna persona): no debe poder pasar por un certificado real. evidencia_ocr lo lee y autocompleta.
const PDFDocument = require('pdfkit');
const { normalizarRut, formatearRut } = require('./asistencia');
const { sqlJustificado } = require('./justificativos');

const MEDICO = { nombre: 'Paula Ejemplo Ficticia', rut: '99999999-9' };
const MARCA = 'DOCUMENTO DE PRUEBA · SIN VALIDEZ';
const MAX_DIAS = 5; // de una racha larga, solo los últimos días

const pad = (n) => String(n).padStart(2, '0');
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
const fechaBarras = (iso) => iso.split('-').reverse().join('/');
const diasEntre = (desde, hasta) => {
  const utc = (iso) => { const [a, m, d] = iso.split('-').map(Number); return Date.UTC(a, m - 1, d); };
  return Math.round((utc(hasta) - utc(desde)) / 86400000) + 1;
};

// Fechas del certificado: la última racha de inasistencias sin justificar (días de clases seguidos);
// si no tiene, la de sus últimas inasistencias; si nunca faltó, hoy
function fechasDelCertificado(filas, hoy) {
  const pendiente = (f) => f.estado !== 'P' && !f.justificado;
  const esFalta = filas.some(pendiente) ? pendiente : (f) => f.estado !== 'P';
  const fin = filas.findLastIndex(esFalta);
  if (fin < 0) return { desde: hoy, hasta: hoy };
  let inicio = fin;
  while (inicio > 0 && fin - inicio + 1 < MAX_DIAS && esFalta(filas[inicio - 1])) inicio -= 1;
  return { desde: filas[inicio].fecha, hasta: filas[fin].fecha };
}

// { rut, nombres, apellidos, curso, desde, hasta } o null si el alumno no existe
function datosCertificado(db, rutPedido, hoy = hoyLocal()) {
  const rut = normalizarRut(rutPedido);
  const alumno = db.prepare(`
    SELECT a.rut, a.nombres, a.apellidos, c.nombre AS curso, m.id_matricula
    FROM alumno a
    JOIN matricula m ON m.rut_alumno = a.rut
    JOIN curso c ON c.id_curso = m.id_curso
    WHERE a.rut = ? AND m.anio = (SELECT MAX(anio) FROM matricula)
    LIMIT 1
  `).get(rut);
  if (!alumno) return null;
  const filas = db.prepare(`
    SELECT s.fecha, s.estado, ${sqlJustificado('@rut', 's.fecha', 'inasistencia')} AS justificado
    FROM asistencia s WHERE s.id_matricula = @id ORDER BY s.fecha
  `).all({ rut: alumno.rut, id: alumno.id_matricula });
  const { id_matricula: _id, ...datos } = alumno;
  return { ...datos, ...fechasDelCertificado(filas, hoy) };
}

const nombreCertificado = ({ nombres, apellidos, desde, hasta }) => `Certificado de prueba ${apellidos} ${nombres} `
  + `${desde === hasta ? fechaCorta(desde) : `${fechaCorta(desde)} al ${fechaCorta(hasta)}`}.pdf`;

function generarCertificadoPrueba({
  rut, nombres, apellidos, curso, desde, hasta,
}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 70, info: { Title: 'Certificado médico de prueba' } });
    const partes = [];
    doc.on('data', (p) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    // Marca de agua en diagonal, detrás del texto
    const { width, height } = doc.page;
    doc.save().rotate(-35, { origin: [width / 2, height / 2] }).fillOpacity(0.12).fillColor('#b00020')
      .font('Helvetica-Bold').fontSize(30).text(MARCA, 0, height / 2, { width, align: 'center', lineBreak: false })
      .restore();

    doc.fillColor('#000').font('Helvetica-Bold').fontSize(11).text(MARCA, 70, 70, { align: 'center' });
    doc.moveDown(2).fontSize(18).text('CERTIFICADO MÉDICO', { align: 'center' });
    doc.moveDown(2).font('Helvetica').fontSize(12);
    doc.text(`Paciente: ${nombres} ${apellidos}`);
    doc.text(`RUT: ${formatearRut(rut)}`);
    doc.text(`Curso: ${curso}`);
    const dias = diasEntre(desde, hasta);
    doc.moveDown().text(`Se indica reposo por ${dias} ${dias === 1 ? 'día' : 'días'}, desde el ${fechaBarras(desde)} `
      + `hasta el ${fechaBarras(hasta)}.`, { lineGap: 4 });
    doc.moveDown().text('Diagnóstico: reservado.');
    doc.moveDown(4).text(`Dra. ${MEDICO.nombre}`);
    doc.text('Médico Cirujano');
    doc.text(`RUT: ${formatearRut(MEDICO.rut)}`);
    doc.moveDown(2).fontSize(9).fillColor('#555')
      .text('Generado por el Sistema de Apoyo a Inspectoría para demostración. El médico y la atención no existen.');
    doc.end();
  });
}

module.exports = {
  datosCertificado, generarCertificadoPrueba, nombreCertificado, fechasDelCertificado,
};
