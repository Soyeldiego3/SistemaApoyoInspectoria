// Versión del próximo release (lo usa .github/workflows/release.yml en cada merge a main).
// La fuente de verdad son los tags vX.Y.Z del repositorio:
//   - por defecto, sube el último número del último tag (v1.0.3 → 1.0.4);
//   - si desktop/package.json tiene una versión mayor (alguien la subió a mano para una
//     versión grande, p. ej. 1.1.0), se usa esa.
// Con --aplicar escribe la versión en desktop/package.json (solo en la máquina del build:
// no se hace commit). Imprime la versión, sin la "v".
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;
const parsear = (v) => SEMVER.exec(String(v).trim())?.slice(1).map(Number) || null;
const comparar = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

function ultimoTag() {
  const salida = execSync('git tag --list "v*"', { encoding: 'utf8' });
  return salida.split(/\r?\n/).map(parsear).filter(Boolean).sort(comparar).at(-1) || null;
}

function siguienteVersion(tag, paquete) {
  if (!tag) return paquete;
  const subida = [tag[0], tag[1], tag[2] + 1];
  return paquete && comparar(paquete, tag) > 0 ? paquete : subida;
}

const rutaPaquete = path.join(__dirname, '..', 'package.json');
const paquete = JSON.parse(fs.readFileSync(rutaPaquete, 'utf8'));
const version = siguienteVersion(ultimoTag(), parsear(paquete.version));
if (!version) throw new Error('No hay tags vX.Y.Z ni una versión válida en desktop/package.json.');
const texto = version.join('.');

if (process.argv.includes('--aplicar')) {
  paquete.version = texto;
  fs.writeFileSync(rutaPaquete, `${JSON.stringify(paquete, null, 2)}\n`);
}
console.log(texto);
