import { useEffect, useId, useRef } from 'react';
import { useBloqueoScroll } from '../../hooks/pantalla.js';

// Confirmación con el aspecto de la app (en vez de window.confirm, que abre una ventana gris del
// sistema). Ventana centrada (.overlay.centrado > .sheet.modal): título con ícono, contenido libre
// y los botones Cancelar / confirmar. Escape y tocar fuera cancelan, salvo mientras `ocupado`.
// El foco parte en "Cancelar": Enter sin mirar no confirma algo que no se puede deshacer.
//   peligro: el botón de confirmar va en rojo (desconectar, eliminar…)
//   ocupado: la acción está en curso; los botones se deshabilitan y se muestra `textoOcupado`
export default function DialogoConfirmar({
  abierto, titulo, Icono = null, children, textoConfirmar = 'Aceptar', textoOcupado = '', peligro = false,
  ocupado = false, onConfirmar, onCancelar,
}) {
  const id = useId();
  const cancelar = useRef(null);
  useBloqueoScroll(Boolean(abierto));

  useEffect(() => {
    if (!abierto) return undefined;
    cancelar.current?.focus();
    const teclas = (e) => { if (e.key === 'Escape' && !ocupado) onCancelar(); };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  }, [abierto, ocupado, onCancelar]);

  if (!abierto) return null;

  return (
    <div className="overlay centrado" onClick={() => { if (!ocupado) onCancelar(); }}>
      <div className={`sheet modal dialogo-confirmar${peligro ? ' peligro' : ''}`} role="alertdialog" aria-modal="true"
        aria-labelledby={`${id}-titulo`} aria-describedby={`${id}-texto`} onClick={(e) => e.stopPropagation()}>
        <div className="dialogo-confirmar-cab">
          {Icono && <span className="dialogo-confirmar-icono" aria-hidden="true"><Icono size={22} /></span>}
          <h2 id={`${id}-titulo`}>{titulo}</h2>
        </div>
        <div id={`${id}-texto`} className="dialogo-confirmar-texto">{children}</div>
        <div className="dialogo-confirmar-acciones">
          <button ref={cancelar} type="button" className="btn ghost" disabled={ocupado} onClick={onCancelar}>
            Cancelar
          </button>
          <button type="button" className={`btn${peligro ? ' peligro' : ''}`} disabled={ocupado} onClick={onConfirmar}>
            {ocupado && textoOcupado ? textoOcupado : textoConfirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
