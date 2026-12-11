import { useId, useState } from 'react';
import NumberFlow from '@number-flow/react';
import { Info, X } from 'lucide-react';

// "N alumnos" + "Limpiar filtros" (Auditoría, igual que en Alumnos). La cifra se anima al filtrar.
// detalle: lista de textos/nodos que siguen a la cifra en la misma línea, separados por "·"
//   (ej. el rango de fechas o las cifras del período); en el teléfono hacen salto de línea.
// ayuda: texto explicativo opcional; aparece un botón ⓘ que lo muestra debajo.
export default function Contador({
  cantidad, singular, pluralTexto = `${singular}s`, hayFiltros, onLimpiar, accion = null, detalle = [], ayuda = null,
}) {
  const [verAyuda, setVerAyuda] = useState(false);
  const idAyuda = `ayuda-${useId().replace(/:/g, '')}`;
  const partes = [
    <><NumberFlow value={cantidad} locales="es-CL" /> {cantidad === 1 ? singular : pluralTexto}</>,
    ...detalle.filter(Boolean),
  ];
  const fila = (
    <div className="row muted contador-fila">
      {/* Cada parte lleva un "·" delante; el de la primera de cada línea queda fuera (recortado) */}
      <span className="contador-texto"><span className="contador-partes">
        {partes.map((parte, i) => (
          <span key={i}>
            {parte}
            {/* La ⓘ va pegada a la última parte: si la línea salta, se mueve con ella */}
            {ayuda && i === partes.length - 1 && (
              <button type="button" className="contador-ayuda-btn" aria-expanded={verAyuda} aria-controls={idAyuda}
                title={verAyuda ? 'Ocultar explicación' : 'Qué significa'} onClick={() => setVerAyuda((v) => !v)}>
                <Info size={15} aria-hidden="true" />
                <span className="sr-solo">{verAyuda ? 'Ocultar explicación' : 'Qué significa'}</span>
              </button>
            )}
          </span>
        ))}
      </span></span>
      <span className="row" style={{ gap: 16 }}>
        {hayFiltros && (
          <button className="linkbtn" type="button" onClick={onLimpiar}><X size={14} /> Limpiar filtros</button>
        )}
        {accion}
      </span>
    </div>
  );
  if (!ayuda) return fila;
  return (
    <div className="contador">
      {fila}
      <p id={idAyuda} className="muted contador-ayuda" hidden={!verAyuda}>{ayuda}</p>
    </div>
  );
}
