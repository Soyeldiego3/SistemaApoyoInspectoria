// Períodos de los filtros de fecha (Auditoría y Alumnos): id → rango { desde, hasta } en YYYY-MM-DD.
import { fechaLocal } from './fechas.js';

export const PERIODOS = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'ayer', label: 'Ayer' },
  { id: 'semana', label: 'Esta semana' },
  { id: '30dias', label: 'Últimos 30 días' },
  { id: 'mes', label: 'Este mes' },
  { id: 'mesAnterior', label: 'Mes anterior' },
  { id: '2meses', label: 'Últimos 2 meses' },
  { id: 'anio', label: 'Año escolar' },
  { id: 'personalizado', label: 'Elegir fechas…' },
];

// El año escolar parte en marzo (igual que INICIO_ANIO_ESCOLAR en el back, routes/sync.js)
const MES_INICIO_ANIO_ESCOLAR = 2;

// Fase 2 de la sincronización al iniciar (portal.js → completarAnio): de marzo hasta dos meses
// atrás, porque el mes anterior y el actual ya los trae la sincronización normal.
// Devuelve { desde, hasta } en YYYY-MM-DD, o null si no queda nada antes del mes anterior.
export function rangoRelleno(ahora = new Date()) {
  const anio = ahora.getFullYear();
  const ultimoMes = ahora.getMonth() - 2;
  if (ultimoMes < MES_INICIO_ANIO_ESCOLAR) return null;
  return {
    desde: fechaLocal(new Date(anio, MES_INICIO_ANIO_ESCOLAR, 1)),
    hasta: fechaLocal(new Date(anio, ultimoMes + 1, 0)),
  };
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
  if (periodo === '2meses') {
    // Mes anterior + actual: lo mismo que se sincroniza por defecto
    return { desde: fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)), hasta: fin };
  }
  if (periodo === 'anio') {
    return { desde: fechaLocal(new Date(hoy.getFullYear(), MES_INICIO_ANIO_ESCOLAR, 1)), hasta: fin };
  }
  if (periodo === 'personalizado') {
    return { desde: personalizadoDesde, hasta: personalizadoHasta };
  }
  return { desde: fin, hasta: fin };
}
