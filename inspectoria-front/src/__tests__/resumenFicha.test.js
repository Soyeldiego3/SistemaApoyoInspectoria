import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { periodoDeFicha, resumenDelPeriodo, riesgoDelPeriodo } from '../logica/resumenFicha.js';

const params = (texto = '') => new URLSearchParams(texto);

describe('periodoDeFicha', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 9, 15)); });
  afterEach(() => vi.useRealTimers());

  it('por defecto, el semestre en curso', () => {
    expect(periodoDeFicha(params()).periodo).toBe('semestre2');
    // Desde Auditoría no se hereda su período: es otro filtro
    expect(periodoDeFicha(params(), '/auditar?periodo=30dias').periodo).toBe('semestre2');
  });
  it('en el verano, el año escolar', () => {
    vi.setSystemTime(new Date(2027, 0, 10));
    expect(periodoDeFicha(params()).periodo).toBe('anio');
  });
  it('hereda el de la lista de Alumnos, y el de la ficha manda', () => {
    expect(periodoDeFicha(params(), '/alumnos?periodo=anio').periodo).toBe('anio');
    expect(periodoDeFicha(params('periodo=mes'), '/alumnos?periodo=anio').periodo).toBe('mes');
    expect(periodoDeFicha(params(), '/alumnos?periodo=personalizado&desde=2026-05-01&hasta=2026-05-31'))
      .toEqual({ periodo: 'personalizado', desde: '2026-05-01', hasta: '2026-05-31' });
  });
});

describe('resumenDelPeriodo', () => {
  const datos = {
    inasistencias: [{ fecha: '2026-08-04', justificado: 0 }, { fecha: '2026-04-02', justificado: 1 }],
    atrasos: [{ fecha: '2026-08-05', justificado: 1 }, { fecha: '2026-04-03', justificado: 0 }],
    fechasRegistradas: ['2026-04-02', '2026-04-03', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06'],
  };

  it('cuenta solo lo que cae en el rango', () => {
    expect(resumenDelPeriodo(datos, { desde: '2026-07-27', hasta: '2026-12-11' })).toEqual({
      diasRegistrados: 4, inasistencias: 1, inasistenciasSinJustificar: 1,
      atrasos: 1, atrasosSinJustificar: 0, porcentajeAsistencia: 0.75,
    });
  });
  it('sin días cargados no hay porcentaje', () => {
    expect(resumenDelPeriodo(datos, { desde: '2026-10-01', hasta: '2026-10-31' }).porcentajeAsistencia).toBeNull();
  });
});

describe('riesgoDelPeriodo', () => {
  const resumen = { riesgo: { nivel: 'riesgo' }, riesgoSemestres: { semestre1: null, semestre2: { nivel: 'bajo' } } };

  it('el del semestre o el del año; en períodos cortos, ninguno', () => {
    expect(riesgoDelPeriodo(resumen, 'anio')).toMatchObject({ riesgo: { nivel: 'riesgo' }, de: 'del año' });
    expect(riesgoDelPeriodo(resumen, 'semestre2')).toMatchObject({ riesgo: { nivel: 'bajo' }, cuando: 'este semestre' });
    expect(riesgoDelPeriodo(resumen, 'semestre1')).toBeNull();
    expect(riesgoDelPeriodo(resumen, 'mes')).toBeNull();
    expect(riesgoDelPeriodo(null, 'anio')).toBeNull();
  });
});
