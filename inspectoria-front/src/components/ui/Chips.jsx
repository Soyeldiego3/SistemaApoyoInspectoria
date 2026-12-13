import Desplegable from './Desplegable.jsx';
import { useCabenTodos } from '../../hooks/pantalla.js';

// Botones de filtro rápido (se desplazan en horizontal en móvil).
// desplegableSiNoCaben: si no caben todos a lo ancho (teléfono, ventana angosta, texto grande), se
// muestra un Desplegable con las mismas opciones en vez de chips cortados (como Subsecciones; mide
// con useCabenTodos). etiqueta: nombre del filtro para lectores de pantalla (el del Desplegable).
export default function Chips({
  opciones, valor, onChange, desplegableSiNoCaben = false, etiqueta,
}) {
  const { marco, medida, caben } = useCabenTodos(desplegableSiNoCaben);
  const chips = (
    <div className="chips" role="group" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button key={o.id} type="button" aria-pressed={valor === o.id}
          className={`chip${valor === o.id ? ' on' : ''}`} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
  if (!desplegableSiNoCaben) return chips;
  return (
    <div className="chips-marco" ref={marco}>
      <div className="medida-oculta" aria-hidden="true">
        <div className="chips chips-medida" ref={medida}>
          {opciones.map((o) => (
            <button key={o.id} type="button" tabIndex={-1} className={`chip${valor === o.id ? ' on' : ''}`}>{o.label}</button>
          ))}
        </div>
      </div>
      {caben ? chips : (
        <Desplegable className="chips-select" valor={valor} onChange={onChange} etiqueta={etiqueta}
          opciones={opciones.map((o) => ({ valor: o.id, label: o.label }))} />
      )}
    </div>
  );
}
