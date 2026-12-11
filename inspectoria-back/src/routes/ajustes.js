const express = require('express');
const configuracion = require('../services/configuracion');
const auditoria = require('../services/auditoria_sistema');
const inicioWindows = require('../services/inicio_windows');
const { requerirRol } = require('../middleware/roles');
const { abrirDb } = require('../services/asistencia');
const demo = require('../services/demo_meses');
const { respaldarAhora } = require('../services/respaldo_programado');

const router = express.Router();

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

// ---- Datos de demostración (solo admin) ----
// "Completar meses anteriores": deja pendiente solo lo de los últimos N meses (services/demo_meses.js).
// Body: { meses: 1..12, alertas: bool, casos: bool, simular: bool }. Con simular responde los conteos
// sin guardar nada. Antes de guardar se hace un respaldo de los datos propios de la app.
let dbWritable;
const obtenerDbWritable = () => {
  if (!dbWritable) dbWritable = abrirDb();
  return dbWritable;
};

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

module.exports = router;
