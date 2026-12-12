// @vitest-environment jsdom
// Listas paginadas (src/hooks/pantalla.js): alto que no se achica al pasar de página y scroll al inicio
// solo bajo 900 px. jsdom no calcula el diseño: el alto se simula con getBoundingClientRect.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useAltoEstable, volverAlInicioSiHaceFalta } from '../hooks/pantalla.js';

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
