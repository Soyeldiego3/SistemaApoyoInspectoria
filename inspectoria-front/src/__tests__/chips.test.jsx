// @vitest-environment jsdom
// Chips (components/ui/Chips.jsx) con desplegableSiNoCaben: si los chips no caben a lo ancho
// (Observaciones de la ficha, junto a "Nueva observación"), pasan a ser un Desplegable. jsdom no
// calcula anchos: se simulan el disponible (.chips-marco) y el de los chips (copia .chips-medida).
import {
  afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import Chips from '../components/ui/Chips.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// jsdom no implementa scrollIntoView (la lista del Desplegable lo usa para mostrar la opción activa)
Element.prototype.scrollIntoView = vi.fn();

const ANCHO_CHIPS = 420;
let anchoDisponible;
let observadores;

beforeAll(() => {
  globalThis.ResizeObserver = class {
    constructor(alCambiar) { this.alCambiar = alCambiar; observadores.push(this); }
    observe() {}
    disconnect() {}
  };
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true, get() { return this.classList.contains('chips-marco') ? anchoDisponible : 0; },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true, get() { return this.classList.contains('chips-medida') ? ANCHO_CHIPS : 0; },
  });
});
afterAll(() => {
  delete globalThis.ResizeObserver;
  delete HTMLElement.prototype.clientWidth;
  delete HTMLElement.prototype.scrollWidth;
});

const OPCIONES = [
  { id: 'todas', label: 'Todas (4)' },
  { id: 'Anotación negativa', label: 'Anotación negativa (2)' },
  { id: 'Entrevista estudiante', label: 'Entrevista estudiante (2)' },
];

describe('Chips', () => {
  let contenedor;
  let raiz;
  let onChange;

  const pintar = (props = {}) => act(() => raiz.render(createElement(Chips, {
    opciones: OPCIONES, valor: 'todas', onChange, ...props,
  })));
  const chips = () => [...contenedor.querySelectorAll('.chip[aria-pressed]')];
  const desplegable = () => contenedor.querySelector('.chips-select button');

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

  it('sin desplegableSiNoCaben son chips aunque no quepan (como siempre)', () => {
    anchoDisponible = 100;
    pintar();
    expect(chips()).toHaveLength(3);
    expect(contenedor.querySelector('.chips-marco')).toBeNull();
    expect(desplegable()).toBeNull();
  });

  it('si caben, chips; la copia para medir no se lee ni se enfoca', () => {
    anchoDisponible = 500;
    pintar({ desplegableSiNoCaben: true, etiqueta: 'Filtrar por tipo' });
    expect(chips()).toHaveLength(3);
    expect(desplegable()).toBeNull();
    const copia = contenedor.querySelector('.chips-medida');
    expect(copia.closest('.medida-oculta').getAttribute('aria-hidden')).toBe('true');
    expect([...copia.querySelectorAll('button')].every((b) => b.tabIndex === -1)).toBe(true);
  });

  it('si no caben, un desplegable con las mismas opciones; cambia solo al agrandar', () => {
    anchoDisponible = 300;
    pintar({ desplegableSiNoCaben: true, etiqueta: 'Filtrar por tipo' });
    expect(chips()).toHaveLength(0);
    expect(desplegable().getAttribute('aria-label')).toBe('Filtrar por tipo: Todas (4)');
    act(() => desplegable().click());
    const opciones = [...contenedor.querySelectorAll('[role="option"]')];
    expect(opciones.map((o) => o.textContent)).toEqual(OPCIONES.map((o) => o.label));
    act(() => opciones[1].click());
    expect(onChange).toHaveBeenCalledWith('Anotación negativa');

    anchoDisponible = 420; // justo el ancho de los chips: caben
    act(() => observadores.forEach((o) => o.alCambiar()));
    expect(chips()).toHaveLength(3);
  });
});
