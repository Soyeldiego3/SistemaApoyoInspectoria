// Períodos de los filtros de fecha (src/utilidades/periodos.js). El año escolar parte en marzo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  esPeriodoMes, rangoPeriodo, rangoRelleno, rangoSemanaClase,
} from '../utilidades/periodos.js';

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

describe('rangoRelleno (fase 2 al iniciar: resto del año escolar)', () => {
  const el = (anio, mes, dia = 15) => new Date(anio, mes, dia, 10, 0);

  it('de enero a abril no hay nada que completar', () => {
    expect(rangoRelleno(el(2026, 0))).toBeNull();
    expect(rangoRelleno(el(2026, 2))).toBeNull(); // marzo
    expect(rangoRelleno(el(2026, 3))).toBeNull(); // abril: marzo ya viene como "mes anterior"
  });

  it('en mayo completa solo marzo', () => {
    expect(rangoRelleno(el(2026, 4))).toEqual({ desde: '2026-03-01', hasta: '2026-03-31' });
  });

  it('en diciembre completa de marzo a octubre (sin desfase UTC en el último día)', () => {
    expect(rangoRelleno(el(2026, 11, 6))).toEqual({ desde: '2026-03-01', hasta: '2026-10-31' });
    // Primer día del mes a medianoche: sigue siendo el mismo mes local
    expect(rangoRelleno(new Date(2026, 6, 1, 0, 0))).toEqual({ desde: '2026-03-01', hasta: '2026-05-31' });
  });
});

describe('rangoSemanaClase (Por clase → semana)', () => {
  it('esta semana: de lunes a viernes, también si hoy es lunes', () => {
    expect(rangoSemanaClase('semana', new Date(2026, 11, 9))).toEqual({ desde: '2026-12-07', hasta: '2026-12-11' });
    expect(rangoSemanaClase('semana', new Date(2026, 11, 7))).toEqual({ desde: '2026-12-07', hasta: '2026-12-11' });
  });

  it('un domingo muestra la semana que acaba de terminar', () => {
    expect(rangoSemanaClase('semana', new Date(2026, 11, 13))).toEqual({ desde: '2026-12-07', hasta: '2026-12-11' });
  });

  it('semana anterior, cruzando el cambio de mes', () => {
    expect(rangoSemanaClase('semanaAnterior', new Date(2026, 11, 2))).toEqual({ desde: '2026-11-23', hasta: '2026-11-27' });
  });
});
