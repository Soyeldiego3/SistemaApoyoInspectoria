// Documentos del caso para imprimir (detalle del caso → "Imprimir" y "Acta"):
//  - Ficha del caso, para archivar: alumno, caso, asistencia del año, citaciones y cierre.
//  - Acta de la reunión, una por citación, para firmar: antes de la reunión (agendada) con líneas en
//    blanco y casillas para llenar a mano; después (realizada) con los acuerdos guardados.
// Como la carta (services/carta_citacion.js), el contenido se arma UNA sola vez, en bloques genéricos:
// con él el front dibuja la hoja (components/DocumentoCaso.jsx) y aquí se dibuja el PDF. Así lo que se
// ve en pantalla y el PDF nunca difieren. No se guardan ni imprimen datos del apoderado (Ley 19.628):
// su nombre se escribe a mano. Fechas DD-MM-YYYY.
//
// Bloques: { tipo: 'datos', titulo, filas: [[etiqueta, valor]] } | { tipo: 'texto', titulo, texto }
//   | { tipo: 'lista', titulo, items: [{ titulo, detalle }], vacio } | { tipo: 'lineas', titulo, cantidad }
//   | { tipo: 'casillas', titulo, opciones: [texto], linea? }
const PDFDocument = require('pdfkit');
const { obtenerRegistrosAsistencia, resolverRango } = require('./incidentes');
const {
  riesgoAsistencia, textoPorcentaje, textoRecuperar, textoJustificadas,
} = require('./riesgo_asistencia');
const { textoFaltas, fechaLarga } = require('./carta_citacion');
const { titulo: tituloPdf, MARGEN, formatearRut } = require('./ficha_pdf');
const { ErrorCaso } = require('./casos');

// Textos iguales a los del front (src/casos.js)
const MOTIVOS = {
  inasistencias: 'Inasistencias', atrasos: 'Atrasos', patron: 'Patrón de inasistencias', otro: 'Otro motivo',
};
const ESTADOS_CASO = {
  abierto: 'Sin citar', citado: 'Citado', seguimiento: 'En seguimiento', cerrado: 'Cerrado',
};
const RESULTADOS = {
  agendada: 'Pendiente', realizada: 'Realizada', no_asistio: 'El apoderado no asistió', cancelada: 'Cancelada',
};
const LUGAR_POR_DEFECTO = 'Oficina de Inspectoría';
const ENCABEZADO = 'Colegio De La Salle · Inspectoría';

const pad = (n) => String(n).padStart(2, '0');
const fechaLocal = (fecha = new Date()) => `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
// Momento ISO guardado (creado_en, cerrado_en) → 'DD-MM-YYYY' local
const fechaDeIso = (iso) => (iso ? fechaCorta(fechaLocal(new Date(iso))) : '');
const emitida = () => {
  const ahora = new Date();
  return `Emitida el ${fechaCorta(fechaLocal(ahora))} a las ${pad(ahora.getHours())}:${pad(ahora.getMinutes())}`;
};
// La base guarda 0/1 (citación sin completar) o el booleano (casos.obtenerCaso)
const textoCompromiso = (compromiso) => {
  if (compromiso === null || compromiso === undefined) return 'No registrado';
  return Number(compromiso) ? 'Firmó compromiso' : 'Sin compromiso firmado';
};

// Asistencia del año del alumno hasta hoy (misma cuenta que la ficha y la alerta temprana: todo día
// registrado que no es falta cuenta como asistido). null si no hay datos sincronizados del alumno.
function asistenciaDelAnio(db, rut, hoy = fechaLocal()) {
  const anio = hoy.slice(0, 4);
  const filas = obtenerRegistrosAsistencia(db, { desde: `${anio}-01-01`, hasta: hoy }).filter((r) => r.rut === rut);
  if (!filas.length) return null;
  const deFalta = filas.filter((r) => r.estado === 'A' || r.estado === 'F');
  const faltas = deFalta.length;
  const presentes = filas.length - faltas;
  const { faltantes } = resolverRango(db, { desde: `${anio}-03-01`, hasta: hoy, tipo: 'inasistencias' });
  return {
    dias: filas.length,
    presentes,
    faltas,
    justificadas: deFalta.filter((r) => r.justificado).length,
    porcentaje: Math.floor((presentes * 1000) / filas.length) / 10, // truncado, como la alerta temprana
    riesgo: riesgoAsistencia({ dias: filas.length, presentes, ultimaFecha: filas.at(-1).fecha }),
    faltanMeses: Boolean(faltantes.asistencia?.meses?.length),
  };
}

function textoAsistencia(asistencia) {
  if (!asistencia) return 'Sin datos de asistencia sincronizados.';
  const {
    dias, presentes, faltas, justificadas, porcentaje, riesgo, faltanMeses,
  } = asistencia;
  let texto = `${textoPorcentaje(porcentaje)} % (${presentes} de ${dias} días registrados${faltanMeses ? ', solo meses descargados' : ''})`;
  if (riesgo?.nivel === 'bajo') {
    texto += `. Bajo el 85 %, mínimo para la promoción: ${textoRecuperar(riesgo)}.`;
    const conJustificadas = textoJustificadas(faltas, justificadas, dias);
    return conJustificadas ? `${texto} ${conJustificadas}` : texto;
  }
  if (riesgo?.nivel === 'riesgo') {
    const masFaltas = riesgo.margen + 1;
    texto += `. En riesgo: con ${masFaltas} ${masFaltas === 1 ? 'falta' : 'faltas'} más baja del 85 %, mínimo para la promoción`;
  }
  return `${texto}.`;
}

const datosAlumno = (caso) => [
  ['Alumno(a)', `${caso.nombres} ${caso.apellidos}`],
  ['RUT', formatearRut(caso.rut)],
  ['Curso', caso.curso || '—'],
];
const pie = (caso) => `Generado por el Sistema de Apoyo para Inspectoría · Caso N° ${caso.id_caso}`;

// Ficha del caso: caso de casos.obtenerCaso (con sus citaciones); asistencia de asistenciaDelAnio
function contenidoFichaCaso({ caso, asistencia }) {
  const nombre = `${caso.nombres} ${caso.apellidos}`;
  const citaciones = caso.citaciones.map((cit) => ({
    titulo: `${fechaCorta(cit.fecha)} a las ${cit.hora} · ${cit.lugar || LUGAR_POR_DEFECTO} · ${RESULTADOS[cit.estado] || cit.estado}`,
    detalle: cit.estado === 'realizada'
      ? [
        cit.acuerdos?.trim() ? `Acuerdos: ${cit.acuerdos.trim()}` : 'Sin acuerdos registrados.',
        textoCompromiso(cit.compromiso) + (cit.revisar_el ? ` · Revisar el ${fechaCorta(cit.revisar_el)}` : ''),
      ].join('\n')
      : '',
  }));
  const bloques = [
    {
      tipo: 'datos',
      titulo: 'Alumno y caso',
      filas: [
        ...datosAlumno(caso),
        ['Caso', `N° ${caso.id_caso}`],
        ['Motivo', MOTIVOS[caso.motivo] || caso.motivo],
        ['Estado', ESTADOS_CASO[caso.estado] || caso.estado],
        ['Abierto el', `${fechaDeIso(caso.creado_en)}${caso.creado_por ? ` por ${caso.creado_por}` : ''}`],
        ...(caso.estado === 'cerrado' && caso.cerrado_en ? [['Cerrado el', fechaDeIso(caso.cerrado_en)]] : []),
      ],
    },
    { tipo: 'texto', titulo: 'Asistencia del año', texto: textoAsistencia(asistencia) },
    ...(caso.descripcion?.trim() ? [{ tipo: 'texto', titulo: 'Descripción', texto: caso.descripcion.trim() }] : []),
    { tipo: 'lista', titulo: 'Citaciones', items: citaciones, vacio: 'Sin citaciones registradas.' },
    ...(caso.estado === 'cerrado'
      ? [{ tipo: 'texto', titulo: 'Cierre', texto: caso.cierre?.trim() || 'Sin comentario de cierre.' }]
      : []),
  ];
  return {
    encabezado: ENCABEZADO,
    titulo: `Ficha del caso N° ${caso.id_caso}`,
    subtitulo: `${nombre} · ${caso.curso || 'sin curso registrado'}`,
    emitida: emitida(),
    bloques,
    firmas: [],
    pie: pie(caso),
    nombreArchivo: `Ficha del caso ${caso.id_caso} ${caso.apellidos} ${caso.nombres}.pdf`,
  };
}

// Acta de la reunión: { caso, citacion, faltas } de casos.datosCarta; usuario: el inspector que la emite
function contenidoActa({
  caso, citacion, faltas, asistencia, usuario,
}) {
  if (citacion.estado !== 'agendada' && citacion.estado !== 'realizada') {
    throw new ErrorCaso(409, 'Esta citación no tuvo reunión: no hay acta.');
  }
  const nombre = `${caso.nombres} ${caso.apellidos}`;
  const realizada = citacion.estado === 'realizada';
  // Situación del alumno: faltas sin justificar (como en la carta; con motivo "otro" no van) y el % del año
  const situacion = [
    faltas ? `Faltas sin justificar: ${textoFaltas(faltas.total) || 'ninguna'}; en los últimos 30 días: `
      + `${textoFaltas(faltas.recientes) || 'ninguna'}.` : '',
    `Asistencia del año: ${textoAsistencia(asistencia)}`,
  ].filter(Boolean).join('\n');
  const bloques = [
    {
      tipo: 'datos',
      titulo: 'Reunión',
      filas: [
        ...datosAlumno(caso),
        ['Caso', `N° ${caso.id_caso} · ${MOTIVOS[caso.motivo] || caso.motivo}`],
        ['Fecha', `${fechaLarga(citacion.fecha)}, a las ${citacion.hora} horas`],
        ['Lugar', citacion.lugar || LUGAR_POR_DEFECTO],
      ],
    },
    { tipo: 'texto', titulo: 'Situación del alumno(a)', texto: situacion },
    ...(caso.descripcion?.trim() ? [{ tipo: 'texto', titulo: 'Motivo de la citación', texto: caso.descripcion.trim() }] : []),
    ...(realizada
      ? [
        { tipo: 'texto', titulo: 'Acuerdos', texto: citacion.acuerdos?.trim() || 'Sin acuerdos registrados.' },
        {
          tipo: 'datos',
          titulo: 'Compromiso',
          filas: [
            ['Compromiso', textoCompromiso(citacion.compromiso)],
            ...(citacion.revisar_el ? [['Revisar el', fechaCorta(citacion.revisar_el)]] : []),
          ],
        },
      ]
      : [
        { tipo: 'lineas', titulo: 'Asistentes', cantidad: 2 },
        { tipo: 'lineas', titulo: 'Acuerdos', cantidad: 8 },
        {
          tipo: 'casillas',
          titulo: 'Compromiso',
          opciones: ['Firma compromiso', 'No firma compromiso'],
          linea: 'Revisar el: ____ / ____ / ________',
        },
      ]),
  ];
  return {
    encabezado: ENCABEZADO,
    titulo: 'Acta de reunión con el apoderado(a)',
    subtitulo: `${nombre} · ${caso.curso || 'sin curso registrado'} · ${fechaCorta(citacion.fecha)}`,
    emitida: emitida(),
    bloques,
    firmas: ['Nombre y firma del apoderado(a)', 'Firma del alumno(a)', usuario ? `${usuario} · Inspectoría` : 'Inspectoría'],
    pie: pie(caso),
    nombreArchivo: `Acta ${caso.apellidos} ${caso.nombres} ${fechaCorta(citacion.fecha)}.pdf`,
  };
}

// ---------- PDF (A4 vertical, mismo estilo que la ficha del alumno) ----------
// Solo caracteres de la fuente del PDF (Helvetica): las casillas se dibujan como cuadrados.
function generarDocumentoPdf(c) {
  const doc = new PDFDocument({
    size: 'A4', margin: MARGEN, bufferPages: true, info: { Title: c.titulo, Author: 'Inspectoría' },
  });
  const partes = [];
  doc.on('data', (p) => partes.push(p));
  const terminado = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });
  const ancho = doc.page.width - MARGEN * 2;
  const limite = () => doc.page.height - MARGEN - 20;
  const espacio = (alto) => { if (doc.y + alto > limite()) doc.addPage(); };

  // Encabezado
  doc.font('Helvetica').fontSize(9).fillColor('#444').text(c.encabezado);
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#000').text(c.titulo);
  if (c.subtitulo) doc.font('Helvetica-Bold').fontSize(11).text(c.subtitulo);
  doc.font('Helvetica').fontSize(9).fillColor('#444').text(c.emitida);
  doc.moveDown(0.5);
  doc.moveTo(MARGEN, doc.y).lineTo(MARGEN + ancho, doc.y).strokeColor('#999').lineWidth(0.8).stroke();

  for (const b of c.bloques) {
    tituloPdf(doc, b.titulo);
    doc.fillColor('#000');
    if (b.tipo === 'datos') {
      for (const [etiqueta, valor] of b.filas) {
        espacio(16);
        // El espacio va al final del tramo en negrita (pdfkit quita el del inicio en texto continuado)
        doc.font('Helvetica-Bold').fontSize(10).text(`${etiqueta}: `, MARGEN, doc.y, { width: ancho, continued: true });
        doc.font('Helvetica').text(String(valor));
      }
    } else if (b.tipo === 'texto') {
      doc.font('Helvetica').fontSize(10).text(b.texto, MARGEN, doc.y, { width: ancho, lineGap: 2 });
    } else if (b.tipo === 'lista') {
      if (!b.items.length) doc.font('Helvetica').fontSize(10).text(b.vacio || '', MARGEN, doc.y, { width: ancho });
      for (const item of b.items) {
        espacio(32);
        doc.font('Helvetica-Bold').fontSize(10).text(item.titulo, MARGEN, doc.y, { width: ancho });
        if (item.detalle) doc.font('Helvetica').fontSize(10).fillColor('#222').text(item.detalle, MARGEN + 10, doc.y, { width: ancho - 10, lineGap: 1 });
        doc.fillColor('#000').moveDown(0.5);
      }
    } else if (b.tipo === 'lineas') {
      for (let i = 0; i < b.cantidad; i += 1) {
        espacio(24);
        const y = doc.y + 20;
        doc.moveTo(MARGEN, y).lineTo(MARGEN + ancho, y).strokeColor('#999').lineWidth(0.6).stroke();
        doc.y = y;
      }
      doc.moveDown(0.4);
    } else if (b.tipo === 'casillas') {
      espacio(40);
      const y = doc.y + 4;
      b.opciones.forEach((opcion, i) => {
        const x = MARGEN + i * 200;
        doc.rect(x, y, 10, 10).strokeColor('#333').lineWidth(0.8).stroke();
        doc.font('Helvetica').fontSize(10).fillColor('#000').text(opcion, x + 16, y, { width: 180, lineBreak: false });
      });
      doc.y = y + 22;
      if (b.linea) doc.font('Helvetica').fontSize(10).text(b.linea, MARGEN, doc.y, { width: ancho });
    }
  }

  // Firmas lado a lado, siempre juntas (si no caben, pasan a la página siguiente)
  if (c.firmas.length) {
    espacio(100);
    const separacion = 24;
    const anchoFirma = (ancho - separacion * (c.firmas.length - 1)) / c.firmas.length;
    const y = doc.y + 60;
    c.firmas.forEach((firma, i) => {
      const x = MARGEN + i * (anchoFirma + separacion);
      doc.moveTo(x, y).lineTo(x + anchoFirma, y).strokeColor('#999').lineWidth(0.8).stroke();
      doc.font('Helvetica').fontSize(9).fillColor('#444').text(firma, x, y + 4, { width: anchoFirma, align: 'center' });
    });
  }

  // Pie en cada página (margen inferior en 0 mientras se escribe, para que no agregue otra página)
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    const margenInferior = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor('#666')
      .text(`${c.pie} · Página ${i - start + 1} de ${count}`, MARGEN, doc.page.height - MARGEN + 14,
        { width: ancho, align: 'center', lineBreak: false });
    doc.page.margins.bottom = margenInferior;
  }

  doc.end();
  return terminado;
}

module.exports = {
  asistenciaDelAnio, contenidoFichaCaso, contenidoActa, generarDocumentoPdf,
};
