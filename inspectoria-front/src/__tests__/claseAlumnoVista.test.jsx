// @vitest-environment jsdom
// Ficha → pestaña "Por clase" (components/alumnos/ClaseAlumno.jsx): grilla bloques × días del alumno,
// resumen de la semana y "Traer la semana" cuando faltan días.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  getAsistenciaClaseSemana: vi.fn(),
  getFeriados: vi.fn().mockResolvedValue({ feriados: [], vacaciones: [] }),
}));

const api = await import('../servicios/api.js');
const { default: ClaseAlumno } = await import('../components/alumnos/ClaseAlumno.jsx');
const { rangoSemana } = await import('../utilidades/periodos.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('ClaseAlumno', () => {
  let contenedor;
  let raiz;
  const { desde, hasta } = rangoSemana(-1); // semana anterior: todos sus días ya pasaron
  const [lun, mar, mie, jue, vie] = [0, 1, 2, 3, 4].map((i) => {
    const [a, m, d] = desde.split('-').map(Number);
    const f = new Date(a, m - 1, d + i);
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
  });

  beforeEach(() => {
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
    api.getAsistenciaClaseSemana.mockReset().mockResolvedValue({
      desde,
      hasta,
      dias: [lun, mar, mie, jue, vie],
      faltantes: [jue, vie],
      cursos: [{
        curso: '7°A',
        alumnos: [{
          rut: '11111111-1', apellidos: 'Prueba', nombres: 'Ana',
          dias: {
            [lun]: [{ hora_inicio: '08:00', hora_fin: '09:30', estado: 'P' }, { hora_inicio: '09:45', hora_fin: '11:15', estado: 'P' }],
            [mar]: [{ hora_inicio: '08:00', hora_fin: '09:30', estado: 'A' }, { hora_inicio: '09:45', hora_fin: '11:15', estado: 'P' }],
            [mie]: [{ hora_inicio: '08:00', hora_fin: '09:30', estado: 'T' }, { hora_inicio: '09:45', hora_fin: '11:15', estado: 'P' }],
          },
        }],
      }],
    });
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
  });

  it('pide solo este alumno y muestra la grilla, el resumen y "Traer la semana"', async () => {
    await act(async () => {
      raiz.render(createElement(MemoryRouter, { initialEntries: ['/alumnos/11111111-1?vista=clase&semana=-1'] },
        createElement(ClaseAlumno, { rut: '11111111-1', curso: '7°A' })));
    });
    expect(api.getAsistenciaClaseSemana).toHaveBeenCalledWith({ curso: '7°A', desde, hasta, rut: '11111111-1' });

    const filas = [...contenedor.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
    expect(filas).toEqual([
      ['08:00 – 09:30', 'P', 'A', 'T', '·', '·'],
      ['09:45 – 11:15', 'P', 'P', 'P', '·', '·'],
    ]);
    expect(contenedor.textContent).toContain('1 bloque ausente · 1 atraso · faltó y volvió 1 día');
    expect(contenedor.querySelector('.ficha-clase-regreso')).not.toBeNull();
    expect(contenedor.textContent).toContain('Traer la semana (2 días)');
    // Semana anterior: se puede volver a la actual
    expect(contenedor.querySelector('[aria-label="Semana siguiente"]').disabled).toBe(false);
  });

  it('con ?fecha= (desde Auditoría) abre la semana de ese día, marca su columna y la lleva a la vista', async () => {
    const llevar = vi.fn();
    Element.prototype.scrollIntoView = llevar;
    await act(async () => {
      raiz.render(createElement(MemoryRouter, { initialEntries: [`/alumnos/11111111-1?vista=clase&fecha=${mar}`] },
        createElement(ClaseAlumno, { rut: '11111111-1', curso: '7°A' })));
    });
    // Sin ?semana=: la semana sale de la fecha
    expect(api.getAsistenciaClaseSemana).toHaveBeenCalledWith({ curso: '7°A', desde, hasta, rut: '11111111-1' });
    const cabeceras = [...contenedor.querySelectorAll('thead th')];
    expect(cabeceras.filter((th) => th.classList.contains('ficha-clase-destacada')).map((th) => th.textContent))
      .toEqual([cabeceras[2].textContent]); // Bloque, Lun, Mar…
    // Toda la columna del martes, y nada más
    const marcadas = [...contenedor.querySelectorAll('tbody td.ficha-clase-destacada')].map((td) => td.textContent);
    expect(marcadas).toEqual(['A', 'P']);
    expect(llevar).toHaveBeenCalledTimes(1);
    delete Element.prototype.scrollIntoView;
  });
});
