// Lectura de la foto del acta de una reunión (Casos → citación → "Acta", impresa por documentos_caso.js y
// llenada a mano) para autocompletar el resultado de la citación: acuerdos, si el apoderado firmó el
// compromiso y la fecha de revisión.
//
// Todo corre en el PC, sin red (tesseract.js vía evidencia_ocr.js). La foto se lee por zonas, usando como
// anclas los títulos impresos del acta ("Acuerdos", "Compromiso", "Revisar el"):
//  - Acuerdos: lo escrito entre el título "Acuerdos" y el título "Compromiso".
//  - Compromiso: se mide la tinta de las dos casillas ("Firma compromiso" / "No firma compromiso") y gana la
//    que tiene claramente más: comparar entre ellas evita calibrar la cámara. Si no hay diferencia, null.
//  - Revisar el: una fecha d/m/aaaa después del título, que no sea anterior a la reunión.
// Las funciones de extracción son puras (se prueban sin OCR). Lo leído solo rellena el formulario: el
// inspector lo revisa antes de guardar, porque tesseract lee mal la letra cursiva.
const jpeg = require('jpeg-js');

const CONFIANZA_MINIMA = 30;     // palabras con menos confianza son ruido (rayas, manchas)
const MAX_ACUERDOS = 2000;       // igual que casos.actualizarCitacion
const DIAS_MAXIMO_REVISION = 366;
const MARCADA_DIFERENCIA = 0.05; // fracción de la casilla con más tinta que la otra
const MARCADA_RELACION = 1.3;
const OSCURO = 110;              // luminosidad (0-255) bajo la cual un punto es tinta

const pad = (n) => String(n).padStart(2, '0');
const plano = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const textoLinea = (linea) => linea.palabras.map((p) => p.texto).join(' ');
const empiezaCon = (linea, raiz) => plano(linea.palabras[0].texto).startsWith(raiz);
// Un título impreso es corto ("Acuerdos", "Compromiso"); una frase que empieza igual no es el título
const esTitulo = (linea, raiz) => empiezaCon(linea, raiz) && linea.palabras.length <= 2;

function fechaDe(dia, mes, anio) {
  let a = Number(anio);
  if (a < 100) a += 2000;
  const d = new Date(a, Number(mes) - 1, Number(dia));
  if (d.getFullYear() !== a || d.getMonth() !== Number(mes) - 1 || d.getDate() !== Number(dia)) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function sumarDias(fecha, dias) {
  const [a, m, d] = fecha.split('-').map(Number);
  const f = new Date(a, m - 1, d + dias);
  return `${f.getFullYear()}-${pad(f.getMonth() + 1)}-${pad(f.getDate())}`;
}

// ---------------------------------------------------------------------------------------------
// Imagen: tinta de una región
// ---------------------------------------------------------------------------------------------
// JPEG → { ancho, alto, datos } (RGBA). null si no es JPEG o no se puede decodificar.
function decodificar(buffer) {
  try {
    const { width, height, data } = jpeg.decode(buffer, { useTArray: true, maxMemoryUsageInMB: 256 });
    return { ancho: width, alto: height, datos: data };
  } catch {
    return null;
  }
}

// Fracción (0-1) de puntos oscuros dentro de la caja { x0, y0, x1, y1 } (se recorta a la imagen)
function tinta(imagen, caja) {
  const x0 = Math.max(0, Math.floor(caja.x0));
  const y0 = Math.max(0, Math.floor(caja.y0));
  const x1 = Math.min(imagen.ancho, Math.ceil(caja.x1));
  const y1 = Math.min(imagen.alto, Math.ceil(caja.y1));
  if (x1 <= x0 || y1 <= y0) return null;
  let oscuros = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * imagen.ancho + x) * 4;
      const luz = 0.299 * imagen.datos[i] + 0.587 * imagen.datos[i + 1] + 0.114 * imagen.datos[i + 2];
      if (luz < OSCURO) oscuros += 1;
    }
  }
  return oscuros / ((x1 - x0) * (y1 - y0));
}

// ---------------------------------------------------------------------------------------------
// Extracción (pura)
// ---------------------------------------------------------------------------------------------
// Texto manuscrito de las líneas entre dos posiciones: sin palabras de baja confianza ni rayas
function textoManuscrito(lineas) {
  return lineas
    .map((linea) => linea.palabras
      .filter((p) => p.conf >= CONFIANZA_MINIMA && /[\p{L}\d]/u.test(p.texto))
      .map((p) => p.texto.replace(/^[_|.\-]+|[_|]+$/g, ''))
      .filter(Boolean)
      .join(' '))
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_ACUERDOS);
}

// Casilla de una etiqueta ("Firma" o "No firma"): la caja a su izquierda. Si tesseract pegó la casilla a
// la palabra ("OFirma"), la casilla es el comienzo de esa misma palabra.
function cajaCasilla(palabra, pegada) {
  const alto = palabra.y1 - palabra.y0;
  const margen = alto * 0.2;
  const [x0, x1] = pegada
    ? [palabra.x0 - alto * 0.3, palabra.x0 + alto * 1.4]
    : [palabra.x0 - alto * 2.2, palabra.x0 - alto * 0.15];
  return { x0, x1, y0: palabra.y0 - margen, y1: palabra.y1 + margen };
}

// Palabras "Firma" (con compromiso) y "No firma" (sin compromiso) de la línea de las casillas
function etiquetasCasillas(lineas) {
  let firma = null;
  let noFirma = null;
  for (const linea of lineas) {
    const p = linea.palabras;
    for (let i = 0; i < p.length; i += 1) {
      const t = plano(p[i].texto);
      const siguiente = p[i + 1] ? plano(p[i + 1].texto) : '';
      if (t === 'no' && siguiente.endsWith('firma')) noFirma = noFirma || { palabra: p[i], pegada: false };
      else if (t.endsWith('firma') && siguiente.startsWith('compromiso')) {
        const anterior = i > 0 ? plano(p[i - 1].texto) : '';
        if (anterior !== 'no') firma = firma || { palabra: p[i], pegada: t !== 'firma' };
      }
    }
  }
  return { firma, noFirma };
}

// true = firmó, false = no firmó, null = no se pudo ver cuál marcó
function casillaMarcada(lineas, imagen) {
  if (!imagen) return null;
  const { firma, noFirma } = etiquetasCasillas(lineas);
  if (!firma || !noFirma) return null;
  const a = tinta(imagen, cajaCasilla(firma.palabra, firma.pegada));
  const b = tinta(imagen, cajaCasilla(noFirma.palabra, noFirma.pegada));
  if (a === null || b === null) return null;
  const [mayor, menor] = a >= b ? [a, b] : [b, a];
  if (mayor - menor < MARCADA_DIFERENCIA || mayor < menor * MARCADA_RELACION) return null;
  return a > b;
}

// Fecha d/m/aaaa escrita junto a "Revisar el:" (las rayas impresas ____ no cuentan)
function fechaRevision(lineas, fechaCitacion) {
  const linea = lineas.find((l) => empiezaCon(l, 'revisar'));
  if (!linea) return null;
  const texto = textoLinea(linea).replace(/_+/g, ' ').replace(/^\s*revisar\s+el\s*:?/i, '');
  const m = /(\d{1,2})\s*[/.\- ]\s*(\d{1,2})\s*[/.\- ]\s*(\d{4}|\d{2})\b/.exec(texto);
  if (!m) return null;
  const fecha = fechaDe(m[1], m[2], m[3]);
  if (!fecha) return null;
  if (fechaCitacion && (fecha < fechaCitacion || fecha > sumarDias(fechaCitacion, DIAS_MAXIMO_REVISION))) return null;
  return fecha;
}

/**
 * Datos del acta a partir de las líneas leídas (evidencia_ocr.leerLineas) y la imagen decodificada.
 * @param {Array<{palabras: Array<{texto, conf, x0, y0, x1, y1}>}>} lineas  en orden de lectura
 * @param {{ fechaCitacion?: string, imagen?: object|null }} opciones  imagen = decodificar(buffer)
 * @returns {{ datos: { acuerdos: string, compromiso: boolean|null, revisarEl: string|null, hayTexto: boolean }, avisos: string[] }}
 */
function extraerActa(lineas, { fechaCitacion, imagen = null } = {}) {
  const avisos = [];
  const datos = {
    acuerdos: '', compromiso: null, revisarEl: null, hayTexto: false,
  };
  let iCompromiso = -1;
  lineas.forEach((l, i) => { if (esTitulo(l, 'compromiso')) iCompromiso = i; });
  let iAcuerdos = -1;
  lineas.forEach((l, i) => { if (esTitulo(l, 'acuerdo') && (iCompromiso < 0 || i < iCompromiso)) iAcuerdos = i; });

  if (iAcuerdos < 0 && iCompromiso < 0) {
    avisos.push('No reconocí el acta. Fotografía la hoja completa, derecha y con buena luz.');
    return { datos, avisos };
  }
  datos.hayTexto = true;

  if (iAcuerdos >= 0) {
    const fin = iCompromiso >= 0 ? iCompromiso : lineas.length;
    datos.acuerdos = textoManuscrito(lineas.slice(iAcuerdos + 1, fin));
    if (!datos.acuerdos) avisos.push('No pude leer los acuerdos escritos a mano; escríbelos tú.');
  }
  if (iCompromiso >= 0) {
    const resto = lineas.slice(iCompromiso + 1);
    datos.compromiso = casillaMarcada(resto, imagen);
    if (datos.compromiso === null) avisos.push('No pude ver qué casilla marcaste (firma o no firma el compromiso).');
    datos.revisarEl = fechaRevision(resto, fechaCitacion);
    if (datos.compromiso !== false && !datos.revisarEl) avisos.push('No pude leer la fecha de revisión.');
  }
  return { datos, avisos };
}

// Foto del acta (buffer + mime) → { datos, avisos }. Solo imágenes: un PDF no se lee.
async function leerActa(buffer, mime, { fechaCitacion } = {}) {
  if (!mime.startsWith('image/')) {
    return {
      datos: {
        acuerdos: '', compromiso: null, revisarEl: null, hayTexto: false,
      },
      avisos: ['Un PDF no se lee solo: completa el resultado a mano. El archivo igual se guarda como respaldo.'],
    };
  }
  const { leerLineas } = require('./evidencia_ocr');
  const lineas = await leerLineas(buffer);
  return extraerActa(lineas, { fechaCitacion, imagen: mime === 'image/jpeg' ? decodificar(buffer) : null });
}

module.exports = {
  extraerActa, leerActa, decodificar, tinta, casillaMarcada, fechaRevision,
};
