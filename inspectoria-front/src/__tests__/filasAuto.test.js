// Filas de "Requiere atención" según el alto de la columna derecha de Inicio (src/utilidades/filasAuto.js)
import { describe, expect, it } from 'vitest';
import { filasQueCaben } from '../utilidades/filasAuto.js';

describe('filasQueCaben', () => {
  it('cuenta las filas que caben en el espacio que deja lo fijo', () => {
    expect(filasQueCaben({ altoDisponible: 1260, altoFijo: 280, altoFila: 70 })).toBe(14);
  });

  it('redondea hacia abajo si sobra menos de una fila', () => {
    expect(filasQueCaben({ altoDisponible: 1329, altoFijo: 280, altoFila: 70 })).toBe(14);
  });

  it('nunca menos del mínimo', () => {
    expect(filasQueCaben({ altoDisponible: 500, altoFijo: 280, altoFila: 70 })).toBe(10);
    expect(filasQueCaben({ altoDisponible: 500, altoFijo: 280, altoFila: 70, minimo: 3 })).toBe(3);
  });

  it('sin medidas válidas usa el mínimo', () => {
    expect(filasQueCaben({ altoDisponible: 1260, altoFijo: 280, altoFila: 0 })).toBe(10);
    expect(filasQueCaben({ altoDisponible: undefined, altoFijo: 280, altoFila: 70 })).toBe(10);
    expect(filasQueCaben({ altoDisponible: 1260, altoFijo: NaN, altoFila: 70 })).toBe(10);
  });
});
