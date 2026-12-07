const fs = require('fs');
const path = require('path');

// Carpeta de datos: en la app instalada, la de usuario de Electron (DATA_DIR); en desarrollo,
// inspectoria-back/data. La base de datos se crea sola si no existe (db/conexion.js).
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'inspectoria.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

module.exports = { DATA_DIR, DB_PATH };
