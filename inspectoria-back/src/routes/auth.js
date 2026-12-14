const express = require('express');
const auth = require('../services/auth');
const usuarios = require('../db/usuarios');
const { requerirSesion } = require('../middleware/sesion');
const { canjearCodigo } = require('../services/qr_login');
const auditoriaSistema = require('../services/auditoria_sistema');
const accesoTelefono = require('../services/acceso_telefono');
const sesionesTelefono = require('../services/sesiones_telefono');
const { esDelPc, ipCliente } = require('../services/red');

const router = express.Router();

router.post('/login', (req, res) => {
  const ip = ipCliente(req);
  // El teléfono (red local o túnel de Cloudflare) entra solo con el QR: la contraseña no sale del PC
  if (!esDelPc(req)) {
    return res.status(403).json({ error: 'Desde el teléfono inicia sesión escaneando el código QR del PC.' });
  }
  const { usuario, password } = req.body ?? {};
  if (!usuarios.hayUsuarios()) {
    return res.status(500).json({ error: 'No hay usuarios creados.' });
  }
  if (typeof usuario !== 'string' || typeof password !== 'string' || !usuario.trim() || !password) {
    return res.status(400).json({ error: 'Ingresa tu usuario y tu contraseña.' });
  }
  if (auth.bloqueado(ip)) {
    return res.status(429).json({ error: 'Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.' });
  }
  const u = auth.verificarCredenciales(usuario, password);
  if (!u) {
    auth.registrarFallo(ip);
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  }
  auth.limpiarFallos(ip);
  const { token, expiraEnMs } = auth.crearToken(usuarios.buscar(u.nombre));
  res.json({ token, usuario: u.nombre, rol: u.rol, expiraEnMs });
});

// Canje del código del QR (teléfono): un solo uso, dura 60 s. Responde igual que /login.
router.post('/qr', (req, res) => {
  const ip = ipCliente(req);
  if (auth.bloqueado(ip)) {
    return res.status(429).json({ error: 'Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.' });
  }
  const canje = canjearCodigo(req.body?.codigo);
  // La sesión del teléfono queda atada al encendido actual del acceso: termina junto con él
  const sesionQr = accesoTelefono.datosSesionQr();
  // La cuenta debe seguir activa y con la misma contraseña que cuando se generó el código
  const u = canje && usuarios.buscarPorId(canje.usuarioId);
  if (!sesionQr || !u || !u.activo || auth.huella(u.password_hash) !== canje.huella) {
    auth.registrarFallo(ip);
    return res.status(401).json({ error: 'El código QR venció o ya se usó.' });
  }
  auth.limpiarFallos(ip);
  try {
    auditoriaSistema.registrar('auth.login_qr', u.nombre, { ip, viaTunel: Boolean(req.viaTunel) });
  } catch (error) {
    console.error('No se pudo registrar el inicio de sesión por QR:', error.message);
  }
  // Queda en la lista de teléfonos conectados del PC, que puede cerrarla
  const sesion = sesionesTelefono.abrir({
    usuario: u, acceso: sesionQr.acceso, ip, viaTunel: Boolean(req.viaTunel), userAgent: req.get('user-agent'),
  });
  const { token, expiraEnMs } = auth.crearToken(u, { ...sesionQr, sesion });
  res.json({ token, usuario: u.nombre, rol: u.rol, expiraEnMs });
});

// Sirve para que el front compruebe si su sesión sigue vigente.
router.get('/yo', requerirSesion, (req, res) => res.json({
  usuario: req.usuario.nombre,
  rol: req.usuario.rol,
}));

// "Cerrar sesión": el token del PC no se guarda en ningún lado (basta con borrarlo en el navegador);
// el de un teléfono además sale de la lista de conectados.
router.post('/salir', requerirSesion, (req, res) => {
  if (req.sesionTelefono) sesionesTelefono.cerrar(req.sesionTelefono);
  res.status(204).end();
});

module.exports = router;
