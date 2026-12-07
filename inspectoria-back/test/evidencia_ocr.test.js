// Extracción de datos de documentos adjuntos (services/evidencia_ocr.js → extraerDatos).
// Todos los textos son FICTICIOS (nombres y RUTs inventados, con dígito verificador válido).
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  extraerDatos, rutValido, digitoVerificador, tipoArchivo,
} = require('../src/services/evidencia_ocr');

const LICENCIA = 'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA';
const CORREO = 'EL APODERADO JUSTIFICA CON CORREO ELECTRÓNICO';
const HOY = '2026-12-06';
const RUT_ALUMNO = '23456789-6';
const RUT_MEDICO = '12345678-5';

const CERTIFICADO = `CLÍNICA DE PRUEBA SANTA FICCIÓN
CERTIFICADO MÉDICO
Certifico que el paciente Juan Pérez Soto, RUT 23.456.789-6, fue atendido el día 02/12/2026.
Diagnóstico: Faringoamigdalitis aguda.
Se indica reposo por 3 días a contar del 02/12/2026.
Se extiende el presente certificado para ser presentado en el establecimiento educacional.
Dr. Pedro González Rojas
Médico Cirujano
RUT 12.345.678-5
Santiago, 2 de diciembre de 2026`;

test('dígito verificador y RUT válido', () => {
  assert.equal(digitoVerificador('12345678'), '5');
  assert.equal(digitoVerificador('23456789'), '6');
  assert.equal(rutValido('12.345.678-5'), '12345678-5');
  assert.equal(rutValido('12.345.678-4'), null);
  assert.equal(rutValido('basura'), null);
});

test('certificado con reposo de 3 días: tipo, RUTs, médico y fechas', () => {
  const datos = extraerDatos(CERTIFICADO, { rutAlumno: '23.456.789-6', hoy: HOY });
  assert.equal(datos.tipo, LICENCIA);
  assert.deepEqual(datos.ruts, [RUT_ALUMNO, RUT_MEDICO]);
  assert.equal(datos.rutAlumnoCoincide, true);
  assert.equal(datos.medicoRut, RUT_MEDICO);
  assert.equal(datos.medicoNombre, 'Pedro González Rojas');
  assert.equal(datos.diasReposo, 3);
  assert.equal(datos.desde, '2026-12-02');
  assert.equal(datos.hasta, '2026-12-04');
});

test('nunca devuelve el diagnóstico ni el texto completo', () => {
  const salida = JSON.stringify(extraerDatos(CERTIFICADO, { rutAlumno: RUT_ALUMNO, hoy: HOY }));
  assert.doesNotMatch(salida, /faringo|diagn|amigdal/i);
  assert.doesNotMatch(salida, /Santa Ficci/i);
});

test('el RUT del documento no es el del alumno elegido', () => {
  const datos = extraerDatos(CERTIFICADO, { rutAlumno: '11111111-1', hoy: HOY });
  assert.equal(datos.rutAlumnoCoincide, false);
});

test('RUT con dígito verificador inválido se ignora', () => {
  const datos = extraerDatos('Certificado médico. Paciente RUT 23.456.789-1. Dra. Ana Muñoz Vera, RUT 12.345.678-9',
    { rutAlumno: RUT_ALUMNO, hoy: HOY });
  assert.deepEqual(datos.ruts, []);
  assert.equal(datos.rutAlumnoCoincide, null); // sin RUTs no se puede afirmar nada
  assert.equal(datos.medicoRut, null);
  assert.equal(datos.medicoNombre, 'Ana Muñoz Vera');
});

test('fechas en palabras y reposo escrito en palabras, a partir de una fecha', () => {
  const texto = 'Licencia médica. Se otorga reposo de cinco (5) días a partir del 30 de noviembre de 2026.';
  const datos = extraerDatos(texto, { hoy: HOY });
  assert.equal(datos.tipo, LICENCIA);
  assert.equal(datos.diasReposo, 5);
  assert.equal(datos.desde, '2026-11-30');
  assert.equal(datos.hasta, '2026-12-04'); // cruza el cambio de mes sin desfase UTC
});

test('rango explícito "desde … hasta …" gana sobre el reposo', () => {
  const texto = 'Certificado médico: reposo 2 días, desde el 01-12-2026 hasta el 03-12-2026.';
  const datos = extraerDatos(texto, { hoy: HOY });
  assert.equal(datos.desde, '2026-12-01');
  assert.equal(datos.hasta, '2026-12-03');
});

test('descarta fechas de nacimiento y fechas imposibles', () => {
  const texto = 'Certificado médico. Fecha de nacimiento: 14/05/2012. Reposo por 2 días desde el 31/02/2026.';
  const datos = extraerDatos(texto, { hoy: HOY });
  assert.equal(datos.diasReposo, 2);
  assert.equal(datos.desde, null);
  assert.equal(datos.hasta, null);
});

test('correo electrónico del apoderado', () => {
  const texto = `De: apoderado.prueba@correo.invalid
Para: inspectoria@colegio.invalid
Asunto: Inasistencia de mi hijo
Fecha: 3 de diciembre de 2026
Estimados, mi hijo no asistirá hoy por un trámite familiar.`;
  const datos = extraerDatos(texto, { hoy: HOY });
  assert.equal(datos.tipo, CORREO);
  assert.equal(datos.medicoNombre, null);
  assert.equal(datos.medicoRut, null);
  // Un solo día mencionado: es ese
  assert.equal(datos.desde, '2026-12-03');
  assert.equal(datos.hasta, '2026-12-03');
});

test('con varias fechas sin reposo ni rango no adivina', () => {
  const texto = 'Certificado médico. Atendido el 01/12/2026. Control el 15/12/2026.';
  const datos = extraerDatos(texto, { hoy: HOY });
  assert.equal(datos.desde, null);
  assert.equal(datos.hasta, null);
});

test('texto vacío o casi vacío', () => {
  for (const texto of ['', '   \n ', null, undefined, 'abc']) {
    const datos = extraerDatos(texto, { hoy: HOY });
    assert.equal(datos.hayTexto, false);
    assert.equal(datos.tipo, null);
    assert.equal(datos.desde, null);
  }
});

test('tipo de archivo por sus primeros bytes', () => {
  const relleno = Buffer.alloc(16);
  assert.equal(tipoArchivo(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), relleno])), 'image/jpeg');
  assert.equal(tipoArchivo(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), relleno])), 'image/png');
  assert.equal(tipoArchivo(Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), relleno])), 'image/webp');
  assert.equal(tipoArchivo(Buffer.concat([Buffer.from('%PDF-1.7'), relleno])), 'application/pdf');
  assert.equal(tipoArchivo(Buffer.concat([Buffer.from('MZ'), relleno])), null);
  assert.equal(tipoArchivo(Buffer.from('<svg></svg>')), null);
  assert.equal(tipoArchivo(null), null);
});
