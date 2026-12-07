import { useLayoutEffect, useRef, useState } from 'react';

// Filtro de 2-3 opciones tipo pestañas. La opción elegida se marca con una "píldora"
// (.seg-indicador) que se desliza de una opción a otra en vez de saltar.
export default function Segmented({ opciones, valor, onChange }) {
  const raiz = useRef(null);
  const [indicador, setIndicador] = useState(null); // { x, y, ancho, alto }
  const [animar, setAnimar] = useState(false); // la primera ubicación no se anima (no viene "volando")

  useLayoutEffect(() => {
    const contenedor = raiz.current;
    if (!contenedor) return undefined;
    const medir = () => {
      const boton = contenedor.querySelector('button[aria-selected="true"]');
      setIndicador(boton
        ? { x: boton.offsetLeft, y: boton.offsetTop, ancho: boton.offsetWidth, alto: boton.offsetHeight }
        : null);
    };
    medir();
    // Si cambia el ancho (ventana, texto más grande) se reubica sin animación extra
    const observador = new ResizeObserver(medir);
    observador.observe(contenedor);
    return () => observador.disconnect();
  }, [valor, opciones.length]);

  useLayoutEffect(() => {
    if (!indicador || animar) return undefined;
    const marco = requestAnimationFrame(() => setAnimar(true));
    return () => cancelAnimationFrame(marco);
  }, [indicador, animar]);

  return (
    <div className="seg" role="tablist" ref={raiz}>
      {indicador && (
        <span aria-hidden="true" className={`seg-indicador${animar ? ' animado' : ''}`}
          style={{
            width: indicador.ancho,
            height: indicador.alto,
            transform: `translate(${indicador.x}px, ${indicador.y}px)`,
          }} />
      )}
      {opciones.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={valor === o.id} className={valor === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}
