// @vitest-environment jsdom
// Calendario base (components/calendario/Calendario.jsx): los días sin datos en feriado o en
// vacaciones de Ajustes → Año escolar se marcan como tales (el back no guarda registros esos días).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import Calendario from '../components/calendario/Calendario.jsx';
import { celdasRango } from '../components/calendario/fechasCalendario.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Calendario: feriados y vacaciones', () => {
  let contenedor;
  let raiz;

  beforeEach(() => {
    contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    raiz = createRoot(contenedor);
  });
  afterEach(() => {
    act(() => raiz.unmount());
    contenedor.remove();
  });

  const dibujar = (props) => act(() => raiz.render(createElement(Calendario, {
    celdas: celdasRango('2026-06-15', '2026-06-30'),
    renderDia: (iso) => (iso === '2026-06-19' ? { titulo: 'con datos', contenido: 'dato' } : null),
    ...props,
  })));
  const dia = (iso) => contenedor.querySelector(`[data-fecha="${iso}"]`);

  it('marca las vacaciones con su nombre y el feriado tiene prioridad', () => {
    const invierno = { tipo: 'vacaciones', nombre: 'Vacaciones de invierno' };
    const vacaciones = new Map([['2026-06-22', invierno], ['2026-06-29', invierno]]);
    const feriados = new Map([['2026-06-29', 'San Pedro y San Pablo']]);
    dibujar({ feriados, vacaciones });

    expect(dia('2026-06-22').textContent).toContain('Vacaciones');
    // El tipo y, entre paréntesis, la descripción
    expect(dia('2026-06-22').title).toMatch(/: Vacaciones \(Vacaciones de invierno\)$/);
    expect(dia('2026-06-22').className).toContain('vacaciones periodo-vacaciones'); // su propio color
    expect(dia('2026-06-29').className).not.toContain('vacaciones');
    expect(dia('2026-06-29').textContent).toContain('Feriado');
    expect(dia('2026-06-29').title).toContain('San Pedro y San Pablo');
    // Un día con datos se dibuja con renderDia; uno sin datos ni marca queda "sin registro"
    expect(dia('2026-06-19').textContent).toContain('dato');
    expect(dia('2026-06-23').className).toContain('sin-registro');
  });

  it('cada tipo de período con su marca y su clase; la descripción va en el title si hay', () => {
    const vacaciones = new Map([
      ['2026-06-22', { tipo: 'receso', nombre: null }],
      ['2026-06-23', { tipo: 'interferiado', nombre: 'Sándwich de San Pedro' }],
      ['2026-06-24', { tipo: 'suspension', nombre: null }],
      ['2026-06-25', { tipo: 'otro', nombre: null }], // tipo desconocido → vacaciones
    ]);
    dibujar({ feriados: new Map(), vacaciones });

    expect(dia('2026-06-22').textContent).toContain('Receso');
    expect(dia('2026-06-22').className).toContain('periodo-receso');
    expect(dia('2026-06-22').title).toMatch(/: Receso$/);
    expect(dia('2026-06-23').textContent).toContain('Interferiado');
    expect(dia('2026-06-23').title).toMatch(/: Interferiado \(Sándwich de San Pedro\)$/);
    expect(dia('2026-06-24').textContent).toContain('Suspensión');
    expect(dia('2026-06-24').title).toMatch(/: Suspensión de clases$/);
    expect(dia('2026-06-25').className).toContain('periodo-vacaciones');
  });

  it('sin el mapa de vacaciones se ve como antes', () => {
    dibujar({ feriados: new Map() });
    expect(dia('2026-06-22').className).toContain('sin-registro');
    expect(dia('2026-06-22').textContent).not.toContain('Vacaciones');
  });
});
