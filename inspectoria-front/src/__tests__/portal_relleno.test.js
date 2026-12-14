// @vitest-environment jsdom
// Fase 2: completar el año escolar en segundo plano (src/servicios/portal.js → completarAnio).
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

const api = {
  getCredencialesPortal: vi.fn(),
  // Semestres 2026 (Ajustes → Año escolar): 2.º desde el 06-07
  getSemestres: vi.fn().mockResolvedValue({
    semestres: [{ numero: 1, desde: '2026-03-01', hasta: '2026-06-19' }, { numero: 2, desde: '2026-07-06', hasta: '2026-12-18' }],
  }),
  getTareaSync: vi.fn(),
  iniciarSync: vi.fn(),
  iniciarTareaSync: vi.fn(),
};
vi.mock('../servicios/api.js', () => api);

// Módulo nuevo en cada prueba: completarAnio guarda estado de la sesión
const cargarPortal = async () => {
  vi.resetModules();
  return import('../servicios/portal.js');
};

describe('completarAnio', () => {
  beforeEach(() => {
    sessionStorage.clear(); // lo completado se recuerda en sessionStorage (resiste recargas)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 6, 10, 0)); // diciembre: faltan marzo..octubre
    api.iniciarTareaSync.mockReset().mockResolvedValue({ ok: true, tarea: { id: 't1' } });
    api.getTareaSync.mockReset().mockResolvedValue({ tarea: { id: 't1', estado: 'ok', resultado: { meses: ['Marzo'] } } });
  });
  afterEach(() => vi.useRealTimers());

  it('pide al PC primero el semestre actual y después el resto desde marzo, avisa y no se repite', async () => {
    const { completarAnio, rellenoEnCurso, semestreEnCurso } = await cargarPortal();
    const alIniciar = vi.fn();
    window.addEventListener('relleno-anio', alIniciar);
    const promesa = completarAnio();
    expect(alIniciar).toHaveBeenCalledTimes(1);
    expect(rellenoEnCurso()).toBe(promesa);
    const semestre = semestreEnCurso();
    await expect(promesa).resolves.toMatchObject({ estado: 'ok' });
    await expect(semestre).resolves.toBe(true); // el tramo del semestre terminó bien
    expect(api.iniciarTareaSync.mock.calls).toEqual([
      [{ desde: '2026-07-01', hasta: '2026-10-31', soloFaltantes: true }],
      [{ desde: '2026-03-01', hasta: '2026-06-30', soloFaltantes: true }],
    ]);
    expect(rellenoEnCurso()).toBeNull();
    expect(completarAnio()).toBeNull(); // una vez por sesión
    window.removeEventListener('relleno-anio', alIniciar);
  });

  it('si falló, se vuelve a intentar con la siguiente sincronización', async () => {
    const { completarAnio } = await cargarPortal();
    api.getTareaSync.mockResolvedValueOnce({ tarea: { id: 't1', estado: 'error', error: { codigo: 'PORTAL_INACCESIBLE' } } });
    await expect(completarAnio()).resolves.toMatchObject({ estado: 'error', codigo: 'PORTAL_INACCESIBLE' });
    const segundo = completarAnio();
    expect(segundo).not.toBeNull();
    await expect(segundo).resolves.toMatchObject({ estado: 'ok' });
  });

  it('de enero a abril no hay nada que completar', async () => {
    vi.setSystemTime(new Date(2026, 3, 20, 10, 0));
    const { completarAnio } = await cargarPortal();
    expect(completarAnio()).toBeNull();
    expect(api.iniciarTareaSync).not.toHaveBeenCalled();
  });

  it('después de descargar el año completo a mano, ya no lo completa', async () => {
    const { completarAnio, marcarAnioCompleto } = await cargarPortal();
    marcarAnioCompleto();
    expect(completarAnio()).toBeNull();
    expect(api.iniciarTareaSync).not.toHaveBeenCalled();
  });
});

// "Recargar" (pantalla de error) vuelve a evaluar el módulo: lo que ya terminó bien en esta sesión
// no se repite, porque queda marcado en sessionStorage.
describe('una recarga de la ventana no repite la sincronización', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 6, 10, 0));
    api.iniciarTareaSync.mockReset().mockResolvedValue({ ok: true, tarea: { id: 't1' } });
    api.getTareaSync.mockReset().mockResolvedValue({ tarea: { id: 't1', estado: 'ok', resultado: {} } });
  });
  afterEach(() => vi.useRealTimers());

  it('sin marca, la sesión parte sin sincronización ni año completado', async () => {
    const { ultimaSync, completarAnio } = await cargarPortal();
    expect(ultimaSync()).toBeNull();
    expect(completarAnio()).not.toBeNull();
  });

  it('una sincronización al abrir que terminó bien se recuerda tras recargar', async () => {
    const primera = await cargarPortal();
    await primera.registrarSync(Promise.resolve({ estado: 'ok', codigo: '', mensaje: '' }));
    const recargada = await cargarPortal();
    await expect(recargada.ultimaSync()).resolves.toMatchObject({ estado: 'ok' });
  });

  it('una que falló o pidió credenciales no se recuerda: al recargar se reintenta', async () => {
    const primera = await cargarPortal();
    await primera.registrarSync(Promise.resolve({ estado: 'error', codigo: 'PORTAL_INACCESIBLE', mensaje: '' }));
    await primera.registrarSync(Promise.resolve({ estado: 'requiere', codigo: '', mensaje: '' }));
    expect((await cargarPortal()).ultimaSync()).toBeNull();
  });

  it('el año completado (o descargado a mano) no se vuelve a pedir tras recargar', async () => {
    await expect((await cargarPortal()).completarAnio()).resolves.toMatchObject({ estado: 'ok' });
    expect((await cargarPortal()).completarAnio()).toBeNull();
    sessionStorage.clear();
    (await cargarPortal()).marcarAnioCompleto();
    expect((await cargarPortal()).completarAnio()).toBeNull();
    expect(api.iniciarTareaSync).toHaveBeenCalledTimes(2); // los dos tramos de la primera vez
  });
});
