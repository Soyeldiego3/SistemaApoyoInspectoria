require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const sesiones = require('../src/services/sesiones_telefono');

const USUARIO = { id: 1, nombre: 'admin', rol: 'admin' };

test.afterEach(() => sesiones.cerrarTodas());

test('una sesión abierta sirve solo con el encendido del acceso que la creó', () => {
  const id = sesiones.abrir({ usuario: USUARIO, acceso: 'enc-1', ip: '190.1.1.1', viaTunel: true, userAgent: '' });
  assert.equal(sesiones.vigente(id, 'enc-1'), true);
  assert.equal(sesiones.vigente(id, 'enc-2'), false);
  assert.equal(sesiones.vigente('otro', 'enc-1'), false);
  assert.equal(sesiones.vigente(null, 'enc-1'), false);
  assert.equal(sesiones.vigente(id, null), false);
});

test('listar no expone el id del encendido; cerrar la saca y devuelve sus datos', () => {
  const a = sesiones.abrir({ usuario: USUARIO, acceso: 'enc', ip: '10.0.0.5', viaTunel: false, userAgent: '' });
  const b = sesiones.abrir({ usuario: { id: 2, nombre: 'inspector', rol: 'inspector' }, acceso: 'enc', ip: '190.2.2.2', viaTunel: true, userAgent: '' });
  const lista = sesiones.listar();
  assert.deepEqual(lista.map((s) => s.id), [a, b]);
  assert.equal(lista[0].via, 'lan');
  assert.equal(lista[1].via, 'tunel');
  assert.equal(lista[1].usuario, 'inspector');
  assert.ok(lista.every((s) => !('acceso' in s)));

  const cerrada = sesiones.cerrar(a);
  assert.equal(cerrada.usuario, 'admin');
  assert.equal(cerrada.acceso, undefined);
  assert.equal(sesiones.cerrar(a), null);
  assert.equal(sesiones.vigente(a, 'enc'), false);
  assert.deepEqual(sesiones.listar().map((s) => s.id), [b]);

  sesiones.cerrarTodas();
  assert.deepEqual(sesiones.listar(), []);
});

test('tocar actualiza la última actividad y la IP', () => {
  const id = sesiones.abrir({ usuario: USUARIO, acceso: 'enc', ip: '190.1.1.1', viaTunel: true, userAgent: '' });
  const antes = sesiones.listar()[0].ultimaActividad;
  sesiones.tocar(id, '190.9.9.9');
  const s = sesiones.listar()[0];
  assert.equal(s.ip, '190.9.9.9');
  assert.ok(s.ultimaActividad >= antes);
  sesiones.tocar('no-existe', '1.1.1.1'); // no lanza
});

test('describirDispositivo: sistema y navegador, sin guardar el user-agent', () => {
  const casos = [
    ['Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'Android · Chrome'],
    ['Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36', 'Android · Samsung Internet'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'iPhone · Safari'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1', 'iPhone · Chrome'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'Windows · Edge'],
    ['Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0', 'Android · Firefox'],
    ['', 'Navegador'],
    [undefined, 'Navegador'],
  ];
  for (const [ua, esperado] of casos) assert.equal(sesiones.describirDispositivo(ua), esperado, ua);
});
