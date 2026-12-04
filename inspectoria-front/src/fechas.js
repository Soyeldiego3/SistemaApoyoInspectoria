// Utilidades para fechas 'YYYY-MM-DD' tal como vienen del backend.
// Se separan a mano (sin new Date('YYYY-MM-DD')) para evitar desfases de zona horaria.
import { plural } from './texto.js';

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// '2026-11-25' → '25-11-2026'
export const fechaCorta = (fecha) => (fecha ? fecha.split('-').reverse().join('-') : '');

// '2026-11-25' → 'Miércoles'
export const diaSemana = (fecha) => {
  const [a, m, d] = fecha.split('-').map(Number);
  return DIAS_SEMANA[new Date(a, m - 1, d).getDay()];
};

// '2026-11-25' → { dia: 25, mes: 'Noviembre', mesCorto: 'NOV', anio: 2026 }
export const partesFecha = (fecha) => {
  const [anio, m, dia] = fecha.split('-').map(Number);
  const mes = MESES[m - 1];
  return { dia, mes, mesCorto: mes.slice(0, 3).toUpperCase(), anio };
};

// '2026-11' (o '2026-11-25') → 'Noviembre 2026'
export const tituloMes = (fecha) => {
  const [anio, m] = fecha.split('-').map(Number);
  return `${MESES[m - 1]} ${anio}`;
};

// Date local → '2026-11-25' (sin pasar por UTC, que en Chile puede cambiar el día)
export const fechaLocal = (fecha) => {
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${fecha.getFullYear()}-${m}-${d}`;
};

// Fecha ISO completa → "hace 3 minutos", "hace 2 horas"… (null si no hay fecha).
// La usan la sub-barra de sincronización y Auditoría.
export function haceCuanto(fechaIso) {
  if (!fechaIso) return null;
  const diferencia = Date.now() - new Date(fechaIso).getTime();
  if (!Number.isFinite(diferencia) || diferencia < 0) return 'recién';
  const minutos = Math.floor(diferencia / 60000);
  if (minutos < 1) return 'hace menos de 1 minuto';
  if (minutos < 60) return `hace ${plural(minutos, 'minuto')}`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${plural(horas, 'hora')}`;
  return `hace ${plural(Math.floor(horas / 24), 'día')}`;
}
