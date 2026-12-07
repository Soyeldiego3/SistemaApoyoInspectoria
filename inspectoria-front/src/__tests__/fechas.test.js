// Fechas 'YYYY-MM-DD' sin desfase de zona horaria (src/fechas.js)
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  diaSemana, fechaCorta, fechaLocal, haceCuanto, partesFecha, tituloMes,
} from '../fechas.js';

describe('fechas', () => {
  afterEach(() => vi.useRealTimers());

  it('fechaCorta invierte al formato chileno', () => {
    expect(fechaCorta('2026-11-25')).toBe('25-11-2026');
    expect(fechaCorta('')).toBe('');
  });

  it('diaSemana no se corre un día por UTC (el 1 de marzo de 2026 es domingo)', () => {
    expect(diaSemana('2026-03-01')).toBe('Domingo');
    expect(diaSemana('2026-11-25')).toBe('Miércoles');
  });

  it('partesFecha y tituloMes', () => {
    expect(partesFecha('2026-09-18')).toEqual({ dia: 18, mes: 'Septiembre', mesCorto: 'SEP', anio: 2026 });
    expect(tituloMes('2026-03')).toBe('Marzo 2026');
    expect(tituloMes('2026-12-31')).toBe('Diciembre 2026');
  });

  it('fechaLocal usa la fecha local, no la UTC', () => {
    // 23:30 del 31 de diciembre en hora local sigue siendo 31 (en UTC ya sería 1 de enero)
    expect(fechaLocal(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
  });

  it('haceCuanto', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 12, 12, 0));
    expect(haceCuanto(null)).toBeNull();
    expect(haceCuanto(new Date(2026, 4, 12, 11, 57).toISOString())).toBe('hace 3 minutos');
    expect(haceCuanto(new Date(2026, 4, 12, 11, 0).toISOString())).toBe('hace 1 hora');
    expect(haceCuanto(new Date(2026, 4, 10, 12, 0).toISOString())).toBe('hace 2 días');
  });
});
