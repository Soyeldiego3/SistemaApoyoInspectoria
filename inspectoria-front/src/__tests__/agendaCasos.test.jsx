// @vitest-environment jsdom
// Casos → Agenda (pages/Cases.jsx): cada grupo se pagina como Casos abiertos, de a 10, con su pie
// solo cuando tiene más de 10 citaciones.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  getCasos: vi.fn(),
  getAgendaCasos: vi.fn(),
}));

const api = await import('../servicios/api.js');
const { default: Cases } = await import('../pages/Cases.jsx');
const { AvisosProvider } = await import('../contextos/avisos.jsx');
const { enDias } = await import('../logica/casos.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const citaciones = (n, fecha) => Array.from({ length: n }, (_, i) => ({
  id_citacion: i + 1,
  id_caso: i + 1,
  fecha,
  hora: `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
  nombres: `Alumno${i + 1}`,
  apellidos: 'Prueba',
  curso: '7°A',
  rut: `2000000${i}-1`,
  motivo: 'inasistencias',
  lugar: 'Oficina de Inspectoría',
  estado: 'citado',
}));

describe('Agenda de Casos paginada', () => {
  let contenedor;
  let raiz;
  beforeEach(() => {
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
    api.getCasos.mockResolvedValue({ casos: [] });
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
  });

  const montar = async () => {
    await act(async () => {
      raiz.render(createElement(MemoryRouter, { initialEntries: ['/casos?seccion=agenda'] },
        createElement(AvisosProvider, null, createElement(Cases))));
    });
  };
  const grupo = (titulo) => [...contenedor.querySelectorAll('.agenda-grupo')]
    .find((g) => g.querySelector('h2')?.textContent === titulo);
  const nombres = (g) => [...g.querySelectorAll('.agenda-item b')].map((b) => b.textContent).filter((t) => t.startsWith('Alumno'));

  it('un grupo con 13 citaciones muestra 10 y pasa a la página 2', async () => {
    api.getAgendaCasos.mockResolvedValue({ citaciones: citaciones(13, enDias(1)), vencidas: [], hasta: enDias(14) });
    await montar();
    const manana = grupo('Mañana');
    expect(manana.querySelector('.tag').textContent).toBe('13'); // el contador sigue con el total
    expect(nombres(manana)).toHaveLength(10);
    expect(manana.querySelector('.tabla-paginas').textContent).toContain('1 / 2');

    await act(async () => manana.querySelector('[aria-label="Página siguiente"]').click());
    expect(nombres(manana)).toEqual(['Alumno11 Prueba', 'Alumno12 Prueba', 'Alumno13 Prueba']);
    expect(manana.querySelector('.tabla-paginas').textContent).toContain('2 / 2');
  });

  it('un grupo de hasta 10 citaciones no muestra el pie', async () => {
    api.getAgendaCasos.mockResolvedValue({ citaciones: citaciones(2, enDias(1)), vencidas: [], hasta: enDias(14) });
    await montar();
    const manana = grupo('Mañana');
    expect(nombres(manana)).toHaveLength(2);
    expect(manana.querySelector('.tabla-pie')).toBeNull();
  });
});
