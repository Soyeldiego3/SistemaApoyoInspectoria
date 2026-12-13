// Feriados nacionales de Chile, calculados en la app (sin internet). Se usan para:
//  - no guardar asistencia, atrasos ni asistencia por bloque en feriados (no afectan el % de asistencia);
//    tampoco en vacaciones de Ajustes → Año escolar ni de días que todavía no ocurren
//    (diaNoCuenta, quitarRegistrosSinClases, quitarRegistrosFuturos);
//  - marcar los feriados en los calendarios (GET /api/feriados);
//  - no agendar citaciones en feriados.
// Verificado contra las listas publicadas de 2026 (16 feriados) y 2027 (17). Lo que no se puede
// calcular (solsticio, feriados que decrete el gobierno: elecciones, interferiados) va en las tablas
// de abajo y hay que revisarlo cada año. Los feriados regionales (7 jun Arica, 20 ago Chillán) no se incluyen.

const FIJOS = [
  ['01-01', 'Año Nuevo'],
  ['05-01', 'Día Nacional del Trabajo'],
  ['05-21', 'Día de las Glorias Navales'],
  ['07-16', 'Día de la Virgen del Carmen'],
  ['08-15', 'Asunción de la Virgen'],
  ['09-18', 'Independencia Nacional'],
  ['09-19', 'Día de las Glorias del Ejército'],
  ['11-01', 'Día de Todos los Santos'],
  ['12-08', 'Inmaculada Concepción'],
  ['12-25', 'Navidad'],
];

// Día Nacional de los Pueblos Indígenas (Ley 21.357): el día del solsticio de invierno.
// Día de junio de cada año (verificado: 2025, 2026 y 2027). Sin dato, se usa el 21: REVISAR.
const SOLSTICIO_JUNIO = { 2025: 20, 2026: 21, 2027: 21 };

const { vacacionesEn, periodoEn, calendarioDelAnio } = require('./calendario_escolar');

// Feriados extra decretados para un año (elecciones, interferiados): { 'YYYY-MM-DD': 'Nombre' }.
// 2026 y 2027 no tienen (según los calendarios publicados).
const EXTRAS = {};

const pad = (n) => String(n).padStart(2, '0');
const iso = (fecha) => `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
const dia = (anio, mes, d) => new Date(anio, mes - 1, d);
const sumarDias = (fecha, n) => new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate() + n);

// Domingo de Pascua (calendario gregoriano, algoritmo de Meeus/Jones/Butcher)
function pascua(anio) {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  return dia(anio, mes, ((h + l - 7 * m + 114) % 31) + 1);
}

// Ley 19.668: San Pedro y San Pablo y Encuentro de Dos Mundos se trasladan al lunes de la misma
// semana si caen martes, miércoles o jueves, y al lunes siguiente si caen viernes
function alLunes(fecha) {
  const d = fecha.getDay();
  if (d >= 2 && d <= 4) return sumarDias(fecha, 1 - d);
  if (d === 5) return sumarDias(fecha, 3);
  return fecha;
}

// Ley 20.299: Iglesias Evangélicas (31 oct). Si cae martes, pasa al viernes anterior; si cae
// miércoles, al viernes de esa misma semana
function evangelicas(anio) {
  const fecha = dia(anio, 10, 31);
  if (fecha.getDay() === 2) return sumarDias(fecha, -4);
  if (fecha.getDay() === 3) return sumarDias(fecha, 2);
  return fecha;
}

const cache = new Map();

// Feriados de un año → Map('YYYY-MM-DD' → nombre)
function feriadosDelAnio(anio) {
  if (cache.has(anio)) return cache.get(anio);
  const lista = new Map();
  const agregar = (fecha, nombre) => lista.set(typeof fecha === 'string' ? fecha : iso(fecha), nombre);

  for (const [mesDia, nombre] of FIJOS) agregar(`${anio}-${mesDia}`, nombre);
  const domingoPascua = pascua(anio);
  agregar(sumarDias(domingoPascua, -2), 'Viernes Santo');
  agregar(sumarDias(domingoPascua, -1), 'Sábado Santo');
  agregar(dia(anio, 6, SOLSTICIO_JUNIO[anio] || 21), 'Día Nacional de los Pueblos Indígenas');
  agregar(alLunes(dia(anio, 6, 29)), 'San Pedro y San Pablo');
  agregar(alLunes(dia(anio, 10, 12)), 'Encuentro de Dos Mundos');
  agregar(evangelicas(anio), 'Día de las Iglesias Evangélicas y Protestantes');

  // Ley 20.983: si el 1 de enero cae domingo, el lunes 2 es feriado
  if (dia(anio, 1, 1).getDay() === 0) agregar(dia(anio, 1, 2), 'Feriado adicional de Año Nuevo');
  // Fiestas Patrias. Ley 20.983 (verificado): si el 18 y 19 caen sábado y domingo, el viernes 17 es feriado.
  // Ley 20.215 (según fuentes secundarias, REVISAR ese año): si el 18 cae martes, el lunes 17 es
  // feriado; si el 19 cae jueves, el viernes 20 es feriado.
  const dia18 = dia(anio, 9, 18).getDay();
  if (dia18 === 6 || dia18 === 2) agregar(dia(anio, 9, 17), 'Feriado adicional de Fiestas Patrias');
  if (dia18 === 3) agregar(dia(anio, 9, 20), 'Feriado adicional de Fiestas Patrias');

  for (const [fecha, nombre] of Object.entries(EXTRAS)) {
    if (fecha.startsWith(`${anio}-`)) agregar(fecha, nombre);
  }
  const ordenada = new Map([...lista.entries()].sort(([a], [b]) => a.localeCompare(b)));
  cache.set(anio, ordenada);
  return ordenada;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Nombre del feriado de esa fecha ('YYYY-MM-DD'), o null si no es feriado
function esFeriado(fecha) {
  if (typeof fecha !== 'string' || !FECHA.test(fecha)) return null;
  return feriadosDelAnio(Number(fecha.slice(0, 4))).get(fecha) || null;
}

// Feriados entre dos fechas (inclusive) → [{ fecha, nombre }]
function feriadosEntre(desde, hasta) {
  const resultado = [];
  for (let anio = Number(desde.slice(0, 4)); anio <= Number(hasta.slice(0, 4)); anio += 1) {
    for (const [fecha, nombre] of feriadosDelAnio(anio)) {
      if (fecha >= desde && fecha <= hasta) resultado.push({ fecha, nombre });
    }
  }
  return resultado;
}

// Nombre de las vacaciones que incluyen la fecha según Ajustes → Año escolar, o null: los períodos
// guardados (invierno, recesos) y el verano (antes de marzo o después del último día de clases).
function esVacaciones(fecha) {
  if (typeof fecha !== 'string' || !FECHA.test(fecha)) return null;
  const periodo = vacacionesEn(fecha);
  if (periodo) return periodo;
  if (fecha.slice(5, 7) < '03' || fecha > calendarioDelAnio(fecha.slice(0, 4)).fin) return 'Vacaciones de verano';
  return null;
}

// Borra los registros sincronizados que caen en feriados o vacaciones (asistencia, atrasos y por
// bloque). Son datos del portal que se vuelven a descargar; un día sin clases no cuenta en la
// asistencia aunque el portal lo traiga. Se llama al abrir la base (lo guardado antes de esta regla)
// y al cambiar el año escolar en Ajustes (un receso nuevo deja de contar al tiro).
function quitarRegistrosSinClases(db) {
  const tablas = ['asistencia', 'atraso', 'asistencia_clase'];
  const fechas = new Set();
  for (const tabla of tablas) {
    db.prepare(`SELECT DISTINCT fecha FROM ${tabla}`).pluck().all()
      .forEach((fecha) => { if (esFeriado(fecha) || esVacaciones(fecha)) fechas.add(fecha); });
  }
  if (!fechas.size) return 0;
  // Las tablas vienen de la lista fija de arriba (nunca del usuario); las fechas van como parámetros
  const borrar = tablas.map((tabla) => db.prepare(`DELETE FROM ${tabla} WHERE fecha = ?`));
  let borradas = 0;
  db.exec('BEGIN');
  try {
    for (const fecha of fechas) for (const consulta of borrar) borradas += consulta.run(fecha).changes;
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return borradas;
}

// Un día que todavía no ocurre tampoco se guarda: un portal real no tiene asistencia futura (el de
// prueba sí publica el mes completo). Si se guardara, contaría en los totales, el % de asistencia,
// la prioridad y las alertas, pero no en los filtros por período (que llegan hasta hoy).
// Cuando llegue ese día, la siguiente sincronización lo descarga.
const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const esFutura = (fecha, hoy = hoyLocal()) => fecha > hoy;

// Días cuyos registros no se guardan: feriados, vacaciones (Ajustes → Año escolar, aunque el portal
// traiga asistencia ese día) y días que todavía no ocurren
const diaNoCuenta = (fecha) => Boolean(esFeriado(fecha) || esVacaciones(fecha) || esFutura(fecha));

// Quita los registros guardados de días futuros (de antes de este control). Al abrir la BD.
function quitarRegistrosFuturos(db, hoy = hoyLocal()) {
  // Las tablas son una lista fija (nunca del usuario); la fecha va como parámetro
  return ['asistencia', 'atraso', 'asistencia_clase']
    .reduce((total, tabla) => total + db.prepare(`DELETE FROM ${tabla} WHERE fecha > ?`).run(hoy).changes, 0);
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const fechaDe = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); };
const isoDe = (dia) => `${dia.getFullYear()}-${pad(dia.getMonth() + 1)}-${pad(dia.getDate())}`;

// Por qué un día (YYYY-MM-DD) no tiene clases, o null si es día de clases:
// { tipo: 'fin_de_semana' | 'feriado' | 'vacaciones' | 'futuro', nombre }. Vacaciones = las de
// Ajustes → Año escolar y el verano (después del último día de clases y antes de marzo).
function motivoSinClases(fecha, hoy = hoyLocal()) {
  const semana = fechaDe(fecha).getDay();
  if (semana === 0 || semana === 6) return { tipo: 'fin_de_semana', nombre: DIAS[semana] };
  const feriado = esFeriado(fecha);
  if (feriado) return { tipo: 'feriado', nombre: feriado };
  // Todo período de Ajustes → Año escolar es tipo 'vacaciones' (Auditoría y Por clase lo tratan
  // igual); `periodo` dice cuál es (receso, interferiado…) para el título de la tarjeta
  const vacaciones = esVacaciones(fecha);
  if (vacaciones) return { tipo: 'vacaciones', nombre: vacaciones, periodo: periodoEn(fecha)?.tipo || 'vacaciones' };
  if (esFutura(fecha, hoy)) return { tipo: 'futuro', nombre: 'día que todavía no ocurre' };
  return null;
}

// Días de clases de un rango (YYYY-MM-DD, ambos incluidos): los que no tienen motivoSinClases.
// Lo usan la vista semanal de "Por clase" (qué días faltan descargar), la asistencia por clase de
// hoy en la sincronización y el riesgo por asistencia (días que quedan).
function diasDeClase(desde, hasta, hoy = hoyLocal()) {
  const dias = [];
  for (const dia = fechaDe(desde); ; dia.setDate(dia.getDate() + 1)) {
    const fecha = isoDe(dia);
    if (fecha > hasta) break;
    if (!motivoSinClases(fecha, hoy)) dias.push(fecha);
  }
  return dias;
}

// Día de clases más cercano antes de `fecha` (busca hasta 120 días, para cruzar el verano), o null
function diaDeClasesAnterior(fecha, hoy = hoyLocal()) {
  const dia = fechaDe(fecha);
  for (let i = 0; i < 120; i += 1) {
    dia.setDate(dia.getDate() - 1);
    const anterior = isoDe(dia);
    if (!motivoSinClases(anterior, hoy)) return anterior;
  }
  return null;
}

// Días de semana del rango que caen en vacaciones de Ajustes → Año escolar (sin el verano, que
// llenaría los calendarios) → [{ fecha, tipo, nombre }] (nombre = descripción o null). Para marcarlos en los calendarios (GET /api/feriados).
function vacacionesEntre(desde, hasta) {
  const resultado = [];
  for (const dia = fechaDe(desde); ; dia.setDate(dia.getDate() + 1)) {
    const fecha = isoDe(dia);
    if (fecha > hasta) break;
    const semana = dia.getDay();
    const periodo = semana > 0 && semana < 6 ? periodoEn(fecha) : null;
    if (periodo) resultado.push({ fecha, tipo: periodo.tipo, nombre: periodo.nombre || null });
  }
  return resultado;
}

module.exports = {
  feriadosDelAnio, esFeriado, feriadosEntre, quitarRegistrosSinClases, esFutura, diaNoCuenta, quitarRegistrosFuturos,
  diasDeClase, motivoSinClases, diaDeClasesAnterior, esVacaciones, vacacionesEntre,
};
