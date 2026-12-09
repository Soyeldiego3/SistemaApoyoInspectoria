// Alerta temprana de asistencia: si un alumno está bajo el 85 % de asistencia del año (mínimo para
// la promoción) o cerca (bajo el 90 %), y cuánto margen le queda. Una sola regla para las alertas
// de Auditoría, la tarjeta de Inicio y la ficha del alumno.
// Misma cuenta que la ficha y "A quién citar": todo día registrado que no es falta cuenta como
// asistido; las faltas justificadas cuentan como faltas (el 85 % es sobre días asistidos).
const { ASISTENCIA_MINIMA, ASISTENCIA_ALERTA, ALERTAS } = require('../config/auditoria');

// Porcentaje con un decimal, truncado (no redondeado): 84,96 % se muestra 84,9 y no 85,0,
// para que nunca parezca que llega al mínimo sin llegar
const porcentajeTruncado = (presentes, dias) => Math.floor((presentes * 1000) / dias) / 10;

// { dias, presentes } → null (sin riesgo o pocos días registrados) |
//   { nivel: 'riesgo', porcentaje, margen }          entre el 85 % y el 90 %: margen = faltas que
//                                                     aún puede tener sin bajar del 85 %
//   { nivel: 'bajo', porcentaje, diasParaRecuperar }  bajo el 85 %: días seguidos de asistencia
//                                                     para volver al 85 %
// Las comparaciones van en enteros (presentes·100 contra 85·días) para no fallar justo en el límite.
function riesgoAsistencia({ dias, presentes }) {
  if (!Number.isInteger(dias) || !Number.isInteger(presentes) || dias < ALERTAS.asistencia.minDias) return null;
  if (presentes * 100 >= ASISTENCIA_ALERTA * dias) return null;
  const porcentaje = porcentajeTruncado(presentes, dias);
  if (presentes * 100 >= ASISTENCIA_MINIMA * dias) {
    // Mayor k con presentes / (dias + k) ≥ 85 % ⇔ k ≤ (100·presentes − 85·dias) / 85
    const margen = Math.floor((100 * presentes - ASISTENCIA_MINIMA * dias) / ASISTENCIA_MINIMA);
    return { nivel: 'riesgo', porcentaje, margen };
  }
  // Menor n con (presentes + n) / (dias + n) ≥ 85 % ⇔ n ≥ (85·dias − 100·presentes) / 15
  const diasParaRecuperar = Math.ceil((ASISTENCIA_MINIMA * dias - 100 * presentes) / (100 - ASISTENCIA_MINIMA));
  return { nivel: 'bajo', porcentaje, diasParaRecuperar };
}

// 87.1 → '87,1'
const textoPorcentaje = (porcentaje) => String(porcentaje).replace('.', ',');

module.exports = { riesgoAsistencia, textoPorcentaje };
