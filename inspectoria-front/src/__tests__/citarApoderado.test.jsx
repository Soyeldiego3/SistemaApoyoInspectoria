// @vitest-environment jsdom
// "Citar apoderado" (components/casos/CitarApoderado.jsx, lo usan Auditoría, la ficha, Inicio y
// Casos): al agendar la citación se va al detalle del caso, que abre la carta tras una pausa.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  getContenidoCarta: vi.fn(),
  getCaso: vi.fn(),
}));
// El panel Nuevo caso se reemplaza por dos botones que simulan guardar con y sin citación
vi.mock('../components/casos/NuevoCasoSheet.jsx', () => ({
  default: ({ abierto, onCreado }) => (abierto ? (
    <div>
      <button type="button" onClick={() => onCreado({ caso: CASO, idCitacion: 42 })}>Guardar con citación</button>
      <button type="button" onClick={() => onCreado({ caso: CASO, idCitacion: null })}>Guardar sin citación</button>
    </div>
  ) : null),
}));

const CASO = { id_caso: 7, nombres: 'Ana', apellidos: 'Ejemplo', curso: '7°A' };
const CONTENIDO = {
  encabezado: 'Colegio · Inspectoría', emitida: 'Emitida hoy', titulo: 'Citación de apoderado(a)',
  asunto: 'Citación de apoderado(a): Ana Ejemplo, 7°A',
  destinatario: [{ texto: 'Sr(a). Apoderado(a) de Ana Ejemplo' }], saludo: 'Estimado(a) apoderado(a):',
  parrafos: [[{ texto: 'Junto con saludar…' }]], despedida: 'Atentamente,', firma: ['Inspectoría'],
  colilla: { aviso: 'Cortar aquí', titulo: 'Recibí la citación', datos: [], firmas: [] },
  pie: 'Caso N° 7', nombreArchivo: 'carta.pdf',
};

const api = await import('../servicios/api.js');
const { default: CitarApoderado } = await import('../components/casos/CitarApoderado.jsx');
const { AvisosProvider } = await import('../contextos/avisos.jsx');
const { default: CaseDetail, ESPERA_CARTA_MS } = await import('../pages/CaseDetail.jsx');

// Para saber a qué ruta se llegó y con qué state
let ubicacion;
function Espia() { ubicacion = useLocation(); return null; }

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('CitarApoderado', () => {
  let contenedor;
  let raiz;
  const onCerrar = vi.fn();
  const onCreado = vi.fn();

  const montar = async () => {
    await act(async () => {
      raiz.render(createElement(MemoryRouter, { initialEntries: ['/auditar?periodo=30dias'] },
        createElement(AvisosProvider, null,
          createElement(Espia),
          createElement(Routes, null,
            createElement(Route, {
              path: '/auditar',
              element: createElement(CitarApoderado, { solicitud: { alumno: CASO }, onCerrar, onCreado }),
            }),
            createElement(Route, { path: '/casos/:id', element: createElement(CaseDetail) })))));
    });
  };
  const boton = (texto) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === texto);

  beforeEach(() => {
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
    api.getContenidoCarta.mockResolvedValue({ contenido: CONTENIDO });
    api.getCaso.mockResolvedValue({
      caso: {
        ...CASO, rut: '11111111-1', estado: 'citado', motivo: 'patron', creado_en: '2026-12-14T12:00:00.000Z',
        proximaCitacion: null, citaciones: [],
      },
    });
    vi.useFakeTimers();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    document.documentElement.style.overflow = '';
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('al citar, va al caso y, tras una pausa, abre su carta una sola vez', async () => {
    await montar();
    await act(async () => boton('Guardar con citación').click());
    expect(onCreado).toHaveBeenCalled();
    expect(ubicacion.pathname).toBe('/casos/7');
    expect(ubicacion.state).toMatchObject({ returnTo: '/auditar?periodo=30dias', returnLabel: 'Auditoría' });
    // La carta no tapa el caso de inmediato
    expect(document.body.textContent).toContain('Ana Ejemplo');
    expect(api.getContenidoCarta).not.toHaveBeenCalled();

    await act(async () => { await vi.advanceTimersByTimeAsync(ESPERA_CARTA_MS); });
    expect(api.getContenidoCarta).toHaveBeenCalledTimes(1);
    expect(api.getContenidoCarta).toHaveBeenCalledWith(42);
    expect(document.body.textContent).toContain('Citación de apoderado(a): Ana Ejemplo, 7°A');
    expect(boton('Imprimir')).toBeTruthy();
    // Queda fuera del historial: volver o recargar no la abre otra vez
    expect(ubicacion.state.abrirCarta).toBeUndefined();
    expect(ubicacion.state.returnLabel).toBe('Auditoría');
  });

  it('si solo se abrió el caso (sin citación), se queda en la pantalla y no abre carta', async () => {
    await montar();
    await act(async () => boton('Guardar sin citación').click());
    await act(async () => { await vi.advanceTimersByTimeAsync(ESPERA_CARTA_MS); });
    expect(ubicacion.pathname).toBe('/auditar');
    expect(api.getContenidoCarta).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Caso abierto para Ana Ejemplo.');
  });
});
