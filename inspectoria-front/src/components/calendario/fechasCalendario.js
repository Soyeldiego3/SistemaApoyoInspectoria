// Lógica pura de los calendarios (sin React): armado de la grilla y selección por arrastre.
// La usan Calendario.jsx (base), CalendarioAlumno (ficha) y CalendarioInasistencias (Gráficos).
import { fechaLocal } from '../../utilidades/fechas.js';

export const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

// "2026-11-03" como fecha local (sin desfase de zona horaria)
const aFecha = (iso) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

// Semanas de lunes a domingo que cubren desde..hasta; los días fuera del período quedan en null.
export function semanasDe(desde, hasta) {
  const inicio = aFecha(desde);
  inicio.setDate(inicio.getDate() - ((inicio.getDay() + 6) % 7)); // lunes de la primera semana
  const semanas = [];
  for (const lunes = inicio; fechaLocal(lunes) <= hasta; lunes.setDate(lunes.getDate() + 7)) {
    semanas.push(DIAS.map((_, i) => {
      const dia = new Date(lunes);
      dia.setDate(lunes.getDate() + i);
      const iso = fechaLocal(dia);
      return iso >= desde && iso <= hasta ? iso : null;
    }));
  }
  return semanas;
}

// Celdas de un período (semana o mes de Gráficos): { iso, fuera: false } o null fuera del período
export function celdasRango(desde, hasta) {
  return semanasDe(desde, hasta).flat().map((iso) => (iso ? { iso, fuera: false } : null));
}

// Mes completo en 6 semanas fijas de lunes a domingo (42 celdas), así el calendario mide
// siempre lo mismo. Los días del mes anterior o siguiente van con fuera: true.
export function cuadriculaMes(clave) {
  const [anio, mes] = clave.split('-').map(Number);
  const lunes = new Date(anio, mes - 1, 1);
  lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => {
    const dia = new Date(lunes);
    dia.setDate(lunes.getDate() + i);
    const iso = fechaLocal(dia);
    return { iso, fuera: iso.slice(0, 7) !== clave };
  });
}

// Claves de los días seleccionables entre dos fechas (en cualquier dirección).
// seleccionables: Map(iso → { claves, estado }). Solo entran los días con el mismo estado que
// el de origen (p. ej. solo los sin justificar), así no se mezcla "Justificar" con "Cambiar
// justificación". Los días sin registro, presentes o de fin de semana no están en el Map: se saltan.
export function rangoArrastre(inicio, fin, seleccionables) {
  const origen = seleccionables.get(inicio);
  if (!origen) return [];
  const [desde, hasta] = inicio <= fin ? [inicio, fin] : [fin, inicio];
  const claves = [];
  for (const [iso, { claves: delDia, estado }] of [...seleccionables].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (iso >= desde && iso <= hasta && estado === origen.estado) claves.push(...delDia);
  }
  return claves;
}

// Aplica un arrastre sobre la selección de partida: agrega o quita las claves (sin repetir)
export function aplicarArrastre(base, claves, modo) {
  if (modo === 'quitar') return base.filter((c) => !claves.includes(c));
  return [...new Set([...base, ...claves])];
}

// ---- Selector de fecha (SelectorFecha.jsx) ----

// ¿Se puede elegir ese día? min/max: 'YYYY-MM-DD' opcionales; deshabilitar(iso): motivo o falso
export function dentroDeLimites(iso, { min, max, deshabilitar } = {}) {
  if (!iso) return false;
  if (min && iso < min) return false;
  if (max && iso > max) return false;
  return !deshabilitar?.(iso);
}

// Rango Desde/Hasta en un solo calendario: el primer clic marca "desde"; el segundo, "hasta"
// (si es anterior, se ordenan). Con el rango ya completo, un clic empieza uno nuevo.
export function elegirEnRango({ desde, hasta } = {}, iso) {
  if (!desde || hasta) return { desde: iso, hasta: '' };
  return iso < desde ? { desde: iso, hasta: desde } : { desde, hasta: iso };
}

// Mes ('YYYY-MM') sumando n meses (n negativo: hacia atrás)
export function moverMes(clave, n) {
  const [anio, mes] = clave.split('-').map(Number);
  return fechaLocal(new Date(anio, mes - 1 + n, 1)).slice(0, 7);
}

// Fecha ISO sumando n días
export function moverDia(iso, n) {
  const fecha = aFecha(iso);
  fecha.setDate(fecha.getDate() + n);
  return fechaLocal(fecha);
}
