// @vitest-environment jsdom
// Auditoría → Por clase (components/auditoria/PorClase.jsx): semana → vista del día → ficha.
// - Semana: cada día abre la vista de ese día con el alumno marcado; el nombre, la ficha tal cual.
// - Día: los bloques de un alumno abren su ficha en ese día (Ausente → Inasistencias, Atraso → Atrasos,
//   el resto → Por clase); el nombre, la ficha tal cual. El alumno marcado se ve aunque el filtro lo
//   esconda, su curso se despliega y "Ver esta semana" vuelve.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import {
  MemoryRouter, Route, Routes, useLocation,
} from 'react-router-dom';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  getAsistenciaClaseSemana: vi.fn(),
  getAsistenciaClase: vi.fn(),
  getDiaEscolar: vi.fn(),
}));

const api = await import('../servicios/api.js');
const { default: PorClase } = await import('../components/auditoria/PorClase.jsx');
const { memoriaAuditar } = await import('../logica/filtrosAuditar.js');
const { rangoSemanaClase } = await import('../utilidades/periodos.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const RUT = '11111111-1';
const RUT_B = '22222222-2';
const [lun, mar, mie, jue, vie] = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
const b = (hora_inicio, hora_fin, estado) => ({ hora_inicio, hora_fin, estado });

function Ubicacion() {
  const { pathname, search } = useLocation();
  return createElement('p', { id: 'ubicacion' }, `${pathname}${search}`);
}

describe('PorClase', () => {
  let contenedor;
  let raiz;
  let onElegirDia;
  let onVerSemana;
  let llevar;

  beforeEach(() => {
    memoriaAuditar.clasesAbiertas = null;
    onElegirDia = vi.fn();
    onVerSemana = vi.fn();
    llevar = vi.fn();
    Element.prototype.scrollIntoView = llevar;
    api.getDiaEscolar.mockResolvedValue({ fecha: '', sinClases: null, anteriorDeClases: null });
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    delete Element.prototype.scrollIntoView;
  });

  // Monta de cero (key nueva: la ubicación vuelve a /auditar)
  const montar = async (props) => {
    await act(async () => {
      raiz.render(createElement(MemoryRouter, { key: Math.random(), initialEntries: ['/auditar'] },
        createElement(Routes, null,
          createElement(Route, {
            path: '/auditar',
            element: createElement(PorClase, {
              curso: '7°A', fecha: '', semana: null, q: '', tipo: 'ambos', rutaRetorno: '/auditar?tab=clase',
              hayFiltros: false, onLimpiar: () => {}, onElegirDia, onVerSemana, ...props,
            }),
          }),
          createElement(Route, { path: '/alumnos/:rut', element: createElement(Ubicacion) }))));
    });
  };
  const ubicacion = () => contenedor.querySelector('#ubicacion')?.textContent;
  const filas = () => [...contenedor.querySelectorAll('tbody tr')];
  const fila = (nombre) => filas().find((tr) => tr.querySelector('th').textContent.includes(nombre));

  describe('semana', () => {
    beforeEach(() => {
      api.getAsistenciaClaseSemana.mockReset().mockResolvedValue({
        desde: lun,
        hasta: vie,
        dias: [lun, mar, mie, jue, vie],
        faltantes: [],
        cursos: [
          {
            curso: '7°A',
            alumnos: [{
              rut: RUT, apellidos: 'Prueba', nombres: 'Ana',
              dias: {
                [lun]: [b('08:00', '08:45', 'A'), b('08:45', '09:30', 'A')],
                [mar]: [b('08:00', '08:45', 'T'), b('08:45', '09:30', 'P')],
                [mie]: [b('08:00', '08:45', 'A'), b('08:45', '09:30', 'P')],
                [jue]: [b('08:00', '08:45', 'P'), b('08:45', '09:30', 'P')],
              },
            }],
          },
          {
            curso: '7°B',
            alumnos: [{
              rut: RUT_B, apellidos: 'Otra', nombres: 'Bea',
              dias: { [lun]: [b('08:00', '08:45', 'P'), b('08:45', '09:30', 'P')] },
            }],
          },
        ],
      });
    });
    const semana = { desde: lun, hasta: vie };

    it('cada día es un botón que abre la vista de ese día con el alumno; el nombre abre la ficha', async () => {
      await montar({ semana });
      const celdas = [...fila('Prueba').querySelectorAll('td')];
      expect(celdas.map((td) => td.textContent)).toEqual(['Ausente', 'Atraso', 'Faltó 1 de 2', 'Presente', 'Sin datos']);
      expect(celdas.every((td) => td.querySelector('button') && !td.querySelector('a'))).toBe(true);

      await act(async () => { celdas[1].querySelector('button').click(); });
      expect(onElegirDia).toHaveBeenLastCalledWith(mar, { rut: RUT, curso: '7°A' });
      // El relleno de la celda hace lo mismo (y no abre la ficha de la fila)
      await act(async () => { celdas[2].click(); });
      expect(onElegirDia).toHaveBeenLastCalledWith(mie, { rut: RUT, curso: '7°A' });
      expect(ubicacion()).toBeUndefined();

      expect(fila('Prueba').querySelector('th a').getAttribute('href')).toBe(`/alumnos/${RUT}`);
      await act(async () => { fila('Prueba').querySelector('th').click(); });
      expect(ubicacion()).toBe(`/alumnos/${RUT}`);
    });

    it('el alumno marcado: su curso se despliega solo y su fila queda marcada y a la vista', async () => {
      // Sin marcar, con "Todos los cursos" solo se abre el primero
      await montar({ semana, curso: '' });
      expect(fila('Otra')).toBeUndefined();
      await montar({ semana, curso: '', destacado: { rut: RUT_B, curso: '7°B', fecha: lun } });
      expect(fila('Otra').classList.contains('clase-fila-destacada')).toBe(true);
      expect(fila('Prueba').classList.contains('clase-fila-destacada')).toBe(false);
      expect(llevar).toHaveBeenCalledTimes(1);
    });

    it('no marca a nadie si el día elegido es de otra semana', async () => {
      await montar({ semana, destacado: { rut: RUT, curso: '7°A', fecha: '2026-11-20' } });
      expect(contenedor.querySelector('.clase-fila-destacada')).toBeNull();
    });
  });

  describe('día', () => {
    // Un día de esta semana, para "Ver esta semana"
    const dia = rangoSemanaClase('semana').desde;
    beforeEach(() => {
      const al = (rut, apellidos, estado) => ({ rut, apellidos, nombres: 'X', estado });
      api.getAsistenciaClase.mockReset().mockResolvedValue({
        curso: '7°A',
        fecha: dia,
        bloques: [
          {
            hora_inicio: '08:00', hora_fin: '08:45',
            alumnos: [al('1-9', 'Ausente', 'A'), al('2-7', 'Atrasado', 'T'), al('3-5', 'Presente', 'P'), al('4-3', 'Parcial', 'A')],
          },
          {
            hora_inicio: '08:45', hora_fin: '09:30',
            alumnos: [al('1-9', 'Ausente', 'A'), al('2-7', 'Atrasado', 'P'), al('3-5', 'Presente', 'P'), al('4-3', 'Parcial', 'P')],
          },
        ],
      });
    });

    it('los bloques abren la ficha en ese día, en la pestaña que lo muestra', async () => {
      const casos = [
        ['Ausente', `/alumnos/1-9?vista=inasistencias&fecha=${dia}`],
        ['Atrasado', `/alumnos/2-7?vista=atrasos&fecha=${dia}`],
        ['Presente', `/alumnos/3-5?vista=clase&fecha=${dia}`],
        // Faltó a algunos bloques: no es una inasistencia del día, se ve por bloque
        ['Parcial', `/alumnos/4-3?vista=clase&fecha=${dia}`],
      ];
      for (const [nombre, destino] of casos) {
        await montar({ fecha: dia });
        await act(async () => { fila(nombre).querySelectorAll('td')[1].click(); });
        expect(ubicacion()).toBe(destino);
      }
    });

    it('el nombre (y su celda) abre la ficha tal cual', async () => {
      await montar({ fecha: dia });
      expect(fila('Ausente').querySelector('th a').getAttribute('href')).toBe('/alumnos/1-9');
      await act(async () => { fila('Ausente').querySelector('th').click(); });
      expect(ubicacion()).toBe('/alumnos/1-9');
    });

    it('el alumno marcado se ve aunque el filtro "Tipo" lo esconda ese día', async () => {
      await montar({ fecha: dia, tipo: 'atrasos', destacado: { rut: '3-5', curso: '7°A', fecha: dia } });
      expect(filas().map((tr) => tr.querySelector('th a').textContent)).toEqual(['Atrasado, X', 'Presente, X']);
      expect(fila('Presente').classList.contains('clase-fila-destacada')).toBe(true);
      expect(llevar).toHaveBeenCalledTimes(1);
    });

    it('"Ver esta semana" vuelve a la semana del día', async () => {
      await montar({ fecha: dia });
      const boton = [...contenedor.querySelectorAll('button')].find((x) => x.textContent === 'Ver esta semana');
      await act(async () => { boton.click(); });
      expect(onVerSemana).toHaveBeenCalledWith('semana');
    });

    it('un día de hace semanas no ofrece volver a la semana', async () => {
      api.getAsistenciaClase.mockResolvedValue({ curso: '7°A', fecha: '2026-03-02', bloques: [] });
      await montar({ fecha: '2026-03-02' });
      expect(contenedor.textContent).not.toContain('Ver esta semana');
      expect(contenedor.textContent).not.toContain('Ver la semana anterior');
    });
  });
});
