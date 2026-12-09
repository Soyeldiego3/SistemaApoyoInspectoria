// Bitácora del alumno (services/bitacora.js). Todas las rutas requieren sesión (app.js).
// GET /:rut → línea de tiempo · POST /:rut → nueva entrada · PUT/DELETE /entradas/:id
const express = require('express');
const { abrirDb } = require('../services/asistencia');
const bitacora = require('../services/bitacora');
const auditoriaSistema = require('../services/auditoria_sistema');

const router = express.Router();
let dbWritable;

function obtenerDbWritable() {
  if (!dbWritable) dbWritable = abrirDb();
  return dbWritable;
}

// Errores de validación o permiso (400/403/404) con su mensaje; el resto, mensaje genérico
function responderError(res, error, mensaje) {
  if (error instanceof bitacora.ErrorBitacora) return res.status(error.status).json({ error: error.message });
  console.error(`${mensaje}:`, error.message);
  return res.status(500).json({ error: `${mensaje}.` });
}

// En el registro de auditoría va qué se hizo y sobre qué entrada, no el texto (puede ser sensible)
function registrar(evento, req, detalle) {
  try {
    auditoriaSistema.registrar(evento, req.usuario?.nombre, detalle);
  } catch (error) {
    console.error('No se pudo registrar el evento de la bitácora:', error.message);
  }
}

const idDe = (valor) => (/^\d{1,9}$/.test(String(valor)) ? Number(valor) : null);

router.get('/:rut', (req, res) => {
  try {
    res.json({ linea: bitacora.lineaDeTiempo(obtenerDbWritable(), req.params.rut, req.usuario) });
  } catch (error) {
    responderError(res, error, 'No se pudo cargar la bitácora');
  }
});

router.post('/:rut', (req, res) => {
  try {
    const entrada = bitacora.crearEntrada(obtenerDbWritable(), req.params.rut, req.body ?? {}, req.usuario);
    registrar('bitacora.entrada_creada', req, { id: entrada.id_bitacora, rut: entrada.rut, tipo: entrada.tipo });
    res.status(201).json({ entrada });
  } catch (error) {
    responderError(res, error, 'No se pudo guardar la entrada');
  }
});

router.put('/entradas/:id', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return res.status(400).json({ error: 'Identificador no válido.' });
  try {
    const entrada = bitacora.editarEntrada(obtenerDbWritable(), id, req.body ?? {}, req.usuario);
    registrar('bitacora.entrada_editada', req, { id, rut: entrada.rut });
    res.json({ entrada });
  } catch (error) {
    responderError(res, error, 'No se pudo editar la entrada');
  }
});

router.delete('/entradas/:id', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return res.status(400).json({ error: 'Identificador no válido.' });
  try {
    const entrada = bitacora.eliminarEntrada(obtenerDbWritable(), id, req.usuario);
    registrar('bitacora.entrada_eliminada', req, { id, rut: entrada.rut, tipo: entrada.tipo });
    res.json({ ok: true });
  } catch (error) {
    responderError(res, error, 'No se pudo borrar la entrada');
  }
});

module.exports = router;
