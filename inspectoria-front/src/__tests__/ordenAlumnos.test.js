// Orden de la lista de Alumnos (src/ordenAlumnos.js). Datos ficticios.
import { describe, expect, it } from 'vitest';
import {
  cantidadPara, esSentido, estaAlDia, ordenarAlumnos, siguienteSentido,
} from '../ordenAlumnos.js';

// En el orden del backend: curso, apellidos, nombres
const ALUMNOS = [
  { rut: 'a', curso: '1°A', pendientes: 1, atrasos: 3 }, // total 4
  { rut: 'b', curso: '1°A', pendientes: 4, atrasos: 0 }, // total 4
  { rut: 'c', curso: '1°B', pendientes: 1, atrasos: 1 }, // total 2
  { rut: 'd', curso: '2°A', pendientes: 2, atrasos: 3 }, // total 5
];
const ruts = (lista) => lista.map((a) => a.rut);

describe('ordenarAlumnos', () => {
  it('sin sentido deja el orden del backend (por curso)', () => {
    expect(ordenarAlumnos(ALUMNOS, '', 'todos')).toBe(ALUMNOS);
  });

  it('con "Todos" ordena por el total (inasistencias + atrasos); los empates siguen por curso', () => {
    expect(ruts(ordenarAlumnos(ALUMNOS, 'desc', 'todos'))).toEqual(['d', 'a', 'b', 'c']);
    expect(ruts(ordenarAlumnos(ALUMNOS, 'asc', 'todos'))).toEqual(['c', 'a', 'b', 'd']);
  });

  it('con un chip ordena solo por esa cantidad', () => {
    expect(ruts(ordenarAlumnos(ALUMNOS, 'desc', 'inasist'))).toEqual(['b', 'd', 'a', 'c']);
    expect(ruts(ordenarAlumnos(ALUMNOS, 'asc', 'atrasos'))).toEqual(['b', 'c', 'a', 'd']);
    expect(cantidadPara({ pendientes: 2 }, 'atrasos')).toBe(0);
  });

  it('no cambia la lista recibida', () => {
    const copia = [...ALUMNOS];
    ordenarAlumnos(ALUMNOS, 'desc', 'todos');
    expect(ALUMNOS).toEqual(copia);
  });
});

describe('botón de orden', () => {
  it('pasa por mayor primero → menor primero → por curso', () => {
    expect(siguienteSentido('')).toBe('desc');
    expect(siguienteSentido('desc')).toBe('asc');
    expect(siguienteSentido('asc')).toBe('');
    expect(siguienteSentido('raro')).toBe('');
    expect(esSentido('desc')).toBe(true);
    expect(esSentido('x')).toBe(false);
  });
});

describe('estaAlDia', () => {
  it('mira solo el período elegido: lo pendiente de otros meses no cuenta', () => {
    expect(estaAlDia({ pendientes: 0, atrasos: 0, pendientesTotal: 5, atrasosTotal: 2 })).toBe(true);
    expect(estaAlDia({ pendientes: 1, atrasos: 0 })).toBe(false);
    expect(estaAlDia({ pendientes: 0, atrasos: 2 })).toBe(false);
  });
});
