// @vitest-environment jsdom
// CampoSugerencias (components/ui/CampoSugerencias.jsx): campo de texto con lista de sugerencias propia
// (Asignatura de una observación). Se puede escribir cualquier texto; la lista filtra y sugiere.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import CampoSugerencias, { filtrarGrupos } from '../components/ui/CampoSugerencias.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// jsdom no implementa scrollIntoView (la lista lo usa para mostrar la opción activa)
Element.prototype.scrollIntoView = vi.fn();

const GRUPOS = [
  { titulo: 'Inspectoría', opciones: [{ valor: 'Inspectoría General', detalle: 'Anotación de inspectoría, fuera de clases' }] },
  { titulo: 'Asignaturas', opciones: [{ valor: 'Historia, Geografía y Ciencias Sociales' }, { valor: 'Matemática' }, { valor: 'Química' }] },
];

describe('filtrarGrupos', () => {
  it('sin texto devuelve todo', () => {
    expect(filtrarGrupos(GRUPOS, '  ')).toBe(GRUPOS);
  });

  it('busca cada palabra sin importar mayúsculas ni tildes, también en el detalle', () => {
    expect(filtrarGrupos(GRUPOS, 'QUIMICA').map((g) => g.titulo)).toEqual(['Asignaturas']);
    expect(filtrarGrupos(GRUPOS, 'hist geo')[0].opciones).toEqual([{ valor: 'Historia, Geografía y Ciencias Sociales' }]);
    expect(filtrarGrupos(GRUPOS, 'fuera de clases')[0].opciones[0].valor).toBe('Inspectoría General');
    expect(filtrarGrupos(GRUPOS, 'robótica')).toEqual([]);
  });
});

describe('CampoSugerencias', () => {
  let contenedor;
  let raiz;
  let cambios;
  let alEnviar;

  // Campo controlado dentro de un formulario, como en ObservacionSheet
  function Prueba() {
    const [valor, setValor] = useState('');
    return createElement('form', { onSubmit: (e) => { e.preventDefault(); alEnviar(); } },
      createElement(CampoSugerencias, {
        id: 'asignatura', valor, grupos: GRUPOS, etiqueta: 'Asignaturas',
        onChange: (v) => { setValor(v); cambios.push(v); },
      }));
  }

  const campo = () => contenedor.querySelector('#asignatura');
  const opciones = () => [...contenedor.querySelectorAll('[role="option"]')].map((li) => li.firstChild.textContent);
  const tecla = (key) => {
    const evento = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    act(() => { campo().dispatchEvent(evento); });
    return evento;
  };
  const escribir = (texto) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo(), texto);
    campo().dispatchEvent(new Event('input', { bubbles: true }));
  });

  beforeEach(() => {
    cambios = [];
    alEnviar = vi.fn();
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
    act(() => raiz.render(createElement(Prueba)));
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
  });

  it('al tocarlo muestra todos los grupos, con Inspectoría primero', () => {
    expect(contenedor.querySelector('[role="listbox"]')).toBeNull();
    act(() => campo().click());
    expect(campo().getAttribute('aria-expanded')).toBe('true');
    expect([...contenedor.querySelectorAll('[role="group"]')].map((g) => g.getAttribute('aria-label')))
      .toEqual(['Inspectoría', 'Asignaturas']);
    expect(opciones()[0]).toBe('Inspectoría General');
  });

  it('al escribir filtra; ↓ y Enter eligen sin enviar el formulario', () => {
    escribir('insp');
    expect(cambios).toEqual(['insp']);
    expect(opciones()).toEqual(['Inspectoría General']);
    tecla('ArrowDown');
    expect(campo().getAttribute('aria-activedescendant')).toBeTruthy();
    const enter = tecla('Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(cambios.at(-1)).toBe('Inspectoría General');
    expect(campo().value).toBe('Inspectoría General');
    expect(contenedor.querySelector('[role="listbox"]')).toBeNull();
  });

  it('acepta un texto que no está en la lista y lo avisa', () => {
    escribir('Taller de Robótica');
    expect(opciones()).toEqual([]);
    expect(contenedor.textContent).toContain('Se guardará tal como lo escribiste');
    tecla('Enter'); // solo cierra la lista: el texto queda
    expect(campo().value).toBe('Taller de Robótica');
    expect(contenedor.querySelector('[role="listbox"]')).toBeNull();
  });

  it('con un clic en una opción la elige', () => {
    act(() => campo().click());
    const quimica = [...contenedor.querySelectorAll('[role="option"]')].find((li) => li.textContent === 'Química');
    act(() => quimica.click());
    expect(campo().value).toBe('Química');
    expect(contenedor.querySelector('[role="listbox"]')).toBeNull();
  });

  it('Escape cierra solo la lista: no llega al panel (que se cerraría con Escape)', () => {
    const delPanel = vi.fn();
    document.addEventListener('keydown', delPanel);
    try {
      act(() => campo().click());
      tecla('Escape');
      expect(contenedor.querySelector('[role="listbox"]')).toBeNull();
      expect(delPanel).not.toHaveBeenCalled();
      // Con la lista cerrada, Escape sigue su curso (cierra el panel)
      tecla('Escape');
      expect(delPanel).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('keydown', delPanel);
    }
  });

  it('abierta sin escribir, marca la que ya está elegida', () => {
    escribir('matemática');
    tecla('Escape');
    act(() => campo().click());
    const marcada = contenedor.querySelector('[aria-selected="true"]');
    expect(marcada.textContent).toBe('Matemática');
    expect(campo().getAttribute('aria-activedescendant')).toBe(marcada.id);
  });
});
