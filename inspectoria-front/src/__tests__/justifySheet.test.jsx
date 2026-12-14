// @vitest-environment jsdom
// Ficha del alumno → Justificar: la opción "Otro" pide escribir el tipo y guarda ese texto
// (en MAYÚSCULAS). En el Master de registro es el código 7 (lo resuelve el back).
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import JustifySheet, { motivoCorto, tipoOtroParaGuardar } from '../components/alumnos/JustifySheet.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let contenedor;
let raiz;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
});
afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
});

const montar = (props) => act(() => raiz.render(createElement(JustifySheet, {
  abierto: true, onCerrar: () => {}, tramos: [{ desde: '2026-11-10', hasta: '2026-11-10' }], rut: '11111111-1', ...props,
})));
const opciones = () => {
  act(() => contenedor.querySelector('#tipo').click());
  return [...contenedor.querySelectorAll('[role="option"]')];
};
const escribir = (input, texto) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, texto);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const elegirOtro = () => {
  const otro = opciones().at(-1);
  act(() => otro.click());
};
const botonGuardar = () => contenedor.querySelector('button.btn:not(.ghost)');

describe('JustifySheet: tipo "Otro"', () => {
  it('está al final, en inasistencias y en atrasos', () => {
    montar({ aplicaA: 'inasistencia' });
    expect(opciones().at(-1).textContent).toBe('OTRO');
    act(() => raiz.render(null));
    montar({ aplicaA: 'atraso' });
    expect(opciones().at(-1).textContent).toBe('OTRO');
  });

  it('pide escribir el tipo y guarda ese texto en mayúsculas', async () => {
    const onGuardar = vi.fn();
    montar({ aplicaA: 'inasistencia', onGuardar });
    expect(contenedor.querySelector('#tipo-otro')).toBeNull();
    elegirOtro();

    const campo = contenedor.querySelector('#tipo-otro');
    expect(campo).not.toBeNull();
    expect(campo.maxLength).toBe(80);
    expect(botonGuardar().disabled).toBe(true);
    escribir(campo, '   ');
    expect(botonGuardar().disabled).toBe(true);
    escribir(campo, '  Trámite en el  Registro Civil ');
    expect(botonGuardar().disabled).toBe(false);

    await act(async () => contenedor.querySelector('form').requestSubmit());
    expect(onGuardar).toHaveBeenCalledTimes(1);
    expect(onGuardar.mock.calls[0][0]).toMatchObject({
      tipo: 'TRÁMITE EN EL REGISTRO CIVIL',
      rangos: [{ desde: '2026-11-10', hasta: '2026-11-10' }],
      aplicaA: 'inasistencia',
    });
  });

  it('al volver a abrir el panel, el texto parte vacío', () => {
    montar({ aplicaA: 'inasistencia' });
    elegirOtro();
    escribir(contenedor.querySelector('#tipo-otro'), 'Viaje');
    montar({ aplicaA: 'inasistencia', abierto: false });
    montar({ aplicaA: 'inasistencia' });
    elegirOtro();
    expect(contenedor.querySelector('#tipo-otro').value).toBe('');
  });

  it('el texto guardado se muestra corto como los demás tipos', () => {
    expect(tipoOtroParaGuardar(' viaje   familiar ')).toBe('VIAJE FAMILIAR');
    expect(motivoCorto('TRÁMITE EN EL REGISTRO CIVIL')).toBe('Trámite en el registro civil');
  });
});
