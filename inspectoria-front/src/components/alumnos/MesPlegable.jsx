import { ChevronRight } from 'lucide-react';
import { tituloMes } from '../../utilidades/fechas.js';

// Mes plegable de las listas de la ficha: "Diciembre 2026 · <detalle>" y sus filas debajo
export default function MesPlegable({
  clave, abierto, onAlternar, detalle, children,
}) {
  return (
    <section className="mes">
      <h3>
        <button type="button" className="mes-titulo" aria-expanded={abierto}
          aria-controls={`mes-${clave}`} onClick={onAlternar}>
          <ChevronRight size={16} className="mes-chevron" aria-hidden />
          {tituloMes(clave)}
          <span className="muted">{' · '}{detalle}</span>
        </button>
      </h3>
      {abierto && <div className="list" id={`mes-${clave}`}>{children}</div>}
    </section>
  );
}
