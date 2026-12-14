// Agenda de citaciones para imprimir (Casos → Agenda → Exportar). Dos documentos, se elige cuál:
//  - dias: cada día de lunes a viernes del período con sus citaciones (hora, alumno, curso, motivo,
//    lugar y estado), para llevar en la mano;
//  - calendario: una grilla por semana, bloques de 30 min (08:00 a 17:30) × lunes a viernes, como
//    la vista semanal de la agenda (y la asistencia por bloque de la ficha).
// Los datos se arman una sola vez: con ellos el front dibuja la hoja
// (components/casos/AgendaImpresion.jsx) y aquí se dibuja el PDF. Sale de casos.agenda con historial
// (agendadas, realizadas y "no asistió"; nunca las canceladas). Sin datos del apoderado (Ley 19.628):
// solo alumno, curso y motivo. Solo lee la base; fechas DD-MM-YYYY.
const PDFDocument = require('pdfkit');
const casos = require('./casos');
const { feriadosEntre, vacacionesEntre } = require('./feriados');
const { MARGEN } = require('./ficha_pdf');

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MOTIVOS = {
  inasistencias: 'Inasistencias', atrasos: 'Atrasos', patron: 'Patrón de inasistencias', otro: 'Otro motivo',
};
const ESTADOS = { agendada: 'Agendada', realizada: 'Realizada', no_asistio: 'No asistió' };
const ETIQUETA_PERIODO = {
  vacaciones: 'Vacaciones', receso: 'Receso', interferiado: 'Interferiado', suspension: 'Suspensión de clases',
};
const VISTAS = ['dias', 'calendario'];
// Bloques de la grilla: los mismos del horario de citaciones (services/casos.js)
const BLOQUE_MINUTOS = 30;
const HORARIO_DESDE = 8 * 60;
const HORARIO_HASTA = 17 * 60 + 30;

const pad = (n) => String(n).padStart(2, '0');
const fechaLocal = (fecha = new Date()) => `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
const aFecha = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
};
const aMinutos = (hora) => {
  const [h, m] = String(hora).split(':').map(Number);
  return h * 60 + m;
};
const aHora = (minutos) => `${pad(Math.floor(minutos / 60))}:${pad(minutos % 60)}`;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// Opciones de texto en una sola línea, con "…" si no cabe (con width, pdfkit parte la línea aunque
// lineBreak sea false: lo que corta es el alto)
const unaLinea = (width, tamano, extra = {}) => ({
  width, height: tamano * 1.25, lineBreak: false, ellipsis: true, ...extra,
});

const BLOQUES = [];
for (let m = HORARIO_DESDE; m <= HORARIO_HASTA; m += BLOQUE_MINUTOS) {
  BLOQUES.push({ hora: aHora(m), horaFin: aHora(m + BLOQUE_MINUTOS) });
}
// Fila de la grilla de una hora: la del bloque que la contiene (las citaciones van a :00 o :30; una
// hora fuera del horario, de datos antiguos, queda en el primer o el último bloque)
const indiceBloque = (hora) => Math.min(BLOQUES.length - 1,
  Math.max(0, Math.floor((aMinutos(hora) - HORARIO_DESDE) / BLOQUE_MINUTOS)));

// Lunes a viernes entre dos fechas
function diasHabiles(desde, hasta) {
  const dias = [];
  for (const dia = aFecha(desde); fechaLocal(dia) <= hasta; dia.setDate(dia.getDate() + 1)) {
    if (dia.getDay() !== 0 && dia.getDay() !== 6) dias.push(fechaLocal(dia));
  }
  return dias;
}

// Lunes de la semana de una fecha
function lunesDe(iso) {
  const dia = aFecha(iso);
  dia.setDate(dia.getDate() - ((dia.getDay() + 6) % 7));
  return fechaLocal(dia);
}

function sumarDias(iso, n) {
  const dia = aFecha(iso);
  dia.setDate(dia.getDate() + n);
  return fechaLocal(dia);
}

const textoPeriodo = (desde, hasta) => (desde === hasta ? `${DIAS[aFecha(desde).getDay()]} ${fechaCorta(desde)}`
  : `Del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`);

// { desde, hasta, vista: 'dias' | 'calendario' } → datos del documento.
// Cada día: { fecha, etiqueta, cabecera, sinClases (feriado o período de Año escolar, o null), citaciones }.
// Cada citación: { hora, horaFin, alumno, curso, motivo, lugar, estado, textoEstado }.
function datosAgenda(db, { desde, hasta, vista = 'dias' }, ahora = new Date()) {
  const { citaciones } = casos.agenda(db, { desde, hasta, historial: true });
  const feriados = new Map(feriadosEntre(desde, hasta).map((f) => [f.fecha, `Feriado: ${f.nombre}`]));
  const periodos = new Map(vacacionesEntre(desde, hasta)
    .map((v) => [v.fecha, v.nombre || ETIQUETA_PERIODO[v.tipo] || 'Sin clases']));
  const porFecha = new Map();
  for (const c of citaciones) {
    const lista = porFecha.get(c.fecha) || [];
    lista.push({
      hora: c.hora,
      horaFin: aHora(aMinutos(c.hora) + BLOQUE_MINUTOS),
      alumno: `${c.apellidos}, ${c.nombres}`,
      curso: c.curso || '',
      motivo: MOTIVOS[c.motivo] || c.motivo,
      lugar: c.lugar || '',
      estado: c.estado,
      textoEstado: ESTADOS[c.estado] || c.estado,
    });
    porFecha.set(c.fecha, lista);
  }
  const diaDe = (fecha) => {
    const dia = aFecha(fecha);
    return {
      fecha,
      etiqueta: `${DIAS[dia.getDay()]} ${fechaCorta(fecha)}`,
      // Cabecera de la grilla: sin el año, para que quepa en una línea ("Miércoles 09-12")
      cabecera: `${DIAS[dia.getDay()]} ${fechaCorta(fecha).slice(0, 5)}`,
      sinClases: feriados.get(fecha) || periodos.get(fecha) || null,
      citaciones: porFecha.get(fecha) || [],
    };
  };

  const calendario = vista === 'calendario';
  const titulo = 'Agenda de citaciones';
  const periodo = textoPeriodo(desde, hasta);
  const contar = (estado) => citaciones.filter((c) => c.estado === estado).length;
  const base = {
    vista: calendario ? 'calendario' : 'dias',
    titulo,
    subtitulo: periodo,
    emitida: `Emitido el ${fechaCorta(fechaLocal(ahora))} a las ${pad(ahora.getHours())}:${pad(ahora.getMinutes())}`,
    totales: {
      citaciones: citaciones.length,
      agendadas: contar('agendada'),
      realizadas: contar('realizada'),
      noAsistio: contar('no_asistio'),
    },
    nombreArchivo: `${titulo} ${calendario ? 'semanal ' : ''}${periodo}.pdf`,
  };

  if (!calendario) return { ...base, dias: diasHabiles(desde, hasta).map(diaDe) };

  // Una grilla por semana (lunes a viernes); los días fuera del período quedan marcados como 'fuera'
  const semanas = [];
  for (let lunes = lunesDe(desde); lunes <= hasta; lunes = sumarDias(lunes, 7)) {
    const viernes = sumarDias(lunes, 4);
    const dias = diasHabiles(lunes, viernes).map((f) => (f < desde || f > hasta
      ? { ...diaDe(f), fuera: true, citaciones: [] } : diaDe(f)));
    if (dias.every((d) => d.fuera)) continue; // el período parte o termina en fin de semana
    const filas = BLOQUES.map((b) => ({ ...b, celdas: dias.map(() => []) }));
    dias.forEach((d, i) => {
      for (const c of d.citaciones) filas[indiceBloque(c.hora)].celdas[i].push(c);
    });
    semanas.push({
      etiqueta: `Semana del ${fechaCorta(lunes)} al ${fechaCorta(viernes)}`,
      dias: dias.map(({ citaciones: lista, ...d }) => ({ ...d, cantidad: lista.length })),
      filas,
    });
  }
  return { ...base, semanas };
}

// ---------- PDF (A4 vertical, mismo estilo que el calendario de inasistencias) ----------
// Gris por estado (en papel no hay color): agendada sin fondo, realizada gris claro, no asistió más
// oscuro; además la segunda línea de la celda dice el estado. Los mismos de la hoja del front (index.css)
const FONDO_ESTADO = { realizada: '#e6e6e6', no_asistio: '#c8c8c8' };

function generarAgendaPdf(d) {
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

  const encabezado = () => {
    doc.font('Helvetica').fontSize(9).fillColor('#444').text('Colegio De La Salle · Inspectoría', MARGEN, MARGEN);
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#000').text(d.titulo);
    doc.font('Helvetica-Bold').fontSize(12).text(d.subtitulo);
    doc.font('Helvetica').fontSize(9).fillColor('#444').text(d.emitida);
    doc.moveDown(0.5);
    doc.moveTo(MARGEN, doc.y).lineTo(MARGEN + ancho, doc.y).strokeColor('#999').lineWidth(0.8).stroke();
    doc.moveDown(0.6);
  };
  const t = d.totales;
  const textoTotales = `${plural(t.citaciones, 'citación', 'citaciones')}`
    + (t.citaciones ? ` · ${t.agendadas} agendadas · ${t.realizadas} realizadas · ${t.noAsistio} no asistió` : '');

  encabezado();
  doc.font('Helvetica').fontSize(10).fillColor('#000').text(textoTotales, MARGEN, doc.y, { width: ancho });

  if (d.vista === 'calendario') {
    const anchoHora = 62;
    const anchoCol = (ancho - anchoHora) / 5;
    const altoCab = 26;
    d.semanas.forEach((semana, n) => {
      if (n > 0) {
        doc.addPage();
        encabezado();
      }
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#000').text(semana.etiqueta, MARGEN, doc.y + 4);
      let y = doc.y + 6;
      const altoFila = Math.max(18, Math.min(34, (limite() - y - altoCab - 22) / semana.filas.length));
      // Cabecera: hora + un día por columna (con su feriado o receso debajo)
      doc.rect(MARGEN, y, anchoHora, altoCab).fillAndStroke('#eeeeee', '#bbbbbb');
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#000').text('Hora', MARGEN + 4, y + 9, { lineBreak: false });
      semana.dias.forEach((dia, i) => {
        const x = MARGEN + anchoHora + i * anchoCol;
        doc.rect(x, y, anchoCol, altoCab).fillAndStroke('#eeeeee', '#bbbbbb');
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(dia.fuera ? '#999' : '#000')
          .text(dia.cabecera, x + 2, y + 4, unaLinea(anchoCol - 4, 8.5, { align: 'center' }));
        if (dia.sinClases) {
          doc.font('Helvetica').fontSize(6.5).fillColor('#444')
            .text(dia.sinClases, x + 3, y + 15, unaLinea(anchoCol - 6, 6.5, { align: 'center' }));
        }
      });
      y += altoCab;
      for (const fila of semana.filas) {
        doc.rect(MARGEN, y, anchoHora, altoFila).strokeColor('#bbbbbb').lineWidth(0.6).stroke();
        doc.font('Helvetica').fontSize(7.5).fillColor('#000')
          .text(`${fila.hora} – ${fila.horaFin}`, MARGEN + 4, y + 4, { lineBreak: false });
        fila.celdas.forEach((lista, i) => {
          const x = MARGEN + anchoHora + i * anchoCol;
          const dia = semana.dias[i];
          if (dia.fuera || dia.sinClases) doc.rect(x, y, anchoCol, altoFila).fill('#f6f6f6');
          const [c] = lista;
          if (c && FONDO_ESTADO[c.estado]) doc.rect(x, y, anchoCol, altoFila).fill(FONDO_ESTADO[c.estado]);
          doc.rect(x, y, anchoCol, altoFila).strokeColor('#bbbbbb').lineWidth(0.6).stroke();
          if (!c) return;
          const extra = lista.length > 1 ? ` (+${lista.length - 1})` : '';
          doc.font('Helvetica-Bold').fontSize(7).fillColor('#000')
            .text(`${c.alumno}${extra}`, x + 3, y + 3, unaLinea(anchoCol - 6, 7));
          if (altoFila >= 20) {
            const detalle = c.estado === 'agendada' ? `${c.curso} · ${c.motivo}` : `${c.curso} · ${c.textoEstado}`;
            doc.font('Helvetica').fontSize(6.5).fillColor('#333')
              .text(detalle, x + 3, y + 12, unaLinea(anchoCol - 6, 6.5));
          }
        });
        y += altoFila;
      }
      // Leyenda
      const yl = y + 8;
      let x = MARGEN;
      doc.font('Helvetica').fontSize(7.5).fillColor('#444');
      for (const [fondo, texto] of [[null, 'Agendada'], [FONDO_ESTADO.realizada, 'Realizada'],
        [FONDO_ESTADO.no_asistio, 'No asistió'], ['#f6f6f6', 'Sin clases']]) {
        if (fondo) doc.rect(x, yl, 12, 9).fillAndStroke(fondo, '#bbbbbb');
        else doc.rect(x, yl, 12, 9).strokeColor('#bbbbbb').stroke();
        doc.fillColor('#444').text(texto, x + 16, yl + 1, { lineBreak: false });
        x += 16 + doc.widthOfString(texto) + 14;
      }
    });
  } else {
    const columnas = [
      { titulo: 'Hora', ancho: 64 }, { titulo: 'Alumno', ancho: 132 }, { titulo: 'Curso', ancho: 42 },
      { titulo: 'Motivo', ancho: 98 }, { titulo: 'Lugar', ancho: ancho - 64 - 132 - 42 - 98 - 58 },
      { titulo: 'Estado', ancho: 58 },
    ];
    const ALTO = 18;
    const fila = (valores, y, negrita = false, fondo = null) => {
      let x = MARGEN;
      if (fondo) doc.rect(MARGEN, y, ancho, ALTO).fill(fondo);
      valores.forEach((v, i) => {
        doc.rect(x, y, columnas[i].ancho, ALTO).strokeColor('#bbbbbb').lineWidth(0.6).stroke();
        doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor('#000')
          .text(String(v ?? ''), x + 4, y + 5, unaLinea(columnas[i].ancho - 8, 8.5));
        x += columnas[i].ancho;
      });
    };
    for (const dia of d.dias) {
      const alto = 22 + (dia.citaciones.length ? (dia.citaciones.length + 1) * ALTO : 14);
      if (doc.y + Math.min(alto, 22 + 2 * ALTO) > limite()) {
        doc.addPage();
        doc.y = MARGEN;
      }
      const cantidad = dia.citaciones.length ? ` · ${plural(dia.citaciones.length, 'citación', 'citaciones')}` : '';
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text(`${dia.etiqueta}${cantidad}`, MARGEN, doc.y + 8);
      if (dia.sinClases) doc.font('Helvetica').fontSize(8.5).fillColor('#444').text(dia.sinClases, MARGEN, doc.y);
      if (!dia.citaciones.length) {
        doc.font('Helvetica').fontSize(9).fillColor('#666').text('Sin citaciones.', MARGEN, doc.y + 2);
        continue;
      }
      let y = doc.y + 4;
      const cabecera = () => {
        fila(columnas.map((c) => c.titulo), y, true, '#eeeeee');
        y += ALTO;
      };
      cabecera();
      for (const c of dia.citaciones) {
        if (y + ALTO > limite()) {
          doc.addPage();
          y = MARGEN;
          cabecera();
        }
        fila([`${c.hora} – ${c.horaFin}`, c.alumno, c.curso, c.motivo, c.lugar, c.textoEstado], y);
        y += ALTO;
      }
      doc.x = MARGEN;
      doc.y = y + 2;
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
  VISTAS, BLOQUES, datosAgenda, generarAgendaPdf,
};
