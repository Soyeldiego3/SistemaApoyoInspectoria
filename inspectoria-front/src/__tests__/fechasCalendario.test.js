// Grilla y selección por arrastre de los calendarios (components/calendario/fechasCalendario.js)
import { describe, expect, it } from 'vitest';
import {
  aplicarArrastre, celdasRango, cuadriculaMes, dentroDeLimites, elegirEnRango, moverDia, moverMes, rangoArrastre, semanasDe,
} from '../components/calendario/fechasCalendario.js';

describe('selector de fecha', () => {
  it('dentroDeLimites respeta min, max y los días deshabilitados', () => {
    const limites = { min: '2026-12-10', max: '2026-12-20', deshabilitar: (iso) => iso === '2026-12-12' && 'Sábado' };
    expect(dentroDeLimites('2026-12-10', limites)).toBe(true);
    expect(dentroDeLimites('2026-12-20', limites)).toBe(true);
    expect(dentroDeLimites('2026-12-09', limites)).toBe(false);
    expect(dentroDeLimites('2026-12-21', limites)).toBe(false);
    expect(dentroDeLimites('2026-12-12', limites)).toBe(false);
    expect(dentroDeLimites('2026-12-12')).toBe(true);
    expect(dentroDeLimites('')).toBe(false);
  });

  it('elegirEnRango: primer clic desde, segundo hasta (ordenados), y uno nuevo con el rango completo', () => {
    expect(elegirEnRango({ desde: '', hasta: '' }, '2026-12-10')).toEqual({ desde: '2026-12-10', hasta: '' });
    expect(elegirEnRango({ desde: '2026-12-10', hasta: '' }, '2026-12-15')).toEqual({ desde: '2026-12-10', hasta: '2026-12-15' });
    expect(elegirEnRango({ desde: '2026-12-10', hasta: '' }, '2026-12-03')).toEqual({ desde: '2026-12-03', hasta: '2026-12-10' });
    expect(elegirEnRango({ desde: '2026-12-10', hasta: '' }, '2026-12-10')).toEqual({ desde: '2026-12-10', hasta: '2026-12-10' });
    expect(elegirEnRango({ desde: '2026-12-03', hasta: '2026-12-10' }, '2026-12-20')).toEqual({ desde: '2026-12-20', hasta: '' });
  });

  it('moverMes y moverDia cruzan meses y años', () => {
    expect(moverMes('2026-12', 1)).toBe('2027-01');
    expect(moverMes('2026-01', -1)).toBe('2025-12');
    expect(moverDia('2026-12-31', 1)).toBe('2027-01-01');
    expect(moverDia('2026-03-01', -7)).toBe('2026-02-22');
  });
});

// Día de la semana (0 = lunes) de una fecha ISO, sin pasar por UTC
const diaSemana = (iso) => (new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))).getDay() + 6) % 7;

describe('cuadriculaMes', () => {
  it('siempre son 6 semanas (42 días) que parten en lunes', () => {
    for (const mes of ['2026-02', '2026-03', '2026-11', '2026-12', '2027-02']) {
      const celdas = cuadriculaMes(mes);
      expect(celdas).toHaveLength(42);
      expect(diaSemana(celdas[0].iso)).toBe(0);
      expect(diaSemana(celdas[41].iso)).toBe(6);
    }
  });

  it('marca como "fuera" los días de otros meses y deja dentro todos los del mes', () => {
    const celdas = cuadriculaMes('2026-12'); // 1 de diciembre de 2026 es martes
    expect(celdas[0]).toEqual({ iso: '2026-11-30', fuera: true });
    expect(celdas[1]).toEqual({ iso: '2026-12-01', fuera: false });
    expect(celdas.filter((c) => !c.fuera)).toHaveLength(31);
    expect(celdas.at(-1)).toEqual({ iso: '2027-01-10', fuera: true }); // cruza de año
  });

  it('un mes que parte en domingo deja 6 días del mes anterior', () => {
    const celdas = cuadriculaMes('2026-11'); // 1 de noviembre de 2026 es domingo
    expect(celdas.slice(0, 6).every((c) => c.fuera)).toBe(true);
    expect(celdas[6]).toEqual({ iso: '2026-11-01', fuera: false });
  });

  it('febrero que parte en lunes: la primera celda es el 1', () => {
    const celdas = cuadriculaMes('2027-02');
    expect(celdas[0]).toEqual({ iso: '2027-02-01', fuera: false });
    expect(celdas.filter((c) => !c.fuera)).toHaveLength(28);
  });
});

describe('semanasDe / celdasRango', () => {
  it('cubre el período de lunes a domingo y deja null fuera de él', () => {
    const semanas = semanasDe('2026-12-02', '2026-12-08');
    expect(semanas).toHaveLength(2);
    // El 2 de diciembre de 2026 es miércoles
    expect(semanas[0]).toEqual([null, null, '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(semanas[1]).toEqual(['2026-12-07', '2026-12-08', null, null, null, null, null]);
  });

  it('celdasRango aplana las semanas en { iso, fuera:false } o null', () => {
    const celdas = celdasRango('2026-12-07', '2026-12-11'); // lunes a viernes
    expect(celdas).toHaveLength(7);
    expect(celdas[0]).toEqual({ iso: '2026-12-07', fuera: false });
    expect(celdas[5]).toBeNull();
  });
});

describe('rangoArrastre', () => {
  // Semana del 7 al 11 de diciembre: el 8 es feriado (no está), el 10 justificado, el resto sin justificar
  const seleccionables = new Map([
    ['2026-12-11', { claves: ['2026-12-11'], estado: 'pendiente' }],
    ['2026-12-07', { claves: ['2026-12-07'], estado: 'pendiente' }],
    ['2026-12-09', { claves: ['2026-12-09'], estado: 'pendiente' }],
    ['2026-12-10', { claves: ['2026-12-10'], estado: 'justificado' }],
    ['2026-12-14', { claves: [41, 42], estado: 'pendiente' }], // un día con dos atrasos
  ]);

  it('toma los días entre las dos fechas, en orden, saltando los que no se pueden elegir', () => {
    expect(rangoArrastre('2026-12-07', '2026-12-11', seleccionables)).toEqual(['2026-12-07', '2026-12-09', '2026-12-11']);
  });

  it('funciona igual arrastrando hacia atrás', () => {
    expect(rangoArrastre('2026-12-11', '2026-12-07', seleccionables)).toEqual(['2026-12-07', '2026-12-09', '2026-12-11']);
  });

  it('no mezcla estados: desde un día justificado solo toma justificados', () => {
    expect(rangoArrastre('2026-12-10', '2026-12-07', seleccionables)).toEqual(['2026-12-10']);
  });

  it('incluye todas las claves de un día (varios atrasos)', () => {
    expect(rangoArrastre('2026-12-11', '2026-12-14', seleccionables)).toEqual(['2026-12-11', 41, 42]);
  });

  it('si el origen no se puede elegir, no devuelve nada', () => {
    expect(rangoArrastre('2026-12-08', '2026-12-11', seleccionables)).toEqual([]);
  });
});

describe('aplicarArrastre', () => {
  it('agrega sin repetir', () => {
    expect(aplicarArrastre(['a', 'b'], ['b', 'c'], 'agregar')).toEqual(['a', 'b', 'c']);
  });

  it('quita solo las claves del rango', () => {
    expect(aplicarArrastre(['a', 'b', 'c'], ['b', 'x'], 'quitar')).toEqual(['a', 'c']);
  });
});
