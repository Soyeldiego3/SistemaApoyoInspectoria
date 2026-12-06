const { esRedPermitida } = require('../services/red');

function requerirRedLocal(req, res, next) {
  // El listener del túnel (127.0.0.1:3006) solo existe mientras el acceso por Cloudflare está
  // encendido; esas peticiones vienen de internet a propósito y se tratan como del teléfono
  if (req.viaTunel) return next();
  const ip = req.socket.remoteAddress;
  if (!esRedPermitida(ip)) return res.status(403).json({ error: 'Acceso permitido solo desde la red local.' });
  next();
}

module.exports = { requerirRedLocal };
