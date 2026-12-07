import { useEffect, useId, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';

// Menú "⋮" con acciones (en encabezados de página, tarjetas y filas de tabla).
// opciones: [{ id, label, Icono?, onClick, peligro?, disabled? }] (los valores falsos se ignoran,
// así se pueden poner opciones condicionales). alinear: 'derecha' | 'izquierda' (borde donde se ancla).
// Teclado: ↓ o Enter abren; ↑/↓ recorren; Escape cierra y devuelve el foco al botón. También cierra al hacer clic fuera.
// boton (opcional): contenido del botón en vez de "⋮" (ej. el avatar del usuario).
// cabecera (opcional): contenido informativo arriba de las opciones (ej. nombre y rol).
// arriba (opcional): la lista se abre hacia arriba (p. ej. en el pie de un diálogo).
export default function MenuAcciones({
  opciones = [], etiqueta = 'Más acciones', alinear = 'derecha', boton = null, cabecera = null, arriba = false,
}) {
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef(null);
  const botonRef = useRef(null);
  const items = useRef([]);
  const idLista = useId();
  const visibles = opciones.filter(Boolean);

  useEffect(() => {
    if (!abierto) return undefined;
    const alTocarFuera = (e) => { if (!raiz.current?.contains(e.target)) setAbierto(false); };
    document.addEventListener('pointerdown', alTocarFuera);
    items.current.find((el) => el && !el.disabled)?.focus();
    return () => document.removeEventListener('pointerdown', alTocarFuera);
  }, [abierto]);

  const cerrar = () => { setAbierto(false); botonRef.current?.focus(); };
  const teclas = (e) => {
    if (!abierto) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAbierto(true); }
      return;
    }
    const lista = items.current.filter((el) => el && !el.disabled);
    const i = lista.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); cerrar(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); lista[(i + 1) % lista.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); lista[(i - 1 + lista.length) % lista.length]?.focus(); }
    else if (e.key === 'Tab') setAbierto(false);
  };

  if (!visibles.length) return null;
  items.current = [];
  return (
    <div className="menu-acciones" ref={raiz} onKeyDown={teclas}>
      <button ref={botonRef} type="button" className={boton ? 'menu-boton personalizado' : 'menu-boton'}
        aria-label={etiqueta} title={etiqueta}
        aria-haspopup="menu" aria-expanded={abierto} aria-controls={abierto ? idLista : undefined}
        onClick={() => setAbierto((a) => !a)}>
        {boton || <MoreVertical size={18} aria-hidden="true" />}
      </button>
      {abierto && (
        <ul id={idLista} className={`menu-lista ${alinear}${arriba ? ' arriba' : ''}`} role="menu" aria-label={etiqueta}>
          {cabecera && <li role="presentation" className="menu-cabecera">{cabecera}</li>}
          {visibles.map(({ id, label, Icono, onClick, peligro, disabled }, i) => (
            <li key={id} role="none">
              <button ref={(el) => { items.current[i] = el; }} type="button" role="menuitem"
                className={peligro ? 'peligro' : undefined} disabled={disabled}
                onClick={() => { setAbierto(false); onClick?.(); }}>
                {Icono && <Icono size={16} aria-hidden="true" />}
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
