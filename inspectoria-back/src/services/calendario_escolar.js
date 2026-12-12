// Calendario escolar del año: último día de clases y vacaciones (invierno, recesos). Se editan en
// Ajustes → Año escolar y se guardan por año en app.config.json (clave calendarioEscolar). Un año
// sin guardar usa los valores por defecto (calendarioPorDefecto).
// Se usan para contar los días de clases (feriados.diasDeClase): los días que quedan del año en el
// riesgo por asistencia y los días que faltan descargar en "Por clase".
// El inicio del año escolar sigue siendo marzo (a nivel de mes, en la sincronización y los períodos).
const configuracion = require('./configuracion');

// Calendario MINEDUC de la Región Metropolitana. REVISAR cada año (como EXTRAS de feriados.js).
// Lo que no esté aquí sale de la regla general (reglaGeneral). 2026: término sin JEC el 18-12.
// 2027: el MINEDUC movió el invierno al 5–16 de julio; el término aún no se publica.
const CALENDARIOS_CONOCIDOS = {
  2026: { fin: '2026-12-18', vacaciones: [{ nombre: 'Vacaciones de invierno', desde: '2026-06-22', hasta: '2026-07-03' }] },
  2027: { vacaciones: [{ nombre: 'Vacaciones de invierno', desde: '2027-07-05', hasta: '2027-07-16' }] },
};
const MAX_PERIODOS = 6;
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

// Años sin dato publicado: invierno de 2 semanas desde el primer lunes desde el 22 de junio; fin el
// último viernes hasta el 18 de diciembre
function reglaGeneral(anio) {
  let inicio = `${anio}-06-22`;
  while (aFecha(inicio).getDay() !== 1) inicio = sumarDias(inicio, 1);
  let fin = `${anio}-12-18`;
  while (aFecha(fin).getDay() !== 5) fin = sumarDias(fin, -1);
  return { fin, vacaciones: [{ nombre: 'Vacaciones de invierno', desde: inicio, hasta: sumarDias(inicio, 11) }] };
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

// { anio, fin, vacaciones: [{ nombre, desde, hasta }] (por fecha), porDefecto }
function calendarioDelAnio(anio) {
  const clave = String(anio);
  if (!cache.has(clave)) {
    const guardado = guardados()[clave];
    const calendario = guardado
      ? { fin: guardado.fin, vacaciones: guardado.vacaciones.map((v) => ({ ...v })), porDefecto: false }
      : { ...calendarioPorDefecto(Number(anio)), porDefecto: true };
    cache.set(clave, { anio: Number(anio), ...calendario });
  }
  const { vacaciones, ...resto } = cache.get(clave);
  return { ...resto, vacaciones: vacaciones.map((v) => ({ ...v })) };
}

// Nombre del período de vacaciones que incluye la fecha, o null
function vacacionesEn(fecha) {
  if (!fechaValida(fecha)) return null;
  return calendarioDelAnio(fecha.slice(0, 4)).vacaciones.find((v) => v.desde <= fecha && fecha <= v.hasta)?.nombre || null;
}

// Valida y normaliza lo que llega de Ajustes. Lanza ErrorCalendario con un mensaje para mostrar.
function validar(anio, { fin, vacaciones } = {}) {
  if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) throw new ErrorCalendario('El año no es válido.');
  if (!fechaValida(fin)) throw new ErrorCalendario('El último día de clases no es una fecha válida.');
  if (fin < `${anio}-10-01` || fin > `${anio}-12-31`) {
    throw new ErrorCalendario(`El último día de clases debe estar entre octubre y diciembre de ${anio}.`);
  }
  if (!Array.isArray(vacaciones)) throw new ErrorCalendario('Las vacaciones no son válidas.');
  if (vacaciones.length > MAX_PERIODOS) throw new ErrorCalendario(`Como máximo ${MAX_PERIODOS} períodos de vacaciones.`);
  const periodos = vacaciones.map((v, i) => {
    const nombre = typeof v?.nombre === 'string' ? v.nombre.trim() : '';
    const cual = nombre ? `"${nombre}"` : `el período ${i + 1}`;
    if (!nombre || nombre.length > MAX_NOMBRE) {
      throw new ErrorCalendario(`Escribe un nombre de 1 a ${MAX_NOMBRE} caracteres para el período ${i + 1}.`);
    }
    if (!fechaValida(v.desde) || !fechaValida(v.hasta)) throw new ErrorCalendario(`Las fechas de ${cual} no son válidas.`);
    if (v.desde > v.hasta) throw new ErrorCalendario(`En ${cual}, "desde" es posterior a "hasta".`);
    if (v.desde < `${anio}-01-01` || v.hasta >= fin) {
      throw new ErrorCalendario(`${cual[0].toUpperCase()}${cual.slice(1)} debe ser de ${anio} y terminar antes del último día de clases (${fechaCorta(fin)}).`);
    }
    return { nombre, desde: v.desde, hasta: v.hasta };
  }).sort((a, b) => a.desde.localeCompare(b.desde));
  for (let i = 1; i < periodos.length; i += 1) {
    if (periodos[i].desde <= periodos[i - 1].hasta) {
      throw new ErrorCalendario(`"${periodos[i - 1].nombre}" y "${periodos[i].nombre}" se solapan.`);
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
  if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) throw new ErrorCalendario('El año no es válido.');
  const { [String(anio)]: _quitado, ...resto } = guardados();
  configuracion.guardar({ calendarioEscolar: resto });
  invalidar();
  return calendarioDelAnio(anio);
}

module.exports = {
  calendarioDelAnio, calendarioPorDefecto, guardarCalendario, restablecer, vacacionesEn, version, ErrorCalendario,
};
