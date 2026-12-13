import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Versión de la app para el pie de página (igual que en vite.config.js)
const { version } = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8'))

export default defineConfig({
  plugins: [react()],
  define: { __VERSION_APP__: JSON.stringify(version) },
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:3005' },
  },
})
