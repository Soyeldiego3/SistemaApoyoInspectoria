const os = require('os');

const PUERTO = Number(process.env.PORT || 3005);
const PUERTO_HTTPS = Number(process.env.HTTPS_PORT || 3443); // acceso en red (teléfono)
const VIRTUAL_ADAPTER = /virtualbox|vmware|hyper-v|wsl|docker|vethernet|default switch|loopback|tunnel/i;

function normalizarIp(ip) {
  const valor = String(ip || '').replace(/^::ffff:/i, '');
  return valor === '::1' ? '127.0.0.1' : valor;
}

function esLoopback(ip) {
  const valor = normalizarIp(ip);
  return valor === '127.0.0.1' || valor === '0.0.0.0';
}

function esPrivada(ip) {
  const valor = normalizarIp(ip);
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(valor)) return false;
  const octetos = valor.split('.').map(Number);
  if (octetos.some((octeto) => octeto > 255)) return false;
  return octetos[0] === 10
    || (octetos[0] === 172 && octetos[1] >= 16 && octetos[1] <= 31)
    || (octetos[0] === 192 && octetos[1] === 168);
}

function esRedPermitida(ip) {
  return esLoopback(ip) || esPrivada(ip);
}

// ¿La petición viene del propio PC? Lo que entra por el túnel de Cloudflare también llega
// desde 127.0.0.1 (lo reenvía cloudflared), pero viene de internet: req.viaTunel lo distingue.
function esDelPc(req) {
  return !req.viaTunel && esLoopback(req.socket.remoteAddress);
}

// IP real del cliente para bloqueos y límites de intentos. Por el túnel todo llega desde
// 127.0.0.1, así que se usa la que informa Cloudflare. Solo se confía en ese header en el
// listener del túnel (127.0.0.1:3006), que no es accesible desde la red.
function ipCliente(req) {
  if (req.viaTunel) {
    const ip = String(req.headers['cf-connecting-ip'] || '').trim();
    if (ip) return ip;
    return 'tunel-desconocida';
  }
  return normalizarIp(req.socket.remoteAddress);
}

function origenPermitido(origen) {
  if (!origen || origen === 'null') return true;
  try {
    const url = new URL(origen);
    return (url.protocol === 'http:' || url.protocol === 'https:')
      && (esLoopback(url.hostname) || esPrivada(url.hostname));
  } catch {
    return false;
  }
}

function interfacesPrivadas() {
  const candidatas = [];
  for (const [nombre, interfaces] of Object.entries(os.networkInterfaces())) {
    if (VIRTUAL_ADAPTER.test(nombre)) continue;
    for (const interfaz of interfaces || []) {
      if (interfaz.family !== 'IPv4' || interfaz.internal || !esPrivada(interfaz.address)) continue;
      candidatas.push({ nombre, address: interfaz.address });
    }
  }
  candidatas.sort((a, b) => {
    const prioridad = (nombre) => /wi-?fi|ethernet/i.test(nombre) ? 0 : 1;
    return prioridad(a.nombre) - prioridad(b.nombre) || a.nombre.localeCompare(b.nombre);
  });
  return candidatas;
}

// Direcciones del modo "Red local" (HTTPS autofirmado en la red del PC)
function infoLan() {
  const interfaces = interfacesPrivadas();
  const urls = interfaces.map(({ address }) => `https://${address}:${PUERTO_HTTPS}`);
  return { puerto: PUERTO_HTTPS, urls, principal: urls[0] || null, interfaces };
}

module.exports = {
  PUERTO,
  PUERTO_HTTPS,
  interfacesPrivadas,
  normalizarIp,
  esLoopback,
  esPrivada,
  esRedPermitida,
  esDelPc,
  ipCliente,
  origenPermitido,
  infoLan,
};
