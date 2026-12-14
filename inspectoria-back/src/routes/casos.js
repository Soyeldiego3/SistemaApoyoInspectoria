// Casos y citaciones (Fase 4). Todas las rutas requieren sesión (app.js).
// No hay rutas para borrar: los casos se cierran y las citaciones se cancelan (queda el historial).
const express = require('express');
const { abrirDb } = require('../services/asistencia');
const casos = require('../services/casos');
const { contenidoCarta, generarCarta, nombreCarta } = require('../services/carta_citacion');
const {
  asistenciaDelAnio, contenidoActa, contenidoFichaCaso, generarDocumentoPdf,
} = require('../services/documentos_caso');
const auditoriaSistema = require('../services/auditoria_sistema');
const agendaImpresion = require('../services/agenda_impresion');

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

function enviarPdf(res, buffer, nombre) {
  const ascii = nombre.normalize('NFD').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
    'Access-Control-Expose-Headers': 'Content-Disposition',
  });
  res.send(buffer);
}

// Ficha del caso y acta de la reunión (services/documentos_caso.js): contenido armado una vez
const contenidoDeFicha = (db, id) => {
  const caso = casos.obtenerCaso(db, id);
  return contenidoFichaCaso({ caso, asistencia: asistenciaDelAnio(db, caso.rut) });
};
const contenidoDeActa = (db, id, req) => {
  const datos = casos.datosCarta(db, id);
  return contenidoActa({ ...datos, asistencia: asistenciaDelAnio(db, datos.caso.rut), usuario: req.usuario?.nombre || null });
};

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

// Agenda para imprimir (Casos → Agenda → Exportar): ?desde&hasta (máximo 62 días) y
// vista=dias|calendario. JSON para la hoja del front y el mismo contenido en PDF
// (services/agenda_impresion.js). Van antes de /:id. null si ya respondió 400.
const FECHA_OK = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS_AGENDA = 62;
function parametrosAgenda(req, res) {
  const { desde, hasta, vista = 'dias' } = req.query;
  if (!FECHA_OK.test(String(desde)) || !FECHA_OK.test(String(hasta)) || desde > hasta
    || Number.isNaN(Date.parse(desde)) || Number.isNaN(Date.parse(hasta))) {
    res.status(400).json({ error: 'El período indicado no es válido.' });
    return null;
  }
  if ((Date.parse(hasta) - Date.parse(desde)) / 86400000 > MAX_DIAS_AGENDA) {
    res.status(400).json({ error: 'El período es demasiado largo: la agenda se imprime de a dos meses como máximo.' });
    return null;
  }
  if (!agendaImpresion.VISTAS.includes(vista)) {
    res.status(400).json({ error: 'Elige si imprimir la agenda por días o como calendario.' });
    return null;
  }
  return { desde, hasta, vista };
}

router.get('/agenda/impresion', (req, res) => {
  const parametros = parametrosAgenda(req, res);
  if (!parametros) return undefined;
  try {
    return res.json(agendaImpresion.datosAgenda(obtenerDbWritable(), parametros));
  } catch (error) {
    return responderError(res, error, 'No se pudo preparar la agenda');
  }
});

router.get('/agenda.pdf', async (req, res) => {
  const parametros = parametrosAgenda(req, res);
  if (!parametros) return undefined;
  try {
    const datos = agendaImpresion.datosAgenda(obtenerDbWritable(), parametros);
    return enviarPdf(res, await agendaImpresion.generarAgendaPdf(datos), datos.nombreArchivo);
  } catch (error) {
    return responderError(res, error, 'No se pudo generar la agenda en PDF');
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

// Acta de la reunión de una citación (agendada: para llenar a mano; realizada: con lo guardado)
router.get('/citaciones/:id/acta/contenido', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    res.json({ contenido: contenidoDeActa(obtenerDbWritable(), id, req) });
  } catch (error) {
    responderError(res, error, 'No se pudo preparar el acta');
  }
});

router.get('/citaciones/:id/acta.pdf', async (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    const contenido = contenidoDeActa(obtenerDbWritable(), id, req);
    enviarPdf(res, await generarDocumentoPdf(contenido), contenido.nombreArchivo);
  } catch (error) {
    responderError(res, error, 'No se pudo generar el acta');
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

// Ficha del caso para archivar (datos, asistencia del año, citaciones y cierre)
router.get('/:id/ficha/contenido', (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    res.json({ contenido: contenidoDeFicha(obtenerDbWritable(), id) });
  } catch (error) {
    responderError(res, error, 'No se pudo preparar la ficha del caso');
  }
});

router.get('/:id/ficha.pdf', async (req, res) => {
  const id = idDe(req.params.id);
  if (!id) return idInvalido(res);
  try {
    const contenido = contenidoDeFicha(obtenerDbWritable(), id);
    enviarPdf(res, await generarDocumentoPdf(contenido), contenido.nombreArchivo);
  } catch (error) {
    responderError(res, error, 'No se pudo generar la ficha del caso');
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
