// @vitest-environment jsdom
// Sincronización desde el PC mientras hay otra en curso (src/servicios/portal.js → esperarSiOcupado).
import { describe, expect, it, vi } from 'vitest';

const getTareaSync = vi.fn();
vi.mock('../servicios/api.js', () => ({
  getCredencialesPortal: vi.fn(),
  getTareaSync: (...args) => getTareaSync(...args),
  iniciarSync: vi.fn(),
  iniciarTareaSync: vi.fn(),
}));

const { esperarSiOcupado } = await import('../servicios/portal.js');

const ocupado = (id) => Object.assign(new Error('Ya hay una sincronización en curso.'), {
  code: 'SINCRONIZACION_EN_CURSO',
  datos: { tarea: { id, estado: 'en_curso' } },
});

describe('esperarSiOcupado', () => {
  it('si el PC está ocupado, espera esa tarea y vuelve a intentar', async () => {
    getTareaSync.mockResolvedValue({ tarea: { id: 't1', estado: 'ok', resultado: {} } });
    const fn = vi.fn()
      .mockRejectedValueOnce(ocupado('t1'))
      .mockResolvedValueOnce({ ok: true });
    await expect(esperarSiOcupado(fn)).resolves.toEqual({ ok: true });
    expect(fn).toHaveBeenCalledTimes(2);
    expect(getTareaSync).toHaveBeenCalledWith('t1');
  });

  it('aunque la tarea que esperaba falle, igual intenta la suya', async () => {
    getTareaSync.mockResolvedValue({ tarea: { id: 't2', estado: 'error', error: { codigo: 'SYNC_FAILED' } } });
    const fn = vi.fn()
      .mockRejectedValueOnce(ocupado('t2'))
      .mockResolvedValueOnce('listo');
    await expect(esperarSiOcupado(fn)).resolves.toBe('listo');
  });

  it('otros errores se lanzan tal cual', async () => {
    const error = Object.assign(new Error('rechazado'), { code: 'LOGIN_RECHAZADO' });
    const fn = vi.fn().mockRejectedValue(error);
    await expect(esperarSiOcupado(fn)).rejects.toBe(error);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
