// Formato del archivo .inspbak (services/respaldo.js empaquetar/desempaquetar/claveDeArchivo).
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');

const { empaquetar, desempaquetar, claveDeArchivo } = require('../src/services/respaldo');

const RESPALDO = { version: 3, creado_en: '2026-12-11T12:00:00.000Z', alerta_gestion: [], justificativos: [] };

test('una copia nueva se escribe con tipo "respaldo" y se puede recuperar', () => {
  const buffer = empaquetar(RESPALDO);
  const archivo = JSON.parse(buffer.toString('utf8'));
  assert.equal(archivo.app, 'inspectoria');
  assert.equal(archivo.tipo, 'respaldo');
  assert.equal(archivo.clave, 'app'); // sin contraseña de respaldo configurada
  assert.equal(claveDeArchivo(buffer), 'app');
  assert.deepEqual(desempaquetar(buffer), RESPALDO);
});

test('un JSON plano (copia v1) no se trata como cifrado', () => {
  const plano = Buffer.from(JSON.stringify(RESPALDO), 'utf8');
  assert.equal(claveDeArchivo(plano), 'plano');
  assert.deepEqual(desempaquetar(plano), RESPALDO);
});
