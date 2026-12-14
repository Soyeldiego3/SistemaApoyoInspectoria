// @vitest-environment jsdom
// Alumnos → Exportar / Importar: el Master de inasistencias justificadas también se exporta por
// período (p. ej. un semestre), como los demás documentos. Antes siempre salía el año completo.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  getCursos: vi.fn(async () => ({ cursos: ['7°A'] })),
  getRangoDatos: vi.fn(async () => ({ desde: '2026-03-02', hasta: '2026-12-11', dias: 180 })),
  exportarDocumento: vi.fn(async () => ({ blob: new Blob(['x']), nombre: 'Master.xlsx', advertencias: [] })),
}));
vi.mock('../servicios/descargas.js', () => ({ descargar: vi.fn() }));

const { exportarDocumento } = await import('../servicios/api.js');
const { default: ExportarImportarSheet } = await import('../components/alumnos/ExportarImportarSheet.jsx');
const { rangoPeriodo } = await import('../utilidades/periodos.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let contenedor;
let raiz;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
  exportarDocumento.mockClear();
});
afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
});

const montar = async () => {
  await act(async () => raiz.render(createElement(MemoryRouter, null,
    createElement(ExportarImportarSheet, { abierto: true, onCerrar: () => {} }))));
};
const elegir = (id, texto) => {
  act(() => contenedor.querySelector(`#${id}`).click());
  const opcion = [...contenedor.querySelectorAll('[role="option"]')].find((o) => o.textContent === texto);
  act(() => opcion.click());
};
const boton = (texto) => [...contenedor.querySelectorAll('button')].find((b) => b.textContent.trim() === texto);

describe('Exportar el Master por período', () => {
  it('muestra el Período y manda sus fechas', async () => {
    await montar();
    elegir('exp-documento', 'Inasistencias justificadas (Master)');
    expect(contenedor.querySelector('#exp-periodo')).not.toBeNull();

    elegir('exp-periodo', 'Año escolar');
    await act(async () => boton('Descargar').click());
    expect(exportarDocumento).toHaveBeenCalledTimes(1);
    expect(exportarDocumento.mock.calls[0][0]).toEqual({
      documento: 'master', curso: '', formato: 'excel', ...rangoPeriodo('anio'),
    });
  });

  it('"Todo lo sincronizado" no manda fechas (año completo, como antes)', async () => {
    await montar();
    elegir('exp-documento', 'Inasistencias justificadas (Master)');
    await act(async () => boton('Descargar').click());
    const params = exportarDocumento.mock.calls[0][0];
    expect(params.documento).toBe('master');
    expect(params.desde || '').toBe('');
    expect(params.hasta || '').toBe('');
  });

  it('con fechas personalizadas al revés no deja exportar', async () => {
    await montar();
    elegir('exp-documento', 'Inasistencias justificadas (Master)');
    elegir('exp-periodo', 'Personalizado…');
    expect(boton('Descargar').disabled).toBe(true);
  });
});
