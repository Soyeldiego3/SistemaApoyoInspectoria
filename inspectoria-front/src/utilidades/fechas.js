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

// '2026-12-11' → 'Viernes 11 Dic': un día puntual con el mes en palabras, que se lee mejor que
// '11-12' (puede confundirse con mes-día). corto: 'Vie 11 Dic'; minuscula: 'viernes 11 Dic' (en medio
// de una frase: "Ver el viernes 11 Dic"). El año va solo si no es el de `hoy`: 'Viernes 18 Dic 2026'.
export const diaConMes = (fecha, { corto = false, minuscula = false, hoy = fechaLocal(new Date()) } = {}) => {
  const { dia, mes, anio } = partesFecha(fecha);
  let semana = diaSemana(fecha);
  if (corto) semana = semana.slice(0, 3);
  if (minuscula) semana = semana.toLowerCase();
  return `${semana} ${dia} ${mes.slice(0, 3)}${String(anio) === hoy.slice(0, 4) ? '' : ` ${anio}`}`;
};

// '2026-11' (o '2026-11-25') → 'Noviembre 2026'
export const tituloMes = (fecha) => {
  const [anio, m] = fecha.split('-').map(Number);
  return `${MESES[m - 1]} ${anio}`;
};

// Meses abiertos por defecto en la ficha del alumno: el actual y el anterior (lo viejo queda cerrado
// aunque tenga pendientes, para no llenar la pantalla). Si ninguno de los meses con registros es
// reciente, se abre el más reciente para que la lista no quede toda cerrada.
// claves: meses 'YYYY-MM' de la lista, del más reciente al más antiguo → Set de los abiertos
export function mesesAbiertosPorDefecto(claves, hoy = new Date(), cantidad = 2) {
  const inicio = new Date(hoy.getFullYear(), hoy.getMonth() - (cantidad - 1), 1);
  const desde = `${inicio.getFullYear()}-${String(inicio.getMonth() + 1).padStart(2, '0')}`;
  const recientes = claves.filter((clave) => clave >= desde);
  return new Set(recientes.length ? recientes : claves.slice(0, 1));
}

// Date local → '2026-11-25' (sin pasar por UTC, que en Chile puede cambiar el día)
export const fechaLocal = (fecha) => {
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${fecha.getFullYear()}-${m}-${d}`;
};

// Fecha escrita a mano (selector de fecha, components/calendario/SelectorFecha.jsx) → 'YYYY-MM-DD',
// o null si no es una fecha real. Acepta día-mes-año con -, / o . ("3-11-26", "03/11/2026",
// "3.11.2026") o solo números ("03112026", "031126": el teclado numérico del teléfono puede no
// tener guion); el año de 2 dígitos es 20xx.
export function leerFecha(texto) {
  const limpio = String(texto ?? '').trim();
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(limpio)
    || /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(limpio);
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const fecha = new Date(anio, mes - 1, dia);
  // 31-02 o 00-13 no existen (Date los corre a otro día)
  if (fecha.getFullYear() !== anio || fecha.getMonth() !== mes - 1 || fecha.getDate() !== dia) return null;
  return fechaLocal(fecha);
}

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

// Lista ordenada por fecha → [{ clave: 'YYYY-MM', filas }], en el mismo orden
export function agruparPorMes(lista) {
  const meses = [];
  for (const fila of lista) {
    const clave = fila.fecha.slice(0, 7);
    if (meses.at(-1)?.clave !== clave) meses.push({ clave, filas: [] });
    meses.at(-1).filas.push(fila);
  }
  return meses;
}
