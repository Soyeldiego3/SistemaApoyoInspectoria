const fs = require('fs');
const Database = require('better-sqlite3');
const { DB_PATH } = require('./ruta');

// Conexión de solo lectura para las consultas. Si la base de datos todavía no existe (primer
// arranque, pruebas o app recién instalada) se crea antes con el esquema completo: ya no hace
// falta una base "semilla", y los instaladores no llevan ninguna.
if (!fs.existsSync(DB_PATH)) {
  require('../services/asistencia').abrirDb().close();
}

const db = new Database(DB_PATH, { readonly: true });

module.exports = db;
