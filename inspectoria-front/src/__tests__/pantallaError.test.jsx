// @vitest-environment jsdom
// Pantalla "Ocurrió un error inesperado" (components/ui/PantallaError.jsx): muestra el error,
// lo deja en el PC y ofrece Recargar / Reiniciar la app.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

const api = { reportarErrorInterfaz: vi.fn(), reiniciarApp: vi.fn() };
vi.mock('../servicios/api.js', () => api);
vi.mock('../servicios/portal.js', () => ({ esPc: true }));

const { default: ErrorBoundary } = await import('../components/ui/PantallaError.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function Rompe() {
  throw new TypeError("Cannot read properties of undefined (reading 'map')");
}

describe('PantallaError', () => {
  let contenedor;
  let raiz;
  beforeEach(() => {
    api.reportarErrorInterfaz.mockReset();
    api.reiniciarApp.mockReset();
    window.location.hash = '#/alumnos/12345678-9?vista=atrasos';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    vi.restoreAllMocks();
  });

  it('muestra el error, lo reporta sin RUT y ofrece Recargar y Reiniciar la app', () => {
    act(() => raiz.render(createElement(ErrorBoundary, null, createElement(Rompe))));
    expect(contenedor.textContent).toContain('Ocurrió un error inesperado');
    expect(contenedor.textContent).toContain("Cannot read properties of undefined (reading 'map')");
    expect(contenedor.textContent).toContain('En Rompe');
    const botones = [...contenedor.querySelectorAll('button')].map((b) => b.textContent);
    expect(botones).toEqual(['Copiar detalles', 'Reiniciar la app', 'Recargar']);

    expect(api.reportarErrorInterfaz).toHaveBeenCalledTimes(1);
    const enviado = api.reportarErrorInterfaz.mock.calls[0][0];
    expect(enviado).toMatchObject({ componente: 'Rompe', ruta: '/alumnos/:rut?vista=atrasos' });
    expect(JSON.stringify(enviado)).not.toContain('12345678');
  });

  it('Reiniciar la app pide confirmación antes de reiniciar', async () => {
    api.reiniciarApp.mockResolvedValue(true);
    act(() => raiz.render(createElement(ErrorBoundary, null, createElement(Rompe))));
    const boton = (texto) => [...contenedor.querySelectorAll('button')].find((b) => b.textContent === texto);
    act(() => boton('Reiniciar la app').click());
    expect(api.reiniciarApp).not.toHaveBeenCalled();
    expect(contenedor.textContent).toContain('La app se cerrará y volverá a abrir');
    await act(async () => boton('Sí, reiniciar').click());
    expect(api.reiniciarApp).toHaveBeenCalledTimes(1);
    expect(contenedor.textContent).toContain('Reiniciando…');
  });
});
