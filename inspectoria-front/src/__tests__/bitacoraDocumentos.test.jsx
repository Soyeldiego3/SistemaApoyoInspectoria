// @vitest-environment jsdom
// Documentos adjuntos en la Bitácora (components/alumnos/BitacoraAlumno.jsx): se ven, se eliminan y
// se adjuntan desde ahí (la ficha ya no tiene una tarjeta aparte).
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import BitacoraAlumno from '../components/alumnos/BitacoraAlumno.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };

const documento = { id: 7, nombre: 'certificado.pdf', medicoNombre: 'Dra. Ficticia', medicoRut: '' };
const linea = [{
  id: 'documento-7', origen: 'documento', fecha: '2026-11-03', titulo: 'Adjuntó un documento: Licencia médica',
  detalle: 'certificado.pdf · 03-11-2026',
}];

describe('Bitácora: documentos adjuntos', () => {
  let contenedor;
  let raiz;
  beforeEach(() => {
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
  });
  const boton = (texto) => [...contenedor.querySelectorAll('button')].find((b) => b.textContent.trim() === texto);

  it('el hito del documento permite verlo y eliminarlo, y hay un botón para adjuntar otro', () => {
    const onVerDocumento = vi.fn();
    const onEliminarDocumento = vi.fn();
    const onAdjuntar = vi.fn();
    act(() => {
      raiz.render(createElement(MemoryRouter, null, createElement(BitacoraAlumno, {
        linea, evidencias: [documento], onVerDocumento, onEliminarDocumento, onAdjuntar,
      })));
    });
    expect(contenedor.textContent).toContain('certificado.pdf · 03-11-2026 · Dra. Ficticia');
    act(() => boton('Ver documento').click());
    act(() => boton('Eliminar').click());
    act(() => boton('Adjuntar documento').click());
    expect(onVerDocumento).toHaveBeenCalledWith(documento);
    expect(onEliminarDocumento).toHaveBeenCalledWith(documento);
    expect(onAdjuntar).toHaveBeenCalledOnce();
  });

  it('sin registros se puede adjuntar igual', () => {
    act(() => {
      raiz.render(createElement(MemoryRouter, null, createElement(BitacoraAlumno, { linea: [] })));
    });
    expect(boton('Adjuntar documento')).toBeTruthy();
  });
});
