const { esDelPc } = require('../services/red');

// Solo el propio PC. Lo que entra por el túnel de Cloudflare también llega desde 127.0.0.1,
// pero viene de internet: esDelPc lo descarta (req.viaTunel).
function requerirLoopback(req, res, next) {
  if (!esDelPc(req)) {
    return res.status(403).json({
      ok: false,
      codigo: 'SOLO_PC',
      mensaje: 'Esta acción solo puede realizarse desde el PC.',
    });
  }
  next();
}

module.exports = { requerirLoopback };
