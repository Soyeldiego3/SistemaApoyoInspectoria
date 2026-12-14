// Códigos del QR: de un solo uso, y al entrar un teléfono los demás de esa cuenta dejan de servir.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const { generarCodigo, canjearCodigo } = require('../src/services/qr_login');

const ADMIN = { id: 1, password_hash: 'a' };
const OTRO = { id: 2, password_hash: 'b' };

test('al canjear un código se descartan los demás de la misma cuenta, no los de otra', () => {
  const anterior = generarCodigo(ADMIN).codigo;
  const actual = generarCodigo(ADMIN).codigo;
  const ajeno = generarCodigo(OTRO).codigo;

  assert.equal(canjearCodigo(actual).usuarioId, 1);
  assert.equal(canjearCodigo(actual), null, 'un solo uso');
  assert.equal(canjearCodigo(anterior), null, 'el QR anterior ya no sirve');
  assert.equal(canjearCodigo(ajeno).usuarioId, 2);

  // El PC puede pedir uno nuevo para otro teléfono
  assert.equal(canjearCodigo(generarCodigo(ADMIN).codigo).usuarioId, 1);
});
