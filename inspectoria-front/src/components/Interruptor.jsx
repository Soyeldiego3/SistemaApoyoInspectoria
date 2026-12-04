// Interruptor (switch) accesible, ej. "Vs. período anterior".
// Es un botón con role="switch": se activa con clic, Espacio o Enter. onCambiar(nuevoValor).
export default function Interruptor({ activo = false, onCambiar, etiqueta, disabled = false }) {
  return (
    <button type="button" role="switch" aria-checked={activo} disabled={disabled}
      className={`interruptor${activo ? ' on' : ''}`} onClick={() => onCambiar?.(!activo)}>
      <span className="interruptor-pista" aria-hidden="true"><span /></span>
      {etiqueta}
    </button>
  );
}
