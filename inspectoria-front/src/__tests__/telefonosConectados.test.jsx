// @vitest-environment jsdom
// Ajustes → Red y equipo → "Teléfonos conectados" (components/ajustes/TelefonosConectados.jsx):
// lista quién entró con el QR y deja desconectar a uno.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  desconectarTelefono: vi.fn(),
}));

const api = await import('../servicios/api.js');
const { default: TelefonosConectados, textoActividad, ACTIVO_MS } = await import('../components/ajustes/TelefonosConectados.jsx');
const { AvisosProvider } = await import('../contextos/avisos.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('textoActividad', () => {
  const ahora = Date.UTC(2026, 11, 14, 15, 0);
  it('activo si hubo una petición hace poco', () => {
    expect(textoActividad(ahora - 30 * 1000, ahora)).toBe('Activo ahora');
    expect(textoActividad(ahora - ACTIVO_MS + 1, ahora)).toBe('Activo ahora');
  });
  it('si no, cuánto hace de la última actividad', () => {
    expect(textoActividad(ahora - 5 * 60 * 1000, ahora)).toBe('Última actividad hace 5 min');
    expect(textoActividad(ahora - 60 * 60 * 1000, ahora)).toBe('Última actividad hace 1 h');
    expect(textoActividad(ahora - 70 * 60 * 1000, ahora)).toBe('Última actividad hace 1 h 10 min');
  });
});

describe('TelefonosConectados', () => {
  let contenedor;
  let raiz;
  const ahora = Date.now();
  const sesiones = [
    { id: 's1', usuario: 'admin', rol: 'admin', dispositivo: 'Android · Chrome', ip: '190.1.1.1', via: 'tunel', inicio: ahora - 3600000, ultimaActividad: ahora - 10000 },
    { id: 's2', usuario: 'inspector', rol: 'inspector', dispositivo: 'iPhone · Safari', ip: '192.168.1.20', via: 'lan', inicio: ahora - 600000, ultimaActividad: ahora - 600000 },
  ];

  const montar = async (props) => {
    await act(async () => {
      raiz.render(createElement(AvisosProvider, null, createElement(TelefonosConectados, props)));
    });
  };

  beforeEach(() => {
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });

  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    vi.restoreAllMocks();
    api.desconectarTelefono.mockReset();
  });

  it('sin teléfonos lo dice', async () => {
    await montar({ sesiones: [], onCambio: vi.fn() });
    expect(contenedor.textContent).toContain('Dispositivos conectados (0)');
    expect(contenedor.textContent).toContain('Nadie ha entrado todavía');
  });

  it('muestra usuario, dispositivo, vía, IP y actividad de cada teléfono', async () => {
    await montar({ sesiones, onCambio: vi.fn() });
    const filas = contenedor.querySelectorAll('.telefono-fila');
    expect(filas).toHaveLength(2);
    expect(filas[0].textContent).toContain('admin');
    expect(filas[0].textContent).toContain('Android · Chrome · Cloudflare · 190.1.1.1');
    expect(filas[0].textContent).toContain('Activo ahora');
    expect(filas[1].textContent).toContain('iPhone · Safari · Red local · 192.168.1.20');
    expect(filas[1].textContent).toContain('Última actividad hace 10 min');
  });

  it('Desconectar abre la confirmación propia; Cancelar no desconecta', async () => {
    await montar({ sesiones, onCambio: vi.fn() });
    const confirmar = vi.spyOn(window, 'confirm');
    await act(async () => contenedor.querySelector('.telefono-fila .btn').click());
    const dialogo = document.querySelector('[role="alertdialog"]');
    expect(dialogo).not.toBeNull();
    expect(dialogo.textContent).toContain('¿Desconectar este teléfono?');
    expect(dialogo.textContent).toContain('Android · Chrome · Cloudflare · 190.1.1.1');
    expect(confirmar).not.toHaveBeenCalled();

    const cancelar = [...dialogo.querySelectorAll('button')].find((b) => b.textContent === 'Cancelar');
    expect(document.activeElement).toBe(cancelar); // el foco parte en la opción segura
    await act(async () => cancelar.click());
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(api.desconectarTelefono).not.toHaveBeenCalled();
  });

  it('confirmar en el diálogo desconecta y entrega el estado nuevo', async () => {
    const onCambio = vi.fn();
    const nuevoEstado = { activo: true, sesiones: [sesiones[1]] };
    api.desconectarTelefono.mockResolvedValue(nuevoEstado);
    await montar({ sesiones, onCambio });
    await act(async () => contenedor.querySelectorAll('.telefono-fila .btn')[1].click());
    const dialogo = document.querySelector('[role="alertdialog"]');
    expect(dialogo.textContent).toContain('iPhone · Safari');
    const desconectar = [...dialogo.querySelectorAll('button')].find((b) => b.textContent === 'Desconectar');
    await act(async () => desconectar.click());
    expect(api.desconectarTelefono).toHaveBeenCalledWith('s2');
    expect(onCambio).toHaveBeenCalledWith(nuevoEstado);
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  });
});
