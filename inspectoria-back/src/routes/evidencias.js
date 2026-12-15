// Evidencia del justificativo: documentos adjuntos (foto o PDF del certificado, captura de un
// correo…). Montado en /api/evidencias con sesión (PC y teléfono).
//
//   POST   /leer                  archivo crudo → { mime, datos } (OCR local; no guarda nada)
//   POST   /leer-acta?citacion    foto del acta de una reunión → { datos: { acuerdos, compromiso, revisarEl }, avisos } (OCR local; no guarda nada)
//   POST   /citacion/:id          guarda la foto del acta firmada de esa citación (una por citación; reemplaza a la anterior)
//   GET    /alumno/:rut           lista de documentos del alumno (sin el archivo)
//   POST   /alumno/:rut           archivo crudo + ?desde&hasta&tipo&aplicaA&medicoNombre&medicoRut → 201
//   GET    /:id/archivo           el archivo descifrado (queda registrado quién lo vio)
//   DELETE /:id                   borra el documento y su archivo
//
// El archivo se guarda cifrado (AES-256-GCM, secreto del equipo) en DATA_DIR/evidencias/.
// No va en los respaldos y sobrevive a la limpieza al cerrar (services/limpieza.js).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const db = require('../db/conexion');
const { DATA_DIR } = require('../db/ruta');
const { abrirDb, normalizarRut } = require('../services/asistencia');
const { SIN_JUSTIFICAR, sinTildes } = require('../services/justificativos');
const { cifrar, descifrar } = require('../services/cifrado');
const { obtenerSecreto } = require('../services/secreto');
const auditoriaSistema = require('../services/auditoria_sistema');
const ocr = require('../services/evidencia_ocr');
const { leerActa } = require('../services/acta_ocr');

const router = express.Router();
const CARPETA = path.join(DATA_DIR, 'evidencias');
const ETIQUETA = 'evidencia';
const MAX_BYTES = 10 * 1024 * 1024;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const APLICA_A = ['inasistencia', 'atraso'];
const TIPO_ACTA = 'ACTA DE REUNIÓN';
const EXTENSIONES = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf',
};
// Encabezado del archivo cifrado: MAGIA | salt(16) | iv(12) | tag(16) | datos
const MAGIA = Buffer.from('INSPEV1');

const archivoCrudo = express.raw({ type: () => true, limit: MAX_BYTES });

let dbWritable;
function obtenerDbWritable() {
  if (!dbWritable) dbWritable = abrirDb();
  return dbWritable;
}

function registrar(evento, usuario, detalle) {
  try {
    auditoriaSistema.registrar(evento, usuario, detalle);
  } catch (error) {
    console.error(`No se pudo registrar ${evento}:`, error.message);
  }
}

// Archivo recibido y su tipo real (por sus primeros bytes). Responde 400/413 si no sirve.
function archivoRecibido(req, res) {
  const buffer = req.body;
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    res.status(400).json({ ok: false, codigo: 'SIN_ARCHIVO', mensaje: 'No se recibió ningún archivo.' });
    return null;
  }
  const mime = ocr.tipoArchivo(buffer);
  if (!mime) {
    res.status(400).json({
      ok: false, codigo: 'TIPO_NO_PERMITIDO', mensaje: 'Solo se aceptan fotos (JPG, PNG o WebP) y documentos PDF.',
    });
    return null;
  }
  return { buffer, mime };
}

// Nombre original del archivo (cabecera X-Nombre-Archivo, en encodeURIComponent): solo para mostrarlo
function nombreArchivo(req, mime) {
  let nombre = '';
  try {
    nombre = decodeURIComponent(String(req.get('x-nombre-archivo') || ''));
  } catch { /* nombre mal codificado: se usa el genérico */ }
  nombre = path.basename(nombre.replace(/\\/g, '/'))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .trim()
    .slice(0, 120);
  return nombre || `documento${EXTENSIONES[mime]}`;
}

function rutaArchivo(archivo) {
  // archivo siempre es '<uuid>.bin' generado aquí; se valida igual por si la BD fue alterada
  if (!/^[0-9a-f-]{36}\.bin$/.test(archivo)) throw new Error('Nombre de archivo de evidencia inválido.');
  return path.join(CARPETA, archivo);
}

function escribirCifrado(archivo, buffer) {
  const { salt, iv, tag, data } = cifrar(buffer, obtenerSecreto(), ETIQUETA);
  fs.mkdirSync(CARPETA, { recursive: true });
  fs.writeFileSync(rutaArchivo(archivo), Buffer.concat([
    MAGIA, Buffer.from(salt, 'base64'), Buffer.from(iv, 'base64'), Buffer.from(tag, 'base64'), Buffer.from(data, 'base64'),
  ]), { mode: 0o600, flag: 'wx' });
}

function leerCifrado(archivo) {
  const contenido = fs.readFileSync(rutaArchivo(archivo));
  if (!contenido.subarray(0, MAGIA.length).equals(MAGIA)) throw new Error('Archivo de evidencia desconocido.');
  let i = MAGIA.length;
  const tomar = (n) => {
    const parte = n ? contenido.subarray(i, i + n) : contenido.subarray(i);
    i += parte.length;
    return parte.toString('base64');
  };
  const registro = { salt: tomar(16), iv: tomar(12), tag: tomar(16) };
  registro.data = tomar();
  return descifrar(registro, obtenerSecreto(), ETIQUETA);
}

// Sobrescribe antes de borrar, para que el contenido no quede recuperable en el disco
function borrarArchivo(archivo) {
  const ruta = rutaArchivo(archivo);
  try {
    const { size } = fs.statSync(ruta);
    fs.writeFileSync(ruta, crypto.randomBytes(size));
  } catch { /* si no existe, no hay nada que sobrescribir */ }
  fs.rmSync(ruta, { force: true });
}

const COLUMNAS = `id_evidencia AS id, rut_alumno AS rut, fecha_inicio AS desde, fecha_fin AS hasta,
  aplica_a AS aplicaA, tipo_documento AS tipo, nombre_archivo AS nombre, mime, tamano,
  medico_nombre AS medicoNombre, medico_rut AS medicoRut, creado_en AS creadoEn, creado_por AS creadoPor,
  id_citacion AS idCitacion`;

// ---------------------------------------------------------------------------------------------

router.post('/leer', archivoCrudo, async (req, res) => {
  const archivo = archivoRecibido(req, res);
  if (!archivo) return;
  const rutAlumno = typeof req.query.rut === 'string' ? req.query.rut : undefined;
  try {
    const inicio = Date.now();
    const texto = await ocr.leerTexto(archivo.buffer, archivo.mime);
    const datos = ocr.extraerDatos(texto, { rutAlumno });
    res.json({ ok: true, mime: archivo.mime, datos, duracionMs: Date.now() - inicio });
  } catch (error) {
    console.error('Error al leer el documento:', error.message);
    res.status(500).json({ ok: false, codigo: 'LECTURA_FALLIDA', mensaje: 'No se pudo leer el documento; completa los datos a mano.' });
  }
});

// Citación (con el RUT y el nombre que guardó su caso) o null; id inválido → null
function citacionDe(valor) {
  const id = Number(valor);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  return obtenerDbWritable().prepare(`SELECT ci.id_citacion, ci.fecha, c.rut, c.nombres, c.apellidos
    FROM citacion ci JOIN caso c ON c.id_caso = ci.id_caso WHERE ci.id_citacion = ?`).get(id) || null;
}

router.post('/leer-acta', archivoCrudo, async (req, res) => {
  const archivo = archivoRecibido(req, res);
  if (!archivo) return;
  const citacion = citacionDe(req.query.citacion);
  try {
    const inicio = Date.now();
    const { datos, avisos } = await leerActa(archivo.buffer, archivo.mime, { fechaCitacion: citacion?.fecha });
    res.json({ ok: true, mime: archivo.mime, datos, avisos, duracionMs: Date.now() - inicio });
  } catch (error) {
    console.error('Error al leer el acta:', error.message);
    res.status(500).json({ ok: false, codigo: 'LECTURA_FALLIDA', mensaje: 'No se pudo leer el acta; completa el resultado a mano.' });
  }
});

router.post('/citacion/:id', archivoCrudo, (req, res) => {
  const citacion = citacionDe(req.params.id);
  if (!citacion) return res.status(404).json({ error: 'No se encontró la citación.' });
  const archivo = archivoRecibido(req, res);
  if (!archivo) return;
  try {
    const dbw = obtenerDbWritable();
    const sha256 = crypto.createHash('sha256').update(archivo.buffer).digest('hex');
    const anteriores = dbw.prepare('SELECT id_evidencia, archivo, sha256 FROM evidencia WHERE id_citacion = ?').all(citacion.id_citacion);
    const repetida = anteriores.find((a) => a.sha256 === sha256);
    if (repetida) {
      const evidencia = dbw.prepare(`SELECT ${COLUMNAS} FROM evidencia WHERE id_evidencia = ?`).get(repetida.id_evidencia);
      return res.json({ ok: true, evidencia, repetido: true });
    }

    const nombreBin = `${crypto.randomUUID()}.bin`;
    escribirCifrado(nombreBin, archivo.buffer);
    let id;
    try {
      // El alumno puede haber salido de la base con la limpieza al cerrar (el caso guarda su nombre): se
      // vuelve a crear para ligarle el acta, y con ella la limpieza ya no lo borra.
      dbw.prepare('INSERT OR IGNORE INTO alumno (rut, nombres, apellidos) VALUES (?, ?, ?)')
        .run(citacion.rut, citacion.nombres, citacion.apellidos);
      ({ lastInsertRowid: id } = dbw.prepare(`INSERT INTO evidencia
        (rut_alumno, fecha_inicio, fecha_fin, aplica_a, tipo_documento, nombre_archivo, mime, tamano,
         sha256, archivo, medico_nombre, medico_rut, creado_en, creado_por, id_citacion)
        VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`).run(
        citacion.rut, citacion.fecha, citacion.fecha, TIPO_ACTA, nombreArchivo(req, archivo.mime), archivo.mime,
        archivo.buffer.length, sha256, nombreBin, new Date().toISOString(), req.usuario?.nombre ?? null, citacion.id_citacion,
      ));
    } catch (error) {
      borrarArchivo(nombreBin);
      throw error;
    }
    id = Number(id);
    // Un acta por citación: la nueva reemplaza a la anterior
    for (const anterior of anteriores) {
      dbw.prepare('DELETE FROM evidencia WHERE id_evidencia = ?').run(anterior.id_evidencia);
      borrarArchivo(anterior.archivo);
    }
    registrar('evidencia.subida', req.usuario?.nombre, {
      id, rut: citacion.rut, citacion: citacion.id_citacion, mime: archivo.mime, tamano: archivo.buffer.length,
    });
    const evidencia = dbw.prepare(`SELECT ${COLUMNAS} FROM evidencia WHERE id_evidencia = ?`).get(id);
    res.status(201).json({ ok: true, evidencia });
  } catch (error) {
    console.error('Error al guardar el acta:', error.message);
    res.status(500).json({ error: 'No se pudo guardar el acta.' });
  }
});

router.get('/alumno/:rut', (req, res) => {
  try {
    const evidencias = db.prepare(`SELECT ${COLUMNAS} FROM evidencia WHERE rut_alumno = ?
      ORDER BY fecha_inicio DESC, id_evidencia DESC`).all(normalizarRut(req.params.rut));
    res.json({ evidencias });
  } catch (error) {
    console.error('Error al listar documentos:', error.message);
    res.status(500).json({ error: 'No se pudieron cargar los documentos adjuntos.' });
  }
});

router.post('/alumno/:rut', archivoCrudo, (req, res) => {
  const {
    desde, hasta, tipo, aplicaA, medicoNombre, medicoRut,
  } = req.query;
  if (!FECHA.test(desde) || !FECHA.test(hasta) || hasta < desde) {
    return res.status(400).json({ error: 'El rango de fechas del documento no es válido.' });
  }
  if (typeof tipo !== 'string' || !tipo.trim() || tipo.length > 100 || sinTildes(tipo) === sinTildes(SIN_JUSTIFICAR)) {
    return res.status(400).json({ error: 'El tipo de justificativo del documento no es válido.' });
  }
  if (aplicaA !== undefined && aplicaA !== '' && !APLICA_A.includes(aplicaA)) {
    return res.status(400).json({ error: 'El documento debe aplicar a inasistencias o atrasos.' });
  }
  if (medicoNombre !== undefined && (typeof medicoNombre !== 'string' || medicoNombre.length > 80)) {
    return res.status(400).json({ error: 'El nombre del médico no es válido.' });
  }
  const rutMedico = typeof medicoRut === 'string' && medicoRut.trim() ? ocr.rutValido(medicoRut) : null;
  if (typeof medicoRut === 'string' && medicoRut.trim() && !rutMedico) {
    return res.status(400).json({ error: 'El RUT del médico no es válido.' });
  }
  const archivo = archivoRecibido(req, res);
  if (!archivo) return;

  try {
    const rut = normalizarRut(req.params.rut);
    if (!db.prepare('SELECT 1 FROM alumno WHERE rut = ?').get(rut)) {
      return res.status(404).json({ error: 'No se encontró el alumno.' });
    }
    const dbw = obtenerDbWritable();
    const sha256 = crypto.createHash('sha256').update(archivo.buffer).digest('hex');
    // El mismo archivo para el mismo alumno no se guarda dos veces
    const repetido = dbw.prepare(`SELECT ${COLUMNAS} FROM evidencia WHERE rut_alumno = ? AND sha256 = ?`).get(rut, sha256);
    if (repetido) return res.json({ ok: true, evidencia: repetido, repetido: true });

    const nombreBin = `${crypto.randomUUID()}.bin`;
    escribirCifrado(nombreBin, archivo.buffer);
    let id;
    try {
      ({ lastInsertRowid: id } = dbw.prepare(`INSERT INTO evidencia
        (rut_alumno, fecha_inicio, fecha_fin, aplica_a, tipo_documento, nombre_archivo, mime, tamano,
         sha256, archivo, medico_nombre, medico_rut, creado_en, creado_por)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        rut, desde, hasta, aplicaA || null, tipo.trim(), nombreArchivo(req, archivo.mime), archivo.mime,
        archivo.buffer.length, sha256, nombreBin, medicoNombre?.trim() || null, rutMedico,
        new Date().toISOString(), req.usuario?.nombre ?? null,
      ));
    } catch (error) {
      borrarArchivo(nombreBin);
      throw error;
    }
    id = Number(id);
    registrar('evidencia.subida', req.usuario?.nombre, {
      id, rut, desde, hasta, mime: archivo.mime, tamano: archivo.buffer.length,
    });
    const evidencia = dbw.prepare(`SELECT ${COLUMNAS} FROM evidencia WHERE id_evidencia = ?`).get(id);
    res.status(201).json({ ok: true, evidencia });
  } catch (error) {
    console.error('Error al guardar el documento:', error.message);
    res.status(500).json({ error: 'No se pudo guardar el documento.' });
  }
});

router.get('/:id/archivo', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Documento inválido.' });
  try {
    const fila = db.prepare('SELECT rut_alumno, nombre_archivo, mime, archivo FROM evidencia WHERE id_evidencia = ?').get(id);
    if (!fila) return res.status(404).json({ error: 'No se encontró el documento.' });
    const contenido = leerCifrado(fila.archivo);
    registrar('evidencia.vista', req.usuario?.nombre, { id, rut: fila.rut_alumno });
    const ascii = fila.nombre_archivo.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    res.set({
      'Content-Type': fila.mime,
      'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fila.nombre_archivo)}`,
      'Cache-Control': 'no-store',
    });
    res.send(contenido);
  } catch (error) {
    console.error('Error al abrir el documento:', error.message);
    res.status(500).json({ error: 'No se pudo abrir el documento.' });
  }
});

router.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Documento inválido.' });
  try {
    const dbw = obtenerDbWritable();
    const fila = dbw.prepare('SELECT rut_alumno, archivo FROM evidencia WHERE id_evidencia = ?').get(id);
    if (!fila) return res.status(404).json({ error: 'No se encontró el documento.' });
    dbw.prepare('DELETE FROM evidencia WHERE id_evidencia = ?').run(id);
    borrarArchivo(fila.archivo);
    registrar('evidencia.eliminada', req.usuario?.nombre, { id, rut: fila.rut_alumno });
    res.json({ ok: true });
  } catch (error) {
    console.error('Error al eliminar el documento:', error.message);
    res.status(500).json({ error: 'No se pudo eliminar el documento.' });
  }
});

module.exports = router;
module.exports.CARPETA = CARPETA;
