// Pie de página de todas las pantallas con sesión (AppLayout): cierra la página y deja aire abajo.
// La versión viene de desktop/package.json (__VERSION_APP__, definida en vite.config.js): sirve para
// saber qué build tiene instalado el colegio.
const VERSION = typeof __VERSION_APP__ === 'string' ? __VERSION_APP__ : '';

export default function PiePagina() {
  return (
    <footer className="pie">
      <span>Sistema de Apoyo a Inspectoría{VERSION && ` · v${VERSION}`}</span>
      <span>Proyecto de título · Inacap</span>
    </footer>
  );
}
