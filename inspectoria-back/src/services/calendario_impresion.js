// Calendario e informe de inasistencias para imprimir (Gráficos → "Inasistencias día a día" →
// Imprimir). Dos documentos, se elige cuál:
//  - calendario: la grilla del período (semana o mes, de lunes a viernes) con las inasistencias de
//    cada día, en grises según la cantidad (los mismos 4 niveles del calendario en pantalla);
//  - informe: los alumnos con más inasistencias y los alumnos que faltaron cada día.
// Los datos se arman una sola vez: con ellos el front dibuja la hoja
// (components/graficos/CalendarioImpresion.jsx) y aquí se dibuja el PDF. Mismas fuentes que
// Gráficos (services/incidentes.js). Solo lee la base; consultas parametrizadas. Fechas DD-MM-YYYY.
const PDFDocument = require('pdfkit');
const { obtenerRegistrosAsistencia, obtenerIncidentes } = require('./incidentes');
const { feriadosEntre } = require('./feriados');
const { tabla, titulo: tituloPdf, MARGEN } = require('./ficha_pdf');

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre',
  'Octubre', 'Noviembre', 'Diciembre'];
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const CABECERA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const MAX_MAS_FALTAS = 10;
// Gris de cada nivel (0 a 3, de menos a más inasistencias); en los dos más oscuros el texto va blanco.
// Los mismos que usa la hoja del front (index.css, .hoja-calendario).
const GRISES = ['#eeeeee', '#d0d0d0', '#9a9a9a', '#666666'];
const GRIS_FERIADO = '#f6f6f6';

class ErrorCalendario extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const pad = (n) => String(n).padStart(2, '0');
const fechaLocal = (fecha = new Date()) => `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
// 'YYYY-MM-DD' como fecha local (sin desfase de zona horaria)
const aFecha = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
};
// Mes completo → 'Noviembre 2026'; si no (semana) → 'Del 07-12-2026 al 13-12-2026'
function textoPeriodo(desde, hasta) {
  const [a, m] = desde.split('-').map(Number);
  if (desde.endsWith('-01') && hasta === fechaLocal(new Date(a, m, 0))) return `${MESES[m - 1]} ${a}`;
  return `Del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`;
}
// Nivel de intensidad de un día (igual que CalendarioInasistencias.jsx): -1 sin inasistencias, 0 a 3
const nivelDe = (n, maximo) => (n > 0 ? Math.min(3, Math.ceil((n / maximo) * 4) - 1) : -1);

// Semanas de lunes a viernes que cubren el período. Celda: { fecha, numero, estado, inasistencias?,
// nivel?, feriado? }; estado: 'dato' (día con registro), 'feriado', 'sin-registro' o 'fuera' (de otro mes)
function armarSemanas(desde, hasta, porFecha, feriados) {
  const maximo = Math.max(1, ...porFecha.values());
  const lunes = aFecha(desde);
  lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
  const semanas = [];
  for (; fechaLocal(lunes) <= hasta; lunes.setDate(lunes.getDate() + 7)) {
    const semana = CABECERA.map((_, i) => {
      const dia = new Date(lunes);
      dia.setDate(lunes.getDate() + i);
      const fecha = fechaLocal(dia);
      const base = { fecha, numero: dia.getDate() };
      if (fecha < desde || fecha > hasta) return { ...base, estado: 'fuera' };
      if (porFecha.has(fecha)) {
        const n = porFecha.get(fecha);
        return { ...base, estado: 'dato', inasistencias: n, nivel: nivelDe(n, maximo) };
      }
      if (feriados.has(fecha)) return { ...base, estado: 'feriado', feriado: feriados.get(fecha) };
      return { ...base, estado: 'sin-registro' };
    });
    // Una semana con todos sus días hábiles fuera del período (p. ej. el mes parte un sábado) no va
    if (semana.some((c) => c.estado !== 'fuera')) semanas.push(semana);
  }
  return semanas;
}

// { desde, hasta, curso?, vista: 'calendario' | 'informe' } → datos del documento.
// En el informe, los alumnos de cada día vienen sin ordenar (la ruta los ordena igual que /graficos/dia).
function datosCalendario(db, {
  desde, hasta, curso, vista,
}) {
  const registros = obtenerRegistrosAsistencia(db, { desde, hasta, curso });
  if (!registros.length) {
    throw new ErrorCalendario(404, `No hay asistencia descargada en ese período${curso ? ` para ${curso}` : ''}.`);
  }
  const inasistencias = obtenerIncidentes(db, {
    desde, hasta, curso, tipo: 'inasistencias',
  });
  // Todos los días con registro (aunque tengan 0 inasistencias), como el calendario de Gráficos
  const porFecha = new Map([...new Set(registros.map((r) => r.fecha))].sort().map((f) => [f, 0]));
  for (const i of inasistencias) porFecha.set(i.fecha, (porFecha.get(i.fecha) || 0) + 1);

  const ahora = new Date();
  const informe = vista === 'informe';
  const titulo = informe ? 'Informe de inasistencias' : 'Calendario de inasistencias';
  const periodo = textoPeriodo(desde, hasta);
  const base = {
    vista: informe ? 'informe' : 'calendario',
    titulo,
    subtitulo: `${periodo} · ${curso || 'Todos los cursos'}`,
    emitida: `Emitido el ${fechaCorta(fechaLocal(ahora))} a las ${pad(ahora.getHours())}:${pad(ahora.getMinutes())}`,
    totales: {
      dias: porFecha.size,
      inasistencias: inasistencias.length,
      sinJustificar: inasistencias.filter((i) => !i.justificado).length,
    },
    nombreArchivo: `${titulo} ${periodo}${curso ? ` ${curso}` : ''}.pdf`,
  };

  if (!informe) {
    const feriados = new Map(feriadosEntre(desde, hasta).map((f) => [f.fecha, f.nombre]));
    return { ...base, semanas: armarSemanas(desde, hasta, porFecha, feriados) };
  }

  const nombre = (i) => `${i.apellidos}, ${i.nombres}`;
  const porAlumno = new Map();
  for (const i of inasistencias) {
    const a = porAlumno.get(i.rut) || { nombre: nombre(i), curso: i.curso, total: 0, sinJustificar: 0 };
    a.total += 1;
    if (!i.justificado) a.sinJustificar += 1;
    porAlumno.set(i.rut, a);
  }
  const masFaltas = [...porAlumno.values()]
    .sort((a, b) => b.total - a.total || b.sinJustificar - a.sinJustificar || a.nombre.localeCompare(b.nombre))
    .slice(0, MAX_MAS_FALTAS);

  const dias = [];
  for (const i of inasistencias) { // vienen ordenadas por fecha
    if (dias.at(-1)?.fecha !== i.fecha) {
      dias.push({ fecha: i.fecha, etiqueta: `${DIAS[aFecha(i.fecha).getDay()]} ${fechaCorta(i.fecha)}`, alumnos: [] });
    }
    dias.at(-1).alumnos.push({
      nombre: nombre(i), apellidos: i.apellidos, curso: i.curso, justificado: Boolean(i.justificado),
    });
  }
  return { ...base, masFaltas, dias };
}

// ---------- PDF (A4 vertical, mismo estilo que el informe mensual) ----------
function generarCalendarioPdf(d) {
  const doc = new PDFDocument({
    size: 'A4', margin: MARGEN, bufferPages: true, info: { Title: `${d.titulo} · ${d.subtitulo}`, Author: 'Inspectoría' },
  });
  const partes = [];
  doc.on('data', (p) => partes.push(p));
  const terminado = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
  });
  const ancho = doc.page.width - MARGEN * 2;
  const limite = () => doc.page.height - MARGEN - 20;
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  // Encabezado y totales
  doc.font('Helvetica').fontSize(9).fillColor('#444').text('Colegio De La Salle · Inspectoría');
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#000').text(d.titulo);
  doc.font('Helvetica-Bold').fontSize(12).text(d.subtitulo);
  doc.font('Helvetica').fontSize(9).fillColor('#444').text(d.emitida);
  doc.moveDown(0.5);
  doc.moveTo(MARGEN, doc.y).lineTo(MARGEN + ancho, doc.y).strokeColor('#999').lineWidth(0.8).stroke();
  doc.moveDown(0.6);
  doc.font('Helvetica').fontSize(10).fillColor('#000')
    .text(`${plural(d.totales.dias, 'día', 'días')} con registro · ${plural(d.totales.inasistencias, 'inasistencia', 'inasistencias')}`
      + ` (${d.totales.sinJustificar} sin justificar)`, MARGEN, doc.y, { width: ancho });

  if (d.vista === 'calendario') {
    const anchoCol = ancho / CABECERA.length;
    const altoCab = 18;
    const altoCelda = 58;
    const cabecera = (y) => {
      CABECERA.forEach((nombre, i) => {
        const x = MARGEN + i * anchoCol;
        doc.rect(x, y, anchoCol, altoCab).fillAndStroke('#eeeeee', '#bbbbbb');
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#000')
          .text(nombre, x, y + 5, { width: anchoCol, align: 'center', lineBreak: false });
      });
      return y + altoCab;
    };
    let y = cabecera(doc.y + 10);
    for (const semana of d.semanas) {
      if (y + altoCelda > limite()) {
        doc.addPage();
        y = cabecera(MARGEN);
      }
      semana.forEach((c, i) => {
        const x = MARGEN + i * anchoCol;
        const fondo = c.estado === 'feriado' ? GRIS_FERIADO : (c.estado === 'dato' && c.nivel >= 0 ? GRISES[c.nivel] : null);
        if (fondo) doc.rect(x, y, anchoCol, altoCelda).fill(fondo);
        doc.rect(x, y, anchoCol, altoCelda).strokeColor('#bbbbbb').lineWidth(0.6).stroke();
        const texto = c.estado === 'dato' && c.nivel >= 2 ? '#ffffff' : '#000000';
        doc.font('Helvetica').fontSize(8).fillColor(c.estado === 'fuera' ? '#bbbbbb' : texto)
          .text(String(c.numero), x + 4, y + 3, { lineBreak: false });
        if (c.estado === 'dato') {
          doc.font('Helvetica-Bold').fontSize(15).fillColor(texto)
            .text(String(c.inasistencias), x, y + 16, { width: anchoCol, align: 'center', lineBreak: false });
          doc.font('Helvetica').fontSize(8)
            .text(c.inasistencias === 1 ? 'inasistencia' : 'inasistencias', x, y + 36, { width: anchoCol, align: 'center', lineBreak: false });
        } else if (c.estado === 'feriado') {
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#000')
            .text('Feriado', x, y + 16, { width: anchoCol, align: 'center', lineBreak: false });
          doc.font('Helvetica').fontSize(7).fillColor('#444')
            .text(c.feriado, x + 4, y + 27, { width: anchoCol - 8, align: 'center', height: 26, ellipsis: true });
        } else if (c.estado === 'sin-registro') {
          doc.font('Helvetica').fontSize(12).fillColor('#888888')
            .text('—', x, y + 20, { width: anchoCol, align: 'center', lineBreak: false });
        }
      });
      y += altoCelda;
    }
    // Leyenda: los 4 grises, feriado y "—"
    if (y + 30 > limite()) {
      doc.addPage();
      y = MARGEN;
    }
    let x = MARGEN;
    const yl = y + 12;
    doc.font('Helvetica').fontSize(8).fillColor('#444').text('Menos', x, yl + 1, { lineBreak: false });
    x += 30;
    for (const gris of GRISES) {
      doc.rect(x, yl, 12, 10).fillAndStroke(gris, '#bbbbbb');
      x += 15;
    }
    doc.fillColor('#444').text('Más inasistencias', x + 3, yl + 1, { lineBreak: false });
    x += 90;
    doc.rect(x, yl, 12, 10).fillAndStroke(GRIS_FERIADO, '#bbbbbb');
    doc.fillColor('#444').text('Feriado', x + 16, yl + 1, { lineBreak: false });
    doc.text('—  Sin registro', x + 60, yl + 1, { lineBreak: false });
  } else {
    tituloPdf(doc, 'Alumnos con más inasistencias');
    if (d.masFaltas.length) {
      tabla(doc, [
        { titulo: 'N°', ancho: 30 }, { titulo: 'Alumno', ancho: ancho - 300 }, { titulo: 'Curso', ancho: 70 },
        { titulo: 'Inasistencias', ancho: 100 }, { titulo: 'Sin justificar', ancho: 100 },
      ], d.masFaltas.map((a, i) => [i + 1, a.nombre, a.curso, a.total,
        a.sinJustificar ? { texto: String(a.sinJustificar), negrita: true } : '0']));
    } else {
      doc.font('Helvetica').fontSize(10).fillColor('#000').text('Sin inasistencias en el período.', MARGEN, doc.y);
    }

    tituloPdf(doc, 'Alumnos de cada día');
    if (!d.dias.length) doc.font('Helvetica').fontSize(10).fillColor('#000').text('Sin inasistencias en el período.', MARGEN, doc.y);
    for (const dia of d.dias) {
      if (doc.y + 60 > limite()) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000')
        .text(`${dia.etiqueta} · ${plural(dia.alumnos.length, 'inasistencia', 'inasistencias')}`, MARGEN, doc.y + 4);
      doc.moveDown(0.3);
      tabla(doc, [
        { titulo: 'Alumno', ancho: ancho - 190 }, { titulo: 'Curso', ancho: 70 }, { titulo: 'Estado', ancho: 120 },
      ], dia.alumnos.map((a) => [a.nombre, a.curso,
        a.justificado ? 'Justificada' : { texto: 'Sin justificar', negrita: true }]));
    }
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

module.exports = {
  ErrorCalendario, datosCalendario, generarCalendarioPdf, GRISES,
};
