import NumberFlow from '@number-flow/react';
import { X } from 'lucide-react';

// "N alumnos" + "Limpiar filtros" (Auditoría, igual que en Alumnos). La cifra se anima al filtrar.
export default function Contador({ cantidad, singular, pluralTexto = `${singular}s`, hayFiltros, onLimpiar, accion = null }) {
  return (
    <div className="row muted">
      <span><NumberFlow value={cantidad} locales="es-CL" /> {cantidad === 1 ? singular : pluralTexto}</span>
      <span className="row" style={{ gap: 16 }}>
        {hayFiltros && (
          <button className="linkbtn" type="button" onClick={onLimpiar}><X size={14} /> Limpiar filtros</button>
        )}
        {accion}
      </span>
    </div>
  );
}
