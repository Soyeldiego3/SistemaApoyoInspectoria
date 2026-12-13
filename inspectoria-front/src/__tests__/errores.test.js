// Resumen de errores de la interfaz (src/utilidades/errores.js): lo que muestra la pantalla de
// error y lo que se deja en sistema.log. Nunca con RUT de alumnos.
import { describe, expect, it } from 'vitest';
import { lineasStack, primerComponente, resumenError } from '../utilidades/errores.js';

const STACK_COMPONENTES = `
    at ListaAlertas (http://127.0.0.1:3005/assets/index-abc.js:40:12)
    at div
    at Audit (http://127.0.0.1:3005/assets/index-abc.js:90:3)`;

describe('resumenError', () => {
  it('arma el mensaje con el tipo, el componente y la pantalla', () => {
    const r = resumenError(new TypeError("Cannot read properties of undefined (reading 'map')"), STACK_COMPONENTES, '/auditar?tab=alertas');
    expect(r.mensaje).toBe("TypeError: Cannot read properties of undefined (reading 'map')");
    expect(r.componente).toBe('ListaAlertas');
    expect(r.ruta).toBe('/auditar?tab=alertas');
    expect(r.texto).toContain('Componente: ListaAlertas');
    expect(r.texto).toContain('Pantalla: /auditar?tab=alertas');
  });

  it('quita el origen de las líneas (no importa si fue por el PC o por el túnel)', () => {
    expect(lineasStack(STACK_COMPONENTES)).toEqual([
      'at ListaAlertas (/assets/index-abc.js:40:12)',
      'at div',
      'at Audit (/assets/index-abc.js:90:3)',
    ]);
    expect(lineasStack('Error: x\n    at f (https://abc.trycloudflare.com/assets/a.js:1:1)')).toEqual(['at f (/assets/a.js:1:1)']);
  });

  it('enmascara los RUT en la ruta y en el mensaje', () => {
    const r = resumenError(new Error('No existe 12.345.678-9'), '', '/alumnos/12345678-K?vista=atrasos');
    expect(r.ruta).toBe('/alumnos/:rut?vista=atrasos');
    expect(r.mensaje).toBe('No existe :rut');
    expect(r.texto).not.toMatch(/12\.?345\.?678/);
  });

  it('recorta mensajes y stacks largos', () => {
    const r = resumenError(new Error('x'.repeat(1000)), Array.from({ length: 30 }, (_, i) => `    at C${i} (a.js)`).join('\n'), '/');
    expect(r.mensaje.length).toBe(300);
    expect(r.componentes).toHaveLength(8);
  });

  it('sin datos del error no se cae', () => {
    const r = resumenError(undefined, undefined, '');
    expect(r.mensaje).toBe('Error desconocido');
    expect(r.componente).toBe('');
    expect(r.ruta).toBe('/');
  });

  it('el componente es el primero con nombre de componente (no etiquetas HTML)', () => {
    expect(primerComponente('\n    in div\n    in span (created by Fila)\n    in Fila')).toBe('Fila');
  });
});
