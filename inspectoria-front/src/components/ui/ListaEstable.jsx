import { useRef } from 'react';
import { useAltoEstable } from '../../hooks/pantalla.js';

// Envuelve una lista paginada para que no se achique al pasar de página (ver useAltoEstable):
// el pie con ‹ › queda en su lugar y se puede avanzar varias páginas seguidas.
// clave: filtros, búsqueda, orden, cantidad por página y total; al cambiar se vuelve a medir.
// activa: false con una sola página.
export default function ListaEstable({ clave, activa = true, className = '', children }) {
  const ref = useRef(null);
  useAltoEstable(ref, clave, activa);
  return <div ref={ref} className={`lista-estable ${className}`.trim()}>{children}</div>;
}
