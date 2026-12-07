// Evidencia del justificativo (routes/evidencias.js + services/evidencia_ocr.js), de punta a punta:
// OCR local de una imagen FICTICIA (test/fixtures/certificado_ficticio.jpg) y de un PDF con texto,
// subida cifrada, descarga idéntica, rechazo de tipos falsos, limpieza al cerrar y eliminación.
const { DATA_DIR } = require('./entorno');
const fs = require('fs');
const path = require('path');
const http = require('http');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = require('../src/app');
const { abrirDb } = require('../src/services/asistencia');
const { borrarDatosSincronizados } = require('../src/services/limpieza');
const ocr = require('../src/services/evidencia_ocr');
const { CARPETA } = require('../src/routes/evidencias');

const ADMIN = { usuario: 'admin', password: 'ClavePrueba123' };
const RUT = '23456789-6'; // ficticio
const LICENCIA = 'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA';
const IMAGEN = fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado_ficticio.jpg'));
const LOG = path.join(DATA_DIR, 'sistema.log');

let base;
let token;
let servidor;

async function api(ruta, { method = 'GET', body, json, headers = {} } = {}) {
  const res = await fetch(`${base}/api${ruta}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(json ? { 'content-type': 'application/json' } : {}),
      ...(body ? { 'content-type': 'application/octet-stream' } : {}),
      ...headers,
    },
    body: json ? JSON.stringify(json) : body,
  });
  const tipo = res.headers.get('content-type') || '';
  const datos = tipo.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, datos, headers: res.headers };
}

function pdfConTexto(lineas) {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve) => {
    const doc = new PDFDocument();
    const partes = [];
    doc.on('data', (p) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    for (const linea of lineas) doc.text(linea);
    doc.end();
  });
}

const eventosLog = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '')
  .split('\n').filter(Boolean).map((l) => JSON.parse(l).evento);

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
  db.close();
});

test.after(async () => {
  await ocr.cerrarOcr();
  servidor.closeAllConnections();
  servidor.close();
});

test('OCR local de la imagen ficticia: tipo, RUTs, médico y reposo', async () => {
  const texto = await ocr.leerTexto(IMAGEN, 'image/jpeg');
  const datos = ocr.extraerDatos(texto, { rutAlumno: RUT, hoy: '2026-12-06' });
  assert.equal(datos.tipo, LICENCIA);
  assert.equal(datos.rutAlumnoCoincide, true);
  assert.equal(datos.medicoRut, '12345678-5');
  assert.equal(datos.medicoNombre, 'Pedro González Rojas');
  assert.equal(datos.desde, '2026-12-02');
  assert.equal(datos.hasta, '2026-12-04');
});

test('PDF con texto se lee sin OCR', async () => {
  const pdf = await pdfConTexto(['Certificado medico (ficticio)', `Paciente RUT ${RUT}`, 'Reposo por 2 dias desde el 01/12/2026.']);
  const datos = ocr.extraerDatos(await ocr.leerTexto(pdf, 'application/pdf'), { rutAlumno: RUT, hoy: '2026-12-06' });
  assert.equal(datos.rutAlumnoCoincide, true);
  assert.equal(datos.desde, '2026-12-01');
  assert.equal(datos.hasta, '2026-12-02');
});

test('POST /evidencias/leer responde los datos y no guarda nada', async () => {
  const r = await api(`/evidencias/leer?rut=${RUT}`, { method: 'POST', body: IMAGEN });
  assert.equal(r.status, 200, JSON.stringify(r.datos));
  assert.equal(r.datos.mime, 'image/jpeg');
  assert.equal(r.datos.datos.tipo, LICENCIA);
  assert.equal(r.datos.datos.rutAlumnoCoincide, true);
  assert.ok(!JSON.stringify(r.datos).match(/faringo/i), 'no devuelve el diagnóstico');
  assert.equal(fs.existsSync(CARPETA) ? fs.readdirSync(CARPETA).length : 0, 0);
});

test('tipos falsos o sin archivo → 400', async () => {
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64)]);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  for (const ruta of ['/evidencias/leer', `/evidencias/alumno/${RUT}?desde=2026-12-02&hasta=2026-12-04&tipo=x`]) {
    for (const body of [exe, svg]) {
      const r = await api(ruta, { method: 'POST', body, headers: { 'content-type': 'image/jpeg' } });
      assert.equal(r.status, 400);
      assert.equal(r.datos.codigo, 'TIPO_NO_PERMITIDO');
    }
  }
  assert.equal((await api('/evidencias/leer', { method: 'POST', json: {} })).status, 400);
});

test('validación de los datos del documento', async () => {
  const subir = (query) => api(`/evidencias/alumno/${RUT}?${new URLSearchParams(query)}`, { method: 'POST', body: IMAGEN });
  const bien = { desde: '2026-12-02', hasta: '2026-12-04', tipo: LICENCIA };
  assert.equal((await subir({ ...bien, hasta: '2026-12-01' })).status, 400);
  assert.equal((await subir({ ...bien, desde: '02/12/2026' })).status, 400);
  assert.equal((await subir({ ...bien, tipo: 'NO SE HA JUSTIFICADO' })).status, 400);
  assert.equal((await subir({ ...bien, aplicaA: 'otro' })).status, 400);
  assert.equal((await subir({ ...bien, medicoRut: '12.345.678-4' })).status, 400);
  const otro = await api(`/evidencias/alumno/11111111-1?${new URLSearchParams(bien)}`, { method: 'POST', body: IMAGEN });
  assert.equal(otro.status, 404);
});

let id;

test('subir: guarda cifrado, lista y devuelve los mismos bytes', async () => {
  const query = new URLSearchParams({
    desde: '2026-12-02', hasta: '2026-12-04', tipo: LICENCIA, aplicaA: 'inasistencia',
    medicoNombre: 'Pedro González Rojas', medicoRut: '12.345.678-5',
  });
  const r = await api(`/evidencias/alumno/23.456.789-6?${query}`, {
    method: 'POST', body: IMAGEN, headers: { 'x-nombre-archivo': encodeURIComponent('C:\\fotos\\certificado ñ.jpg') },
  });
  assert.equal(r.status, 201, JSON.stringify(r.datos));
  id = r.datos.evidencia.id;
  assert.equal(r.datos.evidencia.rut, RUT);
  assert.equal(r.datos.evidencia.nombre, 'certificado ñ.jpg');
  assert.equal(r.datos.evidencia.medicoRut, '12345678-5');
  assert.equal(r.datos.evidencia.tamano, IMAGEN.length);

  // En disco: un solo archivo, sin los bytes originales
  const archivos = fs.readdirSync(CARPETA);
  assert.equal(archivos.length, 1);
  const enDisco = fs.readFileSync(path.join(CARPETA, archivos[0]));
  assert.equal(enDisco.indexOf(IMAGEN.subarray(200, 264)), -1);
  assert.notEqual(enDisco.subarray(0, 3).toString('hex'), 'ffd8ff');

  const lista = await api(`/evidencias/alumno/${RUT}`);
  assert.equal(lista.datos.evidencias.length, 1);
  assert.equal(lista.datos.evidencias[0].archivo, undefined, 'no expone el nombre del archivo cifrado');

  const archivo = await api(`/evidencias/${id}/archivo`);
  assert.equal(archivo.status, 200);
  assert.equal(archivo.headers.get('content-type'), 'image/jpeg');
  assert.equal(archivo.headers.get('cache-control'), 'no-store');
  assert.ok(Buffer.compare(archivo.datos, IMAGEN) === 0, 'mismos bytes');

  // El mismo archivo no se guarda dos veces
  const repetido = await api(`/evidencias/alumno/${RUT}?${query}`, { method: 'POST', body: IMAGEN });
  assert.equal(repetido.status, 200);
  assert.equal(repetido.datos.repetido, true);
  assert.equal(fs.readdirSync(CARPETA).length, 1);

  const eventos = eventosLog();
  assert.ok(eventos.includes('evidencia.subida'));
  assert.ok(eventos.includes('evidencia.vista'));
});

test('sin sesión no se ve el documento', async () => {
  const r = await fetch(`${base}/api/evidencias/${id}/archivo`);
  assert.equal(r.status, 401);
});

test('la limpieza al cerrar conserva el documento y a su alumno', () => {
  const db = abrirDb();
  borrarDatosSincronizados(db);
  assert.ok(db.prepare('SELECT 1 FROM alumno WHERE rut = ?').get(RUT));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM evidencia').get().n, 1);
  db.close();
});

test('eliminar borra la fila y el archivo, y queda en el log', async () => {
  const r = await api(`/evidencias/${id}`, { method: 'DELETE' });
  assert.equal(r.status, 200);
  assert.equal(fs.readdirSync(CARPETA).length, 0);
  assert.equal((await api(`/evidencias/alumno/${RUT}`)).datos.evidencias.length, 0);
  assert.equal((await api(`/evidencias/${id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await api(`/evidencias/${id}/archivo`)).status, 404);
  assert.ok(eventosLog().includes('evidencia.eliminada'));

  // Sin justificativos ni documentos, la limpieza ya puede borrar al alumno
  const db = abrirDb();
  borrarDatosSincronizados(db);
  assert.equal(db.prepare('SELECT 1 FROM alumno WHERE rut = ?').get(RUT), undefined);
  db.close();
});
