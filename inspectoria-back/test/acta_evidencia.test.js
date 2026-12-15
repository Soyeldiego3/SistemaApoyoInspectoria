// Foto del acta firmada de una reunión (routes/evidencias.js: /leer-acta y /citacion/:id), de punta a punta:
// se guarda cifrada y ligada a la citación, no cuenta como "documento adjunto" de unas faltas, reemplaza a la
// anterior, sobrevive a la limpieza al cerrar (aunque el alumno ya no esté) y aparece en el caso y la bitácora.
const { DATA_DIR } = require('./entorno');
const fs = require('fs');
const path = require('path');
const http = require('http');
const test = require('node:test');
const assert = require('node:assert/strict');
const jpeg = require('jpeg-js');

const app = require('../src/app');
const { abrirDb } = require('../src/services/asistencia');
const { borrarDatosSincronizados } = require('../src/services/limpieza');
const { obtenerCaso } = require('../src/services/casos');
const { lineaDeTiempo } = require('../src/services/bitacora');
const ocr = require('../src/services/evidencia_ocr');
const { CARPETA } = require('../src/routes/evidencias');

const ADMIN = { usuario: 'admin', password: 'ClavePrueba123' };
const RUT = '23456789-6'; // ficticio
const IMAGEN = fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado_ficticio.jpg'));
const LOG = path.join(DATA_DIR, 'sistema.log');

// Otra foto distinta (otro sha256): una imagen lisa
const OTRA = Buffer.from(jpeg.encode({ width: 40, height: 40, data: Buffer.alloc(40 * 40 * 4, 200) }, 80).data);

let base;
let token;
let servidor;
let idCaso;
let idCitacion;

async function api(ruta, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${base}/api${ruta}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/octet-stream' } : {}), ...headers },
    body,
  });
  const tipo = res.headers.get('content-type') || '';
  const datos = tipo.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, datos, headers: res.headers };
}

const eventosLog = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '')
  .split('\n').filter(Boolean).map((l) => JSON.parse(l));

test.before(async () => {
  servidor = http.createServer(app);
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${servidor.address().port}`;
  const creado = await fetch(`${base}/api/setup/admin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...ADMIN, confirmar: ADMIN.password }),
  });
  assert.equal(creado.status, 201);
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ADMIN),
  });
  token = (await login.json()).token;

  const db = abrirDb();
  db.prepare("INSERT INTO alumno (rut, nombres, apellidos) VALUES (?, 'Juan', 'Pérez Soto')").run(RUT);
  ({ lastInsertRowid: idCaso } = db.prepare(`INSERT INTO caso (rut, nombres, apellidos, curso, motivo, estado, creado_en, actualizado_en)
    VALUES (?, 'Juan', 'Pérez Soto', '1°A', 'patron', 'citado', '2026-12-15T10:00:00', '2026-12-15T10:00:00')`).run(RUT));
  ({ lastInsertRowid: idCitacion } = db.prepare(`INSERT INTO citacion (id_caso, fecha, hora, lugar, estado, creado_en, actualizado_en)
    VALUES (?, '2026-12-16', '10:00', 'Oficina', 'agendada', '2026-12-15T10:00:00', '2026-12-15T10:00:00')`).run(idCaso));
  idCaso = Number(idCaso);
  idCitacion = Number(idCitacion);
  db.close();
});

test.after(async () => {
  await ocr.cerrarOcr();
  servidor.closeAllConnections();
  servidor.close();
});

test('leer-acta: una hoja que no es el acta avisa y no guarda nada (OCR real)', async () => {
  const r = await api(`/evidencias/leer-acta?citacion=${idCitacion}`, { method: 'POST', body: IMAGEN });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.datos.hayTexto, false);
  assert.match(r.datos.avisos[0], /No reconocí el acta/);
  assert.equal(fs.existsSync(CARPETA) ? fs.readdirSync(CARPETA).length : 0, 0);
});

test('leer-acta y subir: tipos falsos, sin archivo y citación inexistente', async () => {
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64)]);
  const falso = await api(`/evidencias/leer-acta?citacion=${idCitacion}`, { method: 'POST', body: exe });
  assert.equal(falso.status, 400);
  assert.equal(falso.datos.codigo, 'TIPO_NO_PERMITIDO');
  assert.equal((await api(`/evidencias/citacion/${idCitacion}`, { method: 'POST', body: exe })).status, 400);
  assert.equal((await api(`/evidencias/citacion/${idCitacion}`, { method: 'POST' })).status, 400);
  assert.equal((await api('/evidencias/citacion/9999', { method: 'POST', body: IMAGEN })).status, 404);
  assert.equal((await api('/evidencias/citacion/abc', { method: 'POST', body: IMAGEN })).status, 404);
  assert.equal(fs.existsSync(CARPETA) ? fs.readdirSync(CARPETA).length : 0, 0);
});

test('subir el acta: cifrada, ligada a la citación y con registro en el log', async () => {
  const r = await api(`/evidencias/citacion/${idCitacion}`, {
    method: 'POST', body: IMAGEN, headers: { 'x-nombre-archivo': encodeURIComponent('acta firmada.jpg') },
  });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  assert.equal(r.datos.evidencia.idCitacion, idCitacion);
  assert.equal(r.datos.evidencia.rut, RUT);
  assert.equal(r.datos.evidencia.tipo, 'ACTA DE REUNIÓN');
  assert.equal(r.datos.evidencia.desde, '2026-12-16');
  assert.equal(r.datos.evidencia.hasta, '2026-12-16');

  const archivos = fs.readdirSync(CARPETA);
  assert.equal(archivos.length, 1);
  assert.notEqual(fs.readFileSync(path.join(CARPETA, archivos[0])).subarray(0, 3).toString('hex'), 'ffd8ff', 'está cifrada');

  const descargado = await api(`/evidencias/${r.datos.evidencia.id}/archivo`);
  assert.equal(descargado.status, 200);
  assert.ok(Buffer.compare(descargado.datos, IMAGEN) === 0, 'mismos bytes');

  const subida = eventosLog().filter((e) => e.evento === 'evidencia.subida').at(-1);
  assert.equal(subida.detalle.citacion, idCitacion);
});

test('el mismo archivo no se guarda dos veces', async () => {
  const r = await api(`/evidencias/citacion/${idCitacion}`, { method: 'POST', body: IMAGEN });
  assert.equal(r.status, 200);
  assert.equal(r.datos.repetido, true);
  assert.equal(fs.readdirSync(CARPETA).length, 1);
});

test('el caso trae id_acta y la bitácora muestra el hito del acta', () => {
  const db = abrirDb();
  const citacion = obtenerCaso(db, idCaso).citaciones[0];
  assert.ok(citacion.id_acta > 0);
  const hitos = lineaDeTiempo(db, RUT).filter((h) => h.origen === 'documento');
  assert.equal(hitos.length, 1);
  assert.equal(hitos[0].titulo, 'Adjuntó el acta firmada de la reunión del 16-12-2026');
  db.close();
});

test('el acta NO cuenta como documento adjunto de unas faltas de ese día', async () => {
  const db = abrirDb();
  db.prepare("INSERT INTO curso (nombre) VALUES ('1°A')").run();
  const curso = db.prepare("SELECT id_curso FROM curso WHERE nombre = '1°A'").get().id_curso;
  const { lastInsertRowid: matricula } = db.prepare('INSERT INTO matricula (rut_alumno, id_curso, anio) VALUES (?, ?, 2026)').run(RUT, curso);
  db.prepare("INSERT INTO asistencia (id_matricula, fecha, estado) VALUES (?, '2026-12-16', 'A')").run(matricula);
  db.close();
  const r = await api(`/asistencia/alumnos/${RUT}`);
  assert.equal(r.status, 200);
  const falta = r.datos.inasistencias.find((f) => f.fecha === '2026-12-16');
  assert.ok(falta, 'la falta del día de la reunión existe');
  assert.ok(!falta.adjunto, 'el acta firmada no es un documento que justifique la falta');
});

test('subir otra foto reemplaza a la anterior (borra el archivo viejo)', async () => {
  const antes = fs.readdirSync(CARPETA);
  const r = await api(`/evidencias/citacion/${idCitacion}`, { method: 'POST', body: OTRA });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  const despues = fs.readdirSync(CARPETA);
  assert.equal(despues.length, 1);
  assert.notDeepEqual(despues, antes);
  const db = abrirDb();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM evidencia WHERE id_citacion = ?').get(idCitacion).n, 1);
  assert.equal(obtenerCaso(db, idCaso).citaciones[0].id_acta, r.datos.evidencia.id);
  db.close();
});

test('si el alumno ya no está (limpieza al cerrar), subir el acta lo vuelve a crear desde el caso', async () => {
  const db = abrirDb();
  // Quita el acta y el alumno, como si la limpieza al cerrar ya hubiera corrido
  db.prepare('DELETE FROM evidencia WHERE id_citacion = ?').run(idCitacion);
  db.prepare('DELETE FROM matricula WHERE rut_alumno = ?').run(RUT);
  borrarDatosSincronizados(db);
  assert.equal(db.prepare('SELECT 1 FROM alumno WHERE rut = ?').get(RUT), undefined);
  db.close();
  for (const f of fs.readdirSync(CARPETA)) fs.rmSync(path.join(CARPETA, f));

  const r = await api(`/evidencias/citacion/${idCitacion}`, { method: 'POST', body: IMAGEN });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  const db2 = abrirDb();
  const alumno = db2.prepare('SELECT nombres, apellidos FROM alumno WHERE rut = ?').get(RUT);
  assert.deepEqual({ ...alumno }, { nombres: 'Juan', apellidos: 'Pérez Soto' });
  // Y con el acta ligada, la limpieza ya no lo borra
  borrarDatosSincronizados(db2);
  assert.ok(db2.prepare('SELECT 1 FROM alumno WHERE rut = ?').get(RUT));
  assert.equal(db2.prepare('SELECT COUNT(*) AS n FROM evidencia WHERE id_citacion = ?').get(idCitacion).n, 1);
  db2.close();
});

test('sin sesión no se sube ni se lee un acta', async () => {
  for (const ruta of [`/evidencias/citacion/${idCitacion}`, '/evidencias/leer-acta']) {
    const r = await fetch(`${base}/api${ruta}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: IMAGEN });
    assert.equal(r.status, 401);
  }
});
