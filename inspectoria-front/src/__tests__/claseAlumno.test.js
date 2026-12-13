// Asistencia por clase del alumno (src/logica/claseAlumno.js) y semanas (utilidades/periodos.js),
// para la pestaña "Por clase" de la ficha.
import { describe, expect, it } from 'vitest';
import {
  bloquesPerdidos, detalleDia, diasConRegreso, diasHabiles, grillaAlumno, resumenDia, resumenSemanaAlumno, vistaFichaDia,
} from '../logica/claseAlumno.js';
import {
  inicioAnioEscolar, rangoSemana, rangoSemanaClase, semanaDeFecha,
} from '../utilidades/periodos.js';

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

describe('semanaDeFecha (ficha → Por clase con ?fecha=)', () => {
  it('0 = la semana de hoy; -1, -2… las anteriores', () => {
    const miercoles = new Date(2026, 11, 9);
    expect(semanaDeFecha('2026-12-07', miercoles)).toBe(0);
    expect(semanaDeFecha('2026-12-11', miercoles)).toBe(0);
    expect(semanaDeFecha('2026-12-04', miercoles)).toBe(-1);
    expect(semanaDeFecha('2026-11-23', miercoles)).toBe(-2);
  });
  it('el fin de semana cuenta como la semana que acaba de terminar, igual que rangoSemana', () => {
    expect(semanaDeFecha('2026-12-09', new Date(2026, 11, 13))).toBe(0);
    expect(semanaDeFecha('2026-12-09', new Date(2026, 11, 12))).toBe(0);
  });
  it('coincide con rangoSemana aunque haya un cambio de horario entre medio', () => {
    // Chile cambia la hora en abril y septiembre: una semana puede no medir justo 7 × 24 h
    const ahora = new Date(2026, 8, 16);
    for (const fecha of ['2026-08-31', '2026-04-01', '2026-03-02']) {
      const n = semanaDeFecha(fecha, ahora);
      const { desde, hasta } = rangoSemana(n, ahora);
      expect(fecha >= desde && fecha <= hasta).toBe(true);
    }
  });
});

describe('vistaFichaDia (vista semanal → pestaña de la ficha)', () => {
  it('Ausente → Inasistencias; solo atrasos → Atrasos; el resto → Por clase', () => {
    expect(vistaFichaDia(resumenDia([b('08:00', '08:45', 'A'), b('08:45', '09:30', 'A')]).estado)).toBe('inasistencias');
    expect(vistaFichaDia(resumenDia([b('08:00', '08:45', 'T'), b('08:45', '09:30', 'P')]).estado)).toBe('atrasos');
    // Faltar a algunos bloques no es una inasistencia del día: se ve por bloque
    expect(vistaFichaDia(resumenDia([b('08:00', '08:45', 'A'), b('08:45', '09:30', 'P')]).estado)).toBe('clase');
    expect(vistaFichaDia(resumenDia([b('08:00', '08:45', 'P')]).estado)).toBe('clase');
    expect(vistaFichaDia(resumenDia(undefined).estado)).toBe('clase');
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

describe('resumenDia (Auditoría → Por clase, semana)', () => {
  // 13 bloques como el portal: 08:15, 09:00, … (las horas no importan para el resumen)
  const dia = (...estados) => estados.map((e, i) => b(`${String(8 + i).padStart(2, '0')}:00`, `${String(8 + i).padStart(2, '0')}:45`, e));
  const trece = (cambios = {}) => dia(...Array.from({ length: 13 }, (_, i) => cambios[i] || 'P'));

  it('Presente, Ausente (todo el día) y Sin datos', () => {
    expect(resumenDia(trece())).toMatchObject({ estado: 'presente', texto: 'Presente', extra: '', total: 13 });
    expect(resumenDia(dia(...Array(13).fill('A')))).toMatchObject({ estado: 'ausente', texto: 'Ausente', faltas: 13 });
    expect(resumenDia(undefined)).toMatchObject({ estado: 'sin-datos', texto: 'Sin datos', total: 0 });
    expect(resumenDia([])).toMatchObject({ estado: 'sin-datos' });
  });

  it('faltó a algunos bloques: "Faltó n de m" y, si además llegó tarde, los atrasos aparte', () => {
    expect(resumenDia(trece({ 4: 'A', 5: 'A' }))).toMatchObject({ estado: 'parcial', texto: 'Faltó 2\u00a0de\u00a013', extra: '' });
    expect(resumenDia(trece({ 4: 'A', 5: 'A', 6: 'T' })))
      .toMatchObject({ estado: 'parcial', texto: 'Faltó 2\u00a0de\u00a013', extra: '1 atraso', atrasos: 1 });
  });

  it('solo atrasos: "Atraso" o "n atrasos"', () => {
    expect(resumenDia(trece({ 0: 'T' }))).toMatchObject({ estado: 'atraso', texto: 'Atraso', extra: '' });
    expect(resumenDia(trece({ 0: 'T', 7: 'T' }))).toMatchObject({ estado: 'atraso', texto: '2 atrasos' });
  });

  it('detalleDia dice qué bloques, en orden de hora', () => {
    const bloques = [b('11:45', '12:25', 'T'), b('10:50', '11:30', 'A'), b('10:05', '10:50', 'A'), b('08:15', '09:00', 'P')];
    expect(detalleDia('Mié 09', bloques)).toBe('Mié 09 · Ausente: 10:05–10:50, 10:50–11:30 · Atraso: 11:45–12:25');
    expect(detalleDia('Lun 07', trece())).toBe('Lun 07 · Presente en 13 bloques');
    expect(detalleDia('Lun 07', dia(...Array(13).fill('A')))).toBe('Lun 07 · Ausente en los 13 bloques');
    expect(detalleDia('Vie 11', undefined)).toBe('Vie 11 · Sin datos');
  });
});
