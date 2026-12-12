import { describe, expect, it } from 'vitest';
import {
  ORDENES_ALERTAS, fechasDelPeriodo, opcionesOrdenPrioridad, ordenarAlertas, ordenarPrioridad, paginar, siguienteOrden,
} from '../logica/filtrosAuditar.js';

describe('fechasDelPeriodo (chips de una alerta)', () => {
  const fechas = ['2026-08-19', '2026-10-13', '2026-11-18', '2026-12-07', '2026-12-11'];

  it('deja en los chips solo las fechas del período y cuenta las anteriores', () => {
    expect(fechasDelPeriodo(fechas, { desde: '2026-11-12', hasta: '2026-12-11' }))
      .toEqual({ enPeriodo: ['2026-11-18', '2026-12-07', '2026-12-11'], antes: 2 });
  });

  it('una fecha posterior al período no se muestra ni cuenta como anterior', () => {
    expect(fechasDelPeriodo(fechas, { desde: '2026-10-01', hasta: '2026-11-30' }))
      .toEqual({ enPeriodo: ['2026-10-13', '2026-11-18'], antes: 1 });
  });

  it('sin rango muestra todas', () => {
    expect(fechasDelPeriodo(fechas, null)).toEqual({ enPeriodo: fechas, antes: 0 });
    expect(fechasDelPeriodo(undefined, null)).toEqual({ enPeriodo: [], antes: 0 });
  });
});

const lista = Array.from({ length: 12 }, (_, i) => i + 1);

describe('paginar (lista de Auditoría → Alertas)', () => {
  it('entrega la página pedida y el total de páginas', () => {
    expect(paginar(lista, 1, 5)).toEqual({ items: [1, 2, 3, 4, 5], pagina: 1, total: 3 });
    expect(paginar(lista, 2, 5).items).toEqual([6, 7, 8, 9, 10]);
  });

  it('la última página puede venir incompleta', () => {
    expect(paginar(lista, 3, 5)).toEqual({ items: [11, 12], pagina: 3, total: 3 });
  });

  it('ajusta una página fuera de rango (ej. se atendió la única alerta de la última)', () => {
    expect(paginar(lista, 9, 5).pagina).toBe(3);
    expect(paginar(lista, 0, 5).pagina).toBe(1);
    expect(paginar(lista, undefined, 5).pagina).toBe(1);
  });

  it('una lista vacía tiene una sola página', () => {
    expect(paginar([], 4, 5)).toEqual({ items: [], pagina: 1, total: 1 });
  });
});


describe('ordenarAlertas (botón de orden de Alertas)', () => {
  // Orden del back: alta primero y, dentro, lo más reciente primero
  const alertas = [
    { clave: 'a1', prioridad: 'alta', ultimaEvidencia: '2026-12-10' },
    { clave: 'a2', prioridad: 'alta', ultimaEvidencia: '2026-11-02' },
    { clave: 'm1', prioridad: 'media', ultimaEvidencia: '2026-12-11' },
    { clave: 'm2', prioridad: 'media', ultimaEvidencia: '2026-11-20' },
  ];
  const claves = (lista) => lista.map((a) => a.clave);

  it('"alta" conserva el orden del back', () => {
    expect(claves(ordenarAlertas(alertas, 'alta'))).toEqual(['a1', 'a2', 'm1', 'm2']);
  });

  it('"media" pone las de prioridad media primero, cada grupo de lo más reciente a lo más antiguo', () => {
    expect(claves(ordenarAlertas(alertas, 'media'))).toEqual(['m1', 'm2', 'a1', 'a2']);
  });

  it('"recientes" ordena solo por la última fecha', () => {
    expect(claves(ordenarAlertas(alertas, 'recientes'))).toEqual(['m1', 'a1', 'm2', 'a2']);
  });

  it('no modifica la lista original', () => {
    ordenarAlertas(alertas, 'recientes');
    expect(claves(alertas)).toEqual(['a1', 'a2', 'm1', 'm2']);
  });
});

describe('ordenarPrioridad (A quién citar)', () => {
  const alumno = (rut, nivel, porcentajeAsistencia, faltas, atrasos) => ({
    rut, nivel, porcentajeAsistencia,
    componentes: { inasistenciasSinJustificar: faltas, atrasosSinJustificar: atrasos },
  });
  // Orden del back: alta → media → baja
  const alumnos = [
    alumno('a1', 'alta', 80, 2, 0),
    alumno('a2', 'alta', null, 1, 6),
    alumno('m1', 'media', 88, 0, 3),
    alumno('m2', 'media', 89, 4, 0),
    alumno('b1', 'baja', 95, 0, 0),
  ];
  const ruts = (lista) => lista.map((a) => a.rut);

  it('por defecto conserva el orden del back en una copia', () => {
    const resultado = ordenarPrioridad(alumnos, 'alta');
    expect(ruts(resultado)).toEqual(['a1', 'a2', 'm1', 'm2', 'b1']);
    expect(resultado).not.toBe(alumnos);
  });

  it('media primero, luego alta y baja, sin desordenar cada nivel', () => {
    expect(ruts(ordenarPrioridad(alumnos, 'media'))).toEqual(['m1', 'm2', 'a1', 'a2', 'b1']);
  });

  it('menor asistencia del año primero; sin porcentaje al final', () => {
    expect(ruts(ordenarPrioridad(alumnos, 'asistencia'))).toEqual(['a1', 'm1', 'm2', 'b1', 'a2']);
  });

  it('más faltas y atrasos sin justificar primero', () => {
    expect(ruts(ordenarPrioridad(alumnos, 'pendientes'))).toEqual(['a2', 'm2', 'm1', 'a1', 'b1']);
  });

  it('no modifica la lista original', () => {
    ordenarPrioridad(alumnos, 'asistencia');
    expect(ruts(alumnos)).toEqual(['a1', 'a2', 'm1', 'm2', 'b1']);
  });
});

describe('siguienteOrden (BotonOrden)', () => {
  it('recorre las opciones y vuelve a la primera', () => {
    expect(siguienteOrden(ORDENES_ALERTAS, 'alta')).toBe('media');
    expect(siguienteOrden(ORDENES_ALERTAS, 'media')).toBe('recientes');
    expect(siguienteOrden(ORDENES_ALERTAS, 'recientes')).toBe('alta');
  });

  it('con un valor que no está entre las opciones pasa a la primera', () => {
    expect(siguienteOrden(opcionesOrdenPrioridad('alta'), 'media')).toBe('alta');
  });

  it('A quién citar: "Media primero" solo aparece viendo todos los niveles', () => {
    expect(opcionesOrdenPrioridad('todos').map((o) => o.id)).toEqual(['alta', 'media', 'asistencia', 'pendientes']);
    expect(opcionesOrdenPrioridad('alta').map((o) => o.id)).toEqual(['alta', 'asistencia', 'pendientes']);
  });
});
