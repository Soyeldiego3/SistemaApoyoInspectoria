// Fechas 'YYYY-MM-DD' sin desfase de zona horaria (src/utilidades/fechas.js)
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  agruparPorMes, diaConMes, diaSemana, fechaCorta, fechaLocal, haceCuanto, leerFecha, mesesAbiertosPorDefecto, partesFecha, tituloMes,
} from '../utilidades/fechas.js';

describe('leerFecha (fecha escrita en el selector de fecha)', () => {
  it('acepta día-mes-año con -, / o . y año de 2 o 4 dígitos', () => {
    expect(leerFecha('03-11-2026')).toBe('2026-11-03');
    expect(leerFecha('3-11-26')).toBe('2026-11-03');
    expect(leerFecha('3/11/2026')).toBe('2026-11-03');
    expect(leerFecha(' 3.11.2026 ')).toBe('2026-11-03');
  });

  it('acepta solo números (teclado numérico del teléfono)', () => {
    expect(leerFecha('03112026')).toBe('2026-11-03');
    expect(leerFecha('031126')).toBe('2026-11-03');
    expect(leerFecha('3112026')).toBeNull();
  });

  it('rechaza fechas que no existen o incompletas', () => {
    expect(leerFecha('31-02-2026')).toBeNull();
    expect(leerFecha('00-11-2026')).toBeNull();
    expect(leerFecha('03-13-2026')).toBeNull();
    expect(leerFecha('03-11')).toBeNull();
    expect(leerFecha('03-11-202')).toBeNull();
    expect(leerFecha('2026-11-03')).toBeNull();
    expect(leerFecha('')).toBeNull();
    expect(leerFecha(null)).toBeNull();
  });

  it('29 de febrero solo en años bisiestos', () => {
    expect(leerFecha('29-02-2028')).toBe('2028-02-29');
    expect(leerFecha('29-02-2026')).toBeNull();
  });
});

describe('fechas', () => {
  afterEach(() => vi.useRealTimers());

  it('agruparPorMes junta las filas seguidas del mismo mes, en el orden recibido', () => {
    const lista = [{ fecha: '2026-12-03' }, { fecha: '2026-12-01' }, { fecha: '2026-11-20' }];
    expect(agruparPorMes(lista)).toEqual([
      { clave: '2026-12', filas: [lista[0], lista[1]] },
      { clave: '2026-11', filas: [lista[2]] },
    ]);
    expect(agruparPorMes([])).toEqual([]);
  });

  it('fechaCorta invierte al formato chileno', () => {
    expect(fechaCorta('2026-11-25')).toBe('25-11-2026');
    expect(fechaCorta('')).toBe('');
  });

  it('diaSemana no se corre un día por UTC (el 1 de marzo de 2026 es domingo)', () => {
    expect(diaSemana('2026-03-01')).toBe('Domingo');
    expect(diaSemana('2026-11-25')).toBe('Miércoles');
  });

  it('partesFecha y tituloMes', () => {
    expect(partesFecha('2026-09-18')).toEqual({ dia: 18, mes: 'Septiembre', mesCorto: 'SEP', anio: 2026 });
    expect(tituloMes('2026-03')).toBe('Marzo 2026');
    expect(tituloMes('2026-12-31')).toBe('Diciembre 2026');
  });

  it('fechaLocal usa la fecha local, no la UTC', () => {
    // 23:30 del 31 de diciembre en hora local sigue siendo 31 (en UTC ya sería 1 de enero)
    expect(fechaLocal(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
  });

  it('haceCuanto', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 12, 12, 0));
    expect(haceCuanto(null)).toBeNull();
    expect(haceCuanto(new Date(2026, 4, 12, 11, 57).toISOString())).toBe('hace 3 minutos');
    expect(haceCuanto(new Date(2026, 4, 12, 11, 0).toISOString())).toBe('hace 1 hora');
    expect(haceCuanto(new Date(2026, 4, 10, 12, 0).toISOString())).toBe('hace 2 días');
  });
});

describe('mesesAbiertosPorDefecto (ficha del alumno)', () => {
  const hoy = new Date(2026, 11, 6); // 6 de diciembre de 2026

  it('abre el mes actual y el anterior; lo viejo queda cerrado', () => {
    const abiertos = mesesAbiertosPorDefecto(['2026-12', '2026-11', '2026-10', '2026-09'], hoy);
    expect([...abiertos]).toEqual(['2026-12', '2026-11']);
  });

  it('si falta el mes anterior, abre solo el actual', () => {
    expect([...mesesAbiertosPorDefecto(['2026-12', '2026-10', '2026-09'], hoy)]).toEqual(['2026-12']);
  });

  it('cruza el cambio de año (enero abre diciembre)', () => {
    expect([...mesesAbiertosPorDefecto(['2027-01', '2026-12', '2026-11'], new Date(2027, 0, 10))])
      .toEqual(['2027-01', '2026-12']);
  });

  it('sin meses recientes abre el más reciente, para que la lista no quede toda cerrada', () => {
    expect([...mesesAbiertosPorDefecto(['2026-09', '2026-05'], hoy)]).toEqual(['2026-09']);
    expect([...mesesAbiertosPorDefecto([], hoy)]).toEqual([]);
  });
});

describe('diaConMes (título de Inicio)', () => {
  const hoy = '2026-12-14';
  it('día de la semana, día sin cero y mes abreviado', () => {
    expect(diaConMes('2026-12-11', { hoy })).toBe('Viernes 11 Dic');
    expect(diaConMes('2026-03-02', { hoy })).toBe('Lunes 2 Mar');
    expect(diaConMes('2026-09-30', { hoy })).toBe('Miércoles 30 Sep');
  });
  it('corto, en minúscula y con el año solo si no es el de hoy', () => {
    expect(diaConMes('2026-12-14', { hoy, corto: true })).toBe('Lun 14 Dic');
    expect(diaConMes('2026-12-11', { hoy, minuscula: true })).toBe('viernes 11 Dic');
    expect(diaConMes('2026-12-18', { hoy: '2027-03-01', minuscula: true })).toBe('viernes 18 Dic 2026');
  });
});
