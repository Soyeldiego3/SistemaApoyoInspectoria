// Cuántas filas de una tabla caben en un alto dado (Inicio: "Requiere atención" llena el alto de la
// columna derecha). altoFijo = lo que no son filas (cabecera, pestañas, títulos, pie).
// Nunca menos de `minimo`; si falta una medida, `minimo`.
export function filasQueCaben({
  altoDisponible, altoFijo, altoFila, minimo = 10,
}) {
  if (![altoDisponible, altoFijo, altoFila].every(Number.isFinite) || altoFila <= 0) return minimo;
  return Math.max(minimo, Math.floor((altoDisponible - altoFijo) / altoFila));
}
