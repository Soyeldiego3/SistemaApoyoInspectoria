// Servidor mínimo: sirve la página (carpeta public/) y entrega los datos de SQLite como JSON.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const { createAdminRouter } = require('./admin-routes');
const { createObservacionesRouter } = require('./observaciones-routes');
const { SQL_OBSERVACIONES } = require('./generador');

const PORT = Number(process.env.PORT) || 8080;  // mantener puerto e ip para funcionar en aws
const HOST = process.env.HOST || '0.0.0.0';
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'inspectoria.sqlite');

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA foreign_keys = ON');
// Excepciones por periodo de clase (1 a 13, el horario está en index.html) de un alumno presente ese día, p. ej.
// faltó a la clase de después de almuerzo. Lo demás de cada periodo se deduce del día (atraso, retiro, reingreso).
const tablaBloques = nombre => `CREATE TABLE IF NOT EXISTS ${nombre} (
  alumno_id INTEGER NOT NULL REFERENCES alumnos(id),
  fecha     TEXT    NOT NULL,
  bloque    INTEGER NOT NULL CHECK (bloque BETWEEN 1 AND 13),
  estado    TEXT    NOT NULL CHECK (estado IN ('P','A','T')),
  PRIMARY KEY (alumno_id, fecha, bloque)
) WITHOUT ROWID`;
db.exec(tablaBloques('bloques'));
// Antes había 5 bloques de 90 min. Si la base todavía tiene ese esquema, se respalda y cada bloque antiguo pasa a los
// dos periodos que cubría: 08:00–09:30 → 1 y 2, 09:45–11:15 → 3 y 4, 11:30–13:00 → 5 y 6, 14:00–15:30 → 8 y 9,
// 15:45–17:15 → 10 y 11.
if (/BETWEEN 1 AND 5\b/.test(db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bloques'`).get().sql)) {
  const dir = path.join(path.dirname(DB_FILE), 'backups');
  require('fs').mkdirSync(dir, { recursive: true });
  db.prepare('VACUUM INTO ?').run(path.join(dir, `antes-de-periodos-${new Date().toISOString().replace(/[:T.]/g, '-').slice(0, 23)}.sqlite`));
  db.exec('BEGIN');
  try {
    db.exec(`${tablaBloques('bloques_periodos')};
      WITH m(antiguo, periodo) AS (VALUES (1, 1), (1, 2), (2, 3), (2, 4), (3, 5), (3, 6), (4, 8), (4, 9), (5, 10), (5, 11))
      INSERT INTO bloques_periodos (alumno_id, fecha, bloque, estado)
        SELECT b.alumno_id, b.fecha, m.periodo, b.estado FROM bloques b JOIN m ON m.antiguo = b.bloque;
      DROP TABLE bloques;
      ALTER TABLE bloques_periodos RENAME TO bloques;`);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
// Observaciones del libro de clases (anotaciones, citaciones, entrevistas). Independientes de la asistencia.
db.exec(SQL_OBSERVACIONES);
const todas = sql => db.prepare(sql).all();

const app = express();
app.use(express.json({ limit: '1mb' }));

/* ---------- Sesión ---------- */
const USUARIO = (process.env.PORTAL_USUARIO || 'inspector').trim().toLowerCase();
const CLAVE = process.env.PORTAL_CLAVE || 'inspectoria';
const MAX_SESION = 8 * 60 * 60 * 1000;   // 8 h como máximo
const MAX_INACTIVA = 30 * 60 * 1000;     // 30 min sin uso
const VENTANA = 60 * 1000, MAX_FALLOS = 5;

// Compara en tiempo constante: los hashes siempre miden 32 bytes.
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const igual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

const sesiones = new Map();   // id → { creada, ultimoUso }
const intentos = new Map();   // ip → { desde, n } (solo intentos fallidos)
const vigente = (s, ahora) => ahora - s.creada < MAX_SESION && ahora - s.ultimoUso < MAX_INACTIVA;

function leerCookie(req) {
  for (const parte of (req.headers.cookie || '').split(';')) {
    const i = parte.indexOf('=');
    if (i > 0 && parte.slice(0, i).trim() === 'sesion') return parte.slice(i + 1).trim();
  }
  return null;
}
const cookie = (valor, maxAge) => `sesion=${valor}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

// Devuelve la sesión válida de la petición (y renueva su uso) o null.
function sesionDe(req) {
  const id = leerCookie(req), s = id && sesiones.get(id), ahora = Date.now();
  if (!s) return null;
  if (!vigente(s, ahora)) { sesiones.delete(id); return null; }
  s.ultimoUso = ahora;
  return s;
}
function requiereSesion(req, res, next) {
  if (sesionDe(req)) return next();
  res.status(401).json({ error: 'Sesión expirada' });
}

app.post('/api/login', (req, res) => {
  const ahora = Date.now(), ip = req.ip;
  let f = intentos.get(ip);
  if (f && ahora - f.desde >= VENTANA) { intentos.delete(ip); f = null; }
  if (f && f.n >= MAX_FALLOS) return res.status(429).json({ error: 'Demasiados intentos. Espera un minuto.' });
  const { usuario, clave } = req.body || {};
  const okUsuario = igual(String(usuario ?? '').trim().toLowerCase(), USUARIO);
  const okClave = igual(String(clave ?? ''), CLAVE);
  if (!okUsuario || !okClave) {
    if (f) f.n++; else intentos.set(ip, { desde: ahora, n: 1 });
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  }
  const id = crypto.randomBytes(32).toString('base64url');
  sesiones.set(id, { creada: ahora, ultimoUso: ahora });
  res.set('Set-Cookie', cookie(id, MAX_SESION / 1000)).status(204).end();
});
app.post('/api/logout', (req, res) => {
  const id = leerCookie(req);
  if (id) sesiones.delete(id);
  res.set('Set-Cookie', cookie('', 0)).status(204).end();
});
app.get('/api/sesion', requiereSesion, (req, res) => res.status(204).end());
app.use('/api', requiereSesion);

// Limpia sesiones vencidas y contadores de intentos viejos.
setInterval(() => {
  const ahora = Date.now();
  for (const [id, s] of sesiones) if (!vigente(s, ahora)) sesiones.delete(id);
  for (const [ip, f] of intentos) if (ahora - f.desde >= VENTANA) intentos.delete(ip);
}, 10 * 60 * 1000).unref();

// Cursos, alumnos, feriados, meses y la fecha "de hoy" (último día con asistencia registrada).
app.get('/api/base', (req, res) => {
  res.json({
    hoy: db.prepare('SELECT MAX(fecha) AS f FROM asistencia').get().f,
    cursos: todas('SELECT nombre FROM cursos ORDER BY id').map(r => r.nombre),
    feriados: todas('SELECT fecha FROM feriados ORDER BY fecha').map(r => r.fecha),
    alumnos: todas(`SELECT a.rut, a.nombres, a.apellidos, c.nombre AS curso
                    FROM alumnos a JOIN cursos c ON c.id = a.curso_id ORDER BY a.id`)
  });
});

// Una fila por alumno y día: [rut, fecha, estado] (formato compacto, son unas 3.700 filas).
app.get('/api/asistencia', (req, res) => {
  res.json(todas(`SELECT a.rut, s.fecha, s.estado FROM asistencia s
                  JOIN alumnos a ON a.id = s.alumno_id ORDER BY s.fecha, a.id`).map(r => [r.rut, r.fecha, r.estado]));
});

app.get('/api/atrasos', (req, res) => {
  res.json(todas(`SELECT a.rut, t.fecha, t.hora_llegada AS hora, t.justificado AS just
                  FROM atrasos t JOIN alumnos a ON a.id = t.alumno_id`));
});
// Excepciones por bloque: [rut, fecha, bloque, estado].
app.get('/api/bloques', (req, res) => {
  res.json(todas(`SELECT a.rut, b.fecha, b.bloque, b.estado FROM bloques b
                  JOIN alumnos a ON a.id = b.alumno_id ORDER BY b.fecha, a.id`).map(r => [r.rut, r.fecha, r.bloque, r.estado]));
});
app.get('/api/retiros', (req, res) => {
  res.json(todas(`SELECT a.rut, t.fecha, t.hora_retiro AS hora, t.retira AS quien, t.motivo
                  FROM retiros t JOIN alumnos a ON a.id = t.alumno_id`));
});
app.get('/api/reingresos', (req, res) => {
  res.json(todas(`SELECT a.rut, t.fecha, t.hora_reingreso AS hora, t.motivo
                  FROM reingresos t JOIN alumnos a ON a.id = t.alumno_id`));
});
// Observaciones: listar, crear, editar, marcar revisadas y eliminar (con sesión, por app.use('/api', requiereSesion)).
app.use('/api/observaciones', createObservacionesRouter(db));

/* ---------- Panel de datos (mismo login que la página) ---------- */
app.use('/admin/api', requiereSesion, createAdminRouter(db));
// panel.html sin sesión → al login, que después de ingresar vuelve al panel (#panel).
// Se compara la ruta decodificada y en minúsculas para que /PANEL.html o /panel%2Ehtml no se salten el control.
const esPanel = req => {
  let p;
  try { p = decodeURIComponent(req.path).toLowerCase(); } catch { p = req.path.toLowerCase(); }
  return /^\/+panel\.html$/.test(p);
};
app.use((req, res, next) => (esPanel(req) && !sesionDe(req) ? res.redirect('/#panel') : next()));
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, HOST, () => {
  console.log(`Inspectoría en http://${HOST}:${PORT}  (base: ${DB_FILE})`);
  if (!process.env.PORTAL_CLAVE) console.log('ATENCIÓN: usando la clave de prueba; define PORTAL_CLAVE en el servidor público.');
});
