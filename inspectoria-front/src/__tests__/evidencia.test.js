// Documento adjunto al justificativo: autocompletado con lo leído por el OCR (src/logica/evidencia.js) y
// tamaño de las fotos reducidas (src/utilidades/imagenes.js). Datos ficticios.
import { describe, expect, it } from 'vitest';
import {
  autocompletar, rangoDocumento, rutValido, tamanoLegible, TIPO_LICENCIA,
} from '../logica/evidencia.js';
import { medidasReducidas } from '../utilidades/imagenes.js';

const CORREO = 'EL APODERADO JUSTIFICA CON CORREO ELECTRÓNICO';
const PERSONAL = 'EL APODERADO JUSTIFICA PERSONALMENTE';
const PERMITIDOS = [TIPO_LICENCIA, PERSONAL, CORREO];
const LEIDO = {
  hayTexto: true,
  tipo: TIPO_LICENCIA,
  rutAlumnoCoincide: true,
  medicoNombre: 'Pedro González Rojas',
  medicoRut: '12345678-5',
  desde: '2026-12-02',
  hasta: '2026-12-04',
};
const actualBase = {
  tipo: PERSONAL, fechas: { desde: '2026-12-02', hasta: '2026-12-02' }, medicoNombre: '', medicoRut: '',
};

describe('autocompletar', () => {
  it('completa tipo, fechas y médico cuando el usuario no los tocó', () => {
    const { cambios, avisos, completados } = autocompletar(actualBase, LEIDO, { tiposPermitidos: PERMITIDOS });
    expect(cambios).toEqual({
      tipo: TIPO_LICENCIA,
      fechas: { desde: '2026-12-02', hasta: '2026-12-04' },
      medicoNombre: 'Pedro González Rojas',
      medicoRut: '12345678-5',
    });
    expect(completados).toEqual(['tipo', 'fechas', 'médico']);
    expect(avisos).toEqual([]);
  });

  it('no pisa lo que el usuario cambió a mano', () => {
    const actual = { ...actualBase, medicoNombre: 'Otro Nombre' };
    const { cambios, avisos } = autocompletar(actual, LEIDO, {
      tiposPermitidos: PERMITIDOS, editados: { tipo: true, fechas: true, medicoNombre: true },
    });
    expect(cambios.tipo).toBeUndefined();
    expect(cambios.fechas).toBeUndefined();
    expect(cambios.medicoNombre).toBeUndefined();
    expect(cambios.medicoRut).toBe('12345678-5'); // ese no lo había tocado
    // Las fechas leídas se informan para que las revise
    expect(avisos).toEqual(['El documento indica del 02-12-2026 al 04-12-2026; revisa las fechas.']);
  });

  it('con varios tramos elegidos no cambia las fechas, solo avisa', () => {
    const { cambios, avisos } = autocompletar(actualBase, LEIDO, { tiposPermitidos: PERMITIDOS, varios: true });
    expect(cambios.fechas).toBeUndefined();
    expect(avisos[0]).toMatch(/revisa las fechas/);
  });

  it('no reemplaza los días elegidos por fechas que no se cruzan con ellos', () => {
    const actual = { ...actualBase, fechas: { desde: '2026-11-10', hasta: '2026-11-10' } };
    const { cambios, avisos } = autocompletar(actual, LEIDO, { tiposPermitidos: PERMITIDOS });
    expect(cambios.fechas).toBeUndefined();
    expect(avisos).toContain('El documento indica del 02-12-2026 al 04-12-2026, que no coincide con los días elegidos.');
  });

  it('un tipo que no corresponde a lo que se justifica no se aplica', () => {
    const { cambios } = autocompletar(actualBase, LEIDO, { tiposPermitidos: [PERSONAL] });
    expect(cambios.tipo).toBeUndefined();
  });

  it('avisa si el RUT del documento no es el del alumno', () => {
    const { avisos } = autocompletar(actualBase, { ...LEIDO, rutAlumnoCoincide: false }, { tiposPermitidos: PERMITIDOS });
    expect(avisos[0]).toMatch(/no coincide con el del alumno/);
  });

  it('sin texto o sin datos reconocibles pide completar a mano', () => {
    expect(autocompletar(actualBase, { hayTexto: false }).avisos[0]).toMatch(/complétalos a mano/);
    const vacio = autocompletar(actualBase, { hayTexto: true }, { tiposPermitidos: PERMITIDOS });
    expect(vacio.cambios).toEqual({});
    expect(vacio.avisos[0]).toMatch(/No se encontraron datos/);
  });
});

describe('rutValido', () => {
  it('acepta RUT con dígito verificador correcto, con o sin puntos', () => {
    expect(rutValido('12.345.678-5')).toBe('12345678-5');
    expect(rutValido('12345678-5')).toBe('12345678-5');
    expect(rutValido('12.345.678-4')).toBeNull();
    expect(rutValido('')).toBeNull();
  });
});

describe('rangoDocumento y tamaños', () => {
  it('cubre del primer al último día de los tramos', () => {
    expect(rangoDocumento([{ desde: '2026-12-07', hasta: '2026-12-07' }, { desde: '2026-12-02', hasta: '2026-12-03' }]))
      .toEqual({ desde: '2026-12-02', hasta: '2026-12-07' });
    expect(rangoDocumento([])).toBeNull();
  });

  it('tamaño legible', () => {
    expect(tamanoLegible(512)).toBe('512 B');
    expect(tamanoLegible(2048)).toBe('2 KB');
    expect(tamanoLegible(1.5 * 1024 * 1024)).toBe('1,5 MB');
  });

  it('reduce las fotos a 2000 px por lado sin deformarlas', () => {
    expect(medidasReducidas(4000, 3000)).toEqual({ ancho: 2000, alto: 1500 });
    expect(medidasReducidas(3000, 4000)).toEqual({ ancho: 1500, alto: 2000 });
    expect(medidasReducidas(800, 600)).toEqual({ ancho: 800, alto: 600 }); // nunca agranda
  });
});
