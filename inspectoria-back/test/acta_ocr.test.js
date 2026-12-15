// Lectura del acta de una reunión (services/acta_ocr.js): la extracción es pura, así que se prueba con
// líneas sintéticas (lo que entrega tesseract) y con un JPEG dibujado para las casillas. Sin OCR real.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const jpeg = require('jpeg-js');

const {
  extraerActa, decodificar, casillaMarcada, fechaRevision, leerActa,
} = require('../src/services/acta_ocr');

// Línea de palabras: cada una [texto, x0, confianza?]; alto fijo 20 px en la fila y
const palabra = (texto, x0, y, conf = 90) => ({
  texto, conf, x0, y0: y, x1: x0 + texto.length * 10, y1: y + 20,
});
const linea = (y, ...ps) => ({ palabras: ps.map(([t, x, c]) => palabra(t, x, y, c)) });

// Imagen blanca con cuadrados (casillas) dibujados: marca = relleno con una X
function imagen({ ancho = 700, alto = 400, casillas = [] } = {}) {
  const datos = Buffer.alloc(ancho * alto * 4, 255);
  const pintar = (x, y) => {
    const i = (y * ancho + x) * 4;
    datos[i] = 0; datos[i + 1] = 0; datos[i + 2] = 0;
  };
  for (const { x, y, lado = 16, marcada } of casillas) {
    for (let k = 0; k < lado; k += 1) { // borde impreso
      pintar(x + k, y); pintar(x + k, y + lado - 1); pintar(x, y + k); pintar(x + lado - 1, y + k);
    }
    if (marcada) {
      for (let k = 2; k < lado - 2; k += 1) { // una X gruesa a mano
        for (const g of [0, 1, 2]) { pintar(x + k, y + k + g); pintar(x + lado - 1 - k, y + k + g); }
      }
    }
  }
  const { data } = jpeg.encode({ width: ancho, height: alto, data: datos }, 95);
  return decodificar(data);
}

// Etiquetas impresas del acta: "Firma compromiso" desde x=60 y "No firma compromiso" desde x=300, y=100
function lineaCasillas(y = 100) {
  return linea(y, ['Firma', 60], ['compromiso', 120], ['No', 300], ['firma', 340], ['compromiso', 400]);
}
const CASILLA_FIRMA = { x: 36, y: 102 };   // a la izquierda de "Firma" (x0 = 60, alto 20)
const CASILLA_NO_FIRMA = { x: 276, y: 102 };

function acta({ acuerdos = [], casillas = lineaCasillas(), revisar = ['Revisar', 'el:', '____', '/', '____', '/', '________'] } = {}) {
  return [
    linea(10, ['Asistentes', 0]),
    linea(40, ['Acuerdos', 0]),
    ...acuerdos,
    linea(80, ['Compromiso', 0]),
    casillas,
    linea(140, ...revisar.map((t, i) => [t, i * 70])),
  ];
}

test('casilla de firma marcada → true', () => {
  const img = imagen({ casillas: [{ ...CASILLA_FIRMA, marcada: true }, { ...CASILLA_NO_FIRMA }] });
  assert.equal(casillaMarcada([lineaCasillas()], img), true);
});

test('casilla de no firma marcada → false', () => {
  const img = imagen({ casillas: [{ ...CASILLA_FIRMA }, { ...CASILLA_NO_FIRMA, marcada: true }] });
  assert.equal(casillaMarcada([lineaCasillas()], img), false);
});

test('sin marca o con las dos marcadas → null (no se adivina)', () => {
  const ninguna = imagen({ casillas: [{ ...CASILLA_FIRMA }, { ...CASILLA_NO_FIRMA }] });
  assert.equal(casillaMarcada([lineaCasillas()], ninguna), null);
  const ambas = imagen({ casillas: [{ ...CASILLA_FIRMA, marcada: true }, { ...CASILLA_NO_FIRMA, marcada: true }] });
  assert.equal(casillaMarcada([lineaCasillas()], ambas), null);
  assert.equal(casillaMarcada([lineaCasillas()], null), null, 'sin imagen (PNG/WebP) tampoco');
  assert.equal(casillaMarcada([linea(100, ['Firma', 60])], ninguna), null, 'sin las dos etiquetas');
});

test('la casilla pegada a la palabra ("OFirma") también se mide', () => {
  // tesseract leyó la casilla como una letra dentro de la palabra: su caja empieza en el borde de la casilla
  const pegada = linea(100, ['OFirma', 36], ['compromiso', 120], ['No', 300], ['firma', 340], ['compromiso', 400]);
  const img = imagen({ casillas: [{ ...CASILLA_FIRMA, marcada: true }, { ...CASILLA_NO_FIRMA }] });
  assert.equal(casillaMarcada([pegada], img), true);
});

test('extraerActa: acuerdos entre los títulos, sin rayas ni ruido de baja confianza', () => {
  const lineas = acta({
    acuerdos: [
      linea(50, ['Justificar', 10], ['cada', 120], ['falta', 180], ['____', 260, 20], ['|', 300, 90]),
      linea(65, ['al', 10], ['dia', 40], ['siguiente.', 90], ['xq#', 200, 10]),
    ],
  });
  const img = imagen({ casillas: [{ ...CASILLA_FIRMA, marcada: true }, { ...CASILLA_NO_FIRMA }] });
  const { datos, avisos } = extraerActa(lineas, { fechaCitacion: '2026-12-16', imagen: img });
  assert.equal(datos.hayTexto, true);
  assert.equal(datos.acuerdos, 'Justificar cada falta al dia siguiente.');
  assert.equal(datos.compromiso, true);
  assert.equal(datos.revisarEl, null, 'las rayas impresas no son una fecha');
  assert.deepEqual(avisos, ['No pude leer la fecha de revisión.']);
});

test('fecha de revisión: d/m/aaaa, con año corto, y solo si es posterior a la reunión', () => {
  const con = (...textos) => [linea(140, ...textos.map((t, i) => [t, i * 70]))];
  assert.equal(fechaRevision(con('Revisar', 'el:', '30/12/2026'), '2026-12-16'), '2026-12-30');
  assert.equal(fechaRevision(con('Revisar', 'el:', '30', '12', '26'), '2026-12-16'), '2026-12-30', 'separada por espacios');
  assert.equal(fechaRevision(con('Revisar', 'el:', '5-1-2027'), '2026-12-16'), '2027-01-05');
  assert.equal(fechaRevision(con('Revisar', 'el:', '10/12/2026'), '2026-12-16'), null, 'anterior a la reunión');
  assert.equal(fechaRevision(con('Revisar', 'el:', '16/12/2028'), '2026-12-16'), null, 'más de un año después');
  assert.equal(fechaRevision(con('Revisar', 'el:', '31/02/2027'), '2026-12-16'), null, 'fecha imposible');
  assert.equal(fechaRevision([linea(10, ['Otra', 0], ['cosa', 50])], '2026-12-16'), null);
});

test('extraerActa completa: acuerdos, compromiso y fecha', () => {
  const lineas = acta({
    acuerdos: [linea(50, ['Llegar', 10], ['antes', 80], ['de', 150], ['las', 190], ['8:00', 230])],
    revisar: ['Revisar', 'el:', '12', '/', '01', '/', '2027'],
  });
  const img = imagen({ casillas: [{ ...CASILLA_FIRMA }, { ...CASILLA_NO_FIRMA, marcada: true }] });
  const { datos, avisos } = extraerActa(lineas, { fechaCitacion: '2026-12-16', imagen: img });
  assert.equal(datos.acuerdos, 'Llegar antes de las 8:00');
  assert.equal(datos.compromiso, false);
  assert.equal(datos.revisarEl, '2027-01-12');
  assert.deepEqual(avisos, [], 'no firmó: ya no se avisa de la fecha');
});

test('una hoja que no es el acta → hayTexto false y un aviso', () => {
  const { datos, avisos } = extraerActa([linea(10, ['Certificado', 0], ['medico', 120])], {});
  assert.equal(datos.hayTexto, false);
  assert.equal(datos.acuerdos, '');
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /No reconocí el acta/);
});

test('una frase que empieza con "Acuerdos" no es el título', () => {
  const lineas = [
    linea(10, ['Acuerdos', 0], ['de', 100], ['la', 140], ['reunion', 180]),
    linea(40, ['Acuerdos', 0]),
    linea(55, ['Firmar', 0], ['asistencia', 80]),
    linea(80, ['Compromiso', 0]),
  ];
  const { datos } = extraerActa(lineas, {});
  assert.equal(datos.acuerdos, 'Firmar asistencia');
});

test('un PDF no se lee: aviso y se guarda igual', async () => {
  const r = await leerActa(Buffer.from('%PDF-1.4 ...'), 'application/pdf', {});
  assert.equal(r.datos.hayTexto, false);
  assert.match(r.avisos[0], /PDF/);
});
