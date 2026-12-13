// Ingresar, editar y eliminar observaciones en el portal (routes/sync.js → /api/sync/observaciones)
// contra un portal SIMULADO: se reemplazan abrirSesion y extractores/observacion_portal.js por
// funciones que trabajan sobre una tabla en memoria con el mismo formato de la ventana
// Observaciones. Cubre la validación previa (sin abrir el portal), la relectura que deja al día
// solo al alumno, los errores del portal, el candado y que la tarea no exponga datos del alumno.
// Datos inventados.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');

const { formatearRut } = require('../src/services/asistencia');
const { parsearObservaciones, coincideObservacion } = require('../src/services/observaciones');
const { diaDeClasesAnterior } = require('../src/services/feriados');

const pad = (n) => String(n).padStart(2, '0');
const hoy = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
const DIA_CLASES = diaDeClasesAnterior(hoy);
const SABADO = (() => {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 1) % 7));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();
const ddmmaaaa = (iso) => iso.split('-').reverse().join('-');

// ---- Portal simulado ----
const HEADERS = ['Alumno', 'Curso', 'Fecha observación', 'Fecha ingreso', 'Ingresada por', 'Asignatura',
  'Tipo observación', 'Observación', 'Etapa', 'Revisado', 'Acción'];
const ALUMNOS = {
  '11111111-1': { nombre: 'Prueba Uno, Ana', curso: '7°A' },
  '22222222-2': { nombre: 'Prueba Dos, Beto', curso: '8°B' },
};
let segundos = 0;
const fila = (rut, { fecha, ingresadaPor = 'DOCENTE FICTICIO', asignatura = 'Matemática', tipo, etapa = 'Ingreso', revisado = false, texto }) => {
  segundos += 1;
  return [`${ALUMNOS[rut].nombre}\n${formatearRut(rut)}`, ALUMNOS[rut].curso, ddmmaaaa(fecha),
    `${ddmmaaaa(fecha)} 10:00:${pad(segundos % 60)}`, ingresadaPor.toUpperCase(), asignatura, tipo.toUpperCase(),
    texto, etapa, revisado ? 'si' : 'no', ''];
};
const parsear = (f) => parsearObservaciones({ headers: HEADERS, filas: [f] })[0];
const ubicar = (original) => {
  const i = portal.filas.findIndex((f) => coincideObservacion(parsear(f), original));
  if (i < 0) throw Object.assign(new Error('No está'), { code: 'OBSERVACION_NO_ENCONTRADA' });
  return i;
};

const portal = { filas: [], sesiones: 0, pedidos: [], falla: {} };
const fallaSi = (paso) => {
  const error = portal.falla[paso];
  if (error) throw error;
};

function simular(ruta, exportaciones) {
  const archivo = require.resolve(path.join('..', 'src', 'extractores', ruta));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
}
simular('sesion_portal', {
  abrirSesion: async () => {
    portal.sesiones += 1;
    return { page: {}, cerrar: async () => {} };
  },
  irAMenu: async () => {},
  probarConexion: async () => {},
  URL_PORTAL_POR_DEFECTO: 'http://portal.invalid',
});
simular('observacion_portal', {
  ingresarObservacion: async (page, datos) => {
    portal.pedidos.push({ accion: 'ingresar', datos });
    fallaSi('escribir');
    if (!portal.falla.sinEfecto) portal.filas.push(fila(datos.rut, datos));
  },
  editarObservacion: async (page, original, datos) => {
    portal.pedidos.push({ accion: 'editar', original, datos });
    fallaSi('escribir');
    const i = ubicar(original);
    const actual = portal.filas[i];
    portal.filas[i] = [actual[0], actual[1], ddmmaaaa(datos.fecha), actual[3], actual[4], datos.asignatura,
      datos.tipo.toUpperCase(), datos.texto, datos.etapa, datos.revisado ? 'si' : 'no', ''];
  },
  eliminarObservacion: async (page, original) => {
    portal.pedidos.push({ accion: 'eliminar', original });
    fallaSi('escribir');
    portal.filas.splice(ubicar(original), 1);
  },
  leerObservacionesAlumno: async (page, rut) => {
    fallaSi('leer');
    // Como el buscador del portal: por RUT con puntos (también encuentra el RUT dentro del texto)
    const filas = portal.filas.filter((f) => f.join(' ').includes(formatearRut(rut)));
    return { headers: HEADERS, filas, totalDeclarado: filas.length };
  },
});

// ---- App ----
const app = require('../src/app');
const { abrirDb } = require('../src/services/asistencia');
const { guardarObservaciones } = require('../src/services/observaciones');
const tareas = require('../src/services/tareas_sync');

const ADMIN = { usuario: 'admin', password: 'ClavePrueba123' };
const CREDENCIALES = { usuario: 'inspector', pass: 'clave-portal' }; // desde el PC pueden venir en el cuerpo
let base;
let servidor;
let token;

async function api(ruta, { method = 'GET', body } = {}) {
  const res = await fetch(`${base}/api${ruta}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, datos: await res.json().catch(() => null) };
}

const db = () => abrirDb();
function observacionesLocales() {
  const conexion = db();
  const filas = conexion.prepare(`SELECT o.id_observacion AS id, m.rut_alumno AS rut, o.fecha, o.fecha_ingreso, o.texto,
      o.tipo, o.etapa, o.revisado, o.ingresada_por FROM observacion o JOIN matricula m ON m.id_matricula = o.id_matricula
    ORDER BY m.rut_alumno, o.fecha_ingreso`).all();
  conexion.close();
  return filas;
}
// Deja la BD local igual al portal (como tras una sincronización completa)
function sincronizar() {
  const conexion = db();
  guardarObservaciones(conexion, parsearObservaciones({ headers: HEADERS, filas: portal.filas }));
  conexion.close();
}
// Lo que el front manda de la observación que se ve en la ficha
const vista = ({ fecha, fecha_ingreso, texto }) => ({ fecha, fecha_ingreso, texto });
const nueva = (cambios = {}) => ({
  ...CREDENCIALES, rut: '11.111.111-1', fecha: DIA_CLASES, ingresadaPor: 'Inspectora', asignatura: 'Inspectoría General',
  tipo: 'Anotación negativa', etapa: 'Ingreso', revisado: false, texto: 'Sale de la sala sin autorización.', ...cambios,
});

test.before(async () => {
  servidor = http.createServer(app);
  await new Promise((resolve) => { servidor.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${servidor.address().port}`;
  assert.equal((await api('/setup/admin', { method: 'POST', body: { ...ADMIN, confirmar: ADMIN.password } })).status, 201);
  token = (await api('/auth/login', { method: 'POST', body: ADMIN })).datos.token;

  // Cada alumno tiene una observación (al guardarlas quedan también su curso y su matrícula)
  portal.filas = [
    fila('11111111-1', { fecha: DIA_CLASES, tipo: 'Observación general', texto: 'Trabaja bien.' }),
    fila('22222222-2', { fecha: DIA_CLASES, tipo: 'Anotación positiva', texto: 'Ayuda a sus compañeros.' }),
  ];
  sincronizar();
});

test.beforeEach(() => {
  portal.falla = {};
  portal.pedidos = [];
});

test.after(() => {
  servidor.closeAllConnections();
  servidor.close();
});

test('valida antes de abrir el portal: día sin clases, datos incompletos o alumno desconocido', async () => {
  const sesiones = portal.sesiones;
  const sabado = await api('/sync/observaciones', { method: 'POST', body: nueva({ fecha: SABADO }) });
  assert.equal(sabado.status, 400);
  assert.match(sabado.datos.mensaje, /no es un día de clases/);
  assert.equal((await api('/sync/observaciones', { method: 'POST', body: nueva({ texto: ' ' }) })).status, 400);
  const desconocido = await api('/sync/observaciones', { method: 'POST', body: nueva({ rut: '33333333-3' }) });
  assert.equal(desconocido.status, 404);
  assert.equal(desconocido.datos.codigo, 'ALUMNO_NO_ENCONTRADO');
  assert.equal((await api('/sync/observaciones/999999', { method: 'PUT', body: nueva() })).status, 404);
  // Un id que ahora es de otra observación (los ids se reutilizan al releer): 409 sin tocar el portal
  const [una, otra] = observacionesLocales();
  const ajeno = await api(`/sync/observaciones/${una.id}`, { method: 'PUT', body: { ...nueva(), original: vista(otra) } });
  assert.equal(ajeno.status, 409);
  assert.equal(ajeno.datos.codigo, 'OBSERVACION_NO_ENCONTRADA');
  assert.equal((await api(`/sync/observaciones/${una.id}/eliminar`, { method: 'POST', body: { original: vista(otra) } })).status, 409);
  assert.equal((await api(`/sync/observaciones/${una.id}/eliminar`, { method: 'POST', body: {} })).status, 400);
  assert.equal((await api('/sync/observaciones/abc/eliminar', { method: 'POST', body: {} })).status, 404);
  assert.equal(portal.sesiones, sesiones, 'no debe abrir el portal');
});

test('ingresar: escribe en el portal, relee al alumno y no toca a los demás', async () => {
  const otroAntes = observacionesLocales().filter((o) => o.rut === '22222222-2');
  const { status, datos } = await api('/sync/observaciones', { method: 'POST', body: nueva({ tipo: 'ANOTACIÓN NEGATIVA' }) });
  assert.equal(status, 200, JSON.stringify(datos));
  assert.deepEqual(datos, { ok: true, accion: 'ingresada', advertencias: [] });

  const [pedido] = portal.pedidos;
  assert.equal(pedido.datos.rut, '11111111-1');
  assert.equal(pedido.datos.curso, '7°A'); // el curso guardado en la app, para elegirlo en el formulario
  assert.equal(pedido.datos.tipo, 'Anotación negativa');
  assert.equal(pedido.datos.ingresadaPor, 'Inspectora');

  const locales = observacionesLocales();
  assert.deepEqual(locales.filter((o) => o.rut === '11111111-1').map((o) => o.texto),
    ['Trabaja bien.', 'Sale de la sala sin autorización.']);
  assert.deepEqual(locales.filter((o) => o.rut === '22222222-2'), otroAntes);

  // La tarea la ve cualquier sesión: solo la acción, sin RUT ni texto
  const { tarea } = (await api('/sync/tarea')).datos;
  assert.equal(tarea.tipo, 'observacion');
  assert.deepEqual(tarea.parametros, { accion: 'ingresar' });
  assert.doesNotMatch(JSON.stringify(tarea), /11111111|111\.111|Sale de la sala/);
});

test('el portal rechaza la observación: 422 con su mensaje y la ficha no cambia', async () => {
  const antes = observacionesLocales();
  portal.falla.escribir = Object.assign(new Error('La fecha de la observación no es un día de clases (fin de semana, feriado o vacaciones).'),
    { code: 'PORTAL_RECHAZO' });
  const { status, datos } = await api('/sync/observaciones', { method: 'POST', body: nueva() });
  assert.equal(status, 422);
  assert.equal(datos.codigo, 'PORTAL_RECHAZO');
  assert.match(datos.mensaje, /no es un día de clases/);
  assert.deepEqual(observacionesLocales(), antes);
});

test('se guardó pero no se pudo releer: 200 con advertencia (no se reintenta)', async () => {
  portal.falla.leer = new Error('La tabla no cambió');
  const filas = portal.filas.length;
  const { status, datos } = await api('/sync/observaciones', { method: 'POST', body: nueva({ texto: 'Sin relectura.' }) });
  assert.equal(status, 200);
  assert.equal(datos.advertencias.length, 1);
  assert.match(datos.advertencias[0], /próxima sincronización/);
  assert.equal(portal.pedidos.length, 1, 'una sola escritura');
  assert.equal(portal.filas.length, filas + 1);
  sincronizar();
});

test('el portal no muestra el cambio: 502 PORTAL_SIN_CONFIRMAR', async () => {
  portal.falla.sinEfecto = true;
  const { status, datos } = await api('/sync/observaciones', { method: 'POST', body: nueva({ texto: 'No quedó.' }) });
  assert.equal(status, 502);
  assert.equal(datos.codigo, 'PORTAL_SIN_CONFIRMAR');
});

test('editar: busca la original en el portal y deja la ficha con los cambios', async () => {
  const original = observacionesLocales().find((o) => o.texto === 'Trabaja bien.');
  const cambios = { fecha: DIA_CLASES, asignatura: 'Lenguaje', tipo: 'Anotación positiva', etapa: 'Cerrada', revisado: true, texto: 'Trabaja muy bien.' };
  const { status, datos } = await api(`/sync/observaciones/${original.id}`, {
    method: 'PUT', body: { ...CREDENCIALES, ...cambios, original: vista(original) },
  });
  assert.equal(status, 200, JSON.stringify(datos));
  assert.equal(datos.accion, 'editada');

  const [pedido] = portal.pedidos;
  assert.equal(pedido.original.texto, 'Trabaja bien.');
  assert.match(pedido.original.fecha_ingreso, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal('ingresadaPor' in pedido.datos, false, 'al editar no cambia quién la ingresó');

  const editada = observacionesLocales().find((o) => o.texto === 'Trabaja muy bien.');
  assert.equal(editada.tipo, 'Anotación positiva');
  assert.equal(editada.etapa, 'Cerrada');
  assert.equal(editada.revisado, 1);
  assert.equal(editada.ingresada_por, 'Docente Ficticio');
});

test('editar una observación que cambió en el portal: 409 y no se edita otra', async () => {
  const original = observacionesLocales().find((o) => o.texto === 'Trabaja muy bien.');
  const i = portal.filas.findIndex((f) => f[7] === 'Trabaja muy bien.');
  portal.filas[i][7] = 'Otro profesor la cambió.';
  const { status, datos } = await api(`/sync/observaciones/${original.id}`, {
    method: 'PUT',
    body: {
      ...CREDENCIALES, fecha: DIA_CLASES, asignatura: 'Lenguaje', tipo: 'Anotación positiva', texto: 'Mi cambio.', original: vista(original),
    },
  });
  assert.equal(status, 409);
  assert.equal(datos.codigo, 'OBSERVACION_NO_ENCONTRADA');
  assert.match(datos.mensaje, /La ficha quedó con lo que hay ahora en el portal/);
  assert.equal(portal.filas[i][7], 'Otro profesor la cambió.');
  // Se releyó al alumno: la ficha ya muestra la versión del portal (sin esperar una sincronización)
  const textos = observacionesLocales().map((o) => o.texto);
  assert.ok(textos.includes('Otro profesor la cambió.'));
  assert.ok(!textos.includes('Trabaja muy bien.'));
});

test('eliminar: la quita del portal y de la ficha', async () => {
  const original = observacionesLocales().find((o) => o.texto === 'Otro profesor la cambió.');
  const { status, datos } = await api(`/sync/observaciones/${original.id}/eliminar`, {
    method: 'POST', body: { ...CREDENCIALES, original: vista(original) },
  });
  assert.equal(status, 200, JSON.stringify(datos));
  assert.equal(datos.accion, 'eliminada');
  assert.equal(portal.filas.some((f) => f[7] === 'Otro profesor la cambió.'), false);
  assert.equal(observacionesLocales().some((o) => o.texto === 'Otro profesor la cambió.'), false);
  assert.equal(observacionesLocales().filter((o) => o.rut === '22222222-2').length, 1);
});

test('sin credenciales del portal no se abre el navegador', async () => {
  const sesiones = portal.sesiones;
  const cuerpo = nueva();
  delete cuerpo.usuario;
  delete cuerpo.pass;
  const { status, datos } = await api('/sync/observaciones', { method: 'POST', body: cuerpo });
  assert.equal(status, 400);
  assert.equal(datos.codigo, 'CREDENCIALES_REQUERIDAS');
  assert.equal(portal.sesiones, sesiones);
});

test('con una sincronización en curso responde 409 SINCRONIZACION_EN_CURSO', async () => {
  let terminar;
  const { terminado } = tareas.ejecutar({ tipo: 'completa', parametros: {}, origen: 'pc' },
    () => new Promise((resolve) => { terminar = () => resolve({ estado: 200, datos: { ok: true } }); }));
  try {
    const { status, datos } = await api('/sync/observaciones', { method: 'POST', body: nueva() });
    assert.equal(status, 409);
    assert.equal(datos.codigo, 'SINCRONIZACION_EN_CURSO');
    assert.equal(portal.pedidos.length, 0);
  } finally {
    terminar();
    await terminado;
  }
});
