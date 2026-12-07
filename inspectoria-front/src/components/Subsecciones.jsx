import { useRef } from 'react';

// Subsecciones de una página: pestañas subrayadas (como la navegación de la referencia).
// opciones: [{ id, label, cantidad? }]; valor: id activo; onChange(id).
// Teclado: ←/→ recorren y eligen, Inicio/Fin van a la primera/última. En el teléfono, si no caben,
// se desplazan de lado (solo esta fila, sin scroll horizontal de la página).
export default function Subsecciones({ opciones = [], valor, onChange, etiqueta = 'Subsecciones' }) {
  const refs = useRef([]);
  const elegir = (j) => {
    const boton = refs.current[j];
    boton?.focus();
    boton?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    onChange(opciones[j].id);
  };
  const teclas = (e, i) => {
    const n = opciones.length;
    const destino = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
    if (destino === undefined) return;
    e.preventDefault();
    elegir(destino);
  };
  return (
    <div className="subsecciones" role="tablist" aria-label={etiqueta}>
      {opciones.map((o, i) => {
        const activa = o.id === valor;
        return (
          <button key={o.id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab"
            aria-selected={activa} tabIndex={activa ? 0 : -1} className={activa ? 'on' : undefined}
            onClick={() => onChange(o.id)} onKeyDown={(e) => teclas(e, i)}>
            {o.label}
            {o.cantidad != null && <span className="subsecciones-cantidad">{o.cantidad}</span>}
          </button>
        );
      })}
    </div>
  );
}
