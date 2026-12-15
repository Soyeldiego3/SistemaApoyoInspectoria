// Prueba de integración de la API, sobre una carpeta de datos vacía (la base de datos se crea
// sola). Simula el túnel de Cloudflare con un segundo listener que marca req.viaTunel, igual que
// services/tunel.js, para comprobar que desde internet no se llega a nada exclusivo del PC.
const { DATA_DIR } = require('./entorno');
const fs = require('fs');
const path = require('path');
const http = require('http');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = require('../src/app');
const acceso = require('../src/services/acceso_telefono');
const usuarios = require('../src/db/usuarios');
const { generarCodigo } = require('../src/services/qr_login');

const ADMIN = { usuario: 'admin', password: 'ClavePrueba123' };
let pc;    // http://127.0.0.1:<puerto> (como el PC)
let tunel; // listener que marca req.viaTunel (como lo que entra por cloudflared)
const servidores = [];

function escuchar(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler).listen(0, '127.0.0.1', () => {
      servidores.push(srv);
      resolve(`http://127.0.0.1:${srv.address().port}`);
    });
  });
}

async function api(base, ruta, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${base}/api${ruta}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, datos: await res.json().catch(() => null) };
}

test.before(async () => {
  pc = await escuchar(app);
  tunel = await escuchar((req, res) => { req.viaTunel = true; app(req, res); });
});

test.after(async () => {
  await acceso.desactivar('manual');
  for (const srv of servidores) {
    srv.closeAllConnections();
    srv.close();
  }
});

let tokenPc;

test('la base de datos se crea sola en una carpeta vacía', async () => {
  const { status } = await api(pc, '/salud');
  assert.equal(status, 200);
  assert.ok(fs.existsSync(path.join(DATA_DIR, 'inspectoria.db')));
});

test('primer arranque: crear el administrador y entrar desde el PC', async () => {
  assert.equal((await api(pc, '/setup/estado')).status, 200);
  const creado = await api(pc, '/setup/admin', { method: 'POST', body: { ...ADMIN, confirmar: ADMIN.password } });
  assert.equal(creado.status, 201, JSON.stringify(creado.datos));
  // Solo se puede crear el primero
  const repetido = await api(pc, '/setup/admin', { method: 'POST', body: { ...ADMIN, usuario: 'otro', confirmar: ADMIN.password } });
  assert.notEqual(repetido.status, 200);

  const login = await api(pc, '/auth/login', { method: 'POST', body: ADMIN });
  assert.equal(login.status, 200);
  tokenPc = login.datos.token;
  assert.equal((await api(pc, '/auth/yo', { token: tokenPc })).datos.rol, 'admin');
  const ajustes = await api(pc, '/ajustes', { token: tokenPc });
  assert.equal(ajustes.status, 200);
  // "Mostrar el navegador" parte apagado: la sincronización corre con el navegador oculto
  assert.equal(ajustes.datos.navegadorHeadless, true);
});

test('datos de demostración: solo admin, valida los meses y la revisión no guarda nada', async () => {
  const ruta = '/ajustes/demo/completar';
  const revision = await api(pc, ruta, { method: 'POST', token: tokenPc, body: { meses: 2, alertas: true, casos: true, simular: true } });
  assert.equal(revision.status, 200, JSON.stringify(revision.datos));
  assert.equal(revision.datos.simulado, true);
  assert.equal(revision.datos.respaldo, null); // la revisión no respalda
  assert.match(revision.datos.corte, /^\d{4}-\d{2}-01$/);
  assert.deepEqual(revision.datos.inasistencias, { justificativos: 0, dias: 0 });

  assert.equal((await api(pc, ruta, { method: 'POST', token: tokenPc, body: { meses: 0 } })).status, 400);
  assert.equal((await api(pc, ruta, { method: 'POST', token: tokenPc, body: { meses: 2, casos: 'si' } })).status, 400);
  const deshacer = await api(pc, '/ajustes/demo/deshacer', { method: 'POST', token: tokenPc, body: { simular: true } });
  assert.equal(deshacer.status, 200);
  assert.equal(deshacer.datos.justificativos, 0);

  // Un inspector no puede
  const inspector = { nombre: 'inspector.demo', password: 'ClavePrueba123' };
  assert.equal((await api(pc, '/usuarios', { method: 'POST', token: tokenPc, body: inspector })).status, 201);
  const { datos } = await api(pc, '/auth/login', { method: 'POST', body: { usuario: inspector.nombre, password: inspector.password } });
  assert.equal((await api(pc, ruta, { method: 'POST', token: datos.token, body: { simular: true } })).status, 403);
  assert.equal((await api(pc, '/usuarios/inspector.demo', { method: 'DELETE', token: tokenPc })).status, 200);
});

test('año escolar: se consulta, lo cambia admin o inspector, valida y se restablece', async () => {
  const ruta = '/ajustes/calendario';
  const consulta = await api(pc, `${ruta}?anio=2026`, { token: tokenPc });
  assert.equal(consulta.status, 200);
  assert.equal(consulta.datos.calendario.fin, '2026-12-18');
  assert.equal(consulta.datos.calendario.porDefecto, true);

  const cambio = {
    anio: 2026, fin: '2026-12-11',
    vacaciones: [{ nombre: 'Vacaciones de invierno', desde: '2026-06-22', hasta: '2026-07-03' }],
  };
  const guardado = await api(pc, ruta, { method: 'PUT', token: tokenPc, body: cambio });
  assert.equal(guardado.status, 200, JSON.stringify(guardado.datos));
  assert.equal(guardado.datos.calendario.porDefecto, false);
  assert.equal((await api(pc, `${ruta}?anio=2026`, { token: tokenPc })).datos.calendario.fin, '2026-12-11');

  const invalido = await api(pc, ruta, { method: 'PUT', token: tokenPc, body: { ...cambio, fin: '2026-05-01' } });
  assert.equal(invalido.status, 400);
  assert.match(invalido.datos.error, /entre octubre y diciembre/);

  // Un inspector también lo cambia (las fechas varían durante el año), y queda en el log quién fue
  const inspector = { nombre: 'inspector.calendario', password: 'ClavePrueba123' };
  assert.equal((await api(pc, '/usuarios', { method: 'POST', token: tokenPc, body: inspector })).status, 201);
  const { datos } = await api(pc, '/auth/login', { method: 'POST', body: { usuario: inspector.nombre, password: inspector.password } });
  assert.equal((await api(pc, ruta, { token: datos.token })).status, 200);
  const delInspector = await api(pc, ruta, { method: 'PUT', token: datos.token, body: { ...cambio, fin: '2026-12-10' } });
  assert.equal(delInspector.status, 200, JSON.stringify(delInspector.datos));
  assert.equal((await api(pc, `${ruta}?anio=2026`, { token: tokenPc })).datos.calendario.fin, '2026-12-10');
  const restablecidoPorInspector = await api(pc, `${ruta}?anio=2026`, { method: 'DELETE', token: datos.token });
  assert.equal(restablecidoPorInspector.status, 200);
  assert.equal(restablecidoPorInspector.datos.calendario.porDefecto, true);
  const log = fs.readFileSync(path.join(DATA_DIR, 'sistema.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.ok(log.some((e) => e.evento === 'ajustes.calendario_modificado' && e.usuario === inspector.nombre));
  assert.ok(log.some((e) => e.evento === 'ajustes.calendario_restablecido' && e.usuario === inspector.nombre));
  // ...pero lo que sigue siendo del admin sigue siéndolo
  assert.equal((await api(pc, '/ajustes/navegador', { method: 'PUT', token: datos.token, body: { navegadorHeadless: true } })).status, 403);
  assert.equal((await api(pc, '/ajustes/calendario?anio=2026', { method: 'PUT', body: cambio })).status, 401);
  assert.equal((await api(pc, '/usuarios/inspector.calendario', { method: 'DELETE', token: tokenPc })).status, 200);

  const restablecido = await api(pc, `${ruta}?anio=2026`, { method: 'DELETE', token: tokenPc });
  assert.equal(restablecido.status, 200);
  assert.equal(restablecido.datos.calendario.fin, '2026-12-18');
  assert.equal(restablecido.datos.calendario.porDefecto, true);
});

test('año escolar: un receso nuevo deja de contar al tiro y quitarlo dice qué días volver a traer', async () => {
  const { abrirDb, guardar } = require('../src/services/asistencia');
  const db = abrirDb();
  const alumno = { rut: '44444444-4', nombres: 'Dani', apellidos: 'Receso' }; // ficticio
  const registros = [{ fecha: '2026-09-10', estado: 'P' }, { fecha: '2026-09-15', estado: 'A' }];
  guardar(db, { curso: '8°B', anio: 2026, mes: 9, alumnos: [{ ...alumno, registros }] });
  const fechas = () => db.prepare(`SELECT a.fecha FROM asistencia a JOIN matricula m ON m.id_matricula = a.id_matricula
    WHERE m.rut_alumno = '44444444-4' ORDER BY a.fecha`).pluck().all();
  assert.deepEqual(fechas(), ['2026-09-10', '2026-09-15']);

  const ruta = '/ajustes/calendario';
  const invierno = { nombre: 'Vacaciones de invierno', desde: '2026-06-22', hasta: '2026-07-03' };
  const receso = { tipo: 'receso', nombre: '', desde: '2026-09-14', hasta: '2026-09-17' }; // sin descripción
  const conReceso = await api(pc, ruta, {
    method: 'PUT', token: tokenPc, body: { anio: 2026, fin: '2026-12-18', vacaciones: [invierno, receso] },
  });
  assert.equal(conReceso.status, 200, JSON.stringify(conReceso.datos));
  assert.equal(conReceso.datos.diasLiberados, null);
  assert.deepEqual(fechas(), ['2026-09-10']); // la falta del 15-09 ya no cuenta

  // Los calendarios marcan esos días como vacaciones
  const { datos } = await api(pc, '/feriados?desde=2026-09-01&hasta=2026-09-30', { token: tokenPc });
  assert.deepEqual(datos.vacaciones.map((v) => v.fecha), ['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17']);
  assert.deepEqual(datos.vacaciones[0], { fecha: '2026-09-14', tipo: 'receso', nombre: null });
  const dia = await api(pc, '/feriados/dia?fecha=2026-09-15', { token: tokenPc });
  assert.equal(dia.datos.sinClases.periodo, 'receso');
  assert.ok(datos.feriados.some((f) => f.fecha === '2026-09-18'));

  // Si el colegio decide que sí cuentan, se quita el receso: hay que volver a traer esos días
  const sinReceso = await api(pc, ruta, {
    method: 'PUT', token: tokenPc, body: { anio: 2026, fin: '2026-12-18', vacaciones: [invierno] },
  });
  assert.deepEqual(sinReceso.datos.diasLiberados, { desde: '2026-09-14', hasta: '2026-09-17' });
  assert.equal((await api(pc, `${ruta}?anio=2026`, { method: 'DELETE', token: tokenPc })).status, 200);
  db.close();
});

test('asistencia por clase de una semana: días, faltantes y bloques por alumno', async () => {
  const { abrirDb, guardar } = require('../src/services/asistencia');
  const db = abrirDb();
  guardar(db, {
    curso: '7°A', anio: 2026, mes: 8,
    alumnos: [{ rut: '22222222-2', nombres: 'Luis', apellidos: 'Prueba', registros: [{ fecha: '2026-08-25', estado: 'P' }] }],
  });
  const idMat = db.prepare("SELECT id_matricula FROM matricula WHERE rut_alumno = '22222222-2'").pluck().get();
  const insertar = db.prepare('INSERT INTO asistencia_clase (id_matricula, fecha, hora_inicio, hora_fin, estado) VALUES (?, ?, ?, ?, ?)');
  insertar.run(idMat, '2026-08-25', '08:00', '08:45', 'A');
  insertar.run(idMat, '2026-08-25', '08:45', '09:30', 'P');
  // Otro alumno del mismo curso, para probar el filtro por RUT (pestaña "Por clase" de la ficha)
  guardar(db, {
    curso: '7°A', anio: 2026, mes: 8,
    alumnos: [{ rut: '33333333-3', nombres: 'Ana', apellidos: 'Otra', registros: [{ fecha: '2026-08-25', estado: 'P' }] }],
  });
  const idOtra = db.prepare("SELECT id_matricula FROM matricula WHERE rut_alumno = '33333333-3'").pluck().get();
  insertar.run(idOtra, '2026-08-25', '08:00', '08:45', 'P');
  db.close();

  const { status, datos } = await api(pc, '/asistencia/clase?desde=2026-08-24&hasta=2026-08-30', { token: tokenPc });
  assert.equal(status, 200, JSON.stringify(datos));
  assert.deepEqual(datos.dias, ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28']);
  assert.deepEqual(datos.faltantes, ['2026-08-24', '2026-08-26', '2026-08-27', '2026-08-28']);
  const [curso] = datos.cursos;
  assert.equal(curso.curso, '7°A');
  const luis = curso.alumnos.find((a) => a.rut === '22222222-2');
  assert.deepEqual(luis.dias['2026-08-25'].map((b) => b.estado), ['A', 'P']);
  assert.equal(curso.alumnos.length, 2);

  // Con rut (con puntos, como lo escribe el usuario): solo ese alumno; días y faltantes del colegio
  const solo = await api(pc, `/asistencia/clase?desde=2026-08-24&hasta=2026-08-30&curso=${encodeURIComponent('7°A')}&rut=22.222.222-2`, { token: tokenPc });
  assert.equal(solo.status, 200, JSON.stringify(solo.datos));
  assert.deepEqual(solo.datos.cursos.map((c) => c.alumnos.map((a) => a.rut)), [['22222222-2']]);
  assert.deepEqual(solo.datos.faltantes, datos.faltantes);

  const largo = await api(pc, '/asistencia/clase?desde=2026-08-01&hasta=2026-08-30', { token: tokenPc });
  assert.equal(largo.status, 400);
});

test('días sin clases: se informan con el día de clases anterior y no se piden al portal', async () => {
  const sabado = await api(pc, '/feriados/dia?fecha=2026-11-14', { token: tokenPc });
  assert.equal(sabado.status, 200);
  assert.deepEqual(sabado.datos.sinClases, { tipo: 'fin_de_semana', nombre: 'sábado' });
  assert.equal(sabado.datos.anteriorDeClases, '2026-11-13');
  const viernes = await api(pc, '/feriados/dia?fecha=2026-11-13', { token: tokenPc });
  assert.equal(viernes.datos.sinClases, null);
  assert.equal(viernes.datos.anteriorDeClases, null);
  assert.equal((await api(pc, '/feriados/dia?fecha=14-11-2026', { token: tokenPc })).status, 400);

  // Sin credenciales del portal: si fuera al portal respondería con error
  const traer = await api(pc, '/sync/asistencia-clase', { method: 'POST', token: tokenPc, body: { fecha: '2026-11-14' } });
  assert.equal(traer.status, 200, JSON.stringify(traer.datos));
  assert.deepEqual(traer.datos.fechas, []);
});

test('riesgo por asistencia: del año por defecto o del semestre con ?semestre=1|2 (Inicio)', async () => {
  const anual = await api(pc, '/auditoria/riesgo-asistencia', { token: tokenPc });
  assert.equal(anual.status, 200, JSON.stringify(anual.datos));
  assert.equal(anual.datos.base, 'anio');
  assert.equal(anual.datos.semestre, null);
  const semestral = await api(pc, '/auditoria/riesgo-asistencia?semestre=2', { token: tokenPc });
  assert.equal(semestral.status, 200, JSON.stringify(semestral.datos));
  assert.equal(semestral.datos.base, 'semestre');
  assert.equal(semestral.datos.semestre, 2);
  assert.ok(Array.isArray(semestral.datos.alumnos));
  // Un semestre que no existe se ignora: queda el del año
  assert.equal((await api(pc, '/auditoria/riesgo-asistencia?semestre=3', { token: tokenPc })).datos.base, 'anio');
});

test('la ficha del alumno trae sus observaciones, de la más reciente a la más antigua', async () => {
  const { abrirDb } = require('../src/services/asistencia');
  const { guardarObservaciones } = require('../src/services/observaciones');
  const db = abrirDb();
  const base = {
    rut: '22222222-2', nombres: 'Luis', apellidos: 'Prueba', curso: '7°A', fecha_ingreso: null,
    ingresada_por: 'Docente', asignatura: 'Historia', tipo: 'Anotación negativa', etapa: 'Ingreso', revisado: 0,
  };
  guardarObservaciones(db, [
    { ...base, fecha: '2026-08-10', texto: 'Antigua' },
    { ...base, fecha: '2026-08-20', texto: 'Reciente' },
  ]);
  db.close();

  const { status, datos } = await api(pc, '/asistencia/alumnos/22222222-2', { token: tokenPc });
  assert.equal(status, 200, JSON.stringify(datos));
  assert.deepEqual(datos.observaciones.map((o) => o.texto), ['Reciente', 'Antigua']);

  // La lista de Alumnos cuenta las del período (chip "Con observaciones")
  const lista = await api(pc, '/asistencia/alumnos?desde=2026-08-15&hasta=2026-08-31', { token: tokenPc });
  const luis = lista.datos.alumnos.find((a) => a.rut === '22222222-2');
  assert.equal(luis.observaciones, 1);
  assert.equal(luis.observacionesNegativas, 1);
});

test('agenda para imprimir: valida el período y la vista, y entrega JSON y PDF (no la toma /:id)', async () => {
  const malo = await api(pc, '/casos/agenda/impresion?desde=2026-12-10&hasta=2026-12-01', { token: tokenPc });
  assert.equal(malo.status, 400);
  const largo = await api(pc, '/casos/agenda/impresion?desde=2026-01-01&hasta=2026-12-31', { token: tokenPc });
  assert.equal(largo.status, 400);
  const vista = await api(pc, '/casos/agenda/impresion?desde=2026-12-07&hasta=2026-12-11&vista=otra', { token: tokenPc });
  assert.equal(vista.status, 400);

  const { status, datos } = await api(pc, '/casos/agenda/impresion?desde=2026-12-07&hasta=2026-12-11&vista=calendario', { token: tokenPc });
  assert.equal(status, 200, JSON.stringify(datos));
  assert.equal(datos.semanas.length, 1);
  assert.equal(datos.semanas[0].filas.length, 20);

  const res = await fetch(`${pc}/api/casos/agenda.pdf?desde=2026-12-07&hasta=2026-12-11&vista=dias`, {
    headers: { authorization: `Bearer ${tokenPc}` },
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition'), /Agenda de citaciones/);
  assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
});

test('error de la interfaz: pide sesión y queda en sistema.log sin RUT', async () => {
  const cuerpo = {
    mensaje: "TypeError: Cannot read properties of undefined (reading 'map')",
    componente: 'ListaAlertas',
    ruta: '/alumnos/12345678-9?vista=atrasos',
    componentes: ['at ListaAlertas (/assets/index.js:1:2)'],
    stack: ['at map (/assets/index.js:3:4)'],
  };
  assert.equal((await api(pc, '/error-interfaz', { method: 'POST', body: cuerpo })).status, 401);
  assert.equal((await api(pc, '/error-interfaz', { method: 'POST', token: tokenPc, body: {} })).status, 400);
  assert.equal((await api(pc, '/error-interfaz', { method: 'POST', token: tokenPc, body: cuerpo })).status, 204);

  const log = fs.readFileSync(path.join(DATA_DIR, 'sistema.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const registro = log.reverse().find((r) => r.evento === 'interfaz.error');
  assert.equal(registro.usuario, ADMIN.usuario);
  assert.equal(registro.detalle.componente, 'ListaAlertas');
  assert.equal(registro.detalle.ruta, '/alumnos/:rut?vista=atrasos');
  assert.ok(!JSON.stringify(registro).includes('12345678'));
});

test('reiniciar la app: solo dentro de Electron, que recibe el pedido', async () => {
  const electron = require('../src/services/electron');
  const sinElectron = await api(pc, '/ajustes/reiniciar', { method: 'POST', token: tokenPc });
  assert.equal(sinElectron.status, 409);
  assert.equal(sinElectron.datos.codigo, 'SIN_ELECTRON');
  // Por el túnel no se llega (es del PC)
  assert.equal((await api(tunel, '/ajustes/reiniciar', { method: 'POST', token: tokenPc })).status, 403);

  // Simula el canal con Electron
  const original = { disponible: electron.disponible, send: process.send };
  const enviados = [];
  electron.disponible = () => true;
  process.send = (mensaje) => { enviados.push(mensaje); return true; };
  try {
    const r = await api(pc, '/ajustes/reiniciar', { method: 'POST', token: tokenPc });
    assert.equal(r.status, 200);
    await new Promise((resolve) => { setImmediate(resolve); });
    assert.deepEqual(enviados, [{ type: 'app:reiniciar' }]);
  } finally {
    electron.disponible = original.disponible;
    if (original.send) process.send = original.send;
    else delete process.send;
  }
});

test('contraseña incorrecta → 401', async () => {
  const r = await api(pc, '/auth/login', { method: 'POST', body: { ...ADMIN, password: 'mala' } });
  assert.equal(r.status, 401);
});

test('sin token no hay datos', async () => {
  assert.equal((await api(pc, '/dashboard')).status, 401);
  assert.equal((await api(pc, '/dashboard', { token: 'token.falso' })).status, 401);
});

test('por el túnel no se puede entrar con contraseña', async () => {
  const r = await api(tunel, '/auth/login', { method: 'POST', body: ADMIN });
  assert.equal(r.status, 403);
  assert.equal(r.datos.token, undefined);
});

test('por el túnel, lo exclusivo del PC responde 403 aunque haya sesión', async () => {
  for (const ruta of ['/ajustes', '/portal/credenciales', '/red/info', '/respaldo/automaticos']) {
    const r = await api(tunel, ruta, { token: tokenPc });
    assert.equal(r.status, 403, ruta);
    assert.equal(r.datos.codigo, 'SOLO_PC', ruta);
  }
  assert.equal((await api(tunel, '/setup/estado')).status, 403);
  assert.equal((await api(tunel, '/red/qr-login', { method: 'POST', token: tokenPc })).status, 403);
});

test('fallar el QR por el túnel no bloquea el login del PC', async () => {
  const falso = 'A'.repeat(43);
  for (let i = 0; i < 6; i += 1) {
    await api(tunel, '/auth/qr', { method: 'POST', body: { codigo: falso }, headers: { 'cf-connecting-ip': '190.5.5.5' } });
  }
  const login = await api(pc, '/auth/login', { method: 'POST', body: ADMIN });
  assert.equal(login.status, 200);
});

test('sesión del QR: funciona con el acceso encendido y termina al apagarlo', async () => {
  const admin = usuarios.buscar(ADMIN.usuario);
  // Con el acceso apagado, un código QR no sirve
  const sinAcceso = await api(tunel, '/auth/qr', { method: 'POST', body: { codigo: generarCodigo(admin).codigo } });
  assert.equal(sinAcceso.status, 401);

  await acceso.activar('lan');
  const canje = await api(tunel, '/auth/qr', { method: 'POST', body: { codigo: generarCodigo(admin).codigo }, headers: { 'cf-connecting-ip': '190.7.7.7' } });
  assert.equal(canje.status, 200, JSON.stringify(canje.datos));
  const tokenTelefono = canje.datos.token;
  assert.ok(canje.datos.expiraEnMs <= 4 * 60 * 60 * 1000, 'dura como máximo hasta el apagado del acceso');
  assert.equal((await api(tunel, '/dashboard', { token: tokenTelefono })).status, 200);

  await acceso.desactivar('manual');
  assert.equal((await api(tunel, '/dashboard', { token: tokenTelefono })).status, 401);
  // El PC sigue con su sesión normal
  assert.equal((await api(pc, '/dashboard', { token: tokenPc })).status, 200);

  // Volver a encender no revive el token anterior
  await acceso.activar('lan');
  assert.equal((await api(tunel, '/dashboard', { token: tokenTelefono })).status, 401);
  await acceso.desactivar('manual');
});

test('teléfonos conectados: el PC los ve y puede desconectar a uno sin cortar a los demás', async () => {
  const admin = usuarios.buscar(ADMIN.usuario);
  await acceso.activar('lan');
  const entrar = async (ip, userAgent) => {
    const r = await api(tunel, '/auth/qr', {
      method: 'POST',
      body: { codigo: generarCodigo(admin).codigo },
      headers: { 'cf-connecting-ip': ip, 'user-agent': userAgent },
    });
    assert.equal(r.status, 200, JSON.stringify(r.datos));
    return r.datos.token;
  };
  const tokenA = await entrar('190.8.8.1', 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36');
  const tokenB = await entrar('190.8.8.2', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1');

  const info = await api(pc, '/red/info', { token: tokenPc });
  assert.equal(info.status, 200);
  const sesiones = info.datos.sesiones;
  assert.equal(sesiones.length, 2);
  assert.deepEqual(sesiones.map((s) => s.dispositivo), ['Android · Chrome', 'iPhone · Safari']);
  assert.deepEqual(sesiones.map((s) => s.ip), ['190.8.8.1', '190.8.8.2']);
  assert.equal(sesiones[0].usuario, ADMIN.usuario);
  assert.equal(sesiones[0].via, 'tunel');
  assert.equal(sesiones[0].acceso, undefined, 'el id del encendido no sale del back');

  // Un teléfono no puede desconectar a otro
  assert.equal((await api(tunel, `/red/sesiones/${sesiones[0].id}`, { method: 'DELETE', token: tokenB })).status, 403);

  const desconectar = await api(pc, `/red/sesiones/${sesiones[0].id}`, { method: 'DELETE', token: tokenPc });
  assert.equal(desconectar.status, 200);
  assert.equal(desconectar.datos.sesiones.length, 1);
  const cortado = await api(tunel, '/dashboard', { token: tokenA });
  assert.equal(cortado.status, 401);
  assert.match(cortado.datos.error, /PC cerró/);
  assert.equal((await api(tunel, '/dashboard', { token: tokenB })).status, 200);
  // Ya no estaba
  assert.equal((await api(pc, `/red/sesiones/${sesiones[0].id}`, { method: 'DELETE', token: tokenPc })).status, 404);

  // Cerrar sesión en el teléfono lo saca de la lista
  assert.equal((await api(tunel, '/auth/salir', { method: 'POST', token: tokenB })).status, 204);
  assert.equal((await api(pc, '/red/info', { token: tokenPc })).datos.sesiones.length, 0);
  assert.equal((await api(tunel, '/dashboard', { token: tokenB })).status, 401);
  // En el PC no cambia nada
  assert.equal((await api(pc, '/auth/salir', { method: 'POST', token: tokenPc })).status, 204);
  assert.equal((await api(pc, '/dashboard', { token: tokenPc })).status, 200);

  // Apagar el acceso vacía la lista
  await entrar('190.8.8.3', 'Mozilla/5.0 (Linux; Android 14) Firefox/133.0');
  assert.equal(acceso.obtenerEstado().sesiones.length, 1);
  await acceso.desactivar('manual');
  assert.equal(acceso.obtenerEstado().sesiones.length, 0);
});
