// @vitest-environment jsdom
// Subsecciones (components/ui/Subsecciones.jsx): pestañas que, si no caben a lo ancho (teléfono, ventana
// angosta, texto grande), pasan a ser un Desplegable con las mismas opciones. jsdom no calcula anchos:
// se simulan el ancho disponible (marco) y el de las pestañas (copia invisible que se mide).
import {
  afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import Subsecciones from '../components/ui/Subsecciones.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// jsdom no implementa scrollIntoView (la lista del Desplegable lo usa para mostrar la opción activa)
Element.prototype.scrollIntoView = vi.fn();

const ANCHO_PESTANAS = 450;
let anchoDisponible;
let observadores;

beforeAll(() => {
  globalThis.ResizeObserver = class {
    constructor(alCambiar) { this.alCambiar = alCambiar; observadores.push(this); }
    observe() {}
    disconnect() {}
  };
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true, get() { return this.classList.contains('subsecciones-marco') ? anchoDisponible : 0; },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true, get() { return this.classList.contains('subsecciones-medida') ? ANCHO_PESTANAS : 0; },
  });
});
afterAll(() => {
  delete globalThis.ResizeObserver;
  delete HTMLElement.prototype.clientWidth;
  delete HTMLElement.prototype.scrollWidth;
});

const OPCIONES = [
  { id: 'inasistencias', label: 'Inasistencias', cantidad: 12 },
  { id: 'atrasos', label: 'Atrasos', cantidad: 1 },
  { id: 'clase', label: 'Por clase' },
  { id: 'observaciones', label: 'Observaciones', cantidad: 2 },
  { id: 'bitacora', label: 'Bitácora' },
];

describe('Subsecciones', () => {
  let contenedor;
  let raiz;
  let onChange;

  const pintar = () => act(() => raiz.render(createElement(Subsecciones, {
    opciones: OPCIONES, valor: 'observaciones', onChange, etiqueta: 'Registros del alumno',
  })));
  const pestanas = () => contenedor.querySelectorAll('[role="tab"]');
  const desplegable = () => contenedor.querySelector('.subsecciones-select button');

  beforeEach(() => {
    observadores = [];
    onChange = vi.fn();
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
  });

  it('si caben, son pestañas (la copia para medir no se lee ni se enfoca)', () => {
    anchoDisponible = 600;
    pintar();
    expect(pestanas()).toHaveLength(5);
    expect(contenedor.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe('Observaciones2');
    expect(desplegable()).toBeNull();
    const copia = contenedor.querySelector('.subsecciones-medida');
    expect(copia.closest('.medida-oculta').getAttribute('aria-hidden')).toBe('true');
    expect([...copia.querySelectorAll('button')].every((b) => b.tabIndex === -1)).toBe(true);
  });

  it('si no caben, un desplegable con las mismas opciones y sus cantidades', () => {
    anchoDisponible = 300;
    pintar();
    expect(pestanas()).toHaveLength(0);
    expect(desplegable().getAttribute('aria-label')).toBe('Registros del alumno: Observaciones (2)');
    act(() => desplegable().click());
    const opciones = [...contenedor.querySelectorAll('[role="option"]')];
    expect(opciones.map((o) => o.textContent))
      .toEqual(['Inasistencias (12)', 'Atrasos (1)', 'Por clase', 'Observaciones (2)', 'Bitácora']);
    act(() => opciones[4].click());
    expect(onChange).toHaveBeenCalledWith('bitacora');
  });

  it('cambia sola al achicar o agrandar la ventana', () => {
    anchoDisponible = 600;
    pintar();
    expect(pestanas()).toHaveLength(5);
    anchoDisponible = 400;
    act(() => observadores.forEach((o) => o.alCambiar()));
    expect(pestanas()).toHaveLength(0);
    expect(desplegable()).not.toBeNull();
    anchoDisponible = 450; // justo el ancho de las pestañas: caben
    act(() => observadores.forEach((o) => o.alCambiar()));
    expect(pestanas()).toHaveLength(5);
  });
});
