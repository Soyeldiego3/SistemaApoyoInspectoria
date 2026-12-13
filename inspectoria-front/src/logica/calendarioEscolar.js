// Tipos de período sin clases de Ajustes → Año escolar. Misma lista y orden que TIPOS_PERIODO en
// inspectoria-back/src/services/calendario_escolar.js. `corto` es la marca de la celda en los
// calendarios (cabe en una celda angosta); el color de cada tipo está en index.css (.periodo-<tipo>).
export const TIPOS_PERIODO = [
  { valor: 'vacaciones', label: 'Vacaciones', corto: 'Vacaciones' },
  { valor: 'receso', label: 'Receso', corto: 'Receso' },
  { valor: 'interferiado', label: 'Interferiado (sándwich)', corto: 'Interferiado' },
  { valor: 'suspension', label: 'Suspensión de clases', corto: 'Suspensión' },
];

const POR_VALOR = new Map(TIPOS_PERIODO.map((t) => [t.valor, t]));

// Tipo conocido o 'vacaciones' (lo que el back usa si no hay tipo)
export const tipoPeriodo = (tipo) => (POR_VALOR.has(tipo) ? tipo : 'vacaciones');

// Nombre del tipo: 'Receso', 'Suspensión de clases'… (corto: 'Suspensión')
export const etiquetaPeriodo = (tipo, { corto = false } = {}) => {
  const t = POR_VALOR.get(tipoPeriodo(tipo));
  return corto ? t.corto : t.valor === 'interferiado' ? 'Interferiado' : t.label;
};
