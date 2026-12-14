const { leerToken, huella } = require('../services/auth');
const usuarios = require('../db/usuarios');
const accesoTelefono = require('../services/acceso_telefono');
const sesionesTelefono = require('../services/sesiones_telefono');
const { ipCliente } = require('../services/red');

// Deja pasar solo las peticiones con "Authorization: Bearer <token>" válido y vigente.
function requerirSesion(req, res, next) {
  const [tipo, token] = (req.get('authorization') || '').split(' ');
  const sesion = tipo === 'Bearer' ? leerToken(token) : null;
  // Además de la firma, la cuenta debe seguir existiendo, estar activa y tener la misma contraseña que cuando se creó el token.
  const u = sesion && usuarios.buscarPorId(sesion.id);
  if (!u || !u.activo || huella(u.password_hash) !== sesion.huella) {
    // Si era un teléfono, deja de aparecer en la lista de conectados del PC
    if (sesion?.sesion) sesionesTelefono.cerrar(sesion.sesion);
    return res.status(401).json({ error: 'Sesión no iniciada o vencida.' });
  }
  if (sesion.acceso) {
    // Sesión abierta con el QR: termina cuando se apaga el acceso desde el teléfono (a mano, por
    // temporizador, por hora de cierre o al cerrar la app), aunque no hayan pasado las 8 h
    if (!accesoTelefono.sesionVigente(sesion.acceso)) {
      return res.status(401).json({ error: 'El acceso desde el teléfono se cerró. Escanea de nuevo el código QR del PC.' });
    }
    // …o cuando el PC la desconecta (Ajustes → Red y equipo → Teléfonos conectados)
    if (!sesionesTelefono.vigente(sesion.sesion, sesion.acceso)) {
      return res.status(401).json({ error: 'El PC cerró esta sesión. Escanea de nuevo el código QR del PC.' });
    }
    sesionesTelefono.tocar(sesion.sesion, ipCliente(req));
    req.sesionTelefono = sesion.sesion;
  }
  req.usuario = { id: u.id, nombre: u.nombre, rol: u.rol, activo: !!u.activo };
  next();
}

module.exports = { requerirSesion };
