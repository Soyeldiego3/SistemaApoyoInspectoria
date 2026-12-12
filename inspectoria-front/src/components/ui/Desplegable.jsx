import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { limpiar } from '../../utilidades/texto.js';

// Lista desplegable propia. Reemplaza al <select> nativo: el navegador no deja estilizar la lista
// abierta (la dibuja Windows), y esta sigue el modo y la paleta de la app.
// opciones: [{ valor, label, disabled? }]. valor: el elegido (se compara como texto, así sirven números).
// onChange(valor) recibe el valor original de la opción (número si era número).
// placeholder: texto cuando el valor no coincide con ninguna opción (ej. "Marcar como…").
// id: para <label htmlFor>. etiqueta: nombre para lectores de pantalla (se lee junto con lo elegido).
// className: clases extra del contenedor (ej. "curso", "periodo" para el diseño de los filtros).
// multilinea: los textos largos hacen salto de línea en vez de cortarse con "…".
// Teclado: ↓/↑/Enter/Espacio abren; ↑/↓ recorren; Inicio/Fin; una letra salta a la opción que
// empieza así; Enter/Espacio eligen; Escape cierra solo la lista (el foco queda en el botón); Tab cierra.
export default function Desplegable({
  id, valor, opciones = [], onChange, etiqueta, placeholder = 'Elegir…',
  disabled = false, className = '', multilinea = false,
}) {
  const idPropio = useId().replace(/:/g, '');
  const idBase = id || `desplegable-${idPropio}`;
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [haciaArriba, setHaciaArriba] = useState(false);
  const raiz = useRef(null);
  const lista = useRef(null);

  const indiceElegido = opciones.findIndex((o) => String(o.valor) === String(valor));
  const elegida = opciones[indiceElegido];
  const habilitadas = opciones.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  const texto = elegida ? elegida.label : placeholder;

  // Se cierra al tocar fuera
  useEffect(() => {
    if (!abierto) return undefined;
    const alTocarFuera = (e) => { if (!raiz.current?.contains(e.target)) setAbierto(false); };
    document.addEventListener('pointerdown', alTocarFuera);
    return () => document.removeEventListener('pointerdown', alTocarFuera);
  }, [abierto]);

  // La opción activa siempre a la vista (listas largas, como los cursos)
  useEffect(() => {
    if (abierto) lista.current?.children[activo]?.scrollIntoView({ block: 'nearest' });
  }, [abierto, activo]);

  // Primera opción habilitada (después de la activa) que empieza con la letra escrita
  const buscarLetra = (letra) => {
    const desde = habilitadas.indexOf(activo);
    const orden = [...habilitadas.slice(desde + 1), ...habilitadas.slice(0, desde + 1)];
    return orden.find((i) => limpiar(opciones[i].label).startsWith(limpiar(letra)));
  };

  const abrir = (indice) => {
    if (disabled || !opciones.length) return;
    // Si abajo no hay espacio suficiente y arriba sí, la lista se abre hacia arriba
    const caja = raiz.current?.getBoundingClientRect();
    if (caja) {
      const abajo = window.innerHeight - caja.bottom;
      setHaciaArriba(abajo < 260 && caja.top > abajo);
    }
    const inicial = indiceElegido >= 0 && !opciones[indiceElegido].disabled ? indiceElegido : habilitadas[0] ?? 0;
    setActivo(indice ?? inicial);
    setAbierto(true);
  };

  const elegir = (i) => {
    const opcion = opciones[i];
    if (!opcion || opcion.disabled) return;
    setAbierto(false);
    if (String(opcion.valor) !== String(valor)) onChange?.(opcion.valor);
  };

  const mover = (paso) => {
    const pos = habilitadas.indexOf(activo);
    const siguiente = habilitadas[Math.min(habilitadas.length - 1, Math.max(0, pos + paso))];
    if (siguiente !== undefined) setActivo(siguiente);
  };

  const esLetra = (e) => e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey;

  const teclas = (e) => {
    if (!abierto) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); abrir(); }
      else if (esLetra(e)) { e.preventDefault(); abrir(buscarLetra(e.key)); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); mover(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mover(-1); }
    else if (e.key === 'Home') { e.preventDefault(); setActivo(habilitadas[0] ?? 0); }
    else if (e.key === 'End') { e.preventDefault(); setActivo(habilitadas.at(-1) ?? 0); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(activo); }
    // Escape cierra solo la lista, no el panel donde esté (ej. Exportar / Importar)
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAbierto(false); }
    else if (e.key === 'Tab') setAbierto(false);
    else if (esLetra(e)) {
      e.preventDefault();
      const i = buscarLetra(e.key);
      if (i !== undefined) setActivo(i);
    }
  };

  const clases = ['selector', 'desplegable', multilinea && 'multilinea', className].filter(Boolean).join(' ');
  return (
    <div className={clases} ref={raiz}>
      <button type="button" id={idBase} className="input selector-btn" disabled={disabled}
        aria-haspopup="listbox" aria-expanded={abierto} aria-controls={abierto ? `${idBase}-lista` : undefined}
        aria-label={etiqueta ? `${etiqueta}: ${texto}` : undefined}
        aria-activedescendant={abierto ? `${idBase}-op-${activo}` : undefined}
        onClick={() => (abierto ? setAbierto(false) : abrir())} onKeyDown={teclas}>
        <span className={elegida ? undefined : 'selector-placeholder'}>{texto}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {abierto && (
        <ul id={`${idBase}-lista`} ref={lista} role="listbox" aria-label={etiqueta}
          className={`selector-list${haciaArriba ? ' arriba' : ''}`}>
          {opciones.map((o, i) => (
            <li key={String(o.valor)} id={`${idBase}-op-${i}`} role="option"
              aria-selected={i === indiceElegido} aria-disabled={o.disabled || undefined}
              className={[i === indiceElegido && 'sel', i === activo && 'act', o.disabled && 'off'].filter(Boolean).join(' ') || undefined}
              onPointerMove={() => { if (!o.disabled && i !== activo) setActivo(i); }}
              onClick={() => elegir(i)}>
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
