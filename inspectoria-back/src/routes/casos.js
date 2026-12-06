// Casos y citaciones (Fase 4). Todas las rutas requieren sesión (app.js).
// No hay rutas para borrar: los casos se cierran y las citaciones se cancelan (queda el historial).
const express = require('express');
const { abrirDb } = require('../services/asistencia');
const casos = require('../services/casos');
const { contenidoCarta, generarCarta, nombreCarta } = require('../services/carta_citacion');
const auditoriaSistema = require('../services/auditoria_sistema');

const router = express.Router();
let dbWritable;

function obtenerDbWritable() {
  if (!dbWritable) dbWritable = abrirDb();
  return dbWritable;
}

// Errores de validación (400/404/409) con su mensaje; el resto, mensaje genérico
function responderError(res, error, mensaje) {
  if (error instanceof casos.ErrorCaso) return res.status(error.status).json({ error: error.message });
  console.error(`${mensaje}:`, error.message);
  return res.status(500).json({ error: `${mensaje}.` });
}

function registrar(evento, req, detalle) {
  try {
    auditoriaSistema.registrar(evento, req.usuario?.nombre, detalle);
  } catch (error) {
    console.error('No se pudo registrar el evento de casos:', error.message);
  }
}

// Id numérico de la URL, o null si no es válido
const idDe = (valor) => (/^\d{1,9}$/.test(String(valor)) ? Number(valor) : null);
const idInvalido = (res) => res.status(400).json({ error: 'Identificador no válido.' });

router.get('/', (req, res) => {
  try {
    res.json({ casos: casos.listarCasos(obtenerDbWritable(), req.query) });
  } catch (error) {
    responderError(res, error, 'No se pudieron cargar los casos');
  }
});

router.get('/agenda', (req, res) => {
  try {
    res.json(casos.agenda(obtenerDbWritable(), req.query));
  } catch (error) {
    responderError(res, error, 'No se pudo cargar la agenda');
  }
});

router.post('/', (req, res) => {
  try {
    const db = obtenerDbWritable();
    const id = casos.crearCaso(db, req.body ?? {}, req.usuario?.nombre || null);
    registrar('casos.abierto', req, { id_caso: id, motivo: req.body?.motivo });
    res.status(201).json({ caso: casos.obtenerCaso(db, id) });
  } catch (error) {
    responderError(res, error, 'No se pudo abrir el caso');
  }
});

// Contenido de la carta (párrafos con tramos en negrita): la app lo muestra como hoja, lo imprime,
// lo copia y arma el correo. Es el mismo contenido que dibuja el PDF.
router.get('/citaciones/:id/contenido', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    const datos = casos.datosCarta(obtenerDbWritable(), id);
    res.json({ contenido: contenidoCarta({ ...datos, inspector: req.usuario?.nombre || null }) });
  } catch (error) {
    responderError(res, error, 'No se pudo preparar la carta');
  }
});

// Carta en PDF de una citación (descarga)
router.get('/citaciones/:id/carta', async (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    const datos = casos.datosCarta(obtenerDbWritable(), id);
    const buffer = await generarCarta({ ...datos, inspector: req.usuario?.nombre || null });
    const nombre = nombreCarta(datos);
    const ascii = nombre.normalize('NFD').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    res.send(buffer);
  } catch (error) {
    responderError(res, error, 'No se pudo generar la carta');
  }
});

router.put('/citaciones/:id', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    const caso = casos.actualizarCitacion(obtenerDbWritable(), id, req.body ?? {});
    registrar('casos.reunion', req, { id_citacion: id, estado: req.body?.estado });
    res.json({ caso });
  } catch (error) {
    responderError(res, error, 'No se pudo guardar el resultado de la citación');
  }
});

router.get('/:id', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    res.json({ caso: casos.obtenerCaso(obtenerDbWritable(), id) });
  } catch (error) {
    responderError(res, error, 'No se pudo cargar el caso');
  }
});

router.put('/:id', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    const caso = casos.actualizarCaso(obtenerDbWritable(), id, req.body ?? {});
    if (req.body?.estado === 'cerrado') registrar('casos.cerrado', req, { id_caso: id });
    if (req.body?.estado === 'abierto') registrar('casos.reabierto', req, { id_caso: id });
    res.json({ caso });
  } catch (error) {
    responderError(res, error, 'No se pudo actualizar el caso');
  }
});

router.post('/:id/citaciones', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    const db = obtenerDbWritable();
    const idCitacion = casos.crearCitacion(db, id, req.body ?? {}, req.usuario?.nombre || null);
    registrar('casos.citacion', req, { id_caso: id, id_citacion: idCitacion });
    res.status(201).json({ idCitacion, caso: casos.obtenerCaso(db, id) });
  } catch (error) {
    responderError(res, error, 'No se pudo crear la citación');
  }
});

module.exports = router;
