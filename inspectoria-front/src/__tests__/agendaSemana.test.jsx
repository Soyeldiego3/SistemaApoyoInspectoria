// @vitest-environment jsdom
// Casos → Agenda como calendario: reglas puras (logica/agenda.js) y la página (pages/Cases.jsx):
// el botón lista/calendario, la grilla semanal (bloques de 30 min × lunes a viernes) con cada
// citación en su bloque y su estado, ‹ › de semana en la URL y "Exportar" por días o como calendario.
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
  getCasos: vi.fn(),
  getAgendaCasos: vi.fn(),
  getAgendaImpresion: vi.fn(),
  getAgendaPdf: vi.fn(),
  getFeriados: vi.fn(),
}));

const api = await import('../servicios/api.js');
const { default: Cases } = await import('../pages/Cases.jsx');
const { AvisosProvider } = await import('../contextos/avisos.jsx');
const {
  BLOQUES_AGENDA, estadoCitacion, etiquetaSemanaAgenda, grillaAgenda, periodoExportar, rangoSemanaAgenda,
} = await import('../logica/agenda.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('logica/agenda', () => {
  it('bloques de 30 min de 08:00 a 17:30 (la última termina a las 18:00)', () => {
    expect(BLOQUES_AGENDA).toHaveLength(20);
    expect(BLOQUES_AGENDA[0]).toEqual({ hora: '08:00', horaFin: '08:30' });
    expect(BLOQUES_AGENDA.at(-1)).toEqual({ hora: '17:30', horaFin: '18:00' });
  });

  it('la semana de la agenda: un sábado o domingo mira la que viene', () => {
    expect(rangoSemanaAgenda(0, new Date(2026, 11, 9))).toEqual({ desde: '2026-12-07', hasta: '2026-12-11' });
    expect(rangoSemanaAgenda(0, new Date(2026, 11, 7))).toEqual({ desde: '2026-12-07', hasta: '2026-12-11' });
    expect(rangoSemanaAgenda(0, new Date(2026, 11, 12))).toEqual({ desde: '2026-12-14', hasta: '2026-12-18' });
    expect(rangoSemanaAgenda(0, new Date(2026, 11, 13))).toEqual({ desde: '2026-12-14', hasta: '2026-12-18' });
    expect(rangoSemanaAgenda(-1, new Date(2026, 11, 9))).toEqual({ desde: '2026-11-30', hasta: '2026-12-04' });
    expect(rangoSemanaAgenda(1, new Date(2026, 11, 9))).toEqual({ desde: '2026-12-14', hasta: '2026-12-18' });
    expect([0, 1, -1, 3].map(etiquetaSemanaAgenda)).toEqual(['Esta semana', 'Próxima semana', 'Semana anterior', 'Semana']);
  });

  it('cada citación va a su bloque y día; la agendada con fecha pasada queda por registrar', () => {
    const dias = ['2026-12-07', '2026-12-08'];
    const filas = grillaAgenda([
      { id_citacion: 1, fecha: '2026-12-07', hora: '10:00' },
      { id_citacion: 2, fecha: '2026-12-08', hora: '10:30' },
      { id_citacion: 3, fecha: '2026-12-08', hora: '19:00' }, // fuera del horario: el último bloque
      { id_citacion: 4, fecha: '2026-12-20', hora: '10:00' }, // otra semana: no va
    ], dias);
    expect(filas.find((f) => f.hora === '10:00').celdas.map((c) => c.map((x) => x.id_citacion))).toEqual([[1], []]);
    expect(filas.find((f) => f.hora === '10:30').celdas[1][0].id_citacion).toBe(2);
    expect(filas.at(-1).celdas[1][0].id_citacion).toBe(3);
    expect(filas.flatMap((f) => f.celdas.flat())).toHaveLength(3);

    expect(estadoCitacion({ estado: 'agendada', fecha: '2026-12-07' }, '2026-12-09')).toBe('vencida');
    expect(estadoCitacion({ estado: 'agendada', fecha: '2026-12-09' }, '2026-12-09')).toBe('agendada');
    expect(estadoCitacion({ estado: 'realizada', fecha: '2026-12-07' }, '2026-12-09')).toBe('realizada');
  });

  it('se exporta la semana que se ve (calendario) o el período de la lista', () => {
    const semana = { desde: '2026-12-07', hasta: '2026-12-11' };
    const agenda = { desde: '2026-12-09', hasta: '2026-12-23' };
    expect(periodoExportar('calendario', { semana, agenda })).toBe(semana);
    expect(periodoExportar('lista', { semana, agenda })).toEqual(agenda);
  });
});

function Ubicacion() {
  const { search } = useLocation();
  return createElement('p', { id: 'ubicacion' }, search);
}

describe('Casos → Agenda como calendario', () => {
  let contenedor;
  let raiz;
  const semana = rangoSemanaAgenda(0);
  const [lunes, , miercoles] = [semana.desde, null, (() => {
    const [a, m, d] = semana.desde.split('-').map(Number);
    const f = new Date(a, m - 1, d + 2);
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
  })()];
  const cita = (id, fecha, hora, estado, apellidos) => ({
    id_citacion: id, id_caso: id * 10, fecha, hora, estado, nombres: 'Ana', apellidos, curso: '7°A',
    rut: `1000000${id}-1`, motivo: 'atrasos', lugar: 'Oficina de Inspectoría',
  });

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    Element.prototype.scrollIntoView = vi.fn();
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
    api.getCasos.mockResolvedValue({ casos: [] });
    api.getFeriados.mockResolvedValue({ feriados: [], vacaciones: [] });
    api.getAgendaCasos.mockImplementation(async ({ desde, hasta, historial } = {}) => (historial
      ? {
        desde,
        hasta,
        citaciones: [cita(1, lunes, '09:00', 'realizada', 'Uno'), cita(2, miercoles, '10:30', 'agendada', 'Dos')],
        vencidas: [],
      }
      : { desde: semana.desde, hasta: '2099-12-31', citaciones: [], vencidas: [] }));
    api.getAgendaImpresion.mockImplementation(async ({ vista, desde, hasta }) => ({
      vista, titulo: 'Agenda de citaciones', subtitulo: `Del ${desde} al ${hasta}`, emitida: 'Emitido hoy',
      totales: {
        citaciones: 1, agendadas: 1, realizadas: 0, noAsistio: 0,
      },
      dias: [{
        fecha: desde, etiqueta: 'Lunes', sinClases: null, citaciones: [{
          hora: '10:30', horaFin: '11:00', alumno: 'Dos, Ana', curso: '7°A', motivo: 'Atrasos', lugar: 'Oficina', estado: 'agendada', textoEstado: 'Agendada',
        }],
      }],
      semanas: [],
    }));
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    vi.restoreAllMocks();
  });

  const montar = async (ruta = '/casos?seccion=agenda') => {
    await act(async () => {
      raiz.render(createElement(MemoryRouter, { initialEntries: [ruta] },
        createElement(AvisosProvider, null, createElement(Routes, null,
          createElement(Route, { path: '/casos', element: createElement('div', null, createElement(Cases), createElement(Ubicacion)) }),
          createElement(Route, { path: '/casos/:id', element: createElement('p', { id: 'caso' }, 'Detalle del caso') })))));
    });
  };
  const boton = (texto) => [...contenedor.querySelectorAll('button')].find((b) => b.textContent.trim() === texto
    || b.getAttribute('aria-label') === texto);

  it('la lista es la vista por defecto y el botón cambia al calendario (y lo recuerda)', async () => {
    await montar();
    expect(contenedor.querySelector('.agenda-semana-tabla')).toBeNull();
    await act(async () => boton('Ver como calendario').click());
    expect(contenedor.querySelector('#ubicacion').textContent).toContain('vista=calendario');
    expect(localStorage.getItem('inspectoria.agenda.modo')).toBe('calendario');
    const tabla = contenedor.querySelector('.agenda-semana-tabla');
    expect(tabla.querySelectorAll('tbody tr')).toHaveLength(20);
    expect(api.getAgendaCasos).toHaveBeenCalledWith({ desde: semana.desde, hasta: semana.hasta, historial: true });
  });

  it('cada citación va en su bloque y día, con su estado, y abre su caso', async () => {
    await montar('/casos?seccion=agenda&vista=calendario');
    const filas = [...contenedor.querySelectorAll('.agenda-semana-tabla tbody tr')];
    const fila = (hora) => filas.find((f) => f.querySelector('th').textContent.startsWith(hora));
    const realizada = fila('09:00').querySelectorAll('td')[0].querySelector('.agenda-cita');
    expect(realizada.className).toContain('estado-realizada');
    expect(realizada.textContent).toContain('Uno, Ana');
    expect(realizada.textContent).toContain('Realizada');
    const agendada = fila('10:30').querySelectorAll('td')[2].querySelector('.agenda-cita');
    expect(agendada.textContent).toContain('7°A · Atrasos');
    expect(contenedor.querySelector('.ficha-clase-resumen').textContent).toBe('2 citaciones · 1 agendadas · 1 realizadas');

    await act(async () => agendada.click());
    expect(contenedor.querySelector('#caso')).not.toBeNull();
  });

  it('‹ › cambian de semana en la URL y "Ir a esta semana" vuelve', async () => {
    await montar('/casos?seccion=agenda&vista=calendario');
    await act(async () => boton('Semana siguiente').click());
    expect(contenedor.querySelector('#ubicacion').textContent).toContain('semana=1');
    expect(contenedor.textContent).toContain('Próxima semana');
    await act(async () => boton('Ir a esta semana').click());
    expect(contenedor.querySelector('#ubicacion').textContent).not.toContain('semana=');
  });

  it('Exportar: en el calendario, la semana que se ve; y se cambia entre por días y calendario', async () => {
    await montar('/casos?seccion=agenda&vista=calendario');
    await act(async () => boton('Exportar').click());
    expect(api.getAgendaImpresion).toHaveBeenLastCalledWith({ vista: 'calendario', desde: semana.desde, hasta: semana.hasta });
    expect(document.body.textContent).toContain('Agenda de citaciones');

    // El formato se cambia en la vista previa (Desplegable) sin cambiar el período
    await act(async () => document.body.querySelector('[aria-label^="Formato de la agenda:"]').click());
    const porDias = [...document.body.querySelectorAll('[role="option"]')].find((o) => o.textContent.includes('Por días'));
    await act(async () => porDias.click());
    expect(api.getAgendaImpresion).toHaveBeenLastCalledWith({ vista: 'dias', desde: semana.desde, hasta: semana.hasta });
  });

  it('Exportar desde la lista: por días, del período de la agenda', async () => {
    await montar();
    await act(async () => boton('Exportar').click());
    expect(api.getAgendaImpresion).toHaveBeenLastCalledWith({ vista: 'dias', desde: semana.desde, hasta: '2099-12-31' });
    // La hoja por días, en la vista previa
    expect(document.body.querySelector('.ficha-papel .hoja-agenda').textContent).toContain('Dos, Ana');
  });
});
