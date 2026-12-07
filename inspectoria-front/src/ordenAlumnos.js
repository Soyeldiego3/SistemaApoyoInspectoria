// Orden de la lista de Alumnos (pages/Students.jsx): un botón que pasa por
// sin orden (por curso, como viene del back) → mayor cantidad primero → menor cantidad primero.
// La cantidad depende del chip elegido: con "Todos", inasistencias + atrasos pendientes; con
// "Inasistencias pendientes" o "Atrasos pendientes", solo esas. Son las del período elegido.
// Con empate se mantiene el orden del backend (curso, apellidos, nombres): sort es estable.
export const SENTIDOS = ['', 'desc', 'asc'];
export const esSentido = (valor) => SENTIDOS.includes(valor);
export const siguienteSentido = (actual) => SENTIDOS[(SENTIDOS.indexOf(actual) + 1) % SENTIDOS.length] ?? '';

// Cantidad que se ordena según el chip (filtro) de la lista
export function cantidadPara(alumno, filtro) {
  if (filtro === 'inasist') return alumno.pendientes || 0;
  if (filtro === 'atrasos') return alumno.atrasos || 0;
  return (alumno.pendientes || 0) + (alumno.atrasos || 0);
}

// "Al día" = sin inasistencias ni atrasos sin justificar en el período elegido
// (lo pendiente de otros meses no cuenta; para eso está el período "Todo el año")
export const estaAlDia = (alumno) => !(alumno.pendientes > 0) && !(alumno.atrasos > 0);

// Devuelve una copia ordenada (no cambia la lista recibida). Sin sentido, la misma lista.
export function ordenarAlumnos(lista, sentido, filtro) {
  if (sentido !== 'desc' && sentido !== 'asc') return lista;
  const signo = sentido === 'asc' ? 1 : -1;
  return [...lista].sort((a, b) => signo * (cantidadPara(a, filtro) - cantidadPara(b, filtro)));
}

// Texto del botón (title / lector de pantalla) según el sentido y el chip
export function textoOrden(sentido, filtro) {
  const que = filtro === 'inasist' ? 'inasistencias' : filtro === 'atrasos' ? 'atrasos' : 'pendientes';
  if (sentido === 'desc') return `Más ${que} primero (clic: menos primero)`;
  if (sentido === 'asc') return `Menos ${que} primero (clic: orden por curso)`;
  return `Ordenar por cantidad de ${que}`;
}
