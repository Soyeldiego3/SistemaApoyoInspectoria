// @vitest-environment jsdom
// Horario de citaciones (src/logica/casos.js): 08:00 a 17:30 cada 30 min, de lunes a viernes,
// sin feriados ni horas que choquen con otra citación. casos.js importa api.js, que usa
// window: por eso este archivo corre con jsdom.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  esFinDeSemana, horaPropuesta, horariosDisponibles, proximoDiaHabil,
} from '../logica/casos.js';

const TODOS = [
  '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30',
  '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
];

describe('horario de citaciones (hoy = miércoles 13 de mayo de 2026, 09:10)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 13, 9, 10));
  });
  afterEach(() => vi.useRealTimers());

  it('esFinDeSemana', () => {
    expect(esFinDeSemana('2026-05-16')).toBe(true); // sábado
    expect(esFinDeSemana('2026-05-17')).toBe(true); // domingo
    expect(esFinDeSemana('2026-05-18')).toBe(false);
    expect(esFinDeSemana('basura')).toBe(false);
  });

  it('un día hábil libre tiene los 20 bloques de 08:00 a 17:30', () => {
    expect(horariosDisponibles('2026-05-14', [])).toEqual(TODOS);
  });

  it('fin de semana y feriados no tienen horarios', () => {
    expect(horariosDisponibles('2026-05-16', [])).toEqual([]);
    expect(horariosDisponibles('2026-05-21', [], new Map([['2026-05-21', 'Glorias Navales']]))).toEqual([]);
  });

  it('quita la hora ocupada (cada citación usa 30 minutos)', () => {
    const libres = horariosDisponibles('2026-05-14', [{ hora: '10:00' }]);
    expect(libres).not.toContain('10:00');
    expect(libres).toContain('09:30');
    expect(libres).toContain('10:30');
    expect(libres).toHaveLength(19);
  });

  it('hoy no ofrece horas que ya pasaron', () => {
    const libres = horariosDisponibles('2026-05-13', []);
    expect(libres[0]).toBe('09:30');
    expect(libres).not.toContain('09:00');
  });

  it('horaPropuesta: la primera libre desde las 10:00', () => {
    expect(horaPropuesta(TODOS)).toBe('10:00');
    expect(horaPropuesta(['08:00', '08:30'])).toBe('08:00');
    expect(horaPropuesta([])).toBe('');
  });

  it('proximoDiaHabil salta fines de semana y feriados', () => {
    expect(proximoDiaHabil()).toBe('2026-05-14');
    vi.setSystemTime(new Date(2026, 4, 15, 9, 0)); // viernes
    expect(proximoDiaHabil()).toBe('2026-05-18'); // lunes
    expect(proximoDiaHabil(new Map([['2026-05-18', 'Feriado de prueba']]))).toBe('2026-05-19');
  });
});
