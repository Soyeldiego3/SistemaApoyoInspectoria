// Acceso desde el teléfono: decide qué está abierto hacia fuera del PC y por cuánto tiempo.
//
// Dos modos:
//   - 'tunel' (por defecto): Cloudflare Quick Tunnel (services/tunel.js). Funciona aunque el
//     teléfono esté en otra red; la URL https://xxxx.trycloudflare.com cambia cada vez.
//   - 'lan': HTTPS autofirmado en la red del PC (services/servidor.js, puerto 3443). Plan B.
//
// Para no dejar datos expuestos, el estado vive solo en memoria (al abrir la app parte apagado)
// y se apaga solo con lo primero que ocurra: el temporizador (accesoDuracionHoras), la hora de
// cierre (accesoHoraCierre) o el cierre de la app.
const crypto = require('crypto');
const configuracion = require('./configuracion');
const servidor = require('./servidor');
const tunel = require('./tunel');
const { infoLan } = require('./red');
const auditoria = require('./auditoria_sistema');
const { invalidarTodos: invalidarCodigosQr } = require('./qr_login');
const sesionesTelefono = require('./sesiones_telefono');

const MODOS = ['tunel', 'lan'];
const DURACIONES_HORAS = [1, 2, 4, 8];
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const REVISAR_CADA_MS = 30 * 1000;
// Solo para probar el apagado sin esperar horas
const DURACION_PRUEBA_MS = Number(process.env.ACCESO_DURACION_MS) || 0;

// id: aleatorio por cada encendido. Las sesiones abiertas con el QR lo llevan en su token y
// dejan de servir cuando cambia (al apagar, o al reiniciar la app, porque no se guarda).
let estado = { activo: false, id: null, modo: null, activadoEn: null, apagaA: null, motivoApagado: null };
let revision = null;
let cambio = Promise.resolve(); // serializa encendidos/apagados para que no se pisen

// El registro de auditoría nunca debe impedir encender o apagar el acceso
function registrar(evento, usuario, detalle) {
  try {
    auditoria.registrar(evento, usuario, detalle);
  } catch (error) {
    console.error('No se pudo registrar el evento de acceso:', error.message);
  }
}

function preferencias() {
  const c = configuracion.leer();
  return {
    modo: MODOS.includes(c.accesoModo) ? c.accesoModo : 'tunel',
    duracionHoras: DURACIONES_HORAS.includes(c.accesoDuracionHoras) ? c.accesoDuracionHoras : 4,
    horaCierre: HORA.test(c.accesoHoraCierre) ? c.accesoHoraCierre : '18:00',
  };
}

// Primera vez que el reloj marca horaCierre después de "desde" (hoy o mañana)
function proximaHoraCierre(desde, horaCierre) {
  const [, h, m] = HORA.exec(horaCierre);
  const cierre = new Date(desde);
  cierre.setHours(Number(h), Number(m), 0, 0);
  if (cierre.getTime() <= desde) cierre.setDate(cierre.getDate() + 1);
  return cierre.getTime();
}

function calcularApagado(activadoEn, { duracionHoras, horaCierre }) {
  const porTemporizador = activadoEn + (DURACION_PRUEBA_MS || duracionHoras * 60 * 60 * 1000);
  const porHora = proximaHoraCierre(activadoEn, horaCierre);
  return porHora < porTemporizador
    ? { apagaA: porHora, motivo: 'hora_cierre' }
    : { apagaA: porTemporizador, motivo: 'temporizador' };
}

function obtenerEstado() {
  const pref = preferencias();
  return {
    activo: estado.activo,
    modo: estado.activo ? estado.modo : pref.modo,
    apagaA: estado.apagaA,
    motivoApagado: estado.motivoApagado,
    errorLan: estado.activo ? estado.errorLan || null : null,
    duracionHoras: pref.duracionHoras,
    horaCierre: pref.horaCierre,
    duraciones: DURACIONES_HORAS,
    lan: infoLan(),
    tunel: tunel.obtenerEstado(),
    // Teléfonos que entraron con el QR en este encendido (Ajustes → Teléfonos conectados)
    sesiones: sesionesTelefono.listar(),
  };
}

// Abre lo que corresponde al modo y cierra lo del otro
async function aplicarModo(modo) {
  if (modo === 'lan') {
    tunel.detenerTunel();
    await servidor.actualizarRed(true);
  } else {
    await servidor.actualizarRed(false);
    await tunel.iniciarTunel();
  }
}

async function cerrarTodo() {
  tunel.detenerTunel();
  await servidor.actualizarRed(false);
}

function enCola(fn) {
  const siguiente = cambio.then(fn, fn);
  cambio = siguiente.catch(() => {});
  return siguiente;
}

function revisar() {
  if (estado.activo && Date.now() >= estado.apagaA) {
    desactivar(calcularApagado(estado.activadoEn, preferencias()).motivo).catch((error) => {
      console.error('Error al apagar el acceso desde el teléfono:', error.message);
    });
  }
}

function activar(modo, usuario) {
  return enCola(async () => {
    const pref = preferencias();
    const nuevoModo = MODOS.includes(modo) ? modo : pref.modo;
    if (!estado.activo) {
      const activadoEn = Date.now();
      estado = {
        activo: true,
        id: crypto.randomBytes(16).toString('base64url'),
        modo: nuevoModo,
        activadoEn,
        apagaA: calcularApagado(activadoEn, pref).apagaA,
        motivoApagado: null,
      };
      clearInterval(revision);
      revision = setInterval(revisar, REVISAR_CADA_MS);
      revision.unref?.();
    } else {
      // Cambio de modo con el acceso encendido: se mantiene la hora de apagado
      estado = { ...estado, modo: nuevoModo, errorLan: null };
    }
    configuracion.guardar({ accesoModo: nuevoModo });
    registrar('red.acceso_encendido', usuario, { modo: nuevoModo, apagaA: new Date(estado.apagaA).toISOString() });
    try {
      await aplicarModo(nuevoModo);
    } catch (error) {
      // p. ej. el puerto 3443 ocupado: el acceso queda encendido pero se informa el error
      console.error('Error al abrir el acceso desde el teléfono:', error.message);
      if (nuevoModo === 'lan') {
        estado = { ...estado, errorLan: error.code === 'EADDRINUSE'
          ? 'El puerto 3443 ya está en uso por otro programa.'
          : 'No se pudo abrir el acceso en la red local.' };
      }
    }
    return obtenerEstado();
  });
}

// Apagar no espera en la cola: corta el túnel al tiro (aunque se esté iniciando, su
// "generacion" lo invalida) y el cierre del HTTPS se encola detrás de cualquier encendido.
function desactivar(motivo = 'manual', usuario = null) {
  const estabaActivo = estado.activo;
  clearInterval(revision);
  revision = null;
  estado = { activo: false, id: null, modo: null, activadoEn: null, apagaA: null, motivoApagado: estabaActivo ? motivo : estado.motivoApagado };
  tunel.detenerTunel();
  invalidarCodigosQr();
  sesionesTelefono.cerrarTodas();
  if (estabaActivo) registrar('red.acceso_apagado', usuario, { motivo });
  return enCola(async () => {
    if (!estado.activo) await cerrarTodo();
    return obtenerEstado();
  });
}

// Cambia preferencias (modo, duración, hora de cierre). Con el acceso encendido, una nueva
// duración u hora de cierre se recalcula desde el momento en que se encendió.
function configurar({ modo, duracionHoras, horaCierre }) {
  const cambios = {};
  if (modo !== undefined) cambios.accesoModo = modo;
  if (duracionHoras !== undefined) cambios.accesoDuracionHoras = duracionHoras;
  if (horaCierre !== undefined) cambios.accesoHoraCierre = horaCierre;
  configuracion.guardar(cambios);
  if (estado.activo && (duracionHoras !== undefined || horaCierre !== undefined)) {
    estado = { ...estado, apagaA: calcularApagado(estado.activadoEn, preferencias()).apagaA };
    revisar();
  }
}

// Al cerrar la app: lo importante (matar cloudflared) ocurre de forma síncrona en desactivar
function apagarAlCerrar() {
  desactivar('cierre_app').catch(() => {});
}

// URL que va en el QR según el modo encendido; null si todavía no hay
function urlActiva() {
  if (!estado.activo) return null;
  if (estado.modo === 'lan') return infoLan().principal;
  const t = tunel.obtenerEstado();
  return t.estado === 'activo' ? t.url : null;
}

// ¿Sigue encendido el mismo acceso con el que se abrió la sesión del QR? (y dentro de su horario)
function sesionVigente(idAcceso) {
  return Boolean(estado.activo && idAcceso && estado.id === idAcceso && Date.now() < estado.apagaA);
}

// Para el token del QR: a qué encendido pertenece y hasta cuándo dura
function datosSesionQr() {
  return estado.activo ? { acceso: estado.id, hasta: estado.apagaA } : null;
}

module.exports = {
  MODOS,
  // Solo para las pruebas (test/acceso_telefono.test.js)
  calcularApagado,
  proximaHoraCierre,
  sesionVigente,
  datosSesionQr,
  DURACIONES_HORAS,
  HORA,
  obtenerEstado,
  activar,
  desactivar,
  configurar,
  apagarAlCerrar,
  urlActiva,
  estaActivo: () => estado.activo,
  modoActivo: () => (estado.activo ? estado.modo : null),
};
