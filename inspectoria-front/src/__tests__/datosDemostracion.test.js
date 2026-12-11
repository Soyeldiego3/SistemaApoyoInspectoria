// @vitest-environment jsdom
// Textos de la tarjeta "Datos de demostración" (components/ajustes/DatosDemostracion.jsx). El componente
// importa api.js, que usa window: por eso este archivo corre con jsdom.
import { describe, expect, it } from 'vitest';
import { lineasCompletar, lineasDeshacer, opcionesMeses } from '../components/ajustes/DatosDemostracion.jsx';

describe('opcionesMeses', () => {
  it('en diciembre ofrece de 1 a 9 meses (con 10 el corte sería marzo y no habría nada que completar)', () => {
    const opciones = opcionesMeses(new Date(2026, 11, 11));
    expect(opciones.map((o) => o.valor)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(opciones[0].label).toBe('Solo este mes (diciembre)');
    expect(opciones[1].label).toBe('2 meses (desde noviembre)');
    expect(opciones[8].label).toBe('9 meses (desde abril)');
  });

  it('en marzo o abril queda al menos una opción', () => {
    expect(opcionesMeses(new Date(2026, 2, 15)).map((o) => o.valor)).toEqual([1]);
    expect(opcionesMeses(new Date(2026, 3, 15)).map((o) => o.valor)).toEqual([1]);
    expect(opcionesMeses(new Date(2026, 4, 15)).map((o) => o.valor)).toEqual([1, 2]);
  });

  it('en enero cuenta desde el marzo anterior', () => {
    expect(opcionesMeses(new Date(2027, 0, 10))).toHaveLength(10);
  });
});

describe('lineasCompletar', () => {
  const base = {
    corte: '2026-11-01',
    inasistencias: { justificativos: 2, dias: 4 },
    atrasos: { justificativos: 1, dias: 1 },
    alertas: null,
    citaciones: null,
    casos: null,
  };

  it('sin las opciones extra solo habla de inasistencias y atrasos, con singular y plural', () => {
    expect(lineasCompletar(base)).toEqual([
      '4 inasistencias se justifican (2 justificativos)',
      '1 atraso se justifica',
    ]);
  });

  it('agrega alertas, citaciones y casos cuando se pidieron', () => {
    const lineas = lineasCompletar({
      ...base,
      alertas: { revisadas: 3, siguenPendientes: 1 },
      citaciones: 1,
      casos: 0,
    });
    expect(lineas).toContain('3 alertas quedan revisadas (1 sigue pendiente por faltas recientes)');
    expect(lineas).toContain('1 citación pasa a realizada');
    expect(lineas).toContain('Ningún caso se cierra');
  });

  it('avisa cuando no hay nada pendiente', () => {
    const lineas = lineasCompletar({ ...base, inasistencias: { justificativos: 0, dias: 0 }, atrasos: { justificativos: 0, dias: 0 } });
    expect(lineas[0]).toMatch(/^No hay inasistencias/);
    expect(lineas[1]).toMatch(/^No hay atrasos/);
  });
});

describe('lineasDeshacer', () => {
  it('lista solo lo que cambia', () => {
    expect(lineasDeshacer({ justificativos: 3, alertas: 0, citaciones: 1, casos: 2 })).toEqual([
      '3 justificativos se eliminan',
      '1 citación vuelve a agendada',
      '2 casos se reabren',
    ]);
    expect(lineasDeshacer({ justificativos: 0, alertas: 0, citaciones: 0, casos: 0 })).toEqual([]);
  });
});
