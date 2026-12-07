// Búsqueda, RUT y plurales (src/texto.js)
import { describe, expect, it } from 'vitest';
import {
  coincide, formatearRut, limpiar, plural,
} from '../texto.js';

describe('texto', () => {
  it('limpiar quita tildes, mayúsculas y la puntuación del RUT', () => {
    expect(limpiar('Muñoz Pérez')).toBe('munoz perez');
    expect(limpiar('25.990.754-3')).toBe('259907543');
    expect(limpiar(null)).toBe('');
  });

  it('coincide busca en cualquiera de los campos, sin tildes ni formato de RUT', () => {
    expect(coincide('perez', 'Juan', 'Pérez')).toBe(true);
    expect(coincide('25990754', 'Juan', '25.990.754-3')).toBe(true);
    expect(coincide('7°a', 'Juan', '7°A')).toBe(true);
    expect(coincide('gonzalez', 'Juan', 'Pérez')).toBe(false);
    expect(coincide('   ', 'cualquiera')).toBe(true); // sin término: todo coincide
  });

  it('formatearRut agrega los puntos y deja intacto lo que no es RUT', () => {
    expect(formatearRut('25990754-3')).toBe('25.990.754-3');
    expect(formatearRut('9876543-K')).toBe('9.876.543-K');
    expect(formatearRut('sin-rut')).toBe('sin-rut');
  });

  it('plural', () => {
    expect(plural(1, 'atraso')).toBe('1 atraso');
    expect(plural(3, 'atraso')).toBe('3 atrasos');
    expect(plural(2, 'inasistencia justificada', 'inasistencias justificadas')).toBe('2 inasistencias justificadas');
  });
});
