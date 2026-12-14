import {
  PERIODOS, numeroSemestre, rangoPeriodo, semestreIniciado,
} from '../utilidades/periodos.js';
import { fechaCorta } from '../utilidades/fechas.js';

// Memoria de los filtros de Auditar mientras la app siga abierta (se pierde al cerrarla).
// Así, al ir a otra sección y volver, Auditar queda donde estaba: pestaña, curso, tipo,
// período y los filtros internos de cada pestaña.
export const memoriaAuditar = {
  // { tab, tipo, curso, periodo, desde, hasta, q, diaClase, fechaClase } o null si aún no se ha entrado a Auditar
  // (q = texto del buscador; diaClase/fechaClase = día de la pestaña "Por clase")
  filtros: null,
  // "Por clase", todos los cursos: Set de cursos abiertos; null = solo el primero
  clasesAbiertas: null,
  // "Alertas": nuevas | gestionadas | todas
  filtroAlertas: 'nuevas',
  // "Alertas" (chip elegido): todos | asistencia_riesgo | mismo_dia | fin_de_semana | licencias | caida | falta_bloque | anotaciones
  tipoAlerta: 'todos',
  // "Alertas": orden de la lista (ver ORDENES_ALERTAS); no oculta alertas
  ordenAlertas: 'alta',
  // "Alertas": página de cada chip de tipo ({ tipo: n }) para la combinación de filtros `clave`;
  // si cambian la búsqueda, el estado o el orden, todo vuelve a la página 1
  paginasAlertas: { clave: '', paginas: {} },
};

// Trozo de `lista` para la página pedida (1..total). Una página fuera de rango se ajusta
// (ej. al atender la única alerta de la última página se muestra la anterior).
export function paginar(lista, pagina, porPagina) {
  const total = Math.max(1, Math.ceil(lista.length / porPagina));
  const actual = Math.min(Math.max(1, pagina || 1), total);
  return { items: lista.slice((actual - 1) * porPagina, actual * porPagina), pagina: actual, total };
}

// Fechas de una alerta (ordenadas) separadas según el período elegido: las del período (chips) y
// cuántas son anteriores (la alerta de asistencia trae las faltas de todo el año). Sin rango, todas.
export function fechasDelPeriodo(fechas = [], rango = null) {
  if (!rango?.desde || !rango?.hasta) return { enPeriodo: [...fechas], antes: 0 };
  return {
    enPeriodo: fechas.filter((f) => f >= rango.desde && f <= rango.hasta),
    antes: fechas.filter((f) => f < rango.desde).length,
  };
}

// Orden de la lista de alertas (BotonOrden). El primero es el del back: pendientes,
// luego prioridad alta → media, y lo más reciente primero.
export const ORDENES_ALERTAS = [
  { id: 'alta', corto: 'Por prioridad', label: 'Prioridad alta primero' },
  { id: 'media', corto: 'Media primero', label: 'Prioridad media primero' },
  { id: 'recientes', corto: 'Más recientes', label: 'Más recientes primero' },
];

// Copia de `lista` en el orden pedido (sort estable: los empates conservan el orden del back)
export function ordenarAlertas(lista, orden) {
  const porFecha = (a, b) => (b.ultimaEvidencia || '').localeCompare(a.ultimaEvidencia || '');
  if (orden === 'media') {
    const peso = (a) => (a.prioridad === 'media' ? 0 : 1);
    return [...lista].sort((a, b) => peso(a) - peso(b) || porFecha(a, b));
  }
  if (orden === 'recientes') return [...lista].sort(porFecha);
  return [...lista];
}

// Alertas agrupadas por alumno (Auditoría → Alertas: una tarjeta por alumno con todos sus motivos).
// alertas: las del back, ya ordenadas (pendientes, prioridad, más recientes). Cada grupo:
// { rut, nombres, apellidos, curso, alertas, estado, prioridad, ultimaEvidencia, clave }
//  - estado: 'nueva' si algún motivo está pendiente; si no, 'gestionada'
//  - prioridad: la más alta entre los pendientes (o entre todos, si ya no queda ninguno pendiente)
//  - alertas: pendientes primero, luego prioridad alta → media (empates: el orden del back)
// Los grupos salen en el orden del primer motivo de cada alumno (el orden del back), así ordenarAlertas
// sirve igual sobre los grupos.
const PESO_PRIORIDAD = { alta: 0, media: 1 };
export function agruparPorAlumno(alertas = []) {
  const grupos = new Map();
  for (const alerta of alertas) {
    if (!grupos.has(alerta.rut)) {
      grupos.set(alerta.rut, {
        rut: alerta.rut, nombres: alerta.nombres, apellidos: alerta.apellidos, curso: alerta.curso, alertas: [],
      });
    }
    grupos.get(alerta.rut).alertas.push(alerta);
  }
  const pendiente = (a) => (a.estado === 'nueva' ? 0 : 1);
  return [...grupos.values()].map((g) => {
    const motivos = [...g.alertas].sort((a, b) => pendiente(a) - pendiente(b)
      || (PESO_PRIORIDAD[a.prioridad] ?? 9) - (PESO_PRIORIDAD[b.prioridad] ?? 9));
    const pendientes = motivos.filter((a) => a.estado === 'nueva');
    const paraPrioridad = pendientes.length ? pendientes : motivos;
    return {
      ...g,
      clave: g.rut,
      alertas: motivos,
      estado: pendientes.length ? 'nueva' : 'gestionada',
      prioridad: paraPrioridad.some((a) => a.prioridad === 'alta') ? 'alta' : 'media',
      ultimaEvidencia: motivos.reduce((max, a) => ((a.ultimaEvidencia || '') > max ? a.ultimaEvidencia : max), ''),
    };
  });
}

// Siguiente opción de un BotonOrden (vuelve a la primera al final; un valor desconocido → la primera)
export function siguienteOrden(opciones, valor) {
  const actual = opciones.findIndex((o) => o.id === valor);
  return opciones[actual === -1 ? 0 : (actual + 1) % opciones.length].id;
}

// Períodos que acepta la pestaña Alertas: las alertas de patrón necesitan al menos 15 días de clase
// con datos (y "caída" 20), así que no se ofrecen períodos más cortos que un mes. Con "Este mes" a
// comienzos de mes aparece el aviso "se necesitan al menos 15 días"; las demás alertas sí se ven.
// Con un semestre, la alerta de asistencia usa el % del semestre (parámetro `semestre`).
export const PERIODOS_ALERTAS = ['30dias', 'mes', 'semestre1', 'semestre2', 'personalizado'];

// Aviso del menú (número rojo sobre "Auditoría"): alumnos con alertas pendientes con el período y el
// curso elegidos en Auditoría (la búsqueda y el tipo de alerta no cuentan). Sin filtros guardados (no
// se ha entrado a Auditoría desde que se abrió la app) o con un período que Alertas no acepta (p. ej.
// "Hoy" en Comparar cursos): "Últimos 30 días", como Auditoría al pasar a Alertas.
// Al hacer clic se abre exactamente esa vista (Alertas → Pendientes), así el número coincide.
export const PERIODO_AVISO = '30dias';
export function filtrosAviso(filtros = memoriaAuditar.filtros) {
  const conFechas = filtros?.periodo !== 'personalizado' || (filtros.desde && filtros.hasta);
  const valido = filtros && PERIODOS_ALERTAS.includes(filtros.periodo) && semestreIniciado(filtros.periodo);
  const periodo = valido && conFechas ? filtros.periodo : PERIODO_AVISO;
  // Los períodos relativos (mes, 30 días…) se recalculan por si cambió el día
  const rango = periodo === 'personalizado' ? { desde: filtros.desde, hasta: filtros.hasta } : rangoPeriodo(periodo);
  // semestre: 1 | 2 con un semestre (el % de asistencia es del semestre, como en la lista)
  const semestre = numeroSemestre(periodo);
  return {
    periodo, ...rango, curso: filtros?.curso || '', ...(semestre ? { semestre } : {}),
  };
}
// "Últimos 30 días", "Este mes · 7°A", "del 01-10-2026 al 30-11-2026" (texto del número)
export function textoAviso({ periodo, desde, hasta, curso } = filtrosAviso()) {
  const texto = periodo === 'personalizado'
    ? `del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`
    : PERIODOS.find((p) => p.id === periodo)?.label || '';
  return curso ? `${texto} · ${curso}` : texto;
}
// Ruta de Alertas → Pendientes con esos filtros (Audit.jsx la aplica con ?origen=aviso)
export function rutaAviso({ periodo, desde, hasta, curso } = filtrosAviso()) {
  const p = new URLSearchParams({ tab: 'alertas', periodo });
  if (periodo === 'personalizado') {
    p.set('desde', desde);
    p.set('hasta', hasta);
  }
  if (curso) p.set('curso', curso);
  p.set('origen', 'aviso');
  return `/auditar?${p}`;
}
export function prepararAvisoAlertas() {
  memoriaAuditar.filtroAlertas = 'nuevas';
  memoriaAuditar.tipoAlerta = 'todos';
}
