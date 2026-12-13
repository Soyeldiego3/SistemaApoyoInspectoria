import { useRef } from 'react';
import Desplegable from './Desplegable.jsx';
import { useCabenTodos } from '../../hooks/pantalla.js';

// Subsecciones de una página: pestañas subrayadas (como la navegación de la referencia).
// opciones: [{ id, label, cantidad? }]; valor: id activo; onChange(id).
// Teclado: ←/→ recorren y eligen, Inicio/Fin van a la primera/última.
// Si no caben todas a lo ancho (teléfono, ventana angosta, texto grande), se muestra un Desplegable
// con las mismas opciones ("Inasistencias (12)") en vez de pestañas cortadas. Para saberlo hay una
// copia invisible de las pestañas que se mide siempre (useCabenTodos), también con el desplegable.
export default function Subsecciones({ opciones = [], valor, onChange, etiqueta = 'Subsecciones' }) {
  const refs = useRef([]);
  const { marco, medida, caben } = useCabenTodos();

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
  const contenido = (o) => (
    <>
      {o.label}
      {o.cantidad != null && <span className="subsecciones-cantidad">{o.cantidad}</span>}
    </>
  );

  return (
    <div className="subsecciones-marco" ref={marco}>
      <div className="medida-oculta" aria-hidden="true">
        <div className="subsecciones subsecciones-medida" ref={medida}>
          {opciones.map((o) => (
            <button key={o.id} type="button" tabIndex={-1} className={o.id === valor ? 'on' : undefined}>{contenido(o)}</button>
          ))}
        </div>
      </div>
      {caben ? (
        <div className="subsecciones" role="tablist" aria-label={etiqueta}>
          {opciones.map((o, i) => {
            const activa = o.id === valor;
            return (
              <button key={o.id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab"
                aria-selected={activa} tabIndex={activa ? 0 : -1} className={activa ? 'on' : undefined}
                onClick={() => onChange(o.id)} onKeyDown={(e) => teclas(e, i)}>
                {contenido(o)}
              </button>
            );
          })}
        </div>
      ) : (
        <Desplegable className="subsecciones-select" valor={valor} onChange={onChange} etiqueta={etiqueta}
          opciones={opciones.map((o) => ({ valor: o.id, label: o.cantidad != null ? `${o.label} (${o.cantidad})` : o.label }))} />
      )}
    </div>
  );
}
