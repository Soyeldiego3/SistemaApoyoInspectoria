import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// Mismo corte de escritorio que index.css (min-width: 900px)
const ESCRITORIO = '(min-width: 900px)';

const coincide = (consulta) => typeof window !== 'undefined' && !!window.matchMedia?.(consulta).matches;

// true desde 900 px; se actualiza al cambiar el tamaño de la ventana
export function useEscritorio() {
  const [escritorio, setEscritorio] = useState(() => coincide(ESCRITORIO));
  useEffect(() => {
    const consulta = window.matchMedia?.(ESCRITORIO);
    if (!consulta) return undefined;
    const alCambiar = () => setEscritorio(consulta.matches);
    alCambiar();
    consulta.addEventListener('change', alCambiar);
    return () => consulta.removeEventListener('change', alCambiar);
  }, []);
  return escritorio;
}

// Listas paginadas: el alto mínimo de la lista es el de la página más alta vista, así al pasar de
// página no se achica y el pie (‹ ›) no salta. clave = lo que define la lista (filtros, búsqueda,
// orden, cantidad por página y total); si cambia, o cambia el ancho, se vuelve a medir desde cero.
// activa: false con una sola página. Se usa a través de components/ui/ListaEstable.jsx.
export function useAltoEstable(ref, clave, activa = true) {
  const maximo = useRef({ clave: '', alto: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.minHeight = '';
    if (!activa) return;
    const claveAncho = `${clave}|${el.clientWidth}`;
    if (maximo.current.clave !== claveAncho) maximo.current = { clave: claveAncho, alto: 0 };
    maximo.current.alto = Math.max(maximo.current.alto, el.getBoundingClientRect().height);
    el.style.minHeight = `${maximo.current.alto}px`;
  });
}

// Al cambiar de página: bajo 900 px, si el inicio de la lista (el) quedó arriba de la pantalla
// (por sobre `margen`, el alto de la barra superior), vuelve a él. En escritorio no se mueve: con el
// alto estable el pie queda bajo el puntero y se puede avanzar varias páginas seguidas.
export function volverAlInicioSiHaceFalta(el, margen = 0) {
  if (!el || coincide(ESCRITORIO)) return;
  if (el.getBoundingClientRect().top < margen) el.scrollIntoView({ block: 'start' });
}
