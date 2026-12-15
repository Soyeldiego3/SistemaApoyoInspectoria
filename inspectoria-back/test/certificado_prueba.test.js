// Certificado médico de prueba (Ajustes → Demostración): fechas y que el lector de documentos lo entienda
require('./entorno');
const { test } = require('node:test');
const assert = require('node:assert');
const { generarCertificadoPrueba, fechasDelCertificado } = require('../src/services/certificado_prueba');
const { leerTexto, extraerDatos } = require('../src/services/evidencia_ocr');

const dia = (fecha, estado = 'P', justificado = 0) => ({ fecha, estado, justificado });

test('fechas: la última racha sin justificar; si no hay, las últimas faltas; si nunca faltó, hoy', () => {
  const filas = [dia('2026-11-02', 'A'), dia('2026-11-03', 'A'), dia('2026-11-04'), dia('2026-11-05', 'A', 1)];
  assert.deepEqual(fechasDelCertificado(filas, '2026-11-10'), { desde: '2026-11-02', hasta: '2026-11-03' });
  assert.deepEqual(fechasDelCertificado([dia('2026-11-05', 'A', 1)], '2026-11-10'), { desde: '2026-11-05', hasta: '2026-11-05' });
  assert.deepEqual(fechasDelCertificado([dia('2026-11-05')], '2026-11-10'), { desde: '2026-11-10', hasta: '2026-11-10' });
});

test('el PDF dice que es de prueba y al adjuntarlo se autocompleta', async () => {
  const pdf = await generarCertificadoPrueba({
    rut: '23616220-6', nombres: 'Ana', apellidos: 'Prueba Ficticia', curso: '7°A', desde: '2026-11-06', hasta: '2026-11-09',
  });
  const texto = await leerTexto(pdf, 'application/pdf');
  assert.match(texto, /DOCUMENTO DE PRUEBA · SIN VALIDEZ/);
  const datos = extraerDatos(texto, { rutAlumno: '23616220-6', hoy: '2026-12-15' });
  assert.equal(datos.tipo, 'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA');
  assert.equal(datos.rutAlumnoCoincide, true);
  assert.equal(datos.medicoNombre, 'Paula Ejemplo Ficticia');
  assert.equal(datos.medicoRut, '99999999-9');
  assert.deepEqual([datos.desde, datos.hasta], ['2026-11-06', '2026-11-09']);
});
