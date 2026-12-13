// @vitest-environment jsdom
// Ficha del alumno con ?fecha= (pages/StudentDetail.jsx): el día abierto desde Auditoría → Por clase
// (semana) va marcado, con su mes abierto, visible aunque esté justificado y llevado a la vista; si
// ese día no figura, un aviso ofrece verlo por clase. Al cambiar de pestaña se quita la fecha.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import {
  MemoryRouter, Route, Routes, useLocation,
} from 'react-router-dom';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  getAlumno: vi.fn(),
  getCasos: vi.fn(),
  getEvidencias: vi.fn(),
  getBitacora: vi.fn(),
  getAsistenciaClaseSemana: vi.fn(),
  getFeriados: vi.fn(),
}));
// ObservacionSheet (siempre montado, cerrado) usa la sesión
vi.mock('../contextos/auth.jsx', () => ({ useAuth: () => ({ usuario: null }) }));

const api = await import('../servicios/api.js');
const { default: StudentDetail } = await import('../pages/StudentDetail.jsx');
const { AvisosProvider } = await import('../contextos/avisos.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const RUT = '11111111-1';

function Ubicacion() {
  const { search } = useLocation();
  return createElement('p', { id: 'ubicacion' }, search);
}

describe('Ficha con ?fecha=', () => {
  let contenedor;
  let raiz;
  let llevar;

  beforeEach(() => {
    llevar = vi.fn();
    Element.prototype.scrollIntoView = llevar;
    api.getAlumno.mockReset().mockResolvedValue({
      alumno: { rut: RUT, nombres: 'Ana', apellidos: 'Prueba', curso: '7°A' },
      resumen: {
        inasistencias: 3, inasistenciasSinJustificar: 2, atrasos: 0, atrasosSinJustificar: 0,
        porcentajeAsistencia: 0.95, diasRegistrados: 60, riesgo: null,
      },
      inasistencias: [
        { fecha: '2026-12-02', justificado: 0 },
        { fecha: '2026-11-20', justificado: 0 },
        { fecha: '2026-04-15', justificado: 1, motivo: 'Licencia médica' },
      ],
      atrasos: [],
      fechasRegistradas: [],
      observaciones: [],
    });
    api.getCasos.mockResolvedValue({ casos: [] });
    api.getEvidencias.mockResolvedValue({ evidencias: [] });
    api.getBitacora.mockResolvedValue({ linea: [] });
    api.getAsistenciaClaseSemana.mockResolvedValue({});
    api.getFeriados.mockResolvedValue({ feriados: [], vacaciones: [] });
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    delete Element.prototype.scrollIntoView;
  });

  const montar = async (busqueda) => {
    await act(async () => {
      raiz.render(createElement(MemoryRouter, { initialEntries: [`/alumnos/${RUT}${busqueda}`] },
        createElement(AvisosProvider, null,
          createElement(Routes, null,
            createElement(Route, {
              path: '/alumnos/:rut',
              element: createElement(Fragment, null, createElement(StudentDetail), createElement(Ubicacion)),
            })))));
    });
  };
  const destacadas = () => [...contenedor.querySelectorAll('.fila-destacada')];
  const ubicacion = () => new URLSearchParams(contenedor.querySelector('#ubicacion').textContent);

  it('marca el día, abre su mes aunque sea antiguo y lo muestra aunque esté justificado', async () => {
    await montar('?vista=inasistencias&fecha=2026-04-15');
    expect(destacadas()).toHaveLength(1);
    expect(destacadas()[0].textContent).toContain('15-04-2026');
    // "Sin justificar" lo escondería: el filtro parte en "Todas"
    expect(contenedor.textContent).toContain('Licencia médica');
    expect(llevar).toHaveBeenCalledTimes(1);
    expect(contenedor.querySelector('.aviso-fecha')).toBeNull();
  });

  it('un día pendiente se ve con el filtro por defecto ("Sin justificar")', async () => {
    await montar('?vista=inasistencias&fecha=2026-12-02');
    expect(destacadas().map((f) => f.textContent)).toEqual([expect.stringContaining('02-12-2026')]);
    expect(contenedor.textContent).not.toContain('Licencia médica');
  });

  it('si ese día no figura, avisa y ofrece verlo por clase', async () => {
    await montar('?vista=inasistencias&fecha=2026-12-03');
    expect(destacadas()).toHaveLength(0);
    const aviso = contenedor.querySelector('.aviso-fecha');
    expect(aviso.textContent).toContain('El jueves 03-12-2026 no figura como inasistencia del día');
    expect(llevar).toHaveBeenCalledTimes(1);
    const boton = [...aviso.querySelectorAll('button')].find((x) => x.textContent === 'Ver ese día por clase');
    await act(async () => { boton.click(); });
    expect(ubicacion().get('vista')).toBe('clase');
    expect(ubicacion().get('fecha')).toBe('2026-12-03');
  });

  it('al cambiar de pestaña se quita la fecha', async () => {
    await montar('?vista=inasistencias&fecha=2026-12-02');
    const pestana = [...contenedor.querySelectorAll('[role="tab"]')].find((t) => t.textContent.startsWith('Atrasos'));
    await act(async () => { pestana.click(); });
    expect(ubicacion().get('vista')).toBe('atrasos');
    expect(ubicacion().has('fecha')).toBe(false);
    expect(contenedor.querySelector('.aviso-fecha')).toBeNull();
  });
});
