const https = require('https');
const { PUERTO, PUERTO_HTTPS } = require('./red');
const { obtenerCertificado } = require('./certificado');

// El PC usa siempre HTTP en 127.0.0.1 (no sale del equipo).
// El acceso desde el teléfono (services/acceso_telefono.js) parte siempre apagado; en modo
// "Red local" abre además HTTPS en la red, y en modo Cloudflare usa services/tunel.js.
let servidorRed;

function iniciarServidor() {
  const app = require('../app');
  app.listen(PUERTO, '127.0.0.1', () => console.log(`API corriendo en http://127.0.0.1:${PUERTO}`));
}

// Abre o cierra el HTTPS de la red (modo "Red local")
async function actualizarRed(abierto) {
  if (servidorRed) {
    const srv = servidorRed;
    servidorRed = null;
    srv.closeAllConnections();
    await new Promise((resolve) => srv.close(resolve));
  }
  if (!abierto) return;
  const app = require('../app');
  const credenciales = await obtenerCertificado();
  await new Promise((resolve, reject) => {
    const srv = https.createServer(credenciales, app);
    srv.once('error', reject);
    srv.listen(PUERTO_HTTPS, '0.0.0.0', () => {
      srv.off('error', reject);
      servidorRed = srv;
      console.log(`Acceso en red: https://0.0.0.0:${PUERTO_HTTPS}`);
      resolve();
    });
  });
}

module.exports = { iniciarServidor, actualizarRed };
