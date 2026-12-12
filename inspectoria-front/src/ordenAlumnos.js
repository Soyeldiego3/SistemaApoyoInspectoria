// Orden de la lista de Alumnos (pages/Students.jsx): un botón que pasa por
// sin orden (por curso, como viene del back) → mayor cantidad primero → menor cantidad primero.
// La cantidad depende del chip elegido: con "Todos", inasistencias + atrasos pendientes; con
// "Inasistencias", "Atrasos" u "Observaciones", solo esas. Son las del período elegido.
// Con empate se mantiene el orden del backend (curso, apellidos, nombres): sort es estable.
export const SENTIDOS = ['', 'desc', 'asc'];
export const esSentido = (valor) => SENTIDOS.includes(valor);
export const siguienteSentido = (actual) => SENTIDOS[(SENTIDOS.indexOf(actual) + 1) % SENTIDOS.length] ?? '';

// Cantidad que se ordena según el chip (filtro) de la lista
export function cantidadPara(alumno, filtro) {
  if (filtro === 'inasist') return alumno.pendientes || 0;
  if (filtro === 'atrasos') return alumno.atrasos || 0;
  if (filtro === 'obs') return alumno.observaciones || 0;
  return (alumno.pendientes || 0) + (alumno.atrasos || 0);
}

// "Al día" = sin inasistencias ni atrasos sin justificar en el período elegido (las observaciones no son pendientes)
// (lo pendiente de otros meses no cuenta; para eso está el período "Todo el año")
export const estaAlDia = (alumno) => !(alumno.pendientes > 0) && !(alumno.atrasos > 0);

// Devuelve una copia ordenada (no cambia la lista recibida). Sin sentido, la misma lista.
export function ordenarAlumnos(lista, sentido, filtro) {
  if (sentido !== 'desc' && sentido !== 'asc') return lista;
  const signo = sentido === 'asc' ? 1 : -1;
  return [...lista].sort((a, b) => signo * (cantidadPara(a, filtro) - cantidadPara(b, filtro)));
}

// Opciones del botón de orden (BotonOrden) según el chip: corto = texto del botón;
// label = descripción completa (tooltip / lector de pantalla). Mismo ciclo que siguienteSentido.
export function opcionesOrden(filtro) {
  const que = { inasist: 'inasistencias', atrasos: 'atrasos', obs: 'observaciones' }[filtro] || 'pendientes';
  return [
    { id: '', corto: 'Por curso', label: 'Por curso' },
    { id: 'desc', corto: 'Más primero', label: `Más ${que} primero` },
    { id: 'asc', corto: 'Menos primero', label: `Menos ${que} primero` },
  ];
}

// Cuántos alumnos hay en cada chip (sin el rango de cantidad): { todos, inasist, atrasos, obs, ok }.
// "todos" = con algo pendiente (inasistencias o atrasos) en el período.
export function conteosChips(alumnos) {
  const conteos = { todos: 0, inasist: 0, atrasos: 0, obs: 0, ok: 0 };
  for (const a of alumnos) {
    if (cantidadPara(a, 'todos') > 0) conteos.todos += 1;
    if (a.pendientes > 0) conteos.inasist += 1;
    if (a.atrasos > 0) conteos.atrasos += 1;
    if (a.observaciones > 0) conteos.obs += 1;
    if (estaAlDia(a)) conteos.ok += 1;
  }
  return conteos;
}
