import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// ¿Caben todas las opciones a lo ancho? Compara una copia invisible de las opciones (ref `medida`,
// dentro de una caja .medida-oculta que la esconde y la recorta para que no ensanche la página; la
// copia conserva su ancho natural) con el ancho disponible (ref `marco`). Se vuelve a medir si cambia cualquiera de los dos (ventana, tamaño del texto, cantidades).
// Lo usan Subsecciones y Chips (desplegableSiNoCaben) para pasar a un Desplegable cuando no caben.
// activo: false = no mide (caben siempre). Sin ResizeObserver (pruebas en jsdom) también caben.
export function useCabenTodos(activo = true) {
  const marco = useRef(null);
  const medida = useRef(null);
  const [caben, setCaben] = useState(true);
  useLayoutEffect(() => {
    const contenedor = marco.current;
    const copia = medida.current;
    if (!activo || !contenedor || !copia || typeof ResizeObserver === 'undefined') return undefined;
    // 1 px de tolerancia por los anchos con decimales
    const medir = () => setCaben(copia.scrollWidth <= contenedor.clientWidth + 1);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(contenedor);
    observador.observe(copia);
    return () => observador.disconnect();
  }, [activo]);
  return { marco, medida, caben: activo ? caben : true };
}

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

// Mientras `activo`, llama a `alQuitar` si se toca fuera de `zona` (selector CSS) o se aprieta Escape.
// Lo usa Auditoría → Por clase para quitar la marca del alumno elegido.
export function useQuitarAlTocarFuera(activo, zona, alQuitar) {
  const quitar = useRef(alQuitar);
  quitar.current = alQuitar;
  useEffect(() => {
    if (!activo) return undefined;
    const alTocar = (e) => { if (!e.target.closest?.(zona)) quitar.current(); };
    const alTeclear = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) quitar.current(); };
    document.addEventListener('pointerdown', alTocar);
    document.addEventListener('keydown', alTeclear);
    return () => {
      document.removeEventListener('pointerdown', alTocar);
      document.removeEventListener('keydown', alTeclear);
    };
  }, [activo, zona]);
}

// Lleva a la vista un elemento (la ficha abierta en un día desde Auditoría → Por clase): suave, salvo
// con "reducir movimiento". `opciones` = las de scrollIntoView (por defecto, centrado).
export function llevarALaVista(el, opciones = {}) {
  if (!el?.scrollIntoView) return;
  el.scrollIntoView({
    block: 'center', ...opciones, behavior: coincide('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth',
  });
}

// Bloqueo del scroll de la página mientras hay un panel abierto (hojas, vistas previas, búsqueda).
// Los paneles se cuentan: el primero bloquea y el último en cerrarse libera, en cualquier orden.
// Antes cada panel guardaba y devolvía el overflow por su cuenta, y con dos abiertos a la vez
// (Exportar / Importar + su vista previa) el "valor anterior" podía ser hidden: la página quedaba
// sin scroll hasta reiniciar. Al liberar el último se quita el overflow (nadie más lo usa en <html>).
// Solo se bloquea <html>: si también se bloquea <body> (que mide 100 % de alto), la página salta al
// inicio. Al liberar se vuelve a la posición del primer bloqueo, por si el navegador la movió.
let bloqueos = 0;
let posicionAlBloquear = 0;

// Devuelve la función que libera este bloqueo (llamarla más de una vez no descuenta de nuevo)
export function bloquearScroll() {
  const html = document.documentElement;
  if (bloqueos === 0) posicionAlBloquear = window.scrollY;
  bloqueos += 1;
  html.style.overflow = 'hidden';
  let liberado = false;
  return () => {
    if (liberado) return;
    liberado = true;
    bloqueos -= 1;
    if (bloqueos > 0) return;
    html.style.overflow = '';
    window.scrollTo(0, posicionAlBloquear);
  };
}

// Bloquea mientras `activo` sea verdadero. Usarlo en todo panel nuevo, nunca tocar style.overflow.
export function useBloqueoScroll(activo) {
  useEffect(() => (activo ? bloquearScroll() : undefined), [activo]);
}
