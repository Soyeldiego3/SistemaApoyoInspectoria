// @vitest-environment jsdom
// Listas paginadas (src/hooks/pantalla.js): alto que no se achica al pasar de página y scroll al inicio
// solo bajo 900 px. jsdom no calcula el diseño: el alto se simula con getBoundingClientRect.
// También el bloqueo del scroll compartido por los paneles (useBloqueoScroll) y useQuitarAlTocarFuera
// (Auditoría → Por clase: la marca del alumno se quita al tocar fuera de las tablas o con Escape).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act, createElement, useEffect, useRef,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  bloquearScroll, useAltoEstable, useBloqueoScroll, useQuitarAlTocarFuera, volverAlInicioSiHaceFalta,
} from '../hooks/pantalla.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let alto = 0;
function Lista({ clave, activa, pagina }) {
  const ref = useRef(null);
  useAltoEstable(ref, clave, activa);
  return createElement('div', { ref, 'data-pagina': pagina });
}

describe('useAltoEstable', () => {
  let contenedor;
  let raiz;
  const dibujar = (props) => act(() => raiz.render(createElement(Lista, props)));
  const minimo = () => contenedor.firstChild.style.minHeight;

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height: alto, top: 0 }));
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    vi.restoreAllMocks();
  });

  it('guarda el alto de la página más alta y no se achica', () => {
    alto = 300; dibujar({ clave: 'a', activa: true, pagina: 1 });
    expect(minimo()).toBe('300px');
    alto = 420; dibujar({ clave: 'a', activa: true, pagina: 2 });
    expect(minimo()).toBe('420px');
    alto = 250; dibujar({ clave: 'a', activa: true, pagina: 3 });
    expect(minimo()).toBe('420px');
  });

  it('vuelve a medir desde cero si cambia la clave (filtro, búsqueda, total)', () => {
    alto = 420; dibujar({ clave: 'a', activa: true, pagina: 1 });
    alto = 200; dibujar({ clave: 'b', activa: true, pagina: 1 });
    expect(minimo()).toBe('200px');
  });

  it('con una sola página no fija alto', () => {
    alto = 420; dibujar({ clave: 'a', activa: true, pagina: 1 });
    dibujar({ clave: 'a', activa: false, pagina: 1 });
    expect(minimo()).toBe('');
  });
});

describe('volverAlInicioSiHaceFalta', () => {
  const elemento = (top) => ({ getBoundingClientRect: () => ({ top }), scrollIntoView: vi.fn() });
  const conAncho = (escritorio) => { window.matchMedia = () => ({ matches: escritorio }); };
  afterEach(() => { delete window.matchMedia; });

  it('bajo 900 px sube si el inicio quedó arriba de la barra superior', () => {
    conAncho(false);
    const arriba = elemento(-200);
    volverAlInicioSiHaceFalta(arriba, 60);
    expect(arriba.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    const visible = elemento(120);
    volverAlInicioSiHaceFalta(visible, 60);
    expect(visible.scrollIntoView).not.toHaveBeenCalled();
  });

  it('en escritorio no mueve la página', () => {
    conAncho(true);
    const arriba = elemento(-200);
    volverAlInicioSiHaceFalta(arriba, 60);
    expect(arriba.scrollIntoView).not.toHaveBeenCalled();
  });
});

// Vista previa de adentro de un panel: bloquea mientras está abierta (como VistaPreviaArchivo)
function VistaHija({ abierta }) {
  useBloqueoScroll(abierta);
  return null;
}
// Panel cuyo efecto React vuelve a ejecutar al abrir o cerrar la vista previa de adentro (así era
// Exportar / Importar: su bloqueo dependía de vista.abierta). Con el bloqueo de antes (cada panel
// guardaba y devolvía el overflow), el panel guardaba "hidden" y la página quedaba sin scroll.
function PanelConVista({ abierto, vistaAbierta }) {
  useEffect(() => (abierto ? bloquearScroll() : undefined), [abierto, vistaAbierta]);
  if (!abierto) return null;
  return createElement(VistaHija, { abierta: vistaAbierta });
}

describe('bloqueo del scroll', () => {
  const html = document.documentElement;
  let contenedor;
  let raiz;
  const dibujar = (props) => act(() => raiz.render(createElement(PanelConVista, props)));

  beforeEach(() => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    html.style.overflow = '';
    window.scrollY = 0;
    vi.restoreAllMocks();
  });

  it('libera recién con el último, en cualquier orden', () => {
    const liberarPrimero = bloquearScroll();
    const liberarSegundo = bloquearScroll();
    expect(html.style.overflow).toBe('hidden');
    liberarPrimero(); // se cierra antes el que se abrió primero
    expect(html.style.overflow).toBe('hidden');
    liberarPrimero(); // liberar dos veces no descuenta de nuevo
    expect(html.style.overflow).toBe('hidden');
    liberarSegundo();
    expect(html.style.overflow).toBe('');
  });

  it('al liberar el último vuelve a la posición del primer bloqueo', () => {
    window.scrollY = 340;
    const liberarPrimero = bloquearScroll();
    window.scrollY = 0; // el navegador la movió mientras estaba bloqueada
    const liberarSegundo = bloquearScroll();
    liberarSegundo();
    expect(window.scrollTo).not.toHaveBeenCalled();
    liberarPrimero();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 340);
  });

  it('panel + vista previa (Exportar / Importar): al cerrar los dos la página vuelve a tener scroll', () => {
    dibujar({ abierto: true, vistaAbierta: false });
    expect(html.style.overflow).toBe('hidden');
    dibujar({ abierto: true, vistaAbierta: true });
    dibujar({ abierto: true, vistaAbierta: false });
    expect(html.style.overflow).toBe('hidden'); // el panel sigue abierto
    dibujar({ abierto: false, vistaAbierta: false });
    expect(html.style.overflow).toBe('');
  });

  it('también se libera si el panel y la vista previa se desmontan juntos (al navegar)', () => {
    dibujar({ abierto: true, vistaAbierta: true });
    expect(html.style.overflow).toBe('hidden');
    act(() => raiz.render(null));
    expect(html.style.overflow).toBe('');
  });
});

describe('useQuitarAlTocarFuera', () => {
  let contenedor;
  let raiz;
  let quitar;
  function Zona({ activo }) {
    useQuitarAlTocarFuera(activo, '.zona', quitar);
    return createElement('div', null,
      createElement('div', { className: 'zona' }, createElement('button', { id: 'dentro' }, 'Dentro')),
      createElement('button', { id: 'fuera' }, 'Fuera'));
  }
  const tocar = (id) => act(() => {
    contenedor.querySelector(`#${id}`).dispatchEvent(new Event('pointerdown', { bubbles: true }));
  });
  beforeEach(() => {
    quitar = vi.fn();
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
  });

  it('tocar dentro de la zona no quita; fuera o Escape, sí', () => {
    act(() => raiz.render(createElement(Zona, { activo: true })));
    tocar('dentro');
    expect(quitar).not.toHaveBeenCalled();
    tocar('fuera');
    expect(quitar).toHaveBeenCalledTimes(1);
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(quitar).toHaveBeenCalledTimes(2);
  });

  it('sin nada marcado no escucha', () => {
    act(() => raiz.render(createElement(Zona, { activo: false })));
    tocar('fuera');
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(quitar).not.toHaveBeenCalled();
  });
});
