// Memoria de los filtros de Auditar mientras la app siga abierta (se pierde al cerrarla).
// Así, al ir a otra sección y volver, Auditar queda donde estaba: pestaña, curso, tipo,
// período y los filtros internos de cada pestaña.
export const memoriaAuditar = {
  // { tab, tipo, curso, periodo, desde, hasta, q, diaClase, fechaClase } o null si aún no se ha entrado a Auditar
  // (q = texto del buscador; diaClase/fechaClase = día de la pestaña "Por clase")
  filtros: null,
  // "A quién citar": todos | alta | media | baja
  nivel: 'todos',
  // "A quién citar": orden de la lista (ver ORDENES_PRIORIDAD)
  ordenPrioridad: 'alta',
  // "A quién citar": página actual para la combinación de filtros `clave` (vuelve a 1 si cambia)
  paginaPrioridad: { clave: '', pagina: 1 },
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

// Orden de "A quién citar" (BotonOrden). El primero es el del back (prioridad alta → media → baja).
// `corto`: texto del botón; `label`: descripción completa (title / lectores de pantalla).
export const ORDENES_PRIORIDAD = [
  { id: 'alta', corto: 'Por prioridad', label: 'Prioridad alta primero' },
  { id: 'media', corto: 'Media primero', label: 'Prioridad media primero' },
  { id: 'asistencia', corto: 'Menor asistencia', label: 'Menor asistencia del año primero' },
  { id: 'pendientes', corto: 'Más pendientes', label: 'Más faltas y atrasos sin justificar primero' },
];

// Órdenes de A quién citar para el nivel elegido: "Media primero" solo sirve viendo todos los niveles
export const opcionesOrdenPrioridad = (nivel) => ORDENES_PRIORIDAD
  .filter((o) => nivel === 'todos' || o.id !== 'media');

// Siguiente opción de un BotonOrden (vuelve a la primera al final; un valor desconocido → la primera)
export function siguienteOrden(opciones, valor) {
  const actual = opciones.findIndex((o) => o.id === valor);
  return opciones[actual === -1 ? 0 : (actual + 1) % opciones.length].id;
}

// Copia de `lista` (alumnos de /auditoria/prioridad) en el orden pedido; sort estable
export function ordenarPrioridad(lista, orden) {
  if (orden === 'media') {
    const peso = { media: 0, alta: 1 };
    return [...lista].sort((a, b) => (peso[a.nivel] ?? 2) - (peso[b.nivel] ?? 2));
  }
  if (orden === 'asistencia') {
    const pct = (a) => (a.porcentajeAsistencia == null ? Infinity : a.porcentajeAsistencia);
    return [...lista].sort((a, b) => pct(a) - pct(b));
  }
  if (orden === 'pendientes') {
    const total = (a) => (a.componentes?.inasistenciasSinJustificar || 0) + (a.componentes?.atrasosSinJustificar || 0);
    return [...lista].sort((a, b) => total(b) - total(a));
  }
  return [...lista];
}

// Aviso del menú (número rojo sobre "Auditoría"): cuenta las alertas pendientes de este
// período, en todos los cursos. Al hacer clic se abre exactamente esa vista
// (Alertas → Pendientes, sin filtros), así el número coincide con lo que se ve.
export const PERIODO_AVISO = '30dias';
export const RUTA_AVISO = '/auditar?tab=alertas&origen=aviso';
export function prepararAvisoAlertas() {
  memoriaAuditar.filtroAlertas = 'nuevas';
  memoriaAuditar.tipoAlerta = 'todos';
}
