const express = require('express');
const configuracion = require('../services/configuracion');
const auditoria = require('../services/auditoria_sistema');
const inicioWindows = require('../services/inicio_windows');
const electron = require('../services/electron');
const { requerirRol } = require('../middleware/roles');
const { abrirDb } = require('../services/asistencia');
const demo = require('../services/demo_meses');
const certificado = require('../services/certificado_prueba');
const { respaldarAhora } = require('../services/respaldo_programado');
const calendarioEscolar = require('../services/calendario_escolar');
const { quitarRegistrosSinClases } = require('../services/feriados');

const router = express.Router();

// Conexión de escritura del router (año escolar y datos de demostración)
let dbWritable;
const obtenerDbWritable = () => {
  if (!dbWritable) dbWritable = abrirDb();
  return dbWritable;
};

router.get('/', async (req, res) => {
  try {
    const { navegadorHeadless } = configuracion.leer();
    res.json({ navegadorHeadless, inicioWindows: await inicioWindows.estado() });
  } catch (error) {
    console.error('Error al consultar ajustes:', error.message);
    res.status(500).json({ error: 'No se pudieron consultar los ajustes.' });
  }
});

// Modo headless de Playwright (true = navegador oculto al sincronizar). Es de depuración: solo admin.
router.put('/navegador', requerirRol('admin'), (req, res) => {
  const headless = req.body?.headless;
  if (typeof headless !== 'boolean') {
    return res.status(400).json({ error: 'El valor del modo de navegador es inválido.' });
  }

  try {
    const { navegadorHeadless } = configuracion.guardar({ navegadorHeadless: headless });
    auditoria.registrar('ajustes.navegador_modificado', req.usuario.nombre, { headless });
    res.json({ navegadorHeadless });
  } catch (error) {
    console.error('Error al guardar ajustes:', error.message);
    res.status(500).json({ error: 'No se pudo guardar el ajuste.' });
  }
});

// "Reiniciar la app" de la pantalla de error del front (components/ui/PantallaError.jsx).
// Electron (desktop/main.js) hace app.relaunch() + app.quit(): pasa por el cierre normal
// (respaldo y limpieza si limpiarAlCerrar) y vuelve a abrir. Fuera de Electron no hay a quién pedirlo.
router.post('/reiniciar', (req, res) => {
  if (!electron.disponible()) {
    return res.status(409).json({ ok: false, codigo: 'SIN_ELECTRON', mensaje: 'Solo la app instalada se puede reiniciar.' });
  }
  try {
    auditoria.registrar('app.reinicio', req.usuario.nombre, { motivo: 'pantalla_error' });
  } catch (error) {
    console.error('Auditoría del reinicio:', error.message);
  }
  res.json({ ok: true });
  // Después de responder, para que el front alcance a mostrar "Reiniciando…"
  setImmediate(() => {
    try { process.send({ type: 'app:reiniciar' }); } catch (error) { console.error('Reiniciar la app:', error.message); }
  });
});

// Abrir la app al iniciar Windows ({ activo: boolean }); responde { inicioWindows: { disponible, activo } }
router.put('/inicio-windows', async (req, res) => {
  const activo = req.body?.activo;
  if (typeof activo !== 'boolean') {
    return res.status(400).json({ error: 'El valor de inicio con Windows es inválido.' });
  }
  try {
    const estado = await inicioWindows.cambiar(activo);
    if (!estado.disponible) {
      return res.status(409).json({ error: 'El inicio con Windows solo se puede configurar en la app instalada en Windows.' });
    }
    auditoria.registrar('ajustes.inicio_windows_modificado', req.usuario.nombre, { activo: estado.activo });
    res.json({ inicioWindows: estado });
  } catch (error) {
    console.error('Error al cambiar el inicio con Windows:', error.message);
    res.status(500).json({ error: 'No se pudo cambiar el inicio con Windows.' });
  }
});

// ---- Año escolar: último día de clases y vacaciones (services/calendario_escolar.js) ----
// GET /calendario?anio=AAAA (el año actual si no viene). PUT { anio, fin, vacaciones } y
// DELETE ?anio= (volver a los valores por defecto): cualquier usuario con sesión en el PC (admin o inspector:
// las fechas cambian durante el año). Queda en el log quién lo cambió.
const anioPedido = (valor) => (valor === undefined || valor === '' ? new Date().getFullYear() : Number(valor));

const responderCalendario = (res, accion, error) => {
  if (error instanceof calendarioEscolar.ErrorCalendario) return res.status(400).json({ error: error.message });
  console.error(`Error al ${accion} el calendario escolar:`, error.message);
  return res.status(500).json({ error: `No se pudo ${accion} el calendario escolar.` });
};

router.get('/calendario', (req, res) => {
  const anio = anioPedido(req.query.anio);
  if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) return res.status(400).json({ error: 'El año no es válido.' });
  try {
    res.json({ calendario: calendarioEscolar.calendarioDelAnio(anio) });
  } catch (error) {
    responderCalendario(res, 'consultar', error);
  }
});

// Cambia el calendario con `cambiar()` y aplica el cambio a los datos guardados: los registros que
// ahora caen en vacaciones se borran (no cuentan aunque el portal los traiga) y, si unos días pasados
// dejaron de ser vacaciones, responde diasLiberados { desde, hasta } para volver a traerlos del portal.
function cambiarCalendario(anio, cambiar) {
  const anterior = calendarioEscolar.anioValido(anio) ? calendarioEscolar.calendarioDelAnio(anio) : null;
  const calendario = cambiar();
  try {
    quitarRegistrosSinClases(obtenerDbWritable());
  } catch (error) {
    // El calendario ya quedó guardado; la limpieza se vuelve a hacer al abrir la base
    console.error('Error al quitar los registros en vacaciones:', error.message);
  }
  return { calendario, diasLiberados: anterior && calendarioEscolar.diasLiberados(anio, anterior, calendario) };
}

router.put('/calendario', (req, res) => {
  const { anio, fin, vacaciones } = req.body ?? {};
  try {
    const respuesta = cambiarCalendario(anio, () => calendarioEscolar.guardarCalendario(anio, { fin, vacaciones }));
    auditoria.registrar('ajustes.calendario_modificado', req.usuario.nombre, {
      anio, fin: respuesta.calendario.fin, vacaciones: respuesta.calendario.vacaciones.length,
    });
    res.json(respuesta);
  } catch (error) {
    responderCalendario(res, 'guardar', error);
  }
});

router.delete('/calendario', (req, res) => {
  const anio = anioPedido(req.query.anio);
  try {
    const respuesta = cambiarCalendario(anio, () => calendarioEscolar.restablecer(anio));
    auditoria.registrar('ajustes.calendario_restablecido', req.usuario.nombre, { anio });
    res.json(respuesta);
  } catch (error) {
    responderCalendario(res, 'restablecer', error);
  }
});

// ---- Datos de demostración (solo admin) ----
// "Completar meses anteriores": deja pendiente solo lo de los últimos N meses (services/demo_meses.js).
// Body: { meses: 1..12, alertas: bool, casos: bool, simular: bool }. Con simular responde los conteos
// sin guardar nada. Antes de guardar se hace un respaldo de los datos propios de la app.
router.post('/demo/completar', requerirRol('admin'), (req, res) => {
  const { meses = 2, alertas = false, casos = false, simular = false } = req.body ?? {};
  if (!demo.mesesValidos(meses) || typeof alertas !== 'boolean' || typeof casos !== 'boolean'
    || typeof simular !== 'boolean') {
    return res.status(400).json({ error: `Indica cuántos meses dejar pendientes (${demo.MESES_MIN} a ${demo.MESES_MAX}).` });
  }
  try {
    const respaldo = simular ? null : respaldarAhora();
    const resultado = demo.completarMesesAnteriores(obtenerDbWritable(), {
      meses, alertas, casos, simular, usuario: req.usuario.nombre,
    });
    if (!simular) {
      try {
        auditoria.registrar('demo.meses_completados', req.usuario.nombre, resultado);
      } catch (error) {
        console.error('No se pudo registrar en la auditoría:', error.message);
      }
    }
    res.json({ ok: true, ...resultado, respaldo: respaldo?.resultado ?? null });
  } catch (error) {
    console.error('Error al completar los meses anteriores:', error.message);
    res.status(500).json({ error: 'No se pudieron completar los meses anteriores.' });
  }
});

// Deshacer: revierte todo lo que hizo "Completar meses anteriores". Body: { simular: bool }
router.post('/demo/deshacer', requerirRol('admin'), (req, res) => {
  const { simular = false } = req.body ?? {};
  if (typeof simular !== 'boolean') return res.status(400).json({ error: 'Solicitud inválida.' });
  try {
    const respaldo = simular ? null : respaldarAhora();
    const resultado = demo.deshacer(obtenerDbWritable(), { simular });
    if (!simular) {
      try {
        auditoria.registrar('demo.meses_deshechos', req.usuario.nombre, resultado);
      } catch (error) {
        console.error('No se pudo registrar en la auditoría:', error.message);
      }
    }
    res.json({ ok: true, ...resultado, respaldo: respaldo?.resultado ?? null });
  } catch (error) {
    console.error('Error al deshacer los meses completados:', error.message);
    res.status(500).json({ error: 'No se pudo deshacer.' });
  }
});

// Certificado médico de prueba de un alumno (PDF marcado "sin validez"; services/certificado_prueba.js)
router.get('/demo/certificado', requerirRol('admin'), async (req, res) => {
  const rut = typeof req.query.rut === 'string' ? req.query.rut : '';
  try {
    const datos = rut ? certificado.datosCertificado(obtenerDbWritable(), rut) : null;
    if (!datos) return res.status(404).json({ error: 'No se encontró el alumno.' });
    const buffer = await certificado.generarCertificadoPrueba(datos);
    const nombre = certificado.nombreCertificado(datos);
    const ascii = nombre.normalize('NFD').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
    try {
      auditoria.registrar('demo.certificado_generado', req.usuario.nombre, { rut: datos.rut });
    } catch (error) {
      console.error('No se pudo registrar en la auditoría:', error.message);
    }
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${ascii}"`,
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    res.send(buffer);
  } catch (error) {
    console.error('Error al generar el certificado de prueba:', error.message);
    res.status(500).json({ error: 'No se pudo generar el certificado.' });
  }
});

module.exports = router;
