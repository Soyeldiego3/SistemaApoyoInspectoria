// Períodos de los filtros de fecha (src/utilidades/periodos.js). El año escolar parte en marzo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  esPeriodoMes, fijarSemestres, rangoPeriodo, rangoRelleno, rangoSemanaClase, semestreActual, semestreIniciado, semestresDe,
} from '../utilidades/periodos.js';

describe('semestres (Ajustes → Año escolar; sin datos del back, la regla general)', () => {
  afterEach(() => vi.useRealTimers());

  it('regla general 2026: invierno del 22-06 al 03-07, último día el 18-12', () => {
    expect(semestresDe(2026)).toEqual([
      { numero: 1, desde: '2026-03-01', hasta: '2026-06-19' },
      { numero: 2, desde: '2026-07-06', hasta: '2026-12-18' },
    ]);
  });

  it('en diciembre: los dos semestres completos (el 2.º hasta hoy) y los del back reemplazan la regla', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 13, 10, 0));
    expect(rangoPeriodo('semestre1')).toEqual({ desde: '2026-03-01', hasta: '2026-06-19' });
    expect(rangoPeriodo('semestre2')).toEqual({ desde: '2026-07-06', hasta: '2026-12-13' });
    fijarSemestres(2027, [{ numero: 1, desde: '2027-03-01', hasta: '2027-07-02' }, { numero: 2, desde: '2027-07-19', hasta: '2027-12-17' }]);
    expect(semestresDe(2027)[1].desde).toBe('2027-07-19');
  });

  it('semestreActual: el 1.º hasta que empieza el 2.º (también en invierno) y null en el verano', () => {
    // 2026 con la regla general: 1.º del 01-03 al 19-06, 2.º desde el 06-07
    expect(semestreActual(new Date(2026, 5, 10, 10, 0))).toBe('semestre1');
    expect(semestreActual(new Date(2026, 5, 29, 10, 0))).toBe('semestre1'); // vacaciones de invierno
    expect(semestreActual(new Date(2026, 6, 6, 10, 0))).toBe('semestre2');
    expect(semestreActual(new Date(2026, 11, 14, 10, 0))).toBe('semestre2');
    expect(semestreActual(new Date(2026, 1, 20, 10, 0))).toBeNull(); // febrero
    expect(semestreActual(new Date(2026, 2, 1, 10, 0))).toBe('semestre1');
  });
});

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

  it('1.er semestre: desde el 1 de marzo hasta hoy; el 2.º aún no empieza', () => {
    expect(rangoPeriodo('semestre1')).toEqual({ desde: '2026-03-01', hasta: '2026-05-13' });
    expect(semestreIniciado('semestre1')).toBe(true);
    expect(semestreIniciado('semestre2')).toBe(false);
    expect(semestreIniciado('mes')).toBe(true);
  });

  it('año escolar: desde el 1 de marzo hasta hoy', () => {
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

describe('rangoRelleno (fase 2 al iniciar: primero el semestre actual y después el resto)', () => {
  const el = (anio, mes, dia = 15) => new Date(anio, mes, dia, 10, 0);

  it('de enero a abril no hay nada que completar', () => {
    expect(rangoRelleno(el(2026, 0))).toEqual([]);
    expect(rangoRelleno(el(2026, 2))).toEqual([]); // marzo
    expect(rangoRelleno(el(2026, 3))).toEqual([]); // abril: marzo ya viene como "mes anterior"
  });

  it('en el 1.er semestre, un solo tramo desde marzo', () => {
    expect(rangoRelleno(el(2026, 4))).toEqual([{ desde: '2026-03-01', hasta: '2026-03-31' }]);
    // Primer día del mes a medianoche: sigue siendo el mismo mes local (sin desfase UTC)
    expect(rangoRelleno(new Date(2026, 6, 1, 0, 0))).toEqual([{ desde: '2026-03-01', hasta: '2026-05-31' }]);
  });

  it('en diciembre: primero julio a octubre (2.º semestre), después marzo a junio', () => {
    expect(rangoRelleno(el(2026, 11, 6))).toEqual([
      { desde: '2026-07-01', hasta: '2026-10-31' },
      { desde: '2026-03-01', hasta: '2026-06-30' },
    ]);
  });

  it('en agosto los meses del 2.º semestre ya vienen como mes anterior y actual: un tramo', () => {
    expect(rangoRelleno(el(2026, 7))).toEqual([{ desde: '2026-03-01', hasta: '2026-06-30' }]);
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
