// Carta de citación al apoderado. Carta genérica: solo nombre, curso y RUT del alumno; no se guardan
// ni imprimen datos del apoderado (Ley 19.628, lo mínimo necesario).
// contenidoCarta arma el texto UNA sola vez (párrafos con tramos en negrita). Con él se dibuja el PDF
// (generarCarta, pdfkit, A4 vertical, con colilla desprendible) y el front muestra la vista previa,
// imprime, copia y arma el correo: así el PDF y lo que se ve en pantalla nunca difieren.
const PDFDocument = require('pdfkit');

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const LUGAR_POR_DEFECTO = 'Oficina de Inspectoría';
// De qué se conversará, según el motivo del caso ("otro" usa la descripción)
const TEMAS = {
  inasistencias: 'la situación de asistencia del alumno(a)',
  patron: 'la situación de asistencia del alumno(a)',
  atrasos: 'los atrasos del alumno(a)',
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
// { inasistencias: 16, atrasos: 5 } → '16 inasistencias y 5 atrasos' ('' si no hay ninguna)
const textoFaltas = ({ inasistencias = 0, atrasos = 0 } = {}) => [
  inasistencias && plural(inasistencias, 'inasistencia', 'inasistencias'),
  atrasos && plural(atrasos, 'atraso', 'atrasos'),
].filter(Boolean).join(' y ');

// Tramo de texto. Ojo: ningún tramo debe empezar con espacio (pdfkit los quita en texto continuado);
// el espacio va al final del tramo anterior.
const tramo = (texto, negrita = false) => (negrita ? { texto, negrita: true } : { texto });

// { caso, citacion, faltas: { total, recientes } | null, inspector } → contenido de la carta
function contenidoCarta({ caso, citacion, faltas, inspector }) {
  const nombre = `${caso.nombres} ${caso.apellidos}`;
  const lugar = citacion.lugar || LUGAR_POR_DEFECTO;
  const descripcion = (caso.descripcion || '').trim().replace(/[.\s]+$/, '');
  const tema = caso.motivo === 'otro'
    ? (descripcion ? `lo siguiente: ${descripcion}` : 'una situación relacionada con el alumno(a)')
    : TEMAS[caso.motivo] || TEMAS.inasistencias;

  const parrafos = [[
    tramo('Junto con saludar, informamos a usted que ha sido citado(a) a una reunión con Inspectoría el día '),
    tramo(`${fechaLarga(citacion.fecha)}, a las ${citacion.hora} horas`, true),
    tramo(lugar === LUGAR_POR_DEFECTO ? ', en la ' : ', en '),
    tramo(lugar, true),
    tramo(`, con el fin de conversar sobre ${tema}.`),
  ]];
  if (faltas && textoFaltas(faltas.total)) {
    const recientes = textoFaltas(faltas.recientes);
    parrafos.push([
      tramo('De acuerdo con los registros del establecimiento, el estudiante presenta actualmente '),
      tramo(`${textoFaltas(faltas.total)} sin justificar`, true),
      tramo('. '),
      ...(recientes
        ? [tramo('Asimismo, durante los últimos 30 días registra '), tramo(`${recientes} sin justificar`, true), tramo('.')]
        : [tramo('Durante los últimos 30 días no registra inasistencias ni atrasos sin justificar.')]),
    ]);
  }
  parrafos.push([tramo('Dada la importancia de esta situación, solicitamos su asistencia puntual a la reunión. '
    + 'En caso de no poder asistir en la fecha y hora señaladas, le agradeceremos comunicarse con Inspectoría '
    + 'para coordinar una nueva cita.')]);

  return {
    encabezado: 'Colegio De La Salle · Inspectoría',
    emitida: `Emitida el ${fechaLarga(hoyIso())}`,
    titulo: 'Citación de apoderado(a)',
    asunto: `Citación de apoderado(a): ${nombre}, ${caso.curso || 'sin curso registrado'}`,
    destinatario: [tramo('Sr(a). Apoderado(a) de '), tramo(nombre, true), tramo(`, curso ${caso.curso || 'sin curso registrado'}:`)],
    saludo: 'Estimado(a) apoderado(a):',
    parrafos,
    despedida: 'Sin otro particular, se despide atentamente,',
    firma: [inspector, 'Inspectoría', 'Colegio De La Salle'].filter(Boolean),
    colilla: {
      aviso: 'Cortar aquí y devolver firmada a Inspectoría',
      titulo: 'Recibí la citación',
      datos: [`Alumno(a): ${nombre} · Curso: ${caso.curso || '—'}`, `Reunión: ${fechaCorta(citacion.fecha)} a las ${citacion.hora} horas`],
      firmas: ['Nombre y firma del apoderado(a): ____________________________________', 'Fecha: ________________'],
    },
    pie: `Generado por el Sistema de Apoyo para Inspectoría · Caso N° ${caso.id_caso}`,
    nombreArchivo: nombreCarta({ caso, citacion }),
  };
}

// Escribe un párrafo de tramos (negrita o normal) como texto continuado
function escribirTramos(doc, tramos, opciones) {
  tramos.forEach((t, i) => {
    doc.font(t.negrita ? 'Helvetica-Bold' : 'Helvetica').text(t.texto, { ...opciones, continued: i < tramos.length - 1 });
  });
  doc.font('Helvetica');
}

// { caso, citacion, faltas, inspector } → Buffer del PDF (mismo contenido que la vista previa)
function generarCarta(datos) {
  const c = contenidoCarta(datos);
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGEN,
    info: { Title: c.asunto, Author: 'Inspectoría' },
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

  // Encabezado y título
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#111').text(c.encabezado);
  doc.font('Helvetica').fontSize(9).fillColor('#555').text(c.emitida);
  doc.moveDown(2);
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#111').text(c.titulo);
  doc.moveDown(1.2);

  // Destinatario, saludo, cuerpo y despedida
  doc.fontSize(11).fillColor('#111');
  escribirTramos(doc, c.destinatario, parrafo);
  doc.moveDown();
  doc.text(c.saludo, parrafo);
  for (const tramos of c.parrafos) {
    doc.moveDown(0.6);
    escribirTramos(doc, tramos, parrafo);
  }
  doc.moveDown(0.6);
  doc.text(c.despedida, parrafo);

  // Firma: la primera línea en negrita, el resto más pequeño
  doc.moveDown(3.5);
  const xFirma = MARGEN + ancho / 2 - 110;
  doc.moveTo(xFirma, doc.y).lineTo(xFirma + 220, doc.y).strokeColor('#999').lineWidth(0.8).stroke();
  doc.moveDown(0.3);
  c.firma.forEach((linea, i) => {
    doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(i === 0 ? 10 : 9).fillColor(i === 0 ? '#111' : '#555')
      .text(linea, MARGEN, doc.y, { width: ancho, align: 'center' });
  });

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
    .text(c.colilla.aviso, MARGEN, yColilla + 4, { width: ancho, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#111')
    .text(c.colilla.titulo, MARGEN, yColilla + 22);
  doc.font('Helvetica').fontSize(10)
    .text(c.colilla.datos[0], MARGEN, yColilla + 40, { width: ancho })
    .text(c.colilla.datos[1], MARGEN, yColilla + 56, { width: ancho })
    .text(c.colilla.firmas[0], MARGEN, yColilla + 86, { width: ancho })
    .text(c.colilla.firmas[1], MARGEN, yColilla + 108, { width: ancho });

  // Pie (margen inferior en 0 mientras se escribe, para que no agregue otra página)
  const margenInferior = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(7).fillColor('#777')
    .text(c.pie, MARGEN, doc.page.height - MARGEN + 16, { width: ancho, align: 'right', lineBreak: false });
  doc.page.margins.bottom = margenInferior;

  doc.end();
  return terminado;
}

function nombreCarta({ caso, citacion }) {
  return `Citación ${caso.apellidos} ${caso.nombres} ${fechaCorta(citacion.fecha)}.pdf`;
}

// textoFaltas y fechaLarga también los usan la ficha del caso y el acta (services/documentos_caso.js)
module.exports = {
  contenidoCarta, generarCarta, nombreCarta, textoFaltas, fechaLarga,
};
