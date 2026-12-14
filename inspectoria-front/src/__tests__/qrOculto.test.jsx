// @vitest-environment jsdom
// Ajustes → Conectar desde el teléfono: cuando entra un teléfono el QR se oculta y no se generan
// más códigos hasta que la persona pide "Conectar otro dispositivo".
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  getRedInfo: vi.fn(),
  crearCodigoQr: vi.fn(async () => ({ url: 'https://x.test/#/login?qr=abc', usuario: 'admin', renovarEnMs: 45000 })),
}));

const api = await import('../servicios/api.js');
const { default: AccesoTelefono } = await import('../components/ajustes/AccesoTelefono.jsx');
const { AvisosProvider } = await import('../contextos/avisos.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const info = (sesiones) => ({
  activo: true, modo: 'tunel', tunel: { estado: 'activo', url: 'https://x.test' }, lan: {},
  apagaA: Date.now() + 3600000, duracionHoras: 4, duraciones: [1, 4], horaCierre: '18:00', sesiones,
});
const telefono = (id) => ({
  id, usuario: 'admin', rol: 'admin', dispositivo: 'Android · Chrome', ip: '1.2.3.4', via: 'tunel',
  inicio: Date.now(), ultimaActividad: Date.now(),
});

describe('QR de Conectar desde el teléfono', () => {
  let contenedor;
  let raiz;
  const boton = () => [...contenedor.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Conectar otro dispositivo');
  const montar = () => act(async () => { raiz.render(createElement(AvisosProvider, null, createElement(AccesoTelefono))); });
  const avanzar = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  beforeEach(() => {
    vi.useFakeTimers();
    // jsdom no lo trae y el selector Cloudflare / Red local (Segmented) lo usa
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('se oculta al entrar un teléfono y vuelve solo si se pide', async () => {
    api.getRedInfo.mockResolvedValue(info([]));
    await montar();
    expect(boton()).toBeFalsy();
    expect(api.crearCodigoQr).toHaveBeenCalledTimes(1);

    api.getRedInfo.mockResolvedValue(info([telefono('s1')]));
    await avanzar(3000);
    expect(boton()).toBeTruthy();
    await avanzar(120000);
    expect(api.crearCodigoQr).toHaveBeenCalledTimes(1);

    await act(async () => boton().click());
    expect(boton()).toBeFalsy();
    expect(api.crearCodigoQr).toHaveBeenCalledTimes(2);
    // El mismo teléfono no vuelve a ocultarlo; uno nuevo sí
    await avanzar(3000);
    expect(boton()).toBeFalsy();
    api.getRedInfo.mockResolvedValue(info([telefono('s1'), telefono('s2')]));
    await avanzar(3000);
    expect(boton()).toBeTruthy();
  });

  it('si ya hay un teléfono conectado al abrir, parte oculto sin generar códigos', async () => {
    api.getRedInfo.mockResolvedValue(info([telefono('s1')]));
    await montar();
    expect(boton()).toBeTruthy();
    expect(api.crearCodigoQr).not.toHaveBeenCalled();
  });
});
