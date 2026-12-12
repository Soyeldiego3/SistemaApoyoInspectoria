import { ArrowDownUp } from 'lucide-react';
import { siguienteOrden } from '../../logica/filtrosAuditar.js';

// Botón que cicla el orden de una lista (A quién citar, Alertas): cada clic pasa a la siguiente
// opción. opciones: [{ id, corto, label }] (corto = texto del botón; label = descripción completa).
// El ancho es siempre el del texto más largo (todos van apilados y solo se ve el activo), así el
// botón no cambia de tamaño al ciclar. En el teléfono se oculta "Orden:".
// deshabilitado: se ve en gris y no cicla (ej. Alumnos → "Al día", sin cantidades que ordenar);
// titulo lo explica.
export default function BotonOrden({
  opciones, valor, onChange, etiqueta = 'Orden', deshabilitado = false, titulo,
}) {
  const actual = opciones.find((o) => o.id === valor) || opciones[0];
  return (
    <button type="button" className="input boton-orden" disabled={deshabilitado}
      onClick={() => onChange(siguienteOrden(opciones, actual.id))}
      title={titulo || `${actual.label}. Clic para cambiar el orden.`} aria-label={`${etiqueta}: ${actual.label}. Cambiar orden`}>
      <span key={`icono-${actual.id}`} className="boton-orden-icono" aria-hidden="true"><ArrowDownUp size={16} /></span>
      <span className="boton-orden-prefijo" aria-hidden="true">{etiqueta}:</span>
      <span className="boton-orden-textos" aria-hidden="true">
        {opciones.map((o) => (
          <span key={o.id === actual.id ? `activo-${o.id}` : o.id}
            className={o.id === actual.id ? 'activo' : undefined}>{o.corto}</span>
        ))}
      </span>
      <span className="sr-solo" aria-live="polite">{actual.label}</span>
    </button>
  );
}
