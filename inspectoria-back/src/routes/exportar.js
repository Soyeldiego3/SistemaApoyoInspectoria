// Exportar datos: GET /api/exportar?documento=asistencia|asistenciaMensual|atrasos|master&curso=&formato=excel|pdf&desde=&hasta=
// Vista previa de un Excel o ZIP: GET /api/exportar/vista (mismos parámetros + archivo=N del ZIP)
const express = require('express');
const db = require('../db/conexion');
const { ErrorRegistro } = require('../services/registroMaster');
const { exportarDocumento, vistaPdf, DOCUMENTOS } = require('../services/exportar');
const { vistaDeArchivo } = require('../services/vista_previa');

const router = express.Router();
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function enviarArchivo(res, { buffer, nombreArchivo, tipo, advertencias = [] }) {
  const ascii = nombreArchivo.normalize('NFD').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
  res.set({
    'Content-Type': tipo,
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombreArchivo)}`,
    'Access-Control-Expose-Headers': 'Content-Disposition, X-Advertencias',
  });
  if (advertencias.length) res.set('X-Advertencias', encodeURIComponent(JSON.stringify(advertencias)));
  res.send(buffer);
}

// Valida los parámetros de la exportación: { error } o { documento, curso, formato, desde, hasta }
function leerParametros(query) {
  const { documento, formato = 'excel' } = query;
  const curso = typeof query.curso === 'string' ? query.curso.trim() : '';
  const desde = query.desde || '';
  const hasta = query.hasta || '';
  if (!Object.hasOwn(DOCUMENTOS, documento)) return { error: 'Elige qué documento exportar.' };
  if (!['excel', 'pdf'].includes(formato)) return { error: 'El formato debe ser Excel o PDF.' };
  if (curso.length > 40) return { error: 'Curso no válido.' };
  if ((desde && !FECHA.test(desde)) || (hasta && !FECHA.test(hasta)) || (desde && hasta && desde > hasta)) {
    return { error: 'El período no es válido.' };
  }
  return { documento, curso, formato, desde, hasta };
}

function responderError(res, error) {
  if (error instanceof ErrorRegistro) return res.status(error.status).json({ error: error.message });
  console.error('Error al exportar:', error);
  return res.status(500).json({ error: 'No se pudo generar el archivo.' });
}

router.get('/', async (req, res) => {
  const parametros = leerParametros(req.query);
  if (parametros.error) return res.status(400).json({ error: parametros.error });
  try {
    const archivo = await exportarDocumento(db, parametros);
    enviarArchivo(res, archivo);
  } catch (error) {
    responderError(res, error);
  }
});

// Vista previa (solo lectura). Excel o ZIP: genera el mismo archivo y lo devuelve como hojas de
// texto. PDF: las mismas tablas del PDF como datos (el front las muestra sobre una hoja, como la ficha).
router.get('/vista', async (req, res) => {
  const parametros = leerParametros(req.query);
  if (parametros.error) return res.status(400).json({ error: parametros.error });
  if (parametros.formato === 'pdf') {
    try {
      return res.json({ advertencias: [], ...vistaPdf(db, parametros) });
    } catch (error) {
      return responderError(res, error);
    }
  }
  const indice = /^\d{1,3}$/.test(String(req.query.archivo ?? '')) ? Number(req.query.archivo) : 0;
  try {
    const archivo = await exportarDocumento(db, parametros);
    const vista = await vistaDeArchivo(archivo, indice);
    res.json({ nombreArchivo: archivo.nombreArchivo, advertencias: archivo.advertencias || [], ...vista });
  } catch (error) {
    responderError(res, error);
  }
});

module.exports = router;
