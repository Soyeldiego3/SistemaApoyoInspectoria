// Casos → Agenda como calendario (components/casos/AgendaSemana.jsx): reglas puras de la grilla
// semanal (bloques de 30 min × lunes a viernes) y del período que se exporta. Los bloques son los
// del horario de citaciones (08:00 a 17:30, la última termina a las 18:00), los mismos que la
// hoja impresa (inspectoria-back/src/services/agenda_impresion.js).
import { fechaLocal } from '../utilidades/fechas.js';

const BLOQUE_MINUTOS = 30;
const HORARIO_DESDE = 8 * 60;
const HORARIO_HASTA = 17 * 60 + 30;
const pad = (n) => String(n).padStart(2, '0');
const aMinutos = (hora) => {
  const [h, m] = String(hora).split(':').map(Number);
  return h * 60 + m;
};
const aHora = (minutos) => `${pad(Math.floor(minutos / 60))}:${pad(minutos % 60)}`;

export const BLOQUES_AGENDA = [];
for (let m = HORARIO_DESDE; m <= HORARIO_HASTA; m += BLOQUE_MINUTOS) {
  BLOQUES_AGENDA.push({ hora: aHora(m), horaFin: aHora(m + BLOQUE_MINUTOS) });
}

// Bloque de una hora (las citaciones van a :00 o :30; una fuera del horario queda en el primero o el último)
const indiceBloque = (hora) => Math.min(BLOQUES_AGENDA.length - 1,
  Math.max(0, Math.floor((aMinutos(hora) - HORARIO_DESDE) / BLOQUE_MINUTOS)));

// Lunes a viernes de la semana de la agenda: 0 = esta semana (un sábado o domingo, la que viene:
// la agenda mira hacia adelante), 1 la siguiente, -1 la anterior…
export function rangoSemanaAgenda(desplazamiento = 0, ahora = new Date()) {
  const dia = ahora.getDay();
  const aLunes = dia === 0 ? 1 : dia === 6 ? 2 : 1 - dia;
  const lunes = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + aLunes + 7 * desplazamiento);
  const viernes = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 4);
  return { desde: fechaLocal(lunes), hasta: fechaLocal(viernes) };
}

export function etiquetaSemanaAgenda(desplazamiento) {
  if (desplazamiento === 0) return 'Esta semana';
  if (desplazamiento === 1) return 'Próxima semana';
  if (desplazamiento === -1) return 'Semana anterior';
  return 'Semana';
}

// Estado que se muestra de una citación: la agendada con fecha pasada está "Por registrar"
export function estadoCitacion(cit, hoy = fechaLocal(new Date())) {
  if (cit.estado === 'agendada' && cit.fecha < hoy) return 'vencida';
  return cit.estado;
}
export const ESTADOS_AGENDA = {
  agendada: { label: 'Agendada' },
  vencida: { label: 'Por registrar resultado' },
  realizada: { label: 'Realizada' },
  no_asistio: { label: 'No asistió' },
};

// Grilla de la semana: una fila por bloque con una celda (lista de citaciones) por día
export function grillaAgenda(citaciones, dias) {
  const filas = BLOQUES_AGENDA.map((b) => ({ ...b, celdas: dias.map(() => []) }));
  for (const cit of citaciones) {
    const i = dias.indexOf(cit.fecha);
    if (i >= 0) filas[indiceBloque(cit.hora)].celdas[i].push(cit);
  }
  return filas;
}

// Período que se exporta: en el calendario, la semana que se ve; en la lista, el de la agenda
// (de hoy a 14 días)
export function periodoExportar(modo, { semana, agenda }) {
  if (modo === 'calendario') return semana;
  return { desde: agenda.desde, hasta: agenda.hasta };
}
