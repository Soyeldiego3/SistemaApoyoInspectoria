// Textos de la tarjeta de día sin clases (components/ui/SinClases.jsx)
import { describe, expect, it } from 'vitest';
import { textoSinClases, tituloSinClases } from '../components/ui/SinClases.jsx';

describe('textoSinClases', () => {
  const hoy = '2026-12-12';
  it('fin de semana: hoy u otro día', () => {
    expect(textoSinClases('2026-12-12', { tipo: 'fin_de_semana', nombre: 'sábado' }, hoy))
      .toBe('Hoy es sábado 12 Dic: no hay clases.');
    expect(textoSinClases('2026-11-15', { tipo: 'fin_de_semana', nombre: 'domingo' }, hoy))
      .toBe('El domingo 15 Nov no hay clases.');
  });
  it('feriado y vacaciones con su nombre', () => {
    expect(textoSinClases('2026-09-18', { tipo: 'feriado', nombre: 'Independencia Nacional' }, hoy))
      .toBe('El viernes 18 Sep es feriado (Independencia Nacional): no hay clases.');
    expect(textoSinClases('2026-06-24', { tipo: 'vacaciones', nombre: 'Vacaciones de invierno' }, hoy))
      .toBe('El miércoles 24 Jun no hay clases: Vacaciones de invierno (Ajustes → Año escolar).');
  });
  it('un día de otro año lleva el año', () => {
    expect(textoSinClases('2025-12-20', { tipo: 'fin_de_semana', nombre: 'sábado' }, '2026-03-02'))
      .toBe('El sábado 20 Dic 2025 no hay clases.');
  });
});

describe('tituloSinClases', () => {
  it('en un período de Ajustes → Año escolar usa su tipo', () => {
    expect(tituloSinClases({ tipo: 'vacaciones', nombre: 'Receso', periodo: 'receso' })).toBe('Receso');
    expect(tituloSinClases({ tipo: 'vacaciones', nombre: 'Interferiado', periodo: 'interferiado' })).toBe('Interferiado');
    expect(tituloSinClases({ tipo: 'vacaciones', nombre: 'Vacaciones de verano', periodo: 'vacaciones' })).toBe('Vacaciones');
    expect(tituloSinClases({ tipo: 'vacaciones', nombre: 'Vacaciones de invierno' })).toBe('Vacaciones'); // sin periodo
    expect(tituloSinClases({ tipo: 'feriado', nombre: 'Navidad' })).toBe('Feriado');
  });
});
