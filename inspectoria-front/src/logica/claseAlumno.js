// Asistencia por clase (bloques horarios): reglas compartidas por Auditoría → Por clase y la
// pestaña "Por clase" de la ficha del alumno (components/alumnos/ClaseAlumno.jsx). Puro.

export const ESTADOS_CLASE = {
  P: { texto: 'Presente', clase: 'ok' },
  A: { texto: 'Ausente', clase: 'bad' },
  T: { texto: 'Atraso', clase: 'warn' },
};

export const etiquetaBloque = (b) => `${b.hora_inicio}–${b.hora_fin}`;

// Bloques en que faltó y volvió: ausente en un bloque y presente o atrasado en uno posterior
// (misma regla que la alerta de Auditoría; no cuenta un retiro anticipado)
export const bloquesPerdidos = (estados) => estados.filter((e, i) => e === 'A'
  && estados.slice(i + 1).some((s) => s === 'P' || s === 'T')).length;

// Lunes a viernes entre desde y hasta (columnas de la semana; feriados y futuros van atenuados)
export function diasHabiles(desde, hasta) {
  const dias = [];
  const [a, m, d] = desde.split('-').map(Number);
  for (const dia = new Date(a, m - 1, d); ; dia.setDate(dia.getDate() + 1)) {
    const fecha = `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`;
    if (fecha > hasta) break;
    if (dia.getDay() !== 0 && dia.getDay() !== 6) dias.push(fecha);
  }
  return dias;
}

// Grilla de un alumno en la semana: una fila por bloque (todos los que aparezcan en algún día,
// ordenados por hora) y una celda por día con su estado, o null si ese día no tiene ese bloque.
// dias: { 'YYYY-MM-DD': [{ hora_inicio, hora_fin, estado }] } (lo que devuelve GET /asistencia/clase)
export function grillaAlumno(dias = {}, columnas = []) {
  const bloques = new Map();
  for (const lista of Object.values(dias)) {
    for (const b of lista) {
      const clave = `${b.hora_inicio}|${b.hora_fin}`;
      if (!bloques.has(clave)) bloques.set(clave, { hora_inicio: b.hora_inicio, hora_fin: b.hora_fin });
    }
  }
  return [...bloques.values()]
    .sort((x, y) => x.hora_inicio.localeCompare(y.hora_inicio) || x.hora_fin.localeCompare(y.hora_fin))
    .map((bloque) => ({
      ...bloque,
      celdas: columnas.map((fecha) => (dias[fecha] || [])
        .find((b) => b.hora_inicio === bloque.hora_inicio && b.hora_fin === bloque.hora_fin)?.estado ?? null),
    }));
}

// Días de la semana en que faltó a un bloque y volvió (para marcarlos en la cabecera)
export const diasConRegreso = (dias = {}) => new Set(Object.entries(dias)
  .filter(([, bloques]) => bloquesPerdidos(bloques.map((b) => b.estado)) > 0)
  .map(([fecha]) => fecha));

// Resumen de la semana de un alumno: bloques ausente, atrasos, días en que faltó y volvió y
// cuántos días tienen datos.
export function resumenSemanaAlumno(dias = {}) {
  let faltas = 0;
  let atrasos = 0;
  for (const bloques of Object.values(dias)) {
    faltas += bloques.filter((b) => b.estado === 'A').length;
    atrasos += bloques.filter((b) => b.estado === 'T').length;
  }
  return {
    faltas, atrasos, diasPerdidos: diasConRegreso(dias).size, diasConDatos: Object.keys(dias).length,
  };
}
