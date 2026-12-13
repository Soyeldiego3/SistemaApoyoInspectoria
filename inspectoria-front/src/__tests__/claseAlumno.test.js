// Asistencia por clase del alumno (src/logica/claseAlumno.js) y semanas (utilidades/periodos.js),
// para la pestaña "Por clase" de la ficha.
import { describe, expect, it } from 'vitest';
import {
  bloquesPerdidos, diasConRegreso, diasHabiles, grillaAlumno, resumenSemanaAlumno,
} from '../logica/claseAlumno.js';
import { inicioAnioEscolar, rangoSemana, rangoSemanaClase } from '../utilidades/periodos.js';

const b = (hora_inicio, hora_fin, estado) => ({ hora_inicio, hora_fin, estado });

describe('rangoSemana', () => {
  it('lunes a viernes de esta semana; el fin de semana, la que acaba de terminar', () => {
    expect(rangoSemana(0, new Date(2026, 11, 9))).toEqual({ desde: '2026-12-07', hasta: '2026-12-11' });
    expect(rangoSemana(0, new Date(2026, 11, 13))).toEqual({ desde: '2026-12-07', hasta: '2026-12-11' });
  });
  it('semanas anteriores, también cruzando de mes', () => {
    expect(rangoSemana(-1, new Date(2026, 11, 9))).toEqual({ desde: '2026-11-30', hasta: '2026-12-04' });
    expect(rangoSemana(-2, new Date(2026, 11, 9))).toEqual({ desde: '2026-11-23', hasta: '2026-11-27' });
  });
  it('rangoSemanaClase sigue igual (Auditoría → Por clase)', () => {
    const ahora = new Date(2026, 11, 2);
    expect(rangoSemanaClase('semana', ahora)).toEqual(rangoSemana(0, ahora));
    expect(rangoSemanaClase('semanaAnterior', ahora)).toEqual(rangoSemana(-1, ahora));
  });
});

describe('inicioAnioEscolar', () => {
  it('1 de marzo del año escolar; en enero y febrero, el del año anterior', () => {
    expect(inicioAnioEscolar(new Date(2026, 11, 9))).toBe('2026-03-01');
    expect(inicioAnioEscolar(new Date(2027, 0, 15))).toBe('2026-03-01');
  });
});

describe('diasHabiles', () => {
  it('solo lunes a viernes', () => {
    expect(diasHabiles('2026-12-05', '2026-12-09')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
  });
});

describe('bloquesPerdidos', () => {
  it('cuenta faltar y volver, no un retiro anticipado', () => {
    expect(bloquesPerdidos(['P', 'A', 'P'])).toBe(1);
    expect(bloquesPerdidos(['A', 'A', 'T'])).toBe(2);
    expect(bloquesPerdidos(['P', 'P', 'A', 'A'])).toBe(0);
  });
});

describe('grillaAlumno', () => {
  const dias = {
    '2026-12-08': [b('09:45', '11:15', 'T'), b('08:00', '09:30', 'P')],
    '2026-12-10': [b('08:00', '09:30', 'A'), b('11:30', '13:00', 'P')],
  };
  const columnas = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];

  it('una fila por bloque (unión de la semana, por hora) y null donde no hay dato', () => {
    expect(grillaAlumno(dias, columnas)).toEqual([
      { hora_inicio: '08:00', hora_fin: '09:30', celdas: [null, 'P', null, 'A', null] },
      { hora_inicio: '09:45', hora_fin: '11:15', celdas: [null, 'T', null, null, null] },
      { hora_inicio: '11:30', hora_fin: '13:00', celdas: [null, null, null, 'P', null] },
    ]);
  });

  it('sin datos no hay filas', () => {
    expect(grillaAlumno({}, columnas)).toEqual([]);
  });
});

describe('resumenSemanaAlumno y diasConRegreso', () => {
  it('bloques ausente, atrasos, días en que faltó y volvió y días con datos', () => {
    const dias = {
      '2026-12-08': [b('08:00', '09:30', 'A'), b('09:45', '11:15', 'P')], // faltó y volvió
      '2026-12-09': [b('08:00', '09:30', 'T'), b('09:45', '11:15', 'A')], // se retiró: no cuenta
      '2026-12-10': [b('08:00', '09:30', 'P'), b('09:45', '11:15', 'P')],
    };
    expect(resumenSemanaAlumno(dias)).toEqual({ faltas: 2, atrasos: 1, diasPerdidos: 1, diasConDatos: 3 });
    expect([...diasConRegreso(dias)]).toEqual(['2026-12-08']);
  });
});
