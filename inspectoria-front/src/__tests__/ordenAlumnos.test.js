// Orden de la lista de Alumnos (src/logica/ordenAlumnos.js). Datos ficticios.
import { describe, expect, it } from 'vitest';
import {
  cantidadPara, conteosChips, esSentido, estaAlDia, opcionesOrden, ordenarAlumnos, siguienteSentido,
} from '../logica/ordenAlumnos.js';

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
    expect(cantidadPara({ pendientes: 2, observaciones: 3 }, 'obs')).toBe(3);
    expect(cantidadPara({ pendientes: 2, observaciones: 3 }, 'todos')).toBe(2);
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

  it('las opciones siguen el mismo ciclo y nombran la cantidad del chip', () => {
    expect(opcionesOrden('todos').map((o) => o.id)).toEqual(['', 'desc', 'asc']);
    expect(opcionesOrden('todos').map((o) => o.corto)).toEqual(['Por curso', 'Más primero', 'Menos primero']);
    expect(opcionesOrden('inasist')[1].label).toBe('Más inasistencias primero');
    expect(opcionesOrden('atrasos')[2].label).toBe('Menos atrasos primero');
    expect(opcionesOrden('todos')[1].label).toBe('Más pendientes primero');
    expect(opcionesOrden('obs')[1].label).toBe('Más observaciones primero');
  });
});

describe('conteosChips', () => {
  it('cuenta los alumnos de cada chip (un alumno puede estar en varios; "todos" incluye a los al día)', () => {
    const lista = [...ALUMNOS, { rut: 'e', pendientes: 0, atrasos: 0, observaciones: 2 }, { rut: 'f', pendientes: 0, atrasos: 2 }];
    expect(conteosChips(lista)).toEqual({ todos: 6, inasist: 4, atrasos: 4, obs: 1, ok: 1 });
    expect(conteosChips([])).toEqual({ todos: 0, inasist: 0, atrasos: 0, obs: 0, ok: 0 });
  });
});

describe('estaAlDia', () => {
  it('mira solo el período elegido: lo pendiente de otros meses no cuenta', () => {
    expect(estaAlDia({ pendientes: 0, atrasos: 0, pendientesTotal: 5, atrasosTotal: 2 })).toBe(true);
    expect(estaAlDia({ pendientes: 1, atrasos: 0 })).toBe(false);
    expect(estaAlDia({ pendientes: 0, atrasos: 2 })).toBe(false);
  });
});
