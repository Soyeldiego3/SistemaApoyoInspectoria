const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../db/ruta');

const FILE_PATH = path.join(DATA_DIR, 'app.config.json');
const DEFAULTS = {
  // Acceso desde el teléfono (services/acceso_telefono.js). Si está encendido o no, no se guarda:
  // siempre parte apagado al abrir la app. (La clave antigua redHabilitada ya no se usa.)
  accesoModo: 'tunel', // 'tunel' (Cloudflare) | 'lan' (Red local)
  accesoDuracionHoras: 4,
  accesoHoraCierre: '18:00',
  limpiarAlCerrar: true,
  ultimaSincronizacionExitosa: null,
  // true = navegador oculto al sincronizar (por defecto). false = se ve la ventana: depuración o
  // demostración ("Mostrar el navegador" en Ajustes → Sincronización, solo admin)
  navegadorHeadless: true,
};

function leer() {
  if (!fs.existsSync(FILE_PATH)) return { ...DEFAULTS };
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(FILE_PATH, 'utf8')) };
  } catch (error) {
    error.code = 'CONFIGURACION_INVALIDA';
    throw error;
  }
}

function guardar(cambios) {
  const actual = leer();
  fs.writeFileSync(FILE_PATH, JSON.stringify({ ...actual, ...cambios }, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    fs.chmodSync(FILE_PATH, 0o600);
  } catch (error) {
    if (process.platform !== 'win32') throw error;
  }
  return leer();
}

module.exports = { leer, guardar, FILE_PATH };
