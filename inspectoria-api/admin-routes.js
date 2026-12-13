const express = require('express');
const { createGenerador, ACT, ISO, bad, checkRange, weekday, sumarDias } = require('./generador');

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function quoteIdentifier(identifier) {
  return `"${identifier.replace(/"/g, '""')}"`;
}

function createAdminRouter(db) {
  const router = express.Router();
  const gen = createGenerador(db);
  const tx = gen.tx;

  const tableNames = () => db.prepare(`
    SELECT name
    FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all().map(row => row.name);

  const getTable = name => {
    if (typeof name !== 'string' || !IDENTIFIER.test(name) || !tableNames().includes(name)) {
      const error = new Error('Tabla no válida.');
      error.statusCode = 400;
      throw error;
    }
    return name;
  };

  const getSchema = table => {
    const quoted = quoteIdentifier(table);
    const columns = db.prepare(`PRAGMA table_info(${quoted})`).all();
    const foreignKeys = db.prepare(`PRAGMA foreign_key_list(${quoted})`).all();
    return {
      columns,
      foreignKeys,
      primaryKey: columns.filter(column => column.pk > 0).sort((a, b) => a.pk - b.pk).map(column => column.name)
    };
  };

  const getColumn = (table, name) => {
    const { columns } = getSchema(table);
    const column = columns.find(item => item.name === name);
    if (!column) {
      const error = new Error('Columna no válida.');
      error.statusCode = 400;
      throw error;
    }
    return column;
  };

  const sendError = (res, error) => {
    const status = error.statusCode || 500;
    res.status(status).json({ error: status === 500 ? 'Error interno del servidor.' : error.message });
  };

  router.get('/tablas', (req, res) => {
    try {
      const result = tableNames().map(name => ({
        name,
        count: db.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(name)}`).get().count
      }));
      res.json(result);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get('/tablas/:tabla/esquema', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      res.json({ table, ...getSchema(table) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get('/tablas/:tabla', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      const { columns } = getSchema(table);
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const order = typeof req.query.orden === 'string' && req.query.orden
        ? req.query.orden
        : (columns[0] && columns[0].name);
      const direction = String(req.query.dir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';

      if (order && !columns.some(column => column.name === order)) {
        const error = new Error('Orden no válido.');
        error.statusCode = 400;
        throw error;
      }

      const conditions = [];
      const params = [];
      if (q) {
        conditions.push(`(${columns.map(column => `CAST(${quoteIdentifier(column.name)} AS TEXT) LIKE ?`).join(' OR ')})`);
        params.push(...columns.map(() => `%${q}%`));
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const quoted = quoteIdentifier(table);
      const total = db.prepare(`SELECT COUNT(*) AS count FROM ${quoted} ${where}`).get(...params).count;
      const offset = (page - 1) * limit;
      const primaryKey = columns.filter(column => column.pk > 0);
      const selectedColumns = columns.map(column => quoteIdentifier(column.name));
      if (!primaryKey.length) selectedColumns.push('rowid AS "__rowid"');
      const rows = db.prepare(`
        SELECT ${selectedColumns.join(', ')}
        FROM ${quoted}
        ${where}
        ORDER BY ${quoteIdentifier(order)} ${direction}
        LIMIT ? OFFSET ?
      `).all(...params, limit, offset);

      res.json({ table, columns, primaryKey: primaryKey.map(column => column.name), rows, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get('/tablas/:tabla/columna/:col/valores', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      const column = getColumn(table, req.params.col);
      const quotedTable = quoteIdentifier(table);
      const quotedColumn = quoteIdentifier(column.name);
      const values = db.prepare(`
        SELECT DISTINCT ${quotedColumn} AS value
        FROM ${quotedTable}
        WHERE ${quotedColumn} IS NOT NULL
        ORDER BY ${quotedColumn}
      `).all().map(row => row.value);
      res.json({ table, column: column.name, values });
    } catch (error) {
      sendError(res, error);
    }
  });

  const normalizeData = (table, data) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      const error = new Error('El cuerpo debe contener un objeto de datos.');
      error.statusCode = 400;
      throw error;
    }
    const { columns } = getSchema(table);
    const allowed = new Set(columns.map(column => column.name));
    const unknown = Object.keys(data).filter(name => !allowed.has(name));
    if (unknown.length) {
      const error = new Error(`Columnas no válidas: ${unknown.join(', ')}.`);
      error.statusCode = 400;
      throw error;
    }
    return data;
  };

  const primaryKeyWhere = (table, keyValues) => {
    const { columns } = getSchema(table);
    const primaryKey = columns.filter(column => column.pk > 0).sort((a, b) => a.pk - b.pk);
    if (!primaryKey.length) {
      if (!keyValues || keyValues.__rowid === undefined) {
        const error = new Error('La fila requiere __rowid porque la tabla no tiene clave primaria.');
        error.statusCode = 400;
        throw error;
      }
      return { clause: 'rowid = ?', values: [keyValues.__rowid] };
    }
    if (!keyValues || primaryKey.some(column => keyValues[column.name] === undefined)) {
      const error = new Error(`Debe indicar toda la clave primaria: ${primaryKey.map(column => column.name).join(', ')}.`);
      error.statusCode = 400;
      throw error;
    }
    return {
      clause: primaryKey.map(column => `${quoteIdentifier(column.name)} = ?`).join(' AND '),
      values: primaryKey.map(column => keyValues[column.name])
    };
  };

  const sqliteError = error => {
    const message = String(error.message || '');
    if (/SQLITE_CONSTRAINT|UNIQUE constraint|FOREIGN KEY constraint|NOT NULL constraint|CHECK constraint/i.test(message)) {
      const result = new Error(`No se pudo guardar: ${message.replace(/^SQLITE_CONSTRAINT:\s*/i, '')}`);
      result.statusCode = 400;
      return result;
    }
    return error;
  };

  router.post('/tablas/:tabla', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      const data = normalizeData(table, req.body && req.body.data ? req.body.data : req.body);
      const names = Object.keys(data);
      if (!names.length) {
        const error = new Error('Debe indicar al menos una columna.');
        error.statusCode = 400;
        throw error;
      }
      const quotedTable = quoteIdentifier(table);
      const statement = db.prepare(`INSERT INTO ${quotedTable} (${names.map(quoteIdentifier).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`);
      const result = statement.run(...names.map(name => data[name]));
      res.status(201).json({ changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid });
    } catch (error) {
      sendError(res, sqliteError(error));
    }
  });

  /* ---------- Claves foráneas: borrado y cambio de clave en cascada ----------
   * Las tablas no declaran ON DELETE/UPDATE CASCADE y la conexión usa foreign_keys = ON,
   * así que borrar o cambiar la clave de una fila referenciada fallaría. Estas funciones
   * recorren PRAGMA foreign_key_list y tratan primero las filas hijas, dentro de una transacción. */
  const referenciasA = table => {
    const out = [];
    const pk = getSchema(table).primaryKey;
    for (const name of tableNames()) {
      const grupos = new Map();
      db.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(name)})`).all()
        .filter(fk => String(fk.table).toLowerCase() === table.toLowerCase())
        .forEach(fk => { if (!grupos.has(fk.id)) grupos.set(fk.id, []); grupos.get(fk.id).push(fk); });
      for (const fks of grupos.values()) {
        fks.sort((a, b) => a.seq - b.seq);
        out.push({ table: name, from: fks.map(fk => fk.from), to: fks.map((fk, i) => fk.to || pk[i]) });
      }
    }
    return out;
  };
  const listaCols = names => names.map(quoteIdentifier).join(', ');
  const tupla = names => (names.length === 1 ? quoteIdentifier(names[0]) : `(${listaCols(names)})`);

  // Cuenta (borrar = false) o elimina (borrar = true) las filas de `table` que cumplen `where`
  // junto con todas sus dependientes, de hijas a padre. Devuelve { tabla: filas }.
  const cascada = (table, where, values, borrar, conteo = {}, ruta = [table]) => {
    for (const ref of referenciasA(table)) {
      if (ruta.includes(ref.table)) continue;
      const whereHija = `${tupla(ref.from)} IN (SELECT ${listaCols(ref.to)} FROM ${quoteIdentifier(table)} WHERE ${where})`;
      cascada(ref.table, whereHija, values, borrar, conteo, [...ruta, ref.table]);
    }
    const n = borrar
      ? Number(db.prepare(`DELETE FROM ${quoteIdentifier(table)} WHERE ${where}`).run(...values).changes)
      : db.prepare(`SELECT COUNT(*) AS n FROM ${quoteIdentifier(table)} WHERE ${where}`).get(...values).n;
    if (n) conteo[table] = (conteo[table] || 0) + n;
    return conteo;
  };
  // Une varias claves primarias en un solo WHERE: (k1) OR (k2) …
  const whereDeClaves = (table, keys) => {
    const partes = keys.map(key => primaryKeyWhere(table, key));
    return { clause: partes.map(p => `(${p.clause})`).join(' OR '), values: partes.flatMap(p => p.values) };
  };

  // Lleva el cambio de clave de una fila a las tablas que la referencian (y a las de éstas).
  const propagarClave = (table, antes, despues, ruta = [table]) => {
    for (const ref of referenciasA(table)) {
      if (ruta.includes(ref.table)) continue;
      const cambia = ref.to.some(col => col in despues && despues[col] !== antes[col]);
      if (!cambia) continue;
      if (ref.to.some(col => !(col in antes))) throw bad(`No se puede propagar el cambio de clave hasta la tabla ${ref.table}.`);
      const viejo = {}, nuevo = {};
      ref.from.forEach((col, i) => {
        viejo[col] = antes[ref.to[i]];
        if (ref.to[i] in despues && despues[ref.to[i]] !== antes[ref.to[i]]) nuevo[col] = despues[ref.to[i]];
      });
      db.prepare(`UPDATE ${quoteIdentifier(ref.table)} SET ${Object.keys(nuevo).map(c => `${quoteIdentifier(c)} = ?`).join(', ')}
                  WHERE ${Object.keys(viejo).map(c => `${quoteIdentifier(c)} = ?`).join(' AND ')}`).run(...Object.values(nuevo), ...Object.values(viejo));
      propagarClave(ref.table, viejo, nuevo, [...ruta, ref.table]);
    }
  };

  // Actualiza una fila; si cambia una columna referenciada (p. ej. alumnos.id), actualiza también las filas hijas.
  // Las FK se difieren hasta el COMMIT para poder cambiar padre e hijas en cualquier orden.
  const actualizarFila = (table, pk, data) => tx(() => {
    db.exec('PRAGMA defer_foreign_keys = ON');
    const names = Object.keys(data);
    const where = primaryKeyWhere(table, pk);
    const quoted = quoteIdentifier(table);
    const antes = db.prepare(`SELECT * FROM ${quoted} WHERE ${where.clause}`).get(...where.values);
    if (!antes) {
      const error = new Error('No se encontró el registro indicado.');
      error.statusCode = 404;
      throw error;
    }
    db.prepare(`UPDATE ${quoted} SET ${names.map(name => `${quoteIdentifier(name)} = ?`).join(', ')} WHERE ${where.clause}`).run(...names.map(name => data[name]), ...where.values);
    const { primaryKey } = getSchema(table);
    const nuevaClave = primaryKey.length ? Object.fromEntries(primaryKey.map(col => [col, col in data ? data[col] : antes[col]])) : pk;
    const nueva = primaryKeyWhere(table, nuevaClave);
    const despues = db.prepare(`SELECT * FROM ${quoted} WHERE ${nueva.clause}`).get(...nueva.values) || antes;
    propagarClave(table, { ...antes }, { ...despues });
    return 1;
  });

  router.put('/tablas/:tabla', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      const body = req.body || {};
      const data = normalizeData(table, body.data);
      if (!Object.keys(data).length) {
        const error = new Error('No hay columnas editables.');
        error.statusCode = 400;
        throw error;
      }
      res.json({ changes: actualizarFila(table, body.pk, data) });
    } catch (error) {
      sendError(res, sqliteError(error));
    }
  });

  // Vista previa: cuántas filas se borrarían en cada tabla (incluidas las dependientes).
  router.post('/tablas/:tabla/dependencias', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      const keys = Array.isArray(req.body && req.body.keys) ? req.body.keys : [];
      if (!keys.length) throw bad('Debe seleccionar al menos un registro.');
      const where = whereDeClaves(table, keys);
      res.json({ conteo: cascada(table, where.clause, where.values, false) });
    } catch (error) {
      sendError(res, error);
    }
  });

  const borrarClaves = (table, keys) => {
    const where = whereDeClaves(table, keys);
    const conteo = tx(() => cascada(table, where.clause, where.values, true));
    if (!conteo[table]) {
      const error = new Error('No se encontró el registro indicado.');
      error.statusCode = 404;
      throw error;
    }
    return { changes: conteo[table], conteo };
  };

  router.delete('/tablas/:tabla', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      res.json(borrarClaves(table, [req.body && (req.body.pk || req.body)]));
    } catch (error) {
      sendError(res, sqliteError(error));
    }
  });

  router.post('/tablas/:tabla/eliminar-multiple', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      if (!Array.isArray(req.body && req.body.keys) || !req.body.keys.length) throw bad('Debe seleccionar al menos un registro.');
      res.json(borrarClaves(table, req.body.keys));
    } catch (error) {
      sendError(res, sqliteError(error));
    }
  });

  /* ---------- Alumnos: listar, crear, editar y eliminar con todos sus datos ---------- */
  const RUT = /^(\d{1,2})\.?(\d{3})\.?(\d{3})-?([\dkK])$/;
  const datosAlumno = body => {
    const b = body || {};
    const m = RUT.exec(String(b.rut || '').trim().replace(/\s/g, ''));
    if (!m) throw bad('RUT no válido. Usa el formato 12.345.678-9.');
    const nombres = String(b.nombres || '').trim().replace(/\s+/g, ' ');
    const apellidos = String(b.apellidos || '').trim().replace(/\s+/g, ' ');
    if (!nombres || !apellidos) throw bad('Nombres y apellidos son obligatorios.');
    const curso = Number(b.curso_id);
    if (!curso || !db.prepare('SELECT 1 FROM cursos WHERE id = ?').get(curso)) throw bad('Curso no válido.');
    return { rut: `${m[1]}.${m[2]}.${m[3]}-${m[4].toUpperCase()}`, nombres, apellidos, curso_id: curso };
  };
  const rutOcupado = (rut, exceptoId) => db.prepare('SELECT 1 FROM alumnos WHERE rut = ? AND id IS NOT ?').get(rut, exceptoId ?? null);
  const idsAlumnos = body => {
    const ids = (Array.isArray(body && body.ids) ? body.ids : []).map(Number).filter(Number.isInteger);
    if (!ids.length) throw bad('Selecciona al menos un alumno.');
    return ids;
  };

  router.get('/alumnos', (req, res) => {
    try {
      const cuenta = t => `(SELECT COUNT(*) FROM ${t} WHERE alumno_id = a.id) AS ${t}`;
      res.json(db.prepare(`SELECT a.id, a.rut, a.nombres, a.apellidos, a.curso_id, c.nombre AS curso,
          ${ACT.map(cuenta).join(', ')}, (SELECT COUNT(*) FROM asistencia WHERE alumno_id = a.id AND estado = 'A') AS ausencias
        FROM alumnos a JOIN cursos c ON c.id = a.curso_id ORDER BY c.id, a.apellidos, a.nombres`).all());
    } catch (error) { sendError(res, error); }
  });

  router.post('/alumnos', (req, res) => {
    try {
      const d = datosAlumno(req.body);
      if (rutOcupado(d.rut)) throw bad(`Ya existe un alumno con el RUT ${d.rut}.`);
      const r = db.prepare('INSERT INTO alumnos (rut, nombres, apellidos, curso_id) VALUES (?, ?, ?, ?)').run(d.rut, d.nombres, d.apellidos, d.curso_id);
      res.status(201).json({ id: Number(r.lastInsertRowid), ...d });
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  router.put('/alumnos/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!db.prepare('SELECT 1 FROM alumnos WHERE id = ?').get(id)) throw Object.assign(new Error('No se encontró el alumno.'), { statusCode: 404 });
      const d = datosAlumno(req.body);
      if (rutOcupado(d.rut, id)) throw bad(`Ya existe otro alumno con el RUT ${d.rut}.`);
      actualizarFila('alumnos', { id }, d);
      res.json({ id, ...d });
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  // { ids, preview }: con preview solo cuenta lo que se borraría.
  router.post('/alumnos/eliminar', (req, res) => {
    try {
      const ids = idsAlumnos(req.body);
      const where = { clause: `id IN (${ids.map(() => '?').join(', ')})`, values: ids };
      if (req.body.preview) return res.json({ preview: true, conteo: cascada('alumnos', where.clause, where.values, false) });
      res.json({ conteo: tx(() => cascada('alumnos', where.clause, where.values, true)) });
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  const parseCsv = text => {
    const rows = [];
    let row = [], value = '', quoted = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (char === '"') {
        if (quoted && text[index + 1] === '"') { value += '"'; index += 1; }
        else quoted = !quoted;
      } else if (char === ',' && !quoted) {
        row.push(value); value = '';
      } else if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && text[index + 1] === '\n') index += 1;
        row.push(value); value = '';
        if (row.some(item => item !== '')) rows.push(row);
        row = [];
      } else value += char;
    }
    if (value || row.length) { row.push(value); if (row.some(item => item !== '')) rows.push(row); }
    return rows;
  };

  /* ================================================================
   * Vista unificada por alumno y día + generación realista
   * Tablas de actividad: asistencia, atrasos, retiros, reingresos.
   * Todas tienen PK (alumno_id, fecha) y FK alumno_id -> alumnos.id;
   * ninguna tabla las referencia, así que borrar filas de ellas es seguro.
   * ================================================================ */
  const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

  // Filtro común (rango, curso, alumno) sobre la unión de claves (alumno_id, fecha) de las 4 tablas.
  const filtroDias = query => {
    const where = [], params = [];
    if (ISO.test(query.desde || '')) { where.push('k.fecha >= ?'); params.push(query.desde); }
    if (ISO.test(query.hasta || '')) { where.push('k.fecha <= ?'); params.push(query.hasta); }
    if (Number(query.curso)) { where.push('a.curso_id = ?'); params.push(Number(query.curso)); }
    if (Number(query.alumno)) { where.push('a.id = ?'); params.push(Number(query.alumno)); }
    if (typeof query.q === 'string' && query.q.trim()) {
      where.push("(a.rut LIKE ? OR (a.apellidos || ' ' || a.nombres) LIKE ? OR (a.nombres || ' ' || a.apellidos) LIKE ?)");
      const like = `%${query.q.trim()}%`; params.push(like, like, like);
    }
    const tipos = {
      ausentes: "s.estado = 'A'",
      atrasos: 't.alumno_id IS NOT NULL',
      retiros: 'r.alumno_id IS NOT NULL',
      reingresos: 'i.alumno_id IS NOT NULL',
      incoherentes: `((t.alumno_id IS NOT NULL AND s.estado IS NOT 'T') OR (s.estado = 'T' AND t.alumno_id IS NULL)
                     OR ((r.alumno_id IS NOT NULL OR i.alumno_id IS NOT NULL) AND s.estado IS NOT 'P' AND s.estado IS NOT 'T'))`
    };
    if (tipos[query.tipo]) where.push(tipos[query.tipo]);
    return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
  };
  const FROM_DIAS = `FROM (SELECT alumno_id, fecha FROM asistencia UNION SELECT alumno_id, fecha FROM atrasos
                           UNION SELECT alumno_id, fecha FROM retiros UNION SELECT alumno_id, fecha FROM reingresos) k
    JOIN alumnos a ON a.id = k.alumno_id JOIN cursos c ON c.id = a.curso_id
    LEFT JOIN asistencia s ON s.alumno_id = k.alumno_id AND s.fecha = k.fecha
    LEFT JOIN atrasos t    ON t.alumno_id = k.alumno_id AND t.fecha = k.fecha
    LEFT JOIN retiros r    ON r.alumno_id = k.alumno_id AND r.fecha = k.fecha
    LEFT JOIN reingresos i ON i.alumno_id = k.alumno_id AND i.fecha = k.fecha`;

  router.get('/meta', (req, res) => {
    try {
      const rango = db.prepare(`SELECT MIN(f) AS min, MAX(f) AS max FROM (SELECT fecha f FROM asistencia UNION ALL SELECT fecha FROM atrasos
                                UNION ALL SELECT fecha FROM retiros UNION ALL SELECT fecha FROM reingresos)`).get();
      res.json({
        rango,
        cursos: db.prepare('SELECT id, nombre FROM cursos ORDER BY id').all(),
        alumnos: db.prepare(`SELECT a.id, a.rut, a.nombres, a.apellidos, a.curso_id, c.nombre AS curso
                             FROM alumnos a JOIN cursos c ON c.id = a.curso_id ORDER BY a.apellidos, a.nombres`).all(),
        feriados: db.prepare('SELECT fecha FROM feriados ORDER BY fecha').all().map(row => row.fecha)
      });
    } catch (error) { sendError(res, error); }
  });

  router.get('/registros', (req, res) => {
    try {
      const { where, params } = filtroDias(req.query);
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
      const total = db.prepare(`SELECT COUNT(*) AS n ${FROM_DIAS} ${where}`).get(...params).n;
      const rows = db.prepare(`SELECT k.alumno_id, k.fecha, a.rut, a.nombres, a.apellidos, c.nombre AS curso, s.estado,
          t.hora_llegada, t.justificado, r.hora_retiro, r.retira, r.motivo AS motivo_retiro, i.hora_reingreso, i.motivo AS motivo_reingreso
        ${FROM_DIAS} ${where} ORDER BY k.fecha DESC, c.id, a.apellidos, a.nombres LIMIT ? OFFSET ?`).all(...params, limit, (page - 1) * limit);
      res.json({ rows, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) });
    } catch (error) { sendError(res, error); }
  });

  // Guarda un día completo de un alumno en las 4 tablas, de forma coherente y en una sola transacción.
  router.put('/registros', (req, res) => {
    try {
      const body = req.body || {};
      const alumnoId = Number(body.alumno_id);
      if (!alumnoId || !db.prepare('SELECT 1 FROM alumnos WHERE id = ?').get(alumnoId)) throw bad('Alumno no válido.');
      if (!ISO.test(body.fecha || '')) throw bad('Fecha no válida.');
      const estado = body.estado || '';
      if (!['', 'P', 'A', 'T'].includes(estado)) throw bad('Estado no válido.');
      const { atraso, retiro, reingreso } = body;
      if (estado === 'T' && !atraso) throw bad('Un atraso (estado T) requiere hora de llegada.');
      if (atraso && estado !== 'T') throw bad('Solo un alumno con estado T (atraso) puede tener hora de llegada.');
      if ((retiro || reingreso) && estado !== 'P' && estado !== 'T') throw bad('Retiro y reingreso requieren que el alumno esté presente (P o T).');
      if (atraso && !HORA.test(atraso.hora_llegada || '')) throw bad('Hora de llegada no válida (HH:MM).');
      if (retiro && (!HORA.test(retiro.hora_retiro || '') || !retiro.retira || !retiro.motivo)) throw bad('Retiro incompleto: hora (HH:MM), quién retira y motivo.');
      if (reingreso && (!HORA.test(reingreso.hora_reingreso || '') || !reingreso.motivo)) throw bad('Reingreso incompleto: hora (HH:MM) y motivo.');
      const key = [alumnoId, body.fecha];
      tx(() => {
        // Las excepciones por bloque se conservan si el alumno sigue presente ese día.
        ACT.filter(t => t !== 'bloques' || (estado !== 'P' && estado !== 'T')).forEach(t => db.prepare(`DELETE FROM ${t} WHERE alumno_id = ? AND fecha = ?`).run(...key));
        if (estado) db.prepare('INSERT INTO asistencia (alumno_id, fecha, estado) VALUES (?, ?, ?)').run(...key, estado);
        if (atraso) db.prepare('INSERT INTO atrasos (alumno_id, fecha, hora_llegada, justificado) VALUES (?, ?, ?, ?)').run(...key, atraso.hora_llegada, atraso.justificado ? 1 : 0);
        if (retiro) db.prepare('INSERT INTO retiros (alumno_id, fecha, hora_retiro, retira, motivo) VALUES (?, ?, ?, ?, ?)').run(...key, retiro.hora_retiro, String(retiro.retira), String(retiro.motivo));
        if (reingreso) db.prepare('INSERT INTO reingresos (alumno_id, fecha, hora_reingreso, motivo) VALUES (?, ?, ?, ?)').run(...key, reingreso.hora_reingreso, String(reingreso.motivo));
      });
      res.json({ ok: true });
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  router.delete('/registros', (req, res) => {
    try {
      const keys = Array.isArray(req.body && req.body.keys) ? req.body.keys : [req.body || {}];
      if (!keys.length || keys.some(k => !Number(k.alumno_id) || !ISO.test(k.fecha || ''))) throw bad('Claves no válidas.');
      const changes = tx(() => keys.reduce((n, k) => n + ACT.reduce((m, t) =>
        m + Number(db.prepare(`DELETE FROM ${t} WHERE alumno_id = ? AND fecha = ?`).run(Number(k.alumno_id), k.fecha).changes), 0), 0));
      res.json({ changes });
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  // Borra (o cuenta, con preview) todos los registros de actividad en un rango, opcionalmente de un curso.
  router.post('/borrar-rango', (req, res) => {
    try {
      const { desde, hasta, preview } = req.body || {};
      checkRange(desde, hasta);
      const curso = Number(req.body.cursoId) || null;
      const cond = `fecha BETWEEN ? AND ?${curso ? ' AND alumno_id IN (SELECT id FROM alumnos WHERE curso_id = ?)' : ''}`;
      const params = curso ? [desde, hasta, curso] : [desde, hasta];
      // También las observaciones del rango (no están en ACT porque no se tratan por alumno y día).
      const tablas = [...ACT, 'observaciones'];
      const counts = Object.fromEntries(tablas.map(t => [t, db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${cond}`).get(...params).n]));
      if (preview) return res.json({ preview: true, counts });
      const deleted = tx(() => Object.fromEntries(tablas.map(t => [t, Number(db.prepare(`DELETE FROM ${t} WHERE ${cond}`).run(...params).changes)])));
      res.json({ deleted });
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  router.get('/resumen', (req, res) => {
    try {
      const meses = db.prepare(`SELECT substr(fecha, 1, 7) AS mes, COUNT(DISTINCT fecha) AS dias, COUNT(*) AS registros,
          SUM(estado = 'P') AS P, SUM(estado = 'A') AS A, SUM(estado = 'T') AS T FROM asistencia GROUP BY mes ORDER BY mes`).all();
      const extra = t => Object.fromEntries(db.prepare(`SELECT substr(fecha, 1, 7) AS mes, COUNT(*) AS n FROM ${t} GROUP BY mes`).all().map(r => [r.mes, r.n]));
      const [atr, ret, rei] = ['atrasos', 'retiros', 'reingresos'].map(extra);
      const todos = new Set([...meses.map(m => m.mes), ...Object.keys(atr), ...Object.keys(ret), ...Object.keys(rei)]);
      const porMes = [...todos].sort().map(mes => {
        const m = meses.find(x => x.mes === mes) || { mes, dias: 0, registros: 0, P: 0, A: 0, T: 0 };
        return { ...m, atrasos: atr[mes] || 0, retiros: ret[mes] || 0, reingresos: rei[mes] || 0 };
      });
      const riesgo = db.prepare(`SELECT a.id, a.rut, a.nombres, a.apellidos, c.nombre AS curso, COUNT(*) AS dias,
          SUM(s.estado = 'A') AS A, SUM(s.estado = 'T') AS T, ROUND(100.0 * SUM(s.estado <> 'A') / COUNT(*), 1) AS pct
        FROM asistencia s JOIN alumnos a ON a.id = s.alumno_id JOIN cursos c ON c.id = a.curso_id
        GROUP BY a.id HAVING pct < 85 OR T >= 10 ORDER BY pct, T DESC LIMIT 30`).all();
      res.json({ porMes, riesgo });
    } catch (error) { sendError(res, error); }
  });

  // Revisión de coherencia entre tablas (y reparación opcional).
  const PROBLEMAS = {
    atrasoSinT: { txt: 'Atraso registrado pero asistencia distinta de T', sql: `FROM atrasos t LEFT JOIN asistencia s USING (alumno_id, fecha) WHERE s.estado IS NOT 'T'`,
      fix: `INSERT INTO asistencia (alumno_id, fecha, estado) SELECT t.alumno_id, t.fecha, 'T' FROM atrasos t WHERE true
            ON CONFLICT (alumno_id, fecha) DO UPDATE SET estado = 'T'`, fixTxt: 'marca la asistencia como T' },
    tSinAtraso: { txt: 'Asistencia T sin hora de llegada', sql: `FROM asistencia s LEFT JOIN atrasos t USING (alumno_id, fecha) WHERE s.estado = 'T' AND t.alumno_id IS NULL`,
      fix: `INSERT INTO atrasos (alumno_id, fecha, hora_llegada, justificado) SELECT s.alumno_id, s.fecha, '08:15', 0 FROM asistencia s
            WHERE s.estado = 'T' AND NOT EXISTS (SELECT 1 FROM atrasos t WHERE t.alumno_id = s.alumno_id AND t.fecha = s.fecha)`, fixTxt: 'crea el atraso a las 08:15' },
    salidaAusente: { txt: 'Retiro o reingreso en un día sin presencia (A o sin asistencia)',
      sql: `FROM (SELECT alumno_id, fecha FROM retiros UNION SELECT alumno_id, fecha FROM reingresos) x LEFT JOIN asistencia s USING (alumno_id, fecha)
            WHERE s.estado IS NULL OR s.estado = 'A'`,
      fix: `INSERT INTO asistencia (alumno_id, fecha, estado) SELECT alumno_id, fecha, 'P' FROM (SELECT alumno_id, fecha FROM retiros UNION SELECT alumno_id, fecha FROM reingresos) WHERE true
            ON CONFLICT (alumno_id, fecha) DO UPDATE SET estado = 'P' WHERE estado = 'A'`, fixTxt: 'marca la asistencia como P' },
    bloqueAusente: { txt: 'Excepción por bloque en un día sin presencia (A o sin asistencia)',
      sql: `FROM bloques b LEFT JOIN asistencia s USING (alumno_id, fecha) WHERE s.estado IS NULL OR s.estado = 'A'`,
      fix: `DELETE FROM bloques WHERE NOT EXISTS (SELECT 1 FROM asistencia s WHERE s.alumno_id = bloques.alumno_id AND s.fecha = bloques.fecha AND s.estado IN ('P', 'T'))`,
      fixTxt: 'las elimina' },
    diaNoLectivo: { txt: 'Registros en fin de semana o feriado',
      sql: `FROM (SELECT fecha FROM asistencia UNION ALL SELECT fecha FROM atrasos UNION ALL SELECT fecha FROM retiros UNION ALL SELECT fecha FROM reingresos UNION ALL SELECT fecha FROM bloques)
            WHERE strftime('%w', fecha) IN ('0', '6') OR fecha IN (SELECT fecha FROM feriados)`,
      fixAll: ACT.map(t => `DELETE FROM ${t} WHERE strftime('%w', fecha) IN ('0', '6') OR fecha IN (SELECT fecha FROM feriados)`), fixTxt: 'los elimina' }
  };
  const revisar = () => {
    const out = Object.entries(PROBLEMAS).map(([id, p]) => ({ id, txt: p.txt, fixTxt: p.fixTxt, n: db.prepare(`SELECT COUNT(*) AS n ${p.sql}`).get().n }));
    out.push({ id: 'fk', txt: 'Filas con alumno inexistente (FK rota)', fixTxt: 'revisar a mano', n: db.prepare('PRAGMA foreign_key_check').all().length });
    return out;
  };
  router.get('/coherencia', (req, res) => { try { res.json(revisar()); } catch (error) { sendError(res, error); } });
  router.post('/coherencia/reparar', (req, res) => {
    try {
      tx(() => ['diaNoLectivo', 'atrasoSinT', 'tSinAtraso', 'salidaAusente', 'bloqueAusente'].forEach(id => {
        const p = PROBLEMAS[id];
        (p.fixAll || [p.fix]).forEach(sql => db.prepare(sql).run());
      }));
      res.json(revisar());
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  /* ---------- Generación realista (motor en generador.js) ---------- */
  // Opciones comunes: dejar listos los meses anteriores, generar faltas por bloque, la cantidad de observaciones
  // (ninguna, pocas, normal o muchas; sin el campo: la de por defecto) y el máximo de faltas por alumno al año
  // (sin el campo: el de la carga; null o vacío: sin tope). generar() valida las dos últimas.
  const opcionesExtra = o => {
    const meses = Number.parseInt(o.mesesPendientes, 10);
    return { listo: o.listo === true, mesesPendientes: meses >= 1 && meses <= 6 ? meses : 2, bloques: o.bloques !== false, observaciones: o.observaciones ?? true,
      topeFaltas: o.topeFaltas === undefined ? undefined : o.topeFaltas === null || o.topeFaltas === '' ? null : Number(o.topeFaltas) };
  };
  // Borra alumnos y actividad, crea cursos completos y genera el año. Crea un respaldo antes.
  router.post('/regenerar-todo', (req, res) => {
    try {
      const body = req.body || {};
      if (body.confirmar !== 'REGENERAR') throw bad('Falta la confirmación: escribe REGENERAR.');
      const o = body.options || {};
      // Sin el campo: vacaciones de invierno por defecto. null: sin vacaciones.
      const vacaciones = o.vacaciones === undefined ? undefined
        : o.vacaciones && o.vacaciones.desde && o.vacaciones.hasta ? { desde: o.vacaciones.desde, hasta: o.vacaciones.hasta } : null;
      res.json(gen.regenerarTodo({ desde: o.desde, hasta: o.hasta, alumnosPorCurso: o.alumnosPorCurso, carga: o.carga, vacaciones, seed: body.seed, ...opcionesExtra(o) }));
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  // Completa (modo rellenar: solo días-alumno sin registros) o regenera (modo reemplazar) un rango.
  router.post('/generar-escenario', (req, res) => {
    try {
      const body = req.body || {};
      const o = body.options || {};
      res.json(gen.generar({ desde: o.desde, hasta: o.hasta, cursoId: o.cursoId, carga: o.carga, modo: o.modo === 'reemplazar' ? 'reemplazar' : 'rellenar', seed: body.seed, ...opcionesExtra(o) }));
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  router.get('/estadisticas', (req, res) => {
    try {
      checkRange(req.query.desde, req.query.hasta);
      res.json(gen.estadisticas({ desde: req.query.desde, hasta: req.query.hasta, cursoId: req.query.curso }));
    } catch (error) { sendError(res, error); }
  });

  /* ---------- Edición en vivo: pasar lista y grilla mensual ---------- */
  const ordenAlumnos = (a, b) => a.apellidos.localeCompare(b.apellidos, 'es') || a.nombres.localeCompare(b.nombres, 'es');
  const checkCurso = value => {
    const curso = Number(value);
    if (!curso || !db.prepare('SELECT 1 FROM cursos WHERE id = ?').get(curso)) throw bad('Curso no válido.');
    return curso;
  };
  const SELECT_DIA = `SELECT a.id AS alumno_id, ? AS fecha, a.rut, a.nombres, a.apellidos, c.nombre AS curso, s.estado, t.hora_llegada, t.justificado,
      r.hora_retiro, r.retira, r.motivo AS motivo_retiro, i.hora_reingreso, i.motivo AS motivo_reingreso
    FROM alumnos a JOIN cursos c ON c.id = a.curso_id
    LEFT JOIN asistencia s ON s.alumno_id = a.id AND s.fecha = ?
    LEFT JOIN atrasos t    ON t.alumno_id = a.id AND t.fecha = ?
    LEFT JOIN retiros r    ON r.alumno_id = a.id AND r.fecha = ?
    LEFT JOIN reingresos i ON i.alumno_id = a.id AND i.fecha = ?`;
  const filaDia = (alumnoId, fecha) => db.prepare(`${SELECT_DIA} WHERE a.id = ?`).get(fecha, fecha, fecha, fecha, fecha, alumnoId);

  router.get('/lista', (req, res) => {
    try {
      const curso = checkCurso(req.query.curso);
      const fecha = req.query.fecha;
      if (!ISO.test(fecha || '')) throw bad('Fecha no válida.');
      const cal = gen.calendario();
      const vecino = paso => { let f = fecha; for (let i = 0; i < 60; i += 1) { f = sumarDias(f, paso); if (cal.lectivo(f)) return f; } return null; };
      const rows = db.prepare(`${SELECT_DIA} WHERE a.curso_id = ?`).all(fecha, fecha, fecha, fecha, fecha, curso).sort(ordenAlumnos);
      res.json({ fecha, lectivo: cal.lectivo(fecha), feriado: cal.feriados.has(fecha), anterior: vecino(-1), siguiente: vecino(1), rows });
    } catch (error) { sendError(res, error); }
  });

  router.get('/grilla', (req, res) => {
    try {
      const curso = checkCurso(req.query.curso);
      const mes = req.query.mes;
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes || '')) throw bad('Mes no válido (AAAA-MM).');
      const cal = gen.calendario();
      const [y, m] = mes.split('-').map(Number);
      const dias = [];
      for (let d = 1; d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); d += 1) {
        const f = `${mes}-${String(d).padStart(2, '0')}`;
        const w = weekday(f);
        if (w > 0 && w < 6) dias.push({ fecha: f, feriado: cal.feriados.has(f) });
      }
      const alumnos = db.prepare('SELECT id, rut, nombres, apellidos FROM alumnos WHERE curso_id = ?').all(curso).sort(ordenAlumnos)
        .map(a => ({ ...a, celdas: {} }));
      const porId = new Map(alumnos.map(a => [a.id, a]));
      const desde = `${mes}-01`, hasta = `${mes}-31`;
      db.prepare(`SELECT s.alumno_id, s.fecha, s.estado, t.hora_llegada,
          EXISTS (SELECT 1 FROM retiros r WHERE r.alumno_id = s.alumno_id AND r.fecha = s.fecha) AS retiro,
          EXISTS (SELECT 1 FROM reingresos i WHERE i.alumno_id = s.alumno_id AND i.fecha = s.fecha) AS reingreso
        FROM asistencia s JOIN alumnos a ON a.id = s.alumno_id LEFT JOIN atrasos t ON t.alumno_id = s.alumno_id AND t.fecha = s.fecha
        WHERE a.curso_id = ? AND s.fecha BETWEEN ? AND ?`).all(curso, desde, hasta)
        .forEach(r => { porId.get(r.alumno_id).celdas[r.fecha] = { e: r.estado, h: r.hora_llegada || undefined, r: r.retiro || undefined, i: r.reingreso || undefined }; });
      res.json({ mes, dias, alumnos });
    } catch (error) { sendError(res, error); }
  });

  // Cambia solo el estado de un día, manteniendo la coherencia entre las 4 tablas:
  // T crea o actualiza el atraso; P/T conservan retiro y reingreso; A borra todo lo demás; '' borra el día.
  router.patch('/registros/estado', (req, res) => {
    try {
      const body = req.body || {};
      const alumnoId = Number(body.alumno_id);
      if (!alumnoId || !db.prepare('SELECT 1 FROM alumnos WHERE id = ?').get(alumnoId)) throw bad('Alumno no válido.');
      if (!ISO.test(body.fecha || '')) throw bad('Fecha no válida.');
      const estado = body.estado || '';
      if (!['', 'P', 'A', 'T'].includes(estado)) throw bad('Estado no válido.');
      if (body.hora_llegada != null && !HORA.test(body.hora_llegada)) throw bad('Hora de llegada no válida (HH:MM).');
      const key = [alumnoId, body.fecha];
      tx(() => {
        if (!estado) { ACT.forEach(t => db.prepare(`DELETE FROM ${t} WHERE alumno_id = ? AND fecha = ?`).run(...key)); return; }
        db.prepare('INSERT INTO asistencia (alumno_id, fecha, estado) VALUES (?, ?, ?) ON CONFLICT (alumno_id, fecha) DO UPDATE SET estado = excluded.estado').run(...key, estado);
        if (estado === 'T') {
          const actual = db.prepare('SELECT hora_llegada, justificado FROM atrasos WHERE alumno_id = ? AND fecha = ?').get(...key);
          const hora = body.hora_llegada || (actual && actual.hora_llegada) || '08:15';
          const just = body.justificado != null ? (body.justificado ? 1 : 0) : (actual ? actual.justificado : 0);
          db.prepare('INSERT INTO atrasos (alumno_id, fecha, hora_llegada, justificado) VALUES (?, ?, ?, ?) ON CONFLICT (alumno_id, fecha) DO UPDATE SET hora_llegada = excluded.hora_llegada, justificado = excluded.justificado').run(...key, hora, just);
        } else db.prepare('DELETE FROM atrasos WHERE alumno_id = ? AND fecha = ?').run(...key);
        if (estado === 'A') ['retiros', 'reingresos', 'bloques'].forEach(t => db.prepare(`DELETE FROM ${t} WHERE alumno_id = ? AND fecha = ?`).run(...key));
      });
      res.json(filaDia(alumnoId, body.fecha));
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  // Acciones sobre un curso completo en un día: todos presentes, generar el día o limpiarlo.
  router.post('/registros/lote', (req, res) => {
    try {
      const body = req.body || {};
      const curso = checkCurso(body.cursoId);
      const fecha = body.fecha;
      if (!ISO.test(fecha || '')) throw bad('Fecha no válida.');
      const cond = 'fecha = ? AND alumno_id IN (SELECT id FROM alumnos WHERE curso_id = ?)';
      if (body.accion === 'limpiar') {
        return res.json({ borrados: tx(() => ACT.reduce((n, t) => n + Number(db.prepare(`DELETE FROM ${t} WHERE ${cond}`).run(fecha, curso).changes), 0)) });
      }
      if (!gen.calendario().lectivo(fecha)) throw bad('Esa fecha no es día lectivo (fin de semana, feriado o vacaciones).');
      if (body.accion === 'presentes') {
        const cambios = tx(() => Number(db.prepare(`INSERT INTO asistencia (alumno_id, fecha, estado) SELECT id, ?, 'P' FROM alumnos WHERE curso_id = ?
          ON CONFLICT (alumno_id, fecha) DO UPDATE SET estado = 'P' WHERE estado = 'A'`).run(fecha, curso).changes));
        return res.json({ cambios });
      }
      if (body.accion === 'generar') return res.json(gen.generar({ desde: fecha, hasta: fecha, cursoId: curso, carga: body.carga, modo: 'reemplazar' }));
      throw bad('Acción no válida.');
    } catch (error) { sendError(res, sqliteError(error)); }
  });

  router.post('/tablas/:tabla/importar-csv', (req, res) => {
    try {
      const table = getTable(req.params.tabla);
      if (typeof req.body.csv !== 'string') throw Object.assign(new Error('Debe enviar el contenido CSV en el campo csv.'), { statusCode: 400 });
      const parsed = parseCsv(req.body.csv);
      if (parsed.length < 2) throw Object.assign(new Error('El CSV debe tener encabezado y al menos una fila.'), { statusCode: 400 });
      const { columns } = getSchema(table);
      const headers = parsed[0].map(value => value.trim());
      const validHeaders = headers.filter(header => columns.some(column => column.name === header));
      if (!validHeaders.length || validHeaders.length !== headers.length) throw Object.assign(new Error('El CSV contiene columnas que no existen en la tabla.'), { statusCode: 400 });
      const report = { generated: parsed.length - 1, inserted: 0, omitted: 0, reasons: {} };
      db.prepare('BEGIN').run();
      try {
        for (const values of parsed.slice(1)) {
          const data = Object.fromEntries(headers.map((header, index) => [header, values[index] === '' ? null : values[index]]));
          try {
            const result = db.prepare(`INSERT ${req.body.duplicateMode === 'ignore' ? 'OR IGNORE ' : ''}INTO ${quoteIdentifier(table)} (${headers.map(quoteIdentifier).join(', ')}) VALUES (${headers.map(() => '?').join(', ')})`).run(...headers.map(header => data[header]));
            if (Number(result.changes)) report.inserted += 1; else report.omitted += 1;
          } catch (error) {
            report.omitted += 1;
            const reason = String(error.message).replace(/^SQLITE_CONSTRAINT:\s*/i, '');
            report.reasons[reason] = (report.reasons[reason] || 0) + 1;
          }
        }
        db.prepare('COMMIT').run();
      } catch (error) {
        db.prepare('ROLLBACK').run();
        throw error;
      }
      res.json(report);
    } catch (error) {
      sendError(res, sqliteError(error));
    }
  });

  return router;
}

module.exports = { createAdminRouter };
