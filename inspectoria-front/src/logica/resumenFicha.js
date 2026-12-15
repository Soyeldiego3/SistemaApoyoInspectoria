// Ficha del alumno: las cifras del resumen según el período elegido (funciones puras).
import { periodoAlumnoPorDefecto, periodosAlumno } from '../utilidades/periodos.js';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaValida = (v) => (FECHA.test(v || '') ? v : '');

function leer(params) {
  const periodo = params.get('periodo');
  if (!periodosAlumno().some((o) => o.id === periodo)) return null;
  return { periodo, desde: fechaValida(params.get('desde')), hasta: fechaValida(params.get('hasta')) };
}

// { periodo, desde, hasta }: el de la URL de la ficha; si no trae, el de la lista de Alumnos desde la
// que se entró (returnTo); si no (búsqueda rápida, Inicio, Auditoría), el semestre en curso
export function periodoDeFicha(params, returnTo = '') {
  const deLista = returnTo.startsWith('/alumnos?')
    ? leer(new URLSearchParams(returnTo.slice(returnTo.indexOf('?')))) : null;
  return leer(params) || deLista || { periodo: periodoAlumnoPorDefecto(), desde: '', hasta: '' };
}

// Mismas cuentas que el resumen del back (routes/asistencia.js), solo con lo que cae en el rango
export function resumenDelPeriodo({ inasistencias, atrasos, fechasRegistradas }, { desde, hasta }) {
  const enRango = (fecha) => (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
  const faltas = inasistencias.filter((d) => enRango(d.fecha));
  const llegadas = atrasos.filter((t) => enRango(t.fecha));
  const dias = fechasRegistradas.filter(enRango).length;
  return {
    diasRegistrados: dias,
    inasistencias: faltas.length,
    inasistenciasSinJustificar: faltas.filter((d) => !d.justificado).length,
    atrasos: llegadas.length,
    atrasosSinJustificar: llegadas.filter((t) => !t.justificado).length,
    porcentajeAsistencia: dias ? (dias - faltas.length) / dias : null,
  };
}

const AVISOS = {
  semestre1: { de: 'del 1.er semestre', cuando: 'este semestre' },
  semestre2: { de: 'del 2.º semestre', cuando: 'este semestre' },
  anio: { de: 'del año', cuando: 'este año' },
};

// { riesgo, de, cuando } del período, o null (sin riesgo, o un período que no es semestre ni año)
export function riesgoDelPeriodo(resumen, periodo) {
  const riesgo = periodo === 'anio' ? resumen?.riesgo : resumen?.riesgoSemestres?.[periodo];
  return riesgo && AVISOS[periodo] ? { riesgo, ...AVISOS[periodo] } : null;
}
