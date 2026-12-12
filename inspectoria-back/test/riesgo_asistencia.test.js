// Alerta temprana de asistencia (services/riesgo_asistencia.js): si un alumno bajo el 85 % todavía
// puede recuperarlo con los días de clases que le quedan al año (FIN_ANIO_ESCOLAR = 12-18).
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  riesgoAsistencia, textoRecuperar, textoJustificadas, diasDeClaseRestantes,
} = require('../src/services/riesgo_asistencia');

test('días de clases restantes: lunes a viernes sin feriados hasta el fin del año escolar', () => {
  // Después del viernes 11-12-2026: 14, 15, 16, 17 y 18 de diciembre
  assert.equal(diasDeClaseRestantes('2026-12-11'), 5);
  // El 8 de diciembre (Inmaculada Concepción) no cuenta
  assert.equal(diasDeClaseRestantes('2026-12-04'), 9);
  assert.equal(diasDeClaseRestantes('2026-12-18'), 0);
  assert.equal(diasDeClaseRestantes('2026-12-22'), 0);
  // Las vacaciones de invierno (22-06 → 03-07, por defecto) no cuentan: desde el 19-06 son dos
  // semanas menos que desde el 03-07
  assert.equal(diasDeClaseRestantes('2026-06-19'), diasDeClaseRestantes('2026-07-03'));
});

test('bajo el 85 % sin días suficientes: ya no alcanza este año', () => {
  // 70 % en 100 días: necesitaría 100 días seguidos y solo quedan 5
  const riesgo = riesgoAsistencia({ dias: 100, presentes: 70, ultimaFecha: '2026-12-11' });
  assert.deepEqual(riesgo, {
    nivel: 'bajo', porcentaje: 70, diasParaRecuperar: 100, diasRestantes: 5, alcanzable: false,
  });
  assert.equal(textoRecuperar(riesgo), 'ya no alcanza el 85 % este año (quedan 5 días de clases)');
});

test('bajo el 85 % sin días de clases restantes', () => {
  const riesgo = riesgoAsistencia({ dias: 100, presentes: 70, ultimaFecha: '2026-12-18' });
  assert.equal(riesgo.alcanzable, false);
  assert.equal(textoRecuperar(riesgo), 'ya no alcanza el 85 % este año (no quedan días de clases)');
});

test('bajo el 85 % con días suficientes: dice cuántos días seguidos necesita', () => {
  // 84 % en 100 días: necesita 7 días seguidos (91/107 ≥ 85 %)
  const riesgo = riesgoAsistencia({ dias: 100, presentes: 84, ultimaFecha: '2026-11-02' });
  assert.equal(riesgo.diasParaRecuperar, 7);
  assert.equal(riesgo.alcanzable, true);
  assert.equal(textoRecuperar(riesgo), 'necesita 7 días seguidos de asistencia para volver al 85 %');
  // Justo los días que quedan también alcanza
  const justo = riesgoAsistencia({ dias: 100, presentes: 84, ultimaFecha: '2026-12-08' });
  assert.equal(justo.diasRestantes, 8);
  assert.equal(justo.alcanzable, true);
});

test('en riesgo (85–90 %) y sobre el 90 % no cambian', () => {
  assert.deepEqual(riesgoAsistencia({ dias: 100, presentes: 87, ultimaFecha: '2026-12-11' }),
    { nivel: 'riesgo', porcentaje: 87, margen: 2 });
  assert.equal(riesgoAsistencia({ dias: 100, presentes: 95, ultimaFecha: '2026-12-11' }), null);
});

test('textoJustificadas: las justificadas no suben el %, pero se informan con el % contándolas', () => {
  const fin = ': el director puede autorizar la promoción con menos del 85 % (Decreto 67).';
  assert.equal(textoJustificadas(64, 0, 195), '');
  // (131 + 61) / 195 = 98,46… → 98,4
  assert.equal(textoJustificadas(64, 61, 195),
    `61 de sus 64 faltas están justificadas (contándolas como asistencia: 98,4 %)${fin}`);
  assert.equal(textoJustificadas(64, 1, 195),
    `1 de sus 64 faltas está justificada (contándolas como asistencia: 67,6 %)${fin}`);
  assert.equal(textoJustificadas(64, 64, 195), `Sus 64 faltas están justificadas (contándolas como asistencia: 100 %)${fin}`);
  assert.equal(textoJustificadas(1, 1, 20), `Su falta está justificada (contándolas como asistencia: 100 %)${fin}`);
  // Truncado, no redondeado: 2124 / 2500 = 84,96 → 84,9
  assert.match(textoJustificadas(400, 24, 2500), /contándolas como asistencia: 84,9 %/);
});
