// Cada archivo de prueba corre en su propio proceso (node --test) y carga esto ANTES que
// cualquier módulo del back: así usa una carpeta de datos temporal y vacía, nunca la real.
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'inspectoria-test-'));
process.env.DATA_DIR = DATA_DIR;
process.env.HTTPS_PORT = '0'; // si una prueba abre el HTTPS de "Red local", que use un puerto libre
delete process.env.AUTH_SECRET;

process.on('exit', () => {
  try {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  } catch { /* Windows puede tener la BD abierta todavía: la carpeta temporal se limpia sola */ }
});

module.exports = { DATA_DIR };
