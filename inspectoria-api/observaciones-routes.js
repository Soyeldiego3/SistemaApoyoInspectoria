// Observaciones del libro de clases (anotaciones, citaciones, entrevistas): rutas /api/observaciones.
// Se montan después de requiereSesion, así que todas exigen sesión. No tocan la asistencia.
const express = require('express');
const { SQL_OBSERVACIONES, TIPOS_OBS, ETAPAS_OBS, ISO, bad, weekday } = require('./generador');

// Fecha y hora de Chile continental: 'AAAA-MM-DD HH:MM:SS'.
const ahoraChile = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Santiago', hour12: false });

function createObservacionesRouter(db) {
  db.exec(SQL_OBSERVACIONES);
  const router = express.Router();

  const enviarError = (res, error) => {
    const status = error.statusCode || 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? 'Error interno del servidor.' : error.message });
  };
  const texto = (valor, campo, max) => {
    const t = String(valor ?? '').trim();
    if (!t) throw bad(`Falta ${campo}.`);
    if (t.length > max) throw bad(`${campo[0].toUpperCase()}${campo.slice(1)} es demasiado larga (máximo ${max} caracteres).`);
    return t;
  };

  // Valida el cuerpo de un alta o edición y devuelve los valores listos para guardar.
  const datos = body => {
    const b = body || {};
    const alumno = db.prepare('SELECT id FROM alumnos WHERE rut = ?').get(String(b.rut ?? '').trim());
    if (!alumno) throw bad('Alumno no válido.');
    const fecha = String(b.fecha ?? '');
    if (!ISO.test(fecha)) throw bad('Fecha de observación no válida.');
    const w = weekday(fecha);
    if (w === 0 || w === 6 || db.prepare('SELECT 1 FROM feriados WHERE fecha = ?').get(fecha)) throw bad('La fecha de la observación no es un día de clases (fin de semana, feriado o vacaciones).');
    if (fecha > ahoraChile().slice(0, 10)) throw bad('La fecha de la observación no puede ser futura.');
    if (!TIPOS_OBS.includes(b.tipo)) throw bad('Tipo de observación no válido.');
    const etapa = b.etapa || 'Ingreso';
    if (!ETAPAS_OBS.includes(etapa)) throw bad('Etapa no válida.');
    return {
      alumno_id: alumno.id, fecha,
      ingresada_por: texto(b.ingresada_por, 'quién la ingresa', 120),
      asignatura: texto(b.asignatura, 'la asignatura', 120),
      tipo: b.tipo,
      observacion: texto(b.observacion, 'la observación', 4000),
      etapa, revisado: b.revisado ? 1 : 0
    };
  };
  const idValido = valor => {
    const id = Number(valor);
    if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM observaciones WHERE id = ?').get(id)) throw Object.assign(new Error('No se encontró la observación.'), { statusCode: 404 });
    return id;
  };

  router.get('/', (req, res) => {
    try {
      res.json(db.prepare(`SELECT o.id, a.rut, a.apellidos || ', ' || a.nombres AS alumno, c.nombre AS curso, o.fecha, o.fecha_ingreso,
          o.ingresada_por, o.asignatura, o.tipo, o.observacion, o.etapa, o.revisado
        FROM observaciones o JOIN alumnos a ON a.id = o.alumno_id JOIN cursos c ON c.id = a.curso_id
        ORDER BY o.fecha_ingreso DESC, o.id DESC`).all());
    } catch (error) { enviarError(res, error); }
  });

  router.post('/', (req, res) => {
    try {
      const d = datos(req.body);
      const r = db.prepare(`INSERT INTO observaciones (alumno_id, fecha, fecha_ingreso, ingresada_por, asignatura, tipo, observacion, etapa, revisado)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(d.alumno_id, d.fecha, ahoraChile(), d.ingresada_por, d.asignatura, d.tipo, d.observacion, d.etapa, d.revisado);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (error) { enviarError(res, error); }
  });

  // Marca una o varias como revisadas: { ids: [..], revisado: true|false }.
  router.patch('/revisado', (req, res) => {
    try {
      const ids = (Array.isArray(req.body && req.body.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger);
      if (!ids.length) throw bad('Indica al menos una observación.');
      const r = db.prepare(`UPDATE observaciones SET revisado = ? WHERE id IN (${ids.map(() => '?').join(', ')})`).run(req.body.revisado ? 1 : 0, ...ids);
      res.json({ cambiadas: Number(r.changes) });
    } catch (error) { enviarError(res, error); }
  });

  // Edita una observación (la fecha de ingreso no cambia).
  router.put('/:id', (req, res) => {
    try {
      const id = idValido(req.params.id);
      const d = datos(req.body);
      db.prepare(`UPDATE observaciones SET alumno_id = ?, fecha = ?, ingresada_por = ?, asignatura = ?, tipo = ?, observacion = ?, etapa = ?, revisado = ?
        WHERE id = ?`).run(d.alumno_id, d.fecha, d.ingresada_por, d.asignatura, d.tipo, d.observacion, d.etapa, d.revisado, id);
      res.json({ id });
    } catch (error) { enviarError(res, error); }
  });

  router.delete('/:id', (req, res) => {
    try {
      const id = idValido(req.params.id);
      db.prepare('DELETE FROM observaciones WHERE id = ?').run(id);
      res.status(204).end();
    } catch (error) { enviarError(res, error); }
  });

  return router;
}

module.exports = { createObservacionesRouter };
