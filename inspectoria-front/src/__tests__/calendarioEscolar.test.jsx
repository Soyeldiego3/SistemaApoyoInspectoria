// @vitest-environment jsdom
// Ajustes → Año escolar (components/ajustes/CalendarioEscolar.jsx): el calendario lo cambia cualquier usuario
// en el PC, también un inspector (las fechas varían durante el año); ya no hay candado de administrador.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const anio = new Date().getFullYear();
const CALENDARIO = {
  anio, fin: `${anio}-12-18`, porDefecto: false, vacaciones: [],
};

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  getCalendarioEscolar: vi.fn(),
  guardarCalendarioEscolar: vi.fn(),
  restablecerCalendarioEscolar: vi.fn(),
}));
// Un inspector (no admin): antes esto dejaba todo deshabilitado
vi.mock('../contextos/auth.jsx', () => ({ useAuth: () => ({ esAdmin: false, rol: 'inspector' }) }));
vi.mock('../contextos/avisos.jsx', () => ({ useAvisos: () => vi.fn() }));

const api = await import('../servicios/api.js');
const { default: CalendarioEscolar } = await import('../components/ajustes/CalendarioEscolar.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };

let contenedor;
let raiz;
beforeEach(async () => {
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
  api.getCalendarioEscolar.mockResolvedValue({ calendario: CALENDARIO });
  api.guardarCalendarioEscolar.mockResolvedValue({ calendario: CALENDARIO, diasLiberados: null });
  await act(async () => { raiz.render(createElement(MemoryRouter, null, createElement(CalendarioEscolar))); });
});
afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
  vi.clearAllMocks();
});

const boton = (texto) => [...contenedor.querySelectorAll('button')].find((b) => b.textContent.trim().includes(texto));

describe('CalendarioEscolar con un inspector', () => {
  it('no dice que solo un administrador puede cambiarlo y deja editar', () => {
    expect(contenedor.textContent).not.toContain('Solo un administrador');
    expect(boton('Guardar').disabled).toBe(false);
    expect(contenedor.querySelector('fieldset').disabled).toBe(false);
    expect(boton('Agregar período')).toBeTruthy();
    expect(boton('Restablecer valores por defecto')).toBeTruthy();
  });

  it('guarda el año escolar', async () => {
    await act(async () => { boton('Guardar').click(); });
    expect(api.guardarCalendarioEscolar).toHaveBeenCalledWith({ anio, fin: CALENDARIO.fin, vacaciones: [] });
  });
});
