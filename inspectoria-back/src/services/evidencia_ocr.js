// Lectura de documentos adjuntos a un justificativo (evidencia): OCR local de fotos y texto de PDF,
// y extracción de los pocos datos que sirven para autocompletar el justificativo.
//
// Datos sensibles (salud de menores):
//  - Todo corre en el PC, sin red: tesseract.js (WASM) con el idioma español empaquetado en
//    node_modules/@tesseract.js-data/spa, y pdfjs-dist para los PDF que traen texto.
//  - El texto leído vive solo en memoria. extraerDatos devuelve únicamente tipo, RUTs, médico y
//    fechas: nunca el diagnóstico ni el texto completo.

const path = require('path');
const { normalizarRut } = require('./asistencia');
const { CODIGOS } = require('./justificativos');

const TIPO_LICENCIA = CODIGOS[2];
const TIPO_CORREO = CODIGOS[4];

// ---------------------------------------------------------------------------------------------
// Tipo de archivo por sus primeros bytes (no por la extensión ni el Content-Type del cliente)
// ---------------------------------------------------------------------------------------------
function tipoArchivo(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

// ---------------------------------------------------------------------------------------------
// Lectura del texto
// ---------------------------------------------------------------------------------------------
const OCR_INACTIVO_MS = 2 * 60 * 1000; // el worker (~100 MB) se libera tras 2 min sin uso
const MAX_PAGINAS_PDF = 3;
const MAX_TEXTO = 20000;

let worker = null;      // Promise<Worker> de tesseract
let temporizador = null;
let cola = Promise.resolve(); // un solo OCR a la vez: no satura la CPU del PC

function rutaIdioma() {
  // La carpeta del paquete con spa.traineddata.gz (sin descargar nada de internet)
  const paquete = path.dirname(require.resolve('@tesseract.js-data/spa/package.json'));
  return path.join(paquete, '4.0.0');
}

function obtenerWorker() {
  if (!worker) {
    const Tesseract = require('tesseract.js');
    worker = Tesseract.createWorker('spa', 1, {
      langPath: rutaIdioma(),
      cacheMethod: 'none',
      gzip: true,
    }).catch((error) => {
      worker = null;
      throw error;
    });
  }
  return worker;
}

async function cerrarOcr() {
  clearTimeout(temporizador);
  temporizador = null;
  const actual = worker;
  worker = null;
  if (actual) await (await actual.catch(() => null))?.terminate().catch(() => {});
}

function programarCierre() {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { cerrarOcr(); }, OCR_INACTIVO_MS);
  temporizador.unref?.();
}

async function ocrImagen(buffer) {
  const w = await obtenerWorker();
  try {
    const { data } = await w.recognize(buffer);
    return data.text || '';
  } finally {
    programarCierre();
  }
}

async function textoPdf(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const carga = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const documento = await carga.promise;
    const partes = [];
    for (let n = 1; n <= Math.min(documento.numPages, MAX_PAGINAS_PDF); n += 1) {
      const pagina = await documento.getPage(n);
      const contenido = await pagina.getTextContent();
      // hasEOL marca el fin de una línea del PDF
      partes.push(contenido.items.map((item) => `${item.str}${item.hasEOL ? '\n' : ' '}`).join(''));
    }
    return partes.join('\n');
  } finally {
    await carga.destroy();
  }
}

// Líneas con la posición de cada palabra (solo en memoria), para leer un formulario por zonas (acta de
// una reunión): [{ palabras: [{ texto, conf, x0, y0, x1, y1 }] }] en el orden de lectura. Solo imágenes.
async function ocrLineas(buffer) {
  const w = await obtenerWorker();
  try {
    const { data } = await w.recognize(buffer, {}, { blocks: true });
    const lineas = [];
    for (const bloque of data.blocks || []) {
      for (const parrafo of bloque.paragraphs || []) {
        for (const linea of parrafo.lines || []) {
          const palabras = (linea.words || [])
            .filter((p) => p.text && p.text.trim())
            .map((p) => ({
              texto: p.text.trim(), conf: p.confidence, x0: p.bbox.x0, y0: p.bbox.y0, x1: p.bbox.x1, y1: p.bbox.y1,
            }));
          if (palabras.length) lineas.push({ palabras });
        }
      }
    }
    return lineas;
  } finally {
    programarCierre();
  }
}

function leerLineas(buffer) {
  const tarea = cola.then(() => ocrLineas(buffer));
  cola = tarea.catch(() => {});
  return tarea;
}

// Texto del documento (solo en memoria). Un PDF escaneado (sin capa de texto) devuelve ''.
function leerTexto(buffer, mime) {
  const tarea = cola.then(async () => {
    const texto = mime === 'application/pdf' ? await textoPdf(buffer) : await ocrImagen(buffer);
    return texto.slice(0, MAX_TEXTO);
  });
  cola = tarea.catch(() => {});
  return tarea;
}

// ---------------------------------------------------------------------------------------------
// Extracción de datos (función pura: se prueba sin OCR)
// ---------------------------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');
const fechaLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Sin tildes y en minúsculas, conservando el largo (para buscar palabras clave)
const plano = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function digitoVerificador(cuerpo) {
  let suma = 0;
  let multiplicador = 2;
  for (const c of String(cuerpo).split('').reverse()) {
    suma += Number(c) * multiplicador;
    multiplicador = multiplicador === 7 ? 2 : multiplicador + 1;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return '0';
  if (resto === 10) return 'K';
  return String(resto);
}

// '12.345.678-5' → '12345678-5' si el dígito verificador es correcto; si no, null
function rutValido(texto) {
  const limpio = normalizarRut(texto).toUpperCase();
  const m = /^(\d{7,8})-([\dK])$/.exec(limpio);
  if (!m) return null;
  return digitoVerificador(m[1]) === m[2] ? `${m[1]}-${m[2]}` : null;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];
const NUMEROS = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8,
  nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, veinte: 20, treinta: 30,
};

function armarFecha(dia, mes, anio) {
  let a = Number(anio);
  if (a < 100) a += 2000;
  const d = new Date(a, Number(mes) - 1, Number(dia));
  // Descarta fechas imposibles (31/02 → 3 de marzo)
  if (d.getFullYear() !== a || d.getMonth() !== Number(mes) - 1 || d.getDate() !== Number(dia)) return null;
  return fechaLocal(d);
}

function sumarDias(fecha, dias) {
  const [a, m, d] = fecha.split('-').map(Number);
  return fechaLocal(new Date(a, m - 1, d + dias));
}

// Todas las fechas del texto plano, con su posición: [{ fecha, inicio, fin }]
const RE_FECHA_NUM = /\b(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})\b/g;
const RE_FECHA_PALABRAS = new RegExp(
  `\\b(\\d{1,2})\\s+de\\s+(${MESES.join('|')})(?:\\s+(?:de|del)\\s+|\\s+|\\s*,\\s*)(\\d{4})\\b`, 'g',
);
function buscarFechas(texto) {
  const fechas = [];
  for (const m of texto.matchAll(RE_FECHA_NUM)) {
    const fecha = armarFecha(m[1], m[2], m[3]);
    if (fecha) fechas.push({ fecha, inicio: m.index, fin: m.index + m[0].length });
  }
  for (const m of texto.matchAll(RE_FECHA_PALABRAS)) {
    const fecha = armarFecha(m[1], MESES.indexOf(m[2]) + 1, m[3]);
    if (fecha) fechas.push({ fecha, inicio: m.index, fin: m.index + m[0].length });
  }
  return fechas.sort((a, b) => a.inicio - b.inicio);
}

// Primera fecha que empieza en `desde` o poco después (ignora espacios y "el")
function fechaJustoDespues(fechas, desde, margen = 12) {
  return fechas.find((f) => f.inicio >= desde && f.inicio - desde <= margen) || null;
}

// "Dr. Pedro González Rojas" → "Pedro González Rojas" (se usa el texto original, con tildes)
const PALABRA_NOMBRE = "[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü'-]+";
const RE_MEDICO = new RegExp(
  `(?:\\b(?:Dra?|DRA?)\\.?|\\b(?:Doctora?|DOCTORA?)|(?:M[ée]dico|M[EÉ]DICO|Profesional|PROFESIONAL)(?:\\s+tratante)?\\s*:)\\s+`
  + `(${PALABRA_NOMBRE}(?:[ \\t]+(?:de[ \\t]+la[ \\t]+|del[ \\t]+|de[ \\t]+)?${PALABRA_NOMBRE}){1,4})`,
);
const PALABRAS_NO_NOMBRE = /^(cirujan[oa]|general|medic[oa]|tratante|rut|run|firma|timbre|especialista)$/i;

function nombreMedico(original) {
  const m = RE_MEDICO.exec(original);
  if (!m) return null;
  // Corta en la primera palabra que ya no es parte del nombre ("Médico Cirujano", "RUT")
  const palabras = [];
  for (const p of m[1].split(/[ \t]+/)) {
    if (PALABRAS_NO_NOMBRE.test(plano(p))) break;
    palabras.push(p);
  }
  if (palabras.length < 2) return null;
  return palabras.join(' ').slice(0, 80);
}

const RE_RUT = /\b(\d{1,2}[.\s]?\d{3}[.\s]?\d{3})\s*-\s*([\dkK])\b/g;
const RE_CLAVE_MEDICO = /\b(dra?\.?|doctora?|medic[oa]|profesional|cirujan[oa])\b/g;

/**
 * Datos útiles del texto de un documento, para autocompletar el justificativo.
 * @param {string} texto  texto leído (OCR o PDF)
 * @param {{ rutAlumno?: string, hoy?: string }} opciones  hoy = YYYY-MM-DD (fecha local)
 * @returns {{ tipo, ruts, rutAlumnoCoincide, medicoNombre, medicoRut, desde, hasta, diasReposo, hayTexto }}
 *   Nunca incluye el diagnóstico ni el texto completo.
 */
function extraerDatos(texto, { rutAlumno, hoy = fechaLocal(new Date()) } = {}) {
  const original = String(texto || '');
  const t = plano(original);
  const resultado = {
    tipo: null,
    ruts: [],
    rutAlumnoCoincide: null,
    medicoNombre: null,
    medicoRut: null,
    desde: null,
    hasta: null,
    diasReposo: null,
    hayTexto: t.replace(/\s/g, '').length >= 10,
  };
  if (!resultado.hayTexto) return resultado;

  // Tipo de documento
  if (/certificado\s+medico|licencia\s+medica|reposo|medico\s+cirujano|atencion\s+medica|indicaciones\s+medicas/.test(t)) {
    resultado.tipo = TIPO_LICENCIA;
  } else if (/^\s*(de|from|para|to|asunto|subject|enviado|fecha)\s*:/m.test(t) && /[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) {
    resultado.tipo = TIPO_CORREO;
  }

  // RUTs válidos (con dígito verificador correcto), sin repetir
  const ruts = [];
  for (const m of t.matchAll(RE_RUT)) {
    const rut = rutValido(`${m[1].replace(/\s/g, '')}-${m[2]}`);
    if (rut && !ruts.some((r) => r.rut === rut)) ruts.push({ rut, inicio: m.index });
  }
  resultado.ruts = ruts.map((r) => r.rut);
  const rutDelAlumno = rutAlumno ? rutValido(rutAlumno) || normalizarRut(rutAlumno).toUpperCase() : null;
  if (rutDelAlumno && ruts.length) resultado.rutAlumnoCoincide = resultado.ruts.includes(rutDelAlumno);

  // Médico: nombre tras "Dr./Dra./Médico:" y un RUT distinto del alumno cerca de una palabra clave
  resultado.medicoNombre = nombreMedico(original);
  const claves = [...t.matchAll(RE_CLAVE_MEDICO)].map((m) => m.index);
  const candidato = ruts.find((r) => r.rut !== rutDelAlumno
    && claves.some((c) => c <= r.inicio && r.inicio - c <= 160));
  resultado.medicoRut = candidato ? candidato.rut : null;

  // Fechas: solo las razonables (último año hasta 2 meses adelante): descarta fechas de nacimiento
  const minimo = sumarDias(hoy, -366);
  const maximo = sumarDias(hoy, 62);
  const fechas = buscarFechas(t).filter((f) => f.fecha >= minimo && f.fecha <= maximo);

  // 1) Rango explícito: "desde el F1 hasta el F2" / "del F1 al F2"
  for (const m of t.matchAll(/\b(desde|del)\s+(?:el\s+|dia\s+)?/g)) {
    const inicio = fechaJustoDespues(fechas, m.index + m[0].length);
    if (!inicio) continue;
    const resto = t.slice(inicio.fin);
    const union = /^\s*(?:hasta|al)\s+(?:el\s+|dia\s+)?/.exec(resto);
    if (!union) continue;
    const fin = fechaJustoDespues(fechas, inicio.fin + union[0].length);
    if (fin && fin.fecha >= inicio.fecha) {
      resultado.desde = inicio.fecha;
      resultado.hasta = fin.fecha;
      break;
    }
  }

  // 2) Reposo de N días a contar de una fecha (o, si no la dice, desde la primera fecha del documento)
  const numero = `(\\d{1,2}|${Object.keys(NUMEROS).join('|')})`;
  // "3 días", "tres (3) días", "3 (tres) días"
  const entreParentesis = '(?:\\(\\s*[a-z0-9]+\\s*\\)\\s*)?';
  const reReposo = new RegExp(`reposo[^.\\n]{0,40}?\\b${numero}\\s*${entreParentesis}dias?\\b`
    + `|\\b${numero}\\s*${entreParentesis}dias?\\s+(?:de\\s+)?reposo`);
  const reposo = reReposo.exec(t);
  if (reposo) {
    const valor = reposo[1] || reposo[2];
    const dias = /^\d+$/.test(valor) ? Number(valor) : NUMEROS[valor];
    if (dias >= 1 && dias <= 60) {
      resultado.diasReposo = dias;
      if (!resultado.desde) {
        const contar = /\b(?:a\s+contar\s+(?:del?|desde)|a\s+partir\s+del?|desde)\s+(?:el\s+|dia\s+|hoy\s*,?\s*)?/g;
        let inicio = null;
        for (const m of t.matchAll(contar)) {
          inicio = fechaJustoDespues(fechas, m.index + m[0].length);
          if (inicio) break;
        }
        inicio = inicio || fechas[0] || null;
        if (inicio) {
          resultado.desde = inicio.fecha;
          resultado.hasta = sumarDias(inicio.fecha, dias - 1);
        }
      }
    }
  }

  // 3) Sin reposo ni rango: si el documento menciona un solo día, es ese (p. ej. el correo que avisa
  //    la inasistencia de un día, o la atención médica sin reposo)
  if (!resultado.desde) {
    const distintas = [...new Set(fechas.map((f) => f.fecha))];
    if (distintas.length === 1) {
      resultado.desde = distintas[0];
      resultado.hasta = distintas[0];
    }
  }

  return resultado;
}

module.exports = {
  tipoArchivo, leerTexto, leerLineas, cerrarOcr, extraerDatos, rutValido, digitoVerificador,
};
