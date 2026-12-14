import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import {
  ORDENES_ALERTAS, agruparPorAlumno, fechasDelPeriodo, filtrosAviso, opcionesOrdenPrioridad, ordenarAlertas, ordenarPrioridad,
  paginar, rutaAviso, siguienteOrden, textoAviso,
} from '../logica/filtrosAuditar.js';

describe('número rojo del menú (filtrosAviso, textoAviso, rutaAviso)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 13, 10, 0)); // 13 de diciembre de 2026
  });
  afterEach(() => vi.useRealTimers());

  it('sin filtros guardados: últimos 30 días, todos los cursos', () => {
    expect(filtrosAviso(null)).toEqual({ periodo: '30dias', desde: '2026-11-14', hasta: '2026-12-13', curso: '' });
    expect(textoAviso(filtrosAviso(null))).toBe('Últimos 30 días');
  });

  it('usa el período y el curso de Auditoría (recalculando el rango)', () => {
    const aviso = filtrosAviso({ periodo: 'mes', desde: '2026-11-01', hasta: '2026-11-20', curso: '7°A', q: 'ana' });
    expect(aviso).toEqual({ periodo: 'mes', desde: '2026-12-01', hasta: '2026-12-13', curso: '7°A' });
    expect(textoAviso(aviso)).toBe('Este mes · 7°A');
  });

  it('un período que Alertas no acepta (p. ej. "Hoy" de A quién citar) cuenta 30 días', () => {
    expect(filtrosAviso({ periodo: 'hoy', curso: '8°B' })).toMatchObject({ periodo: '30dias', curso: '8°B' });
    expect(filtrosAviso({ periodo: 'mes:2026-10' }).periodo).toBe('30dias');
  });

  it('con un semestre manda su número (el % de asistencia es del semestre)', () => {
    const aviso = filtrosAviso({ periodo: 'semestre2', curso: '' });
    expect(aviso).toEqual({ periodo: 'semestre2', desde: '2026-07-06', hasta: '2026-12-13', curso: '', semestre: 2 });
    expect(textoAviso(aviso)).toBe('2.º semestre');
  });

  it('"Elegir fechas" usa sus fechas; sin fechas, 30 días', () => {
    const aviso = filtrosAviso({ periodo: 'personalizado', desde: '2026-10-01', hasta: '2026-11-30', curso: '' });
    expect(aviso).toEqual({ periodo: 'personalizado', desde: '2026-10-01', hasta: '2026-11-30', curso: '' });
    expect(textoAviso(aviso)).toBe('del 01-10-2026 al 30-11-2026');
    expect(filtrosAviso({ periodo: 'personalizado', desde: '', hasta: '' }).periodo).toBe('30dias');
  });

  it('rutaAviso abre Alertas con ese período y curso', () => {
    expect(rutaAviso({ periodo: 'mes', curso: '7°A' })).toBe('/auditar?tab=alertas&periodo=mes&curso=7%C2%B0A&origen=aviso');
    expect(rutaAviso({ periodo: 'personalizado', desde: '2026-10-01', hasta: '2026-11-30', curso: '' }))
      .toBe('/auditar?tab=alertas&periodo=personalizado&desde=2026-10-01&hasta=2026-11-30&origen=aviso');
  });
});

describe('agruparPorAlumno (una tarjeta por alumno en Alertas)', () => {
  const alerta = (rut, tipo, prioridad, estado, ultimaEvidencia) => ({
    clave: `${rut}:${tipo}`, rut, nombres: `N${rut}`, apellidos: `A${rut}`, curso: '7°A', tipo, prioridad, estado, ultimaEvidencia,
  });
  // Orden del back: pendientes, prioridad, más recientes
  const alertas = [
    alerta('1', 'caida', 'alta', 'nueva', '2026-12-10'),
    alerta('2', 'licencias', 'alta', 'nueva', '2026-12-09'),
    alerta('1', 'mismo_dia', 'media', 'nueva', '2026-12-11'),
    alerta('1', 'licencias', 'alta', 'revisada', '2026-12-01'),
    alerta('3', 'mismo_dia', 'alta', 'descartada', '2026-11-20'),
    alerta('3', 'fin_de_semana', 'media', 'revisada', '2026-11-25'),
  ];

  it('junta los motivos de cada alumno, en el orden del back', () => {
    const grupos = agruparPorAlumno(alertas);
    expect(grupos.map((g) => g.rut)).toEqual(['1', '2', '3']);
    expect(grupos[0].alertas.map((a) => a.tipo)).toEqual(['caida', 'mismo_dia', 'licencias']); // pendientes primero
    expect(grupos[0]).toMatchObject({ nombres: 'N1', curso: '7°A', clave: '1', ultimaEvidencia: '2026-12-11' });
  });

  it('estado: pendiente si algún motivo lo está; si no, gestionada', () => {
    const [uno, , tres] = agruparPorAlumno(alertas);
    expect(uno.estado).toBe('nueva');
    expect(tres.estado).toBe('gestionada');
  });

  it('prioridad: la más alta entre los pendientes (o entre todos si no queda ninguno)', () => {
    const soloMediaPendiente = agruparPorAlumno([
      alerta('9', 'mismo_dia', 'media', 'nueva', '2026-12-01'),
      alerta('9', 'caida', 'alta', 'revisada', '2026-12-02'),
    ]);
    expect(soloMediaPendiente[0].prioridad).toBe('media');
    expect(agruparPorAlumno(alertas)[2].prioridad).toBe('alta'); // ninguno pendiente: la más alta de todos
  });

  it('ordenarAlertas también ordena los grupos', () => {
    const grupos = agruparPorAlumno(alertas);
    expect(ordenarAlertas(grupos, 'recientes').map((g) => g.rut)).toEqual(['1', '2', '3']);
    expect(ordenarAlertas(grupos, 'media').map((g) => g.rut)).toEqual(['1', '2', '3']);
    expect(agruparPorAlumno([])).toEqual([]);
  });
});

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
