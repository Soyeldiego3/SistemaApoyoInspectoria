// Períodos de los filtros de fecha (Auditoría y Alumnos): id → rango { desde, hasta } en YYYY-MM-DD.
import { fechaLocal } from './fechas.js';

export const PERIODOS = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'ayer', label: 'Ayer' },
  { id: 'semana', label: 'Esta semana' },
  { id: '30dias', label: 'Últimos 30 días' },
  { id: 'mes', label: 'Este mes' },
  { id: 'mesAnterior', label: 'Mes anterior' },
  { id: 'semestre1', label: '1.er semestre' },
  { id: 'semestre2', label: '2.º semestre' },
  { id: 'anio', label: 'Año escolar' }, // solo Alumnos (y su Exportar / Importar)
  { id: 'personalizado', label: 'Elegir fechas…' },
];

// El año escolar parte en marzo (igual que INICIO_ANIO_ESCOLAR en el back, routes/sync.js)
const MES_INICIO_ANIO_ESCOLAR = 2;

// ---- Semestres (Ajustes → Año escolar; el back los calcula en calendario_escolar.semestresDelAnio) ----
// El 1.º va de marzo hasta antes de las vacaciones de invierno y el 2.º desde después de ellas hasta el
// último día de clases. Se guardan por año al llegar del back (hooks/useSemestres.js); mientras no
// llegan, la misma regla general del back: invierno de 2 semanas desde el primer lunes desde el 22-06
// y último día de clases el último viernes hasta el 18-12.
const semestresGuardados = new Map(); // anio → [{ numero, desde, hasta }]
export function fijarSemestres(anio, semestres) {
  if (Array.isArray(semestres) && semestres.length === 2) semestresGuardados.set(Number(anio), semestres);
}
function semestresPorDefecto(anio) {
  const dia = (mes, d) => new Date(anio, mes, d);
  const inicio = dia(5, 22);
  while (inicio.getDay() !== 1) inicio.setDate(inicio.getDate() + 1);
  const finPrimero = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() - 3); // viernes antes
  const inicioSegundo = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 14); // lunes después
  const fin = dia(11, 18);
  while (fin.getDay() !== 5) fin.setDate(fin.getDate() - 1);
  return [
    { numero: 1, desde: fechaLocal(dia(2, 1)), hasta: fechaLocal(finPrimero) },
    { numero: 2, desde: fechaLocal(inicioSegundo), hasta: fechaLocal(fin) },
  ];
}
export const semestresDe = (anio) => semestresGuardados.get(Number(anio)) || semestresPorDefecto(Number(anio));
// 'semestre1' → 1, 'semestre2' → 2; otro período → null
export const numeroSemestre = (periodo) => ({ semestre1: 1, semestre2: 2 }[periodo] || null);
// ¿Ya empezó ese semestre este año? (el 2.º no se ofrece antes de las vacaciones de invierno)
export function semestreIniciado(periodo, ahora = new Date()) {
  const numero = numeroSemestre(periodo);
  if (!numero) return true;
  return fechaLocal(ahora) >= semestresDe(ahora.getFullYear())[numero - 1].desde;
}
// Semestre en curso ('semestre1' | 'semestre2'); en las vacaciones de invierno sigue el 1.º (el 2.º
// no ha empezado) y en el verano, antes del 1.º, null. Lo usa Inicio (% y prioridad del semestre).
export function semestreActual(ahora = new Date()) {
  if (semestreIniciado('semestre2', ahora)) return 'semestre2';
  return fechaLocal(ahora) >= semestresDe(ahora.getFullYear())[0].desde ? 'semestre1' : null;
}

// Períodos de Alumnos y de la ficha (el 2.º semestre no se ofrece hasta que empieza)
const IDS_ALUMNO = ['mes', 'mesAnterior', '30dias', 'semestre1', 'semestre2', 'anio', 'personalizado'];
export const periodosAlumno = (ahora = new Date()) => PERIODOS.filter(
  (o) => IDS_ALUMNO.includes(o.id) && semestreIniciado(o.id, ahora));
// Por defecto, el semestre en curso; en el verano, el año escolar
export const periodoAlumnoPorDefecto = (ahora = new Date()) => semestreActual(ahora) || 'anio';

// Fase 2 de la sincronización al iniciar (portal.js → completarAnio): de marzo hasta dos meses
// atrás, porque el mes anterior y el actual ya los trae la sincronización normal. Primero el semestre
// actual y después el resto: devuelve los tramos en ese orden ([{ desde, hasta }], YYYY-MM-DD),
// o [] si no queda nada antes del mes anterior. En el 1.er semestre es un solo tramo (desde marzo).
export function rangoRelleno(ahora = new Date()) {
  const anio = ahora.getFullYear();
  const ultimoMes = ahora.getMonth() - 2;
  if (ultimoMes < MES_INICIO_ANIO_ESCOLAR) return [];
  const hasta = fechaLocal(new Date(anio, ultimoMes + 1, 0));
  const marzo = fechaLocal(new Date(anio, MES_INICIO_ANIO_ESCOLAR, 1));
  const segundo = semestresDe(anio)[1];
  // Mes en que empezó el 2.º semestre (si ya empezó y queda antes de los dos últimos meses)
  const mesSegundo = Number(segundo.desde.slice(5, 7)) - 1;
  if (fechaLocal(ahora) < segundo.desde || mesSegundo > ultimoMes || mesSegundo <= MES_INICIO_ANIO_ESCOLAR) {
    return [{ desde: marzo, hasta }];
  }
  return [
    { desde: fechaLocal(new Date(anio, mesSegundo, 1)), hasta },
    { desde: marzo, hasta: fechaLocal(new Date(anio, mesSegundo, 0)) },
  ];
}

// "Por clase" → vista semanal: lunes a viernes de esta semana ('semana'; un sábado o domingo, la que
// acaba de terminar) o de la anterior ('semanaAnterior'). Los días futuros y feriados los descarta el back.
export function rangoSemanaClase(id, ahora = new Date()) {
  return rangoSemana(id === 'semanaAnterior' ? -1 : 0, ahora);
}

// Lunes a viernes de la semana de `ahora` (desplazamiento 0; un sábado o domingo, la que acaba de
// terminar) o de `desplazamiento` semanas antes (-1, -2…). La usa también la ficha → "Por clase".
export function rangoSemana(desplazamiento = 0, ahora = new Date()) {
  const lunes = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - ((ahora.getDay() + 6) % 7) + 7 * desplazamiento);
  const viernes = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 4);
  return { desde: fechaLocal(lunes), hasta: fechaLocal(viernes) };
}

// La semana de `fecha` ('YYYY-MM-DD') como el desplazamiento de rangoSemana (0 = la de `ahora`, -1 la
// anterior…). La ficha → "Por clase" la usa con ?fecha= (un día abierto desde Auditoría → Por clase).
// Se redondea: con el cambio de horario una semana no mide justo 7 × 24 h.
export function semanaDeFecha(fecha, ahora = new Date()) {
  const [a, m, d] = fecha.split('-').map(Number);
  const lunes = (f) => new Date(f.getFullYear(), f.getMonth(), f.getDate() - ((f.getDay() + 6) % 7));
  return Math.round((lunes(new Date(a, m - 1, d)) - lunes(ahora)) / (7 * 24 * 3600 * 1000));
}

// 1 de marzo del año escolar de `ahora` (en enero y febrero, el del año anterior): la ficha →
// "Por clase" no retrocede a semanas que terminan antes
export function inicioAnioEscolar(ahora = new Date()) {
  const anio = ahora.getMonth() < MES_INICIO_ANIO_ESCOLAR ? ahora.getFullYear() - 1 : ahora.getFullYear();
  return fechaLocal(new Date(anio, MES_INICIO_ANIO_ESCOLAR, 1));
}

// Un mes descargado puntual: 'mes:2026-10'
export const PREFIJO_MES = 'mes:';
export const esPeriodoMes = (id) => /^mes:\d{4}-(0[1-9]|1[0-2])$/.test(id || '');
export const claveMes = (fecha) => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;

export function rangoPeriodo(periodo, personalizadoDesde = '', personalizadoHasta = '') {
  const hoy = new Date();
  const fin = fechaLocal(hoy);
  // Mes completo (o hasta hoy si es el mes en curso)
  const rangoMes = (anio, mesIndice) => {
    const ultimo = fechaLocal(new Date(anio, mesIndice + 1, 0));
    return { desde: fechaLocal(new Date(anio, mesIndice, 1)), hasta: ultimo < fin ? ultimo : fin };
  };
  if (periodo === 'mesAnterior') return rangoMes(hoy.getFullYear(), hoy.getMonth() - 1);
  if (esPeriodoMes(periodo)) {
    const [anio, mes] = periodo.slice(PREFIJO_MES.length).split('-').map(Number);
    return rangoMes(anio, mes - 1);
  }
  if (periodo === 'ayer') {
    const ayer = new Date(hoy);
    ayer.setDate(ayer.getDate() - 1);
    const fecha = fechaLocal(ayer);
    return { desde: fecha, hasta: fecha };
  }
  if (periodo === 'semana') {
    const inicio = new Date(hoy);
    inicio.setDate(hoy.getDate() - (hoy.getDay() === 0 ? 6 : hoy.getDay() - 1));
    return { desde: fechaLocal(inicio), hasta: fin };
  }
  if (periodo === 'mes') {
    return { desde: fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), hasta: fin };
  }
  if (periodo === '30dias') {
    const inicio = new Date(hoy);
    inicio.setDate(hoy.getDate() - 29);
    return { desde: fechaLocal(inicio), hasta: fin };
  }
  if (numeroSemestre(periodo)) {
    // El semestre de este año, hasta hoy si está en curso
    const semestre = semestresDe(hoy.getFullYear())[numeroSemestre(periodo) - 1];
    return { desde: semestre.desde, hasta: semestre.hasta < fin ? semestre.hasta : fin };
  }
  if (periodo === 'anio') {
    // Desde el 1 de marzo (en enero y febrero, el del año escolar anterior) hasta hoy
    return { desde: inicioAnioEscolar(hoy), hasta: fin };
  }
  if (periodo === 'personalizado') {
    return { desde: personalizadoDesde, hasta: personalizadoHasta };
  }
  return { desde: fin, hasta: fin };
}
