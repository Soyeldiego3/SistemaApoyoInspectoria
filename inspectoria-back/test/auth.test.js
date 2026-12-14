// Contraseñas y tokens de sesión (services/auth.js)
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const auth = require('../src/services/auth');

const usuario = { id: 7, password_hash: auth.hashearPassword('ClaveSegura123') };

test('hashearPassword + passwordValida', () => {
  assert.match(usuario.password_hash, /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
  assert.equal(auth.passwordValida('ClaveSegura123', usuario.password_hash), true);
  assert.equal(auth.passwordValida('otra', usuario.password_hash), false);
  assert.equal(auth.passwordValida('ClaveSegura123', 'basura'), false);
  // La misma contraseña no da el mismo hash (sal aleatoria)
  assert.notEqual(auth.hashearPassword('ClaveSegura123'), usuario.password_hash);
});

test('crearToken / leerToken: ida y vuelta', () => {
  const { token, expiraEnMs } = auth.crearToken(usuario);
  const sesion = auth.leerToken(token);
  assert.equal(sesion.id, 7);
  assert.equal(sesion.huella, auth.huella(usuario.password_hash));
  assert.equal(sesion.acceso, null); // login normal: no está atado al acceso del teléfono
  assert.equal(sesion.sesion, null); // ni a una sesión de teléfono
  assert.ok(Math.abs(expiraEnMs - auth.DURACION_MS) < 1000);
});

test('leerToken rechaza tokens alterados o mal formados', () => {
  const { token } = auth.crearToken(usuario);
  const [cuerpo, firma] = token.split('.');
  const otroCuerpo = Buffer.from(JSON.stringify({ id: 1, h: 'x', exp: Date.now() + 1e6 })).toString('base64url');
  assert.equal(auth.leerToken(`${otroCuerpo}.${firma}`), null);
  assert.equal(auth.leerToken(`${cuerpo}.firmaFalsa`), null);
  assert.equal(auth.leerToken(''), null);
  assert.equal(auth.leerToken('sin-punto'), null);
});

test('token del QR: atado al acceso y vence a la hora de apagado', () => {
  const hasta = Date.now() + 60 * 1000; // el acceso se apaga en 1 minuto
  const { token, expiraEnMs } = auth.crearToken(usuario, { acceso: 'abc123', hasta, sesion: 'tel-1' });
  assert.ok(expiraEnMs <= 60 * 1000, 'no dura las 8 h de una sesión normal');
  assert.equal(auth.leerToken(token).acceso, 'abc123');
  assert.equal(auth.leerToken(token).sesion, 'tel-1'); // el PC puede cerrarla (services/sesiones_telefono.js)
});

test('leerToken rechaza tokens vencidos', () => {
  const { token } = auth.crearToken(usuario, { hasta: Date.now() - 1 });
  assert.equal(auth.leerToken(token), null);
});

test('bloqueo tras 5 intentos fallidos, solo para esa IP', () => {
  const ip = '190.9.9.9';
  for (let i = 0; i < 4; i += 1) auth.registrarFallo(ip);
  assert.equal(auth.bloqueado(ip), false);
  auth.registrarFallo(ip);
  assert.equal(auth.bloqueado(ip), true);
  assert.equal(auth.bloqueado('127.0.0.1'), false);
  auth.limpiarFallos(ip);
  assert.equal(auth.bloqueado(ip), false);
});
