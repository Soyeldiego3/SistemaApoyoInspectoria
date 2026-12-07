// Períodos de los filtros de fecha (src/periodos.js). El año escolar parte en marzo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { esPeriodoMes, rangoPeriodo } from '../periodos.js';

describe('rangoPeriodo (hoy = miércoles 13 de mayo de 2026)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 13, 10, 0));
  });
  afterEach(() => vi.useRealTimers());

  it('hoy, ayer y semana (desde el lunes)', () => {
    expect(rangoPeriodo('hoy')).toEqual({ desde: '2026-05-13', hasta: '2026-05-13' });
    expect(rangoPeriodo('ayer')).toEqual({ desde: '2026-05-12', hasta: '2026-05-12' });
    expect(rangoPeriodo('semana')).toEqual({ desde: '2026-05-11', hasta: '2026-05-13' });
  });

  it('este mes, mes anterior completo y últimos 30 días', () => {
    expect(rangoPeriodo('mes')).toEqual({ desde: '2026-05-01', hasta: '2026-05-13' });
    expect(rangoPeriodo('mesAnterior')).toEqual({ desde: '2026-04-01', hasta: '2026-04-30' });
    expect(rangoPeriodo('30dias')).toEqual({ desde: '2026-04-14', hasta: '2026-05-13' });
  });

  it('año escolar: desde el 1 de marzo', () => {
    expect(rangoPeriodo('anio')).toEqual({ desde: '2026-03-01', hasta: '2026-05-13' });
  });

  it('un mes puntual (mes:YYYY-MM): completo, o hasta hoy si es el mes en curso', () => {
    expect(rangoPeriodo('mes:2026-03')).toEqual({ desde: '2026-03-01', hasta: '2026-03-31' });
    expect(rangoPeriodo('mes:2026-05')).toEqual({ desde: '2026-05-01', hasta: '2026-05-13' });
  });

  it('personalizado devuelve lo elegido', () => {
    expect(rangoPeriodo('personalizado', '2026-04-01', '2026-04-15')).toEqual({ desde: '2026-04-01', hasta: '2026-04-15' });
  });
});

describe('esPeriodoMes', () => {
  it('acepta solo mes:YYYY-MM válidos', () => {
    expect(esPeriodoMes('mes:2026-10')).toBe(true);
    expect(esPeriodoMes('mes:2026-13')).toBe(false);
    expect(esPeriodoMes('mes')).toBe(false);
    expect(esPeriodoMes(undefined)).toBe(false);
  });
});
