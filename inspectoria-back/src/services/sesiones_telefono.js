// Sesiones abiertas con el QR (teléfonos). El token sigue siendo firmado, pero además lleva el id
// de una de estas sesiones: requerirSesion exige que siga aquí, así el PC puede ver quién está
// conectado y sacar a un teléfono sin apagar el acceso para todos. Solo vive en memoria, como el
// acceso desde el teléfono: al apagarlo (o al cerrar la app) no queda ninguna.
const crypto = require('crypto');

const sesiones = new Map(); // id -> { id, usuarioId, usuario, rol, dispositivo, ip, via, acceso, inicio, ultimaActividad }

// "Android · Chrome", "iPhone · Safari"… Solo esto se guarda: nunca el user-agent completo.
function describirDispositivo(userAgent) {
  const ua = String(userAgent || '');
  const sistema = /iPhone/i.test(ua) ? 'iPhone'
    : /iPad/i.test(ua) ? 'iPad'
      : /Android/i.test(ua) ? 'Android'
        : /Windows/i.test(ua) ? 'Windows'
          : /Mac OS X|Macintosh/i.test(ua) ? 'Mac'
            : /Linux/i.test(ua) ? 'Linux' : '';
  // El orden importa: Edge, Opera y Samsung también dicen "Chrome"; Chrome también dice "Safari"
  const navegador = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
      : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
        : /Firefox|FxiOS/.test(ua) ? 'Firefox'
          : /Chrome|CriOS/.test(ua) ? 'Chrome'
            : /Safari/.test(ua) ? 'Safari' : '';
  return [sistema, navegador].filter(Boolean).join(' · ') || 'Navegador';
}

// usuario: { id, nombre, rol }. acceso: id del encendido actual del acceso desde el teléfono.
function abrir({ usuario, acceso, ip, viaTunel, userAgent }) {
  const id = crypto.randomBytes(16).toString('base64url');
  const ahora = Date.now();
  sesiones.set(id, {
    id,
    usuarioId: usuario.id,
    usuario: usuario.nombre,
    rol: usuario.rol,
    dispositivo: describirDispositivo(userAgent),
    ip: ip || null,
    via: viaTunel ? 'tunel' : 'lan',
    acceso,
    inicio: ahora,
    ultimaActividad: ahora,
  });
  return id;
}

// ¿Sigue abierta y es del mismo encendido del acceso con el que se creó?
function vigente(id, acceso) {
  const s = typeof id === 'string' ? sesiones.get(id) : null;
  return Boolean(s && acceso && s.acceso === acceso);
}

function tocar(id, ip) {
  const s = sesiones.get(id);
  if (!s) return;
  s.ultimaActividad = Date.now();
  if (ip) s.ip = ip;
}

// Para el PC: sin el id del encendido, las más antiguas primero
function listar() {
  return [...sesiones.values()]
    .sort((a, b) => a.inicio - b.inicio)
    .map(({ acceso, ...resto }) => resto);
}

function cerrar(id) {
  const s = typeof id === 'string' ? sesiones.get(id) : null;
  if (!s) return null;
  sesiones.delete(id);
  const { acceso, ...resto } = s;
  return resto;
}

function cerrarTodas() {
  sesiones.clear();
}

module.exports = { describirDispositivo, abrir, vigente, tocar, listar, cerrar, cerrarTodas };
