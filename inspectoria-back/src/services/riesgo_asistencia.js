// Alerta temprana de asistencia: si un alumno está bajo el 85 % de asistencia del año (mínimo para
// la promoción) o cerca (bajo el 90 %), y cuánto margen le queda. Una sola regla para las alertas
// de Auditoría, la tarjeta de Inicio y la ficha del alumno.
// Misma cuenta que la ficha y la prioridad de Inicio ("Requiere atención"): todo día registrado que no es falta cuenta como
// asistido; las faltas justificadas cuentan como faltas (el 85 % es sobre días asistidos).
const { ASISTENCIA_MINIMA, ASISTENCIA_ALERTA, ALERTAS } = require('../config/auditoria');
const { diasDeClase } = require('./feriados');
const calendarioEscolar = require('./calendario_escolar');

// Porcentaje con un decimal, truncado (no redondeado): 84,96 % se muestra 84,9 y no 85,0,
// para que nunca parezca que llega al mínimo sin llegar
const porcentajeTruncado = (presentes, dias) => Math.floor((presentes * 1000) / dias) / 10;

// Días de clases (lunes a viernes sin feriados ni vacaciones) después de `fecha` y hasta el último
// día de clases (Ajustes → Año escolar), o hasta `hasta` (p. ej. el fin del semestre).
// La caché se rehace si cambia el calendario.
let restantesCache = new Map();
let versionCache = null;
function diasDeClaseRestantes(fecha, hasta) {
  if (versionCache !== calendarioEscolar.version()) {
    restantesCache = new Map();
    versionCache = calendarioEscolar.version();
  }
  const fin = hasta || calendarioEscolar.calendarioDelAnio(fecha.slice(0, 4)).fin;
  const k = `${fecha}|${fin}`;
  if (!restantesCache.has(k)) {
    // hoy = fin: aquí sí cuentan los días futuros
    restantesCache.set(k, fecha >= fin ? 0 : diasDeClase(fecha, fin, fin).filter((d) => d > fecha).length);
  }
  return restantesCache.get(k);
}

// { dias, presentes, ultimaFecha } → null (sin riesgo o pocos días registrados) |
//   { nivel: 'riesgo', porcentaje, margen }   entre el 85 % y el 90 %: margen = faltas que
//                                              aún puede tener sin bajar del 85 %
//   { nivel: 'bajo', porcentaje, diasParaRecuperar, diasRestantes, alcanzable }
//        bajo el 85 %: días seguidos de asistencia para volver al 85 %; diasRestantes = días de
//        clases que quedan después del último día registrado (ultimaFecha) hasta `fin` (opcional;
//        sin él, el último día de clases del año); alcanzable = si alcanzan para recuperarlo
// Las comparaciones van en enteros (presentes·100 contra 85·días) para no fallar justo en el límite.
function riesgoAsistencia({
  dias, presentes, ultimaFecha, fin,
}) {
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
  const diasRestantes = diasDeClaseRestantes(ultimaFecha, fin);
  return { nivel: 'bajo', porcentaje, diasParaRecuperar, diasRestantes, alcanzable: diasParaRecuperar <= diasRestantes };
}

// 87.1 → '87,1'
const textoPorcentaje = (porcentaje) => String(porcentaje).replace('.', ',');

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Qué le falta a un alumno con nivel 'bajo' (alertas y documentos del caso; el front lo replica):
// 'necesita 12 días seguidos de asistencia para volver al 85 %' |
// 'ya no alcanza el 85 % este año (quedan 5 días de clases)'; cuando = 'este semestre' con el % semestral
function textoRecuperar(riesgo, cuando = 'este año') {
  if (!riesgo.alcanzable) {
    const quedan = riesgo.diasRestantes
      ? `quedan ${plural(riesgo.diasRestantes, 'día de clases', 'días de clases')}`
      : 'no quedan días de clases';
    return `ya no alcanza el ${ASISTENCIA_MINIMA} % ${cuando} (${quedan})`;
  }
  return `necesita ${plural(riesgo.diasParaRecuperar, 'día', 'días seguidos')} de asistencia `
    + `para volver al ${ASISTENCIA_MINIMA} %`;
}

// Para un alumno bajo el 85 %: las faltas justificadas no suben el % (el 85 % es sobre días
// asistidos), pero el director puede autorizar la promoción con menos (Decreto 67/2018, art. 10)
// y para eso pesan; se agrega el % contándolas como asistencia (truncado, como el oficial).
// '' si no tiene faltas justificadas. El front lo replica (texto.js).
function textoJustificadas(faltas, justificadas, dias) {
  if (!justificadas) return '';
  const cuantas = justificadas === faltas
    ? (faltas === 1 ? 'Su falta está justificada' : `Sus ${faltas} faltas están justificadas`)
    : `${justificadas} de sus ${faltas} faltas ${justificadas === 1 ? 'está justificada' : 'están justificadas'}`;
  const contandolas = textoPorcentaje(porcentajeTruncado(dias - faltas + justificadas, dias));
  return `${cuantas} (contándolas como asistencia: ${contandolas} %): el director puede autorizar la `
    + `promoción con menos del ${ASISTENCIA_MINIMA} % (Decreto 67).`;
}

module.exports = {
  riesgoAsistencia, porcentajeTruncado, textoPorcentaje, textoRecuperar, textoJustificadas, diasDeClaseRestantes,
};
