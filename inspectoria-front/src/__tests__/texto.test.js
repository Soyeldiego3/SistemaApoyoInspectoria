// Búsqueda, RUT y plurales (src/utilidades/texto.js)
import { describe, expect, it } from 'vitest';
import {
  coincide, formatearRut, limpiar, plural, textoJustificadas, textoRecuperar,
} from '../utilidades/texto.js';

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

  it('textoRecuperar: días seguidos si alcanza; si no, cuántos días de clases quedan', () => {
    const alcanza = { nivel: 'bajo', diasParaRecuperar: 7, diasRestantes: 20, alcanzable: true };
    expect(textoRecuperar(alcanza)).toBe('necesita 7 días seguidos de asistencia para volver al 85 %');
    expect(textoRecuperar(alcanza, { corto: true })).toBe('necesita 7 días seguidos');
    expect(textoRecuperar({ ...alcanza, diasParaRecuperar: 1 })).toBe('necesita 1 día de asistencia para volver al 85 %');

    const noAlcanza = { nivel: 'bajo', diasParaRecuperar: 232, diasRestantes: 5, alcanzable: false };
    expect(textoRecuperar(noAlcanza)).toBe('ya no alcanza el 85 % este año (quedan 5 días de clases)');
    expect(textoRecuperar(noAlcanza, { corto: true })).toBe('ya no alcanza el 85 % (quedan 5 días)');
    expect(textoRecuperar({ ...noAlcanza, diasRestantes: 1 }, { corto: true })).toBe('ya no alcanza el 85 % (quedan 1 día)');
    expect(textoRecuperar({ ...noAlcanza, diasRestantes: 0 })).toBe('ya no alcanza el 85 % este año (no quedan días de clases)');
  });

  it('textoJustificadas: cuántas faltas están justificadas y el % contándolas (vacío si ninguna)', () => {
    const fin = ': el director puede autorizar la promoción con menos del 85 % (Decreto 67).';
    expect(textoJustificadas(64, 0, 195)).toBe('');
    expect(textoJustificadas(64, 61, 195))
      .toBe(`61 de sus 64 faltas están justificadas (contándolas como asistencia: 98,4 %)${fin}`);
    expect(textoJustificadas(64, 1, 195))
      .toBe(`1 de sus 64 faltas está justificada (contándolas como asistencia: 67,6 %)${fin}`);
    expect(textoJustificadas(64, 64, 195)).toBe(`Sus 64 faltas están justificadas (contándolas como asistencia: 100 %)${fin}`);
    expect(textoJustificadas(1, 1, 20)).toBe(`Su falta está justificada (contándolas como asistencia: 100 %)${fin}`);
    // Truncado, no redondeado: 2124 / 2500 = 84,96 → 84,9
    expect(textoJustificadas(400, 24, 2500)).toMatch(/contándolas como asistencia: 84,9 %/);
  });
});
