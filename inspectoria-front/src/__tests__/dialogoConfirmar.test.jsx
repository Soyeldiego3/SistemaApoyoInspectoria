// @vitest-environment jsdom
// Confirmación propia de la app (components/ui/DialogoConfirmar.jsx), en vez de window.confirm.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import DialogoConfirmar from '../components/ui/DialogoConfirmar.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('DialogoConfirmar', () => {
  let contenedor;
  let raiz;
  const montar = async (props) => {
    await act(async () => {
      raiz.render(createElement(DialogoConfirmar, {
        titulo: '¿Eliminar?', textoConfirmar: 'Eliminar', onConfirmar: vi.fn(), onCancelar: vi.fn(), ...props,
      }, createElement('p', null, 'No se puede deshacer.')));
    });
  };
  const boton = (texto) => [...contenedor.querySelectorAll('button')].find((b) => b.textContent === texto);
  const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

  beforeEach(() => {
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });

  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    document.documentElement.style.overflow = '';
  });

  it('cerrado no muestra nada', async () => {
    await montar({ abierto: false });
    expect(contenedor.innerHTML).toBe('');
  });

  it('abierto muestra título, contenido y el foco en Cancelar', async () => {
    await montar({ abierto: true });
    const dialogo = contenedor.querySelector('[role="alertdialog"]');
    expect(dialogo.textContent).toContain('¿Eliminar?');
    expect(dialogo.textContent).toContain('No se puede deshacer.');
    expect(document.activeElement).toBe(boton('Cancelar'));
  });

  it('Cancelar, Escape y tocar fuera cancelan; confirmar confirma', async () => {
    const onCancelar = vi.fn();
    const onConfirmar = vi.fn();
    await montar({ abierto: true, onCancelar, onConfirmar });
    await act(async () => boton('Cancelar').click());
    await act(async () => escape());
    await act(async () => contenedor.querySelector('.overlay').click());
    expect(onCancelar).toHaveBeenCalledTimes(3);
    // Tocar dentro del diálogo no lo cierra
    await act(async () => contenedor.querySelector('[role="alertdialog"]').click());
    expect(onCancelar).toHaveBeenCalledTimes(3);
    await act(async () => boton('Eliminar').click());
    expect(onConfirmar).toHaveBeenCalledTimes(1);
  });

  it('ocupado: botones deshabilitados, muestra el texto de espera y no se cierra', async () => {
    const onCancelar = vi.fn();
    await montar({ abierto: true, ocupado: true, textoOcupado: 'Eliminando…', onCancelar });
    expect(boton('Eliminando…').disabled).toBe(true);
    expect(boton('Cancelar').disabled).toBe(true);
    await act(async () => escape());
    await act(async () => contenedor.querySelector('.overlay').click());
    expect(onCancelar).not.toHaveBeenCalled();
  });
});
