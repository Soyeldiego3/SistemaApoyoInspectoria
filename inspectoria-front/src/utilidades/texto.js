// Utilidades de texto compartidas: búsqueda (Alumnos, Auditar), RUT y plurales.
// Ignora tildes, mayúsculas, puntos y guion del RUT.
export const limpiar = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f.\-]/g, '').toLowerCase();

// true si el término (ya escrito por el usuario) aparece en alguno de los campos
export const coincide = (termino, ...campos) => {
  const t = limpiar(String(termino ?? '').trim());
  return !t || limpiar(campos.join(' ')).includes(t);
};

// '25990754-3' → '25.990.754-3'
export function formatearRut(rut) {
  const [cuerpo, dv] = String(rut).split('-');
  if (!dv || !/^\d+$/.test(cuerpo)) return rut;
  return `${cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}

// plural(3, 'atraso') → '3 atrasos'
export const plural = (n, singular, pluralTexto = `${singular}s`) => `${n} ${n === 1 ? singular : pluralTexto}`;

// Qué le falta a un alumno bajo el 85 % (riesgo.nivel 'bajo', lo calcula el back; mismo texto que
// textoRecuperar de services/riesgo_asistencia.js). corto: para listas (Inicio).
export function textoRecuperar(riesgo, { corto = false, cuando = 'este año' } = {}) {
  if (!riesgo.alcanzable) {
    const quedan = riesgo.diasRestantes
      ? `quedan ${plural(riesgo.diasRestantes, corto ? 'día' : 'día de clases', corto ? 'días' : 'días de clases')}`
      : `no quedan días${corto ? '' : ' de clases'}`;
    return `ya no alcanza el 85 %${corto ? '' : ` ${cuando}`} (${quedan})`;
  }
  return corto
    ? `necesita ${plural(riesgo.diasParaRecuperar, 'día seguido', 'días seguidos')}`
    : `necesita ${plural(riesgo.diasParaRecuperar, 'día', 'días seguidos')} de asistencia para volver al 85 %`;
}

// Bajo el 85 %: las faltas justificadas no suben el %, pero el director puede autorizar la promoción
// con menos (Decreto 67); se agrega el % contándolas como asistencia (truncado, como el oficial).
// Mismo texto que textoJustificadas de services/riesgo_asistencia.js.
export function textoJustificadas(faltas, justificadas, dias) {
  if (!justificadas) return '';
  const cuantas = justificadas === faltas
    ? (faltas === 1 ? 'Su falta está justificada' : `Sus ${faltas} faltas están justificadas`)
    : `${justificadas} de sus ${faltas} faltas ${justificadas === 1 ? 'está justificada' : 'están justificadas'}`;
  const contandolas = String(Math.floor(((dias - faltas + justificadas) * 1000) / dias) / 10).replace('.', ',');
  return `${cuantas} (contándolas como asistencia: ${contandolas} %): el director puede autorizar la `
    + 'promoción con menos del 85 % (Decreto 67).';
}
