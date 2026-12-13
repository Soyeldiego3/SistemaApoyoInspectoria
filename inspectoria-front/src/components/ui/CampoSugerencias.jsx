import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { limpiar } from '../../utilidades/texto.js';

// Grupos cuyas opciones contienen todas las palabras escritas (sin importar mayúsculas ni tildes;
// también busca en el detalle). Los grupos que quedan vacíos no se muestran.
// grupos: [{ titulo, opciones: [{ valor, detalle? }] }]
export function filtrarGrupos(grupos, texto) {
  const palabras = limpiar(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return grupos;
  return grupos
    .map((g) => ({
      ...g,
      opciones: g.opciones.filter((o) => {
        const donde = limpiar(`${o.valor} ${o.detalle || ''}`);
        return palabras.every((p) => donde.includes(p));
      }),
    }))
    .filter((g) => g.opciones.length);
}

// Campo de texto con una lista de sugerencias propia (en vez de <datalist>, que el navegador dibuja
// a su manera y no sigue el tema). Se puede escribir cualquier texto: la lista solo sugiere.
// Mismo aspecto y teclado que Desplegable: ↓ abre y recorre, ↑ sube, Enter elige, Escape cierra solo
// la lista (no el panel donde esté), Tab cierra. Al escribir, la lista se filtra.
// grupos: [{ titulo, opciones: [{ valor, detalle? }] }]. onChange(texto) con lo escrito o lo elegido.
// id: para <label htmlFor>. etiqueta: nombre de la lista para lectores de pantalla.
export default function CampoSugerencias({
  id, valor = '', onChange, grupos = [], etiqueta, placeholder, maxLength, disabled = false,
}) {
  const idPropio = useId().replace(/:/g, '');
  const idBase = id || `sugerencias-${idPropio}`;
  const [abierto, setAbierto] = useState(false);
  const [filtro, setFiltro] = useState(null); // null = se muestran todas (se abrió sin escribir)
  const [activo, setActivo] = useState(-1);
  const [haciaArriba, setHaciaArriba] = useState(false);
  const raiz = useRef(null);
  const campo = useRef(null);
  const lista = useRef(null);

  const visibles = filtro === null ? grupos : filtrarGrupos(grupos, filtro);
  const planas = visibles.flatMap((g) => g.opciones);
  const elegida = limpiar(valor.trim());
  const idOpcion = (i) => `${idBase}-op-${i}`;

  // Se cierra al tocar fuera
  useEffect(() => {
    if (!abierto) return undefined;
    const alTocarFuera = (e) => { if (!raiz.current?.contains(e.target)) setAbierto(false); };
    document.addEventListener('pointerdown', alTocarFuera);
    return () => document.removeEventListener('pointerdown', alTocarFuera);
  }, [abierto]);

  // La opción activa siempre a la vista
  useEffect(() => {
    if (abierto && activo >= 0) lista.current?.querySelector(`#${idOpcion(activo)}`)?.scrollIntoView({ block: 'nearest' });
  }, [abierto, activo]);

  const abrir = (conFiltro) => {
    if (disabled) return;
    // Si abajo no hay espacio suficiente y arriba sí, la lista se abre hacia arriba
    const caja = raiz.current?.getBoundingClientRect();
    if (caja) {
      const abajo = window.innerHeight - caja.bottom;
      setHaciaArriba(abajo < 260 && caja.top > abajo);
    }
    setFiltro(conFiltro);
    // Sin escribir: queda marcada la que ya está elegida (si es una de la lista)
    setActivo(conFiltro === null ? grupos.flatMap((g) => g.opciones).findIndex((o) => limpiar(o.valor) === elegida) : -1);
    setAbierto(true);
  };

  const cerrar = () => { setAbierto(false); setActivo(-1); };

  const elegir = (opcion) => {
    if (!opcion) return;
    cerrar();
    if (opcion.valor !== valor) onChange?.(opcion.valor);
  };

  const mover = (paso) => {
    if (!planas.length) return;
    setActivo((i) => (i < 0 ? (paso > 0 ? 0 : planas.length - 1) : Math.min(planas.length - 1, Math.max(0, i + paso))));
  };

  const teclas = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (abierto) mover(1); else abrir(null);
    } else if (!abierto) {
      // cerrada: Enter envía el formulario y Escape cierra el panel, como en cualquier campo
    } else if (e.key === 'ArrowUp') { e.preventDefault(); mover(-1); }
    else if (e.key === 'Enter') {
      // Con la lista abierta, Enter elige (o solo la cierra): no envía el formulario
      e.preventDefault();
      if (activo >= 0) elegir(planas[activo]); else cerrar();
    } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); }
    else if (e.key === 'Tab') cerrar();
  };

  const escribir = (e) => {
    onChange?.(e.target.value);
    if (abierto) { setFiltro(e.target.value); setActivo(-1); } else abrir(e.target.value);
  };

  let indice = -1;
  const sinCoincidencias = abierto && !planas.length;
  return (
    <div className="selector campo-sugerencias" ref={raiz}>
      <input ref={campo} id={idBase} className="input campo-sugerencias-input" value={valor} placeholder={placeholder}
        maxLength={maxLength} disabled={disabled} autoComplete="off" spellCheck={false}
        role="combobox" aria-autocomplete="list" aria-expanded={abierto}
        aria-controls={abierto ? `${idBase}-lista` : undefined}
        aria-activedescendant={abierto && activo >= 0 ? idOpcion(activo) : undefined}
        onChange={escribir} onKeyDown={teclas} onClick={() => { if (!abierto) abrir(null); }} />
      {/* La flecha no le quita el foco al campo (así se puede seguir escribiendo) */}
      <button type="button" className="campo-sugerencias-boton" tabIndex={-1} disabled={disabled}
        aria-label={abierto ? 'Cerrar sugerencias' : 'Ver sugerencias'} aria-expanded={abierto}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => { if (abierto) cerrar(); else { campo.current?.focus(); abrir(null); } }}>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {abierto && (
        <ul id={`${idBase}-lista`} ref={lista} role="listbox" aria-label={etiqueta}
          className={`selector-list campo-sugerencias-lista${haciaArriba ? ' arriba' : ''}`}>
          {visibles.map((g) => (
            <li key={g.titulo} role="group" aria-label={g.titulo} className="campo-sugerencias-grupo">
              <span className="campo-sugerencias-titulo" aria-hidden="true">{g.titulo}</span>
              <ul role="presentation">
                {g.opciones.map((o) => {
                  indice += 1;
                  const i = indice;
                  const sel = limpiar(o.valor) === elegida;
                  return (
                    <li key={o.valor} id={idOpcion(i)} role="option" aria-selected={sel}
                      className={[sel && 'sel', i === activo && 'act'].filter(Boolean).join(' ') || undefined}
                      onPointerDown={(e) => e.preventDefault()}
                      onPointerMove={() => { if (i !== activo) setActivo(i); }}
                      onClick={() => elegir(o)}>
                      {o.valor}
                      {o.detalle && <span className="campo-sugerencias-detalle">{o.detalle}</span>}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
          {sinCoincidencias && (
            <li role="presentation" className="campo-sugerencias-vacio">
              Sin sugerencias. Se guardará tal como lo escribiste.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
