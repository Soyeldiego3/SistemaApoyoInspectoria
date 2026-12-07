// Reglas de red: qué IP es local y, sobre todo, qué cuenta como "el PC". Por el túnel de
// Cloudflare todo llega desde 127.0.0.1, así que estas reglas son las que evitan que alguien
// en internet sea tratado como el propio PC.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  esLoopback, esPrivada, esRedPermitida, origenPermitido, esDelPc, ipCliente,
} = require('../src/services/red');

const peticion = ({ ip = '127.0.0.1', viaTunel = false, headers = {} } = {}) => ({
  socket: { remoteAddress: ip },
  viaTunel,
  headers,
});

test('esLoopback reconoce IPv4, IPv6 y la forma mapeada', () => {
  assert.equal(esLoopback('127.0.0.1'), true);
  assert.equal(esLoopback('::1'), true);
  assert.equal(esLoopback('::ffff:127.0.0.1'), true);
  assert.equal(esLoopback('192.168.1.10'), false);
});

test('esPrivada acepta solo los rangos RFC 1918', () => {
  for (const ip of ['10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.92', '::ffff:192.168.0.3']) {
    assert.equal(esPrivada(ip), true, ip);
  }
  for (const ip of ['172.15.0.1', '172.32.0.1', '8.8.8.8', '190.1.2.3', '999.1.1.1', 'abc']) {
    assert.equal(esPrivada(ip), false, ip);
  }
  assert.equal(esRedPermitida('8.8.8.8'), false);
});

test('origenPermitido: loopback y red privada sí, dominios externos no', () => {
  assert.equal(origenPermitido(undefined), true);
  assert.equal(origenPermitido('http://127.0.0.1:3005'), true);
  assert.equal(origenPermitido('https://192.168.1.92:3443'), true);
  assert.equal(origenPermitido('https://sitio-malicioso.com'), false);
  assert.equal(origenPermitido('ftp://127.0.0.1'), false);
});

test('esDelPc: loopback directo sí; por el túnel nunca, aunque venga de 127.0.0.1', () => {
  assert.equal(esDelPc(peticion()), true);
  assert.equal(esDelPc(peticion({ viaTunel: true })), false);
  assert.equal(esDelPc(peticion({ ip: '192.168.1.50' })), false);
});

test('ipCliente: solo confía en cf-connecting-ip cuando la petición viene por el túnel', () => {
  const header = { 'cf-connecting-ip': '190.1.2.3' };
  assert.equal(ipCliente(peticion({ viaTunel: true, headers: header })), '190.1.2.3');
  // Fuera del túnel el header se ignora: cualquiera en la red podría inventarlo
  assert.equal(ipCliente(peticion({ ip: '192.168.1.50', headers: header })), '192.168.1.50');
  // Por el túnel sin header: una clave propia, nunca la del PC
  assert.notEqual(ipCliente(peticion({ viaTunel: true })), '127.0.0.1');
});
