// Calendario escolar del año: último día de clases y períodos sin clases (vacaciones, recesos,
// interferiados, suspensiones), cada uno con su tipo y una descripción opcional. Se editan en
// Ajustes → Año escolar y se guardan por año en app.config.json (clave calendarioEscolar). Un año
// sin guardar usa los valores por defecto (calendarioPorDefecto).
// Se usan para contar los días de clases (feriados.diasDeClase): los días que quedan del año en el
// riesgo por asistencia y los días que faltan descargar en "Por clase". Además, los registros del
// portal en vacaciones no se guardan ni cuentan (feriados.diaNoCuenta).
// El inicio del año escolar sigue siendo marzo (a nivel de mes, en la sincronización y los períodos).
const configuracion = require('./configuracion');

// Calendario MINEDUC de la Región Metropolitana. REVISAR cada año (como EXTRAS de feriados.js).
// Lo que no esté aquí sale de la regla general (reglaGeneral). 2026: término sin JEC el 18-12.
// 2027: el MINEDUC movió el invierno al 5–16 de julio; el término aún no se publica.
const INVIERNO = { tipo: 'vacaciones', nombre: 'Vacaciones de invierno' };
const CALENDARIOS_CONOCIDOS = {
  2026: { fin: '2026-12-18', vacaciones: [{ ...INVIERNO, desde: '2026-06-22', hasta: '2026-07-03' }] },
  2027: { vacaciones: [{ ...INVIERNO, desde: '2027-07-05', hasta: '2027-07-16' }] },
};
// Tipos de período (el front tiene la misma lista en logica/calendarioEscolar.js). Todos son días
// sin clases; el tipo solo cambia cómo se ven en los calendarios y los avisos.
const TIPOS_PERIODO = {
  vacaciones: 'Vacaciones', receso: 'Receso', interferiado: 'Interferiado', suspension: 'Suspensión de clases',
};
// Períodos guardados antes de los tipos (solo con nombre) o pedidos sin tipo: se deduce del nombre
function tipoDe({ tipo, nombre } = {}) {
  if (Object.hasOwn(TIPOS_PERIODO, tipo)) return tipo;
  const texto = typeof nombre === 'string' ? nombre : '';
  if (/receso/i.test(texto)) return 'receso';
  if (/interferiado|s[aá]ndwich/i.test(texto)) return 'interferiado';
  if (/suspensi/i.test(texto)) return 'suspension';
  return 'vacaciones';
}
// Lo que se muestra de un período: su descripción o, si no tiene, el nombre del tipo
const etiquetaDe = (periodo) => periodo.nombre || TIPOS_PERIODO[periodo.tipo];
const normalizar = (v) => ({ tipo: tipoDe(v), nombre: typeof v.nombre === 'string' ? v.nombre : '', desde: v.desde, hasta: v.hasta });
const MAX_PERIODOS = 12; // los interferiados son de un día: hacen falta más que antes (6)
const MAX_NOMBRE = 40;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

class ErrorCalendario extends Error {
  constructor(mensaje) {
    super(mensaje);
    this.status = 400;
  }
}

const pad = (n) => String(n).padStart(2, '0');
const formatear = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const aFecha = (iso) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d);
};
const sumarDias = (iso, n) => {
  const d = aFecha(iso);
  d.setDate(d.getDate() + n);
  return formatear(d);
};
// 'YYYY-MM-DD' que existe en el calendario (rechaza 2026-02-30)
const fechaValida = (texto) => typeof texto === 'string' && FECHA.test(texto) && formatear(aFecha(texto)) === texto;
// '2026-12-18' → '18-12-2026' (mensajes de error)
const fechaCorta = (iso) => iso.split('-').reverse().join('-');
const anioValido = (anio) => Number.isInteger(anio) && anio >= 2000 && anio <= 2100;

// Años sin dato publicado: invierno de 2 semanas desde el primer lunes desde el 22 de junio; fin el
// último viernes hasta el 18 de diciembre
function reglaGeneral(anio) {
  let inicio = `${anio}-06-22`;
  while (aFecha(inicio).getDay() !== 1) inicio = sumarDias(inicio, 1);
  let fin = `${anio}-12-18`;
  while (aFecha(fin).getDay() !== 5) fin = sumarDias(fin, -1);
  return { fin, vacaciones: [{ ...INVIERNO, desde: inicio, hasta: sumarDias(inicio, 11) }] };
}

function calendarioPorDefecto(anio) {
  const general = reglaGeneral(anio);
  const conocido = CALENDARIOS_CONOCIDOS[anio] || {};
  return {
    fin: conocido.fin || general.fin,
    vacaciones: (conocido.vacaciones || general.vacaciones).map((v) => ({ ...v })),
  };
}

// Caché por año (diasDeClase lo consulta por cada día); se vacía al guardar. version() sube con cada
// cambio para que otras cachés (riesgo_asistencia) sepan que deben recalcular.
const cache = new Map();
let versionActual = 0;
const version = () => versionActual;
function invalidar() {
  cache.clear();
  versionActual += 1;
}

const guardados = () => configuracion.leer().calendarioEscolar || {};

// { anio, fin, vacaciones: [{ tipo, nombre, desde, hasta }] (por fecha), porDefecto }
function calendarioDelAnio(anio) {
  const clave = String(anio);
  if (!cache.has(clave)) {
    const guardado = guardados()[clave];
    const calendario = guardado
      ? { fin: guardado.fin, vacaciones: guardado.vacaciones.map(normalizar), porDefecto: false }
      : { ...calendarioPorDefecto(Number(anio)), porDefecto: true };
    cache.set(clave, { anio: Number(anio), ...calendario });
  }
  const { vacaciones, ...resto } = cache.get(clave);
  return { ...resto, vacaciones: vacaciones.map((v) => ({ ...v })) };
}

// Semestres del año: el 1.º va de marzo hasta el último día de semana antes de las vacaciones de
// invierno y el 2.º desde el primer día de semana después de ellas hasta el último día de clases.
// Invierno = el primer período de tipo vacaciones que empieza entre junio y agosto (si en Ajustes no
// hay ninguno, el de la regla general).
// → [{ numero: 1, desde, hasta }, { numero: 2, desde, hasta }] (YYYY-MM-DD)
const esFinDeSemana = (iso) => [0, 6].includes(aFecha(iso).getDay());
function semestresDelAnio(anio) {
  const { fin, vacaciones } = calendarioDelAnio(anio);
  const invierno = vacaciones.find((v) => v.tipo === 'vacaciones' && v.desde >= `${anio}-06-01` && v.desde <= `${anio}-08-31`)
    || reglaGeneral(Number(anio)).vacaciones[0];
  let finPrimero = sumarDias(invierno.desde, -1);
  while (esFinDeSemana(finPrimero)) finPrimero = sumarDias(finPrimero, -1);
  let inicioSegundo = sumarDias(invierno.hasta, 1);
  while (esFinDeSemana(inicioSegundo)) inicioSegundo = sumarDias(inicioSegundo, 1);
  return [
    { numero: 1, desde: `${anio}-03-01`, hasta: finPrimero },
    { numero: 2, desde: inicioSegundo, hasta: fin },
  ];
}

// Período sin clases que incluye la fecha → { tipo, nombre, etiqueta } o null
function periodoEn(fecha) {
  if (!fechaValida(fecha)) return null;
  const periodo = calendarioDelAnio(fecha.slice(0, 4)).vacaciones.find((v) => v.desde <= fecha && fecha <= v.hasta);
  return periodo ? { tipo: periodo.tipo, nombre: periodo.nombre, etiqueta: etiquetaDe(periodo) } : null;
}

// Nombre para mostrar del período que incluye la fecha (descripción o tipo), o null
const vacacionesEn = (fecha) => periodoEn(fecha)?.etiqueta || null;

// Valida y normaliza lo que llega de Ajustes. Lanza ErrorCalendario con un mensaje para mostrar.
function validar(anio, { fin, vacaciones } = {}) {
  if (!anioValido(anio)) throw new ErrorCalendario('El año no es válido.');
  if (!fechaValida(fin)) throw new ErrorCalendario('El último día de clases no es una fecha válida.');
  if (fin < `${anio}-10-01` || fin > `${anio}-12-31`) {
    throw new ErrorCalendario(`El último día de clases debe estar entre octubre y diciembre de ${anio}.`);
  }
  if (!Array.isArray(vacaciones)) throw new ErrorCalendario('Las vacaciones no son válidas.');
  if (vacaciones.length > MAX_PERIODOS) throw new ErrorCalendario(`Como máximo ${MAX_PERIODOS} períodos sin clases.`);
  const periodos = vacaciones.map((v, i) => {
    if (v?.tipo !== undefined && v.tipo !== null && v.tipo !== '' && !Object.hasOwn(TIPOS_PERIODO, v.tipo)) {
      throw new ErrorCalendario(`El tipo del período ${i + 1} no es válido.`);
    }
    // La descripción es opcional; sin tipo, se deduce de ella (pedidos de antes de los tipos)
    const nombre = typeof v?.nombre === 'string' ? v.nombre.trim() : '';
    if (nombre.length > MAX_NOMBRE) {
      throw new ErrorCalendario(`La descripción del período ${i + 1} puede tener como máximo ${MAX_NOMBRE} caracteres.`);
    }
    const tipo = tipoDe({ tipo: v?.tipo, nombre });
    const cual = `"${nombre || TIPOS_PERIODO[tipo]}"`;
    if (!fechaValida(v.desde) || !fechaValida(v.hasta)) throw new ErrorCalendario(`Las fechas de ${cual} no son válidas.`);
    if (v.desde > v.hasta) throw new ErrorCalendario(`En ${cual}, "desde" es posterior a "hasta".`);
    if (v.desde < `${anio}-01-01` || v.hasta >= fin) {
      throw new ErrorCalendario(`${cual} debe ser de ${anio} y terminar antes del último día de clases (${fechaCorta(fin)}).`);
    }
    return { tipo, nombre, desde: v.desde, hasta: v.hasta };
  }).sort((a, b) => a.desde.localeCompare(b.desde));
  for (let i = 1; i < periodos.length; i += 1) {
    if (periodos[i].desde <= periodos[i - 1].hasta) {
      const [a, b] = [periodos[i - 1], periodos[i]];
      throw new ErrorCalendario(`"${etiquetaDe(a)}" (${fechaCorta(a.desde)}) y "${etiquetaDe(b)}" (${fechaCorta(b.desde)}) se solapan.`);
    }
  }
  return { fin, vacaciones: periodos };
}

function guardarCalendario(anio, datos) {
  const calendario = validar(anio, datos);
  configuracion.guardar({ calendarioEscolar: { ...guardados(), [String(anio)]: calendario } });
  invalidar();
  return calendarioDelAnio(anio);
}

// Vuelve a los valores por defecto del año
function restablecer(anio) {
  if (!anioValido(anio)) throw new ErrorCalendario('El año no es válido.');
  const { [String(anio)]: _quitado, ...resto } = guardados();
  configuracion.guardar({ calendarioEscolar: resto });
  invalidar();
  return calendarioDelAnio(anio);
}

// ¿La fecha es de vacaciones según ese calendario? Sus períodos y el verano (antes de marzo o después
// del último día de clases), igual que feriados.esVacaciones pero sin la caché.
const vacacionesSegun = (calendario, fecha) => fecha.slice(5, 7) < '03' || fecha > calendario.fin
  || calendario.vacaciones.some((v) => v.desde <= fecha && fecha <= v.hasta);

// Al cambiar el calendario de `anio`: días de semana ya pasados (hasta `hoy`) que eran vacaciones con
// `anterior` y ya no lo son con `nuevo` → { desde, hasta } o null. Sus registros se borraron cuando
// eran vacaciones, así que hay que volver a traerlos del portal (Ajustes lo ofrece).
function diasLiberados(anio, anterior, nuevo, hoy = formatear(new Date())) {
  let desde = null;
  let hasta = null;
  for (let fecha = `${anio}-03-01`; fecha <= `${anio}-12-31` && fecha <= hoy; fecha = sumarDias(fecha, 1)) {
    const semana = aFecha(fecha).getDay();
    if (semana === 0 || semana === 6) continue;
    if (vacacionesSegun(anterior, fecha) && !vacacionesSegun(nuevo, fecha)) {
      desde = desde || fecha;
      hasta = fecha;
    }
  }
  return desde ? { desde, hasta } : null;
}

module.exports = {
  calendarioDelAnio, calendarioPorDefecto, guardarCalendario, restablecer, vacacionesEn, periodoEn, version, ErrorCalendario,
  diasLiberados, anioValido, TIPOS_PERIODO, semestresDelAnio,
};
