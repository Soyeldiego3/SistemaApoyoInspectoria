const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const src = path.join(root, '..', 'inspectoria-back');
const dest = path.join(root, 'back-build');

// 1. Copiar el backend sin node_modules, .env, data ni las pruebas
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, {
  recursive: true,
  filter: (p) => {
    const top = path.relative(src, p).split(path.sep)[0];
    return !['node_modules', '.env', 'data', 'test'].includes(top);
  },
});

// Ningún dato local entra al instalador: la base de datos se crea sola en el primer arranque
// (src/db/conexion.js). Si algo así quedara en la copia, el build se detiene.
const PROHIBIDOS = /\.(db|db-wal|db-shm|inspbak|pem|log)$|^(secret\.key|portal\.cred\.json|app\.config\.json|respaldo\.clave\.json|\.env(?!\.example$).*)$/i;
function buscarProhibidos(dir) {
  const encontrados = [];
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const ruta = path.join(dir, entrada.name);
    if (entrada.isDirectory()) {
      if (entrada.name !== 'node_modules') encontrados.push(...buscarProhibidos(ruta));
    } else if (PROHIBIDOS.test(entrada.name)) {
      encontrados.push(path.relative(dest, ruta));
    }
  }
  return encontrados;
}
const prohibidos = buscarProhibidos(dest);
if (prohibidos.length) {
  throw new Error(`El build no puede incluir datos locales. Archivos encontrados en back-build:\n  ${prohibidos.join('\n  ')}`);
}

// 2. Instalar solo dependencias de producción
execSync('npm install --omit=dev', {
  cwd: dest,
  stdio: 'inherit',
  env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1' },
});

// 2b. pdfjs-dist (texto de los PDF adjuntos, services/evidencia_ocr.js) solo se usa con su build
// legacy en Node: el resto (build para navegador, visor web, tipos y source maps) no entra al instalador.
// tesseract.js-core se deja completo: elige la variante de WASM según la CPU del PC.
const pdfjs = path.join(dest, 'node_modules', 'pdfjs-dist');
for (const sobra of ['build', 'web', 'types', 'image_decoders']) {
  fs.rmSync(path.join(pdfjs, sobra), { recursive: true, force: true });
}
for (const archivo of fs.readdirSync(path.join(pdfjs, 'legacy', 'build'))) {
  if (archivo.endsWith('.map')) fs.rmSync(path.join(pdfjs, 'legacy', 'build', archivo));
}
if (!fs.existsSync(path.join(dest, 'node_modules', '@tesseract.js-data', 'spa', '4.0.0', 'spa.traineddata.gz'))) {
  throw new Error('Falta el idioma español del OCR (@tesseract.js-data/spa): el OCR no funcionaría sin internet.');
}

// 3. Recompilar better-sqlite3 para la versión de Electron
const electronVersion = require('electron/package.json').version;
execSync(`npx @electron/rebuild -f -w better-sqlite3 -v ${electronVersion} -m "${dest}"`, {
  cwd: root,
  stdio: 'inherit',
});

// 4. Firefox (respaldo del extractor): solo en Linux, donde no hay Edge.
// En Windows se usa Edge del sistema; Para incluirlo igual: INCLUIR_FIREFOX=1
const browsersDir = path.join(root, 'browsers');
if (process.platform === 'linux' || process.env.INCLUIR_FIREFOX === '1') {
  execSync('npx playwright install firefox', {
    cwd: dest,
    stdio: 'inherit',
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsersDir },
  });
} else {
  fs.rmSync(browsersDir, { recursive: true, force: true }); // restos de un build anterior
  console.log('Firefox omitido (Windows usa Edge). Para incluirlo: INCLUIR_FIREFOX=1');
}

// electron-builder excluye node_modules cuando está en la raíz del recurso.
// En src sí se conserva y Node lo resuelve desde index.js.
fs.renameSync(path.join(dest, 'node_modules'), path.join(dest, 'src', 'node_modules'));

console.log('Backend listo en', dest);