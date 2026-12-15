// Autocompletado del resultado de la citación con la foto del acta (logica/acta.js)
import { describe, expect, it } from 'vitest';
import { autocompletarActa } from '../logica/acta.js';

const actual = { acuerdos: '', compromiso: true, revisarEl: '2026-12-31' };
const leido = {
  hayTexto: true, acuerdos: 'Justificar cada falta', compromiso: false, revisarEl: '2027-01-12',
};

describe('autocompletarActa', () => {
  it('completa acuerdos, compromiso y fecha de revisión', () => {
    const { cambios, completados, avisos } = autocompletarActa(actual, leido);
    expect(cambios).toEqual({ acuerdos: 'Justificar cada falta', compromiso: false, revisarEl: '2027-01-12' });
    expect(completados).toEqual(['acuerdos', 'compromiso', 'fecha de revisión']);
    expect(avisos).toEqual([]);
  });

  it('no pisa lo que el usuario escribió o ya estaba guardado, y avisa', () => {
    const { cambios, completados, avisos } = autocompletarActa(
      { ...actual, acuerdos: 'Llegar temprano' },
      leido,
      { editados: { acuerdos: true, compromiso: true, revisarEl: true } },
    );
    expect(cambios).toEqual({});
    expect(completados).toEqual([]);
    expect(avisos).toHaveLength(3);
  });

  it('lo completado por una foto anterior sí se puede reemplazar por otra foto', () => {
    // sin "editados": el texto actual vino de la lectura anterior
    const { cambios } = autocompletarActa({ ...actual, acuerdos: 'lectura mala' }, leido);
    expect(cambios.acuerdos).toBe('Justificar cada falta');
  });

  it('una casilla que no se pudo ver (null) no cambia nada', () => {
    const { cambios, completados } = autocompletarActa(actual, { ...leido, compromiso: null, acuerdos: '', revisarEl: null });
    expect(cambios).toEqual({});
    expect(completados).toEqual([]);
  });

  it('no repite lo que ya es igual', () => {
    const { cambios, completados } = autocompletarActa(
      { acuerdos: 'Justificar cada falta', compromiso: false, revisarEl: '2027-01-12' }, leido,
    );
    expect(cambios).toEqual({});
    expect(completados).toEqual([]);
  });

  it('sin texto reconocido no cambia nada (los avisos vienen del back)', () => {
    expect(autocompletarActa(actual, { hayTexto: false })).toEqual({ cambios: {}, avisos: [], completados: [] });
    expect(autocompletarActa(actual, undefined)).toEqual({ cambios: {}, avisos: [], completados: [] });
  });
});
