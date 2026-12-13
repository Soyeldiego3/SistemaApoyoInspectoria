import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Versión de la app (desktop/package.json; en el release la fija version-release.js antes del build).
// La muestra el pie de página (src/layouts/PiePagina.jsx).
const { version } = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react()],
  base: './',                          // rutas relativas, necesario con file://
  define: { __VERSION_APP__: JSON.stringify(version) },
  build: {
    outDir: '../desktop/front-dist',   // salida directa a la carpeta de Electron
    emptyOutDir: true,
  },
});
