// @vitest-environment jsdom
// Observaciones del libro de clases (src/logica/observaciones.js): valores del formulario,
// validación previa, cuerpo para el back y aviso al terminar.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ASIGNATURA_INSPECTORIA, ETAPAS_OBSERVACION, TIPOS_OBSERVACION, autorPorDefecto, avisoObservacion, cuerpoObservacion,
  formularioInicial, gruposAsignatura, observacionVista, problemaObservacion, recordarAutor, tono,
} from '../logica/observaciones.js';

const HOY = '2026-12-11';
const lleno = (cambios = {}) => ({
  ...formularioInicial(null, { hoy: HOY, autor: 'Inspectora' }),
  asignatura: 'Matemática', texto: 'Usa el celular.', ...cambios,
});

describe('formulario de observación', () => {
  beforeEach(() => localStorage.clear());

  it('una nueva parte con hoy, anotación negativa, etapa Ingreso y sin revisar', () => {
    expect(formularioInicial(null, { hoy: HOY, autor: 'Ana' })).toEqual({
      fecha: HOY, ingresadaPor: 'Ana', asignatura: '', tipo: 'Anotación negativa', etapa: 'Ingreso', revisado: false, texto: '',
    });
  });

  it('al editar toma los datos de la ficha (tipo como lo guarda la app)', () => {
    const o = {
      fecha: '2026-12-01', ingresada_por: 'Paula Salazar', asignatura: 'Artes', tipo: 'Citación apoderado',
      etapa: 'En seguimiento', revisado: 1, texto: 'Texto',
    };
    expect(formularioInicial(o, { hoy: HOY })).toEqual({
      fecha: '2026-12-01', ingresadaPor: 'Paula Salazar', asignatura: 'Artes', tipo: 'Citación apoderado',
      etapa: 'En seguimiento', revisado: true, texto: 'Texto',
    });
    // Un tipo o una etapa que el formulario no conoce no rompe: se proponen los de siempre
    expect(formularioInicial({ ...o, tipo: 'Otra cosa', etapa: null }, { hoy: HOY })).toMatchObject({
      tipo: 'Observación general', etapa: 'Ingreso',
    });
  });

  it('quién la ingresa: lo último usado en este equipo o el usuario de la app', () => {
    expect(autorPorDefecto('admin')).toBe('admin'); // useAuth().usuario es el nombre de usuario
    expect(autorPorDefecto(null)).toBe('');
    recordarAutor('  Inspectora General ');
    expect(autorPorDefecto('admin')).toBe('Inspectora General');
    recordarAutor('   ');
    expect(autorPorDefecto('admin')).toBe('Inspectora General');
  });

  it('problemaObservacion: fecha, campos obligatorios y largos', () => {
    expect(problemaObservacion(lleno(), { hoy: HOY })).toBe('');
    expect(problemaObservacion(lleno({ fecha: '' }), { hoy: HOY })).toMatch(/Elige la fecha/);
    expect(problemaObservacion(lleno({ fecha: '2026-12-14' }), { hoy: HOY })).toMatch(/no puede ser futura/);
    expect(problemaObservacion(lleno({ ingresadaPor: ' ' }), { hoy: HOY })).toMatch(/quién ingresa/);
    expect(problemaObservacion(lleno({ ingresadaPor: '' }), { hoy: HOY, nueva: false })).toBe('');
    expect(problemaObservacion(lleno({ asignatura: '' }), { hoy: HOY })).toMatch(/asignatura/);
    expect(problemaObservacion(lleno({ texto: '  ' }), { hoy: HOY })).toMatch(/Escribe la observación/);
    expect(problemaObservacion(lleno({ texto: 'x'.repeat(4001) }), { hoy: HOY })).toMatch(/4000/);
  });

  it('cuerpoObservacion: al editar no manda el alumno ni quién la ingresó, sino la observación que se vio', () => {
    const f = lleno({ asignatura: ' Matemática ', texto: ' Usa el celular. ', revisado: 1 });
    expect(cuerpoObservacion(f, { rut: '11111111-1' })).toEqual({
      rut: '11111111-1', ingresadaPor: 'Inspectora', fecha: HOY, asignatura: 'Matemática', tipo: 'Anotación negativa',
      etapa: 'Ingreso', revisado: true, texto: 'Usa el celular.',
    });
    const original = {
      id: 7, fecha: '2026-12-01', fecha_ingreso: '2026-12-01 10:00:00', texto: 'Antes', tipo: 'Observación general', etapa: 'Ingreso',
    };
    const edicion = cuerpoObservacion(f, { rut: '11111111-1', original });
    expect(edicion).not.toHaveProperty('rut');
    expect(edicion).not.toHaveProperty('ingresadaPor');
    expect(edicion.original).toEqual({ fecha: '2026-12-01', fecha_ingreso: '2026-12-01 10:00:00', texto: 'Antes' });
    expect(observacionVista({ fecha: '2026-12-01', texto: 'Sin hora' })).toEqual({ fecha: '2026-12-01', fecha_ingreso: null, texto: 'Sin hora' });
  });
});

describe('listas y avisos', () => {
  it('los tipos y etapas son los del portal', () => {
    expect(TIPOS_OBSERVACION).toHaveLength(6);
    expect(ETAPAS_OBSERVACION).toEqual(['Ingreso', 'En seguimiento', 'Cerrada']);
    expect(tono('Anotación negativa')).toBe('bad');
    expect(tono('Anotación positiva')).toBe('ok');
    expect(tono('Observación general')).toBe('');
  });

  it('sugerencias de asignatura: Inspectoría primero, luego las asignaturas (con las del alumno) y jefatura', () => {
    const grupos = gruposAsignatura([
      { asignatura: 'Taller de Robótica' }, { asignatura: 'MATEMÁTICA' }, { asignatura: 'Inspectoria general' },
      { asignatura: 'Orientación' }, { asignatura: null }, { asignatura: '  ' },
    ]);
    expect(grupos.map((g) => g.titulo)).toEqual(['Inspectoría', 'Asignaturas', 'Jefatura y apoyo']);
    // La de inspectoría es la que usa el portal, con su explicación
    expect(grupos[0].opciones).toEqual([{ valor: ASIGNATURA_INSPECTORIA, detalle: expect.stringMatching(/fuera de clases/) }]);
    const asignaturas = grupos[1].opciones.map((o) => o.valor);
    expect(asignaturas).toContain('Taller de Robótica');
    // Sin repetir aunque cambien mayúsculas o tildes, y sin las de los otros grupos
    expect(asignaturas.filter((a) => /matem/i.test(a))).toEqual(['Matemática']);
    expect(asignaturas.some((a) => /inspector|orientaci/i.test(a))).toBe(false);
    expect([...asignaturas].sort((a, b) => a.localeCompare(b, 'es'))).toEqual(asignaturas);
    expect(grupos[2].opciones.map((o) => o.valor)).toEqual(['Profesor(a) Jefe', 'Orientación', 'UCE']);
  });

  it('avisoObservacion agrega la advertencia del back si la hay', () => {
    expect(avisoObservacion({ accion: 'ingresada', advertencias: [] })).toBe('Observación guardada en el portal.');
    expect(avisoObservacion({ accion: 'eliminada', advertencias: ['La ficha se actualizará con la próxima sincronización.'] }))
      .toBe('Observación eliminada del portal. La ficha se actualizará con la próxima sincronización.');
  });
});
