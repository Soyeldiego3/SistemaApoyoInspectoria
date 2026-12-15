// @vitest-environment jsdom
// "Resultado de la citación" con la foto del acta (components/casos/CitacionSheet.jsx): la foto se lee en el
// PC y completa acuerdos, compromiso y fecha de revisión sin pisar lo escrito a mano; al guardar sube la foto
// (antes del resultado, para que el caso ya la traiga) y, si falla, el resultado se guarda igual y se avisa.
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../servicios/api.js', async (original) => ({
  ...(await original()),
  leerActa: vi.fn(),
  subirActa: vi.fn(),
  actualizarCitacion: vi.fn(),
  getFeriados: vi.fn().mockResolvedValue({ feriados: [], vacaciones: [] }),
  getAgendaCasos: vi.fn().mockResolvedValue({ citaciones: [], vencidas: [] }),
}));
vi.mock('../utilidades/imagenes.js', () => ({
  prepararArchivo: vi.fn(async (archivo) => ({ blob: archivo, nombre: 'acta.jpg', esPdf: false })),
}));
vi.mock('../servicios/portal.js', () => ({ esPc: true }));

const api = await import('../servicios/api.js');
const { default: CitacionSheet } = await import('../components/casos/CitacionSheet.jsx');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };

const CITACION = { id_citacion: 5, fecha: '2026-12-16', hora: '10:00', estado: 'agendada' };
const LEIDO = {
  mime: 'image/jpeg',
  datos: {
    hayTexto: true, acuerdos: 'Justificar cada falta', compromiso: false, revisarEl: '2027-01-12',
  },
  avisos: [],
};

let contenedor;
let raiz;
let onGuardado;
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  URL.createObjectURL = vi.fn(() => 'blob:miniatura'); // jsdom no lo trae (miniatura de la foto)
  URL.revokeObjectURL = vi.fn();
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
  onGuardado = vi.fn();
  api.leerActa.mockResolvedValue(LEIDO);
  api.subirActa.mockResolvedValue({ evidencia: { id: 1 } });
  api.actualizarCitacion.mockResolvedValue({ caso: { id_caso: 1, estado: 'seguimiento', citaciones: [] } });
});
afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
  document.documentElement.style.overflow = '';
  vi.clearAllMocks();
});

const montar = (props = {}) => act(() => raiz.render(createElement(CitacionSheet, {
  abierto: true, onCerrar: () => {}, modo: 'resultado', citacion: CITACION, alumno: 'Ana Ejemplo', onGuardado, ...props,
})));
const acuerdos = () => contenedor.querySelector('#citacion-acuerdos');
const compromiso = () => contenedor.querySelector('.caso-check input');
const boton = (texto) => [...contenedor.querySelectorAll('button')].find((b) => b.textContent.trim() === texto);
const escribir = (area, texto) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, texto);
  area.dispatchEvent(new Event('input', { bubbles: true }));
});
// El input de archivo oculto (PC: "Subir foto del acta"): se elige un archivo como lo haría el usuario
async function elegirFoto() {
  const input = contenedor.querySelector('input[type="file"]:not([capture])');
  const archivo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'acta.jpg', { type: 'image/jpeg' });
  Object.defineProperty(input, 'files', { value: [archivo], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}

describe('CitacionSheet → foto del acta', () => {
  it('con "Realizada" ofrece subir la foto; con "No asistió" o en una citación nueva, no', () => {
    montar();
    expect(contenedor.textContent).toContain('Subir foto del acta');
    act(() => raiz.render(null));
    montar({ modo: 'nueva', idCaso: 1, citacion: undefined });
    expect(contenedor.textContent).not.toContain('Subir foto del acta');
  });

  it('lee la foto con la citación y completa los datos (se pueden corregir a mano)', async () => {
    montar();
    await elegirFoto();
    expect(api.leerActa).toHaveBeenCalledWith(5, expect.any(File));
    expect(acuerdos().value).toBe('Justificar cada falta');
    expect(compromiso().checked).toBe(false);
    expect(contenedor.textContent).toContain('Se completó: acuerdos, compromiso, fecha de revisión');
    // La fecha de revisión se comprueba en lo que se guarda (prueba "al guardar…")
  });

  it('no pisa los acuerdos que el usuario ya escribió', async () => {
    montar();
    escribir(acuerdos(), 'Llegar antes de las 8');
    await elegirFoto();
    expect(acuerdos().value).toBe('Llegar antes de las 8');
    expect(contenedor.textContent).toContain('no los cambié');
  });

  it('al guardar sube la foto antes de registrar el resultado', async () => {
    const orden = [];
    api.subirActa.mockImplementation(async () => { orden.push('foto'); return {}; });
    api.actualizarCitacion.mockImplementation(async () => { orden.push('resultado'); return { caso: { id_caso: 1, citaciones: [] } }; });
    montar();
    await elegirFoto();
    await act(async () => { boton('Guardar resultado').click(); });
    expect(orden).toEqual(['foto', 'resultado']);
    expect(api.subirActa).toHaveBeenCalledWith(5, expect.any(File), 'acta.jpg');
    expect(api.actualizarCitacion).toHaveBeenCalledWith(5, {
      estado: 'realizada', acuerdos: 'Justificar cada falta', compromiso: false, revisar_el: '2027-01-12',
    });
    expect(onGuardado.mock.calls[0][0].actaFallo).toBeUndefined();
  });

  it('si la foto no se puede guardar, el resultado se guarda igual y se avisa', async () => {
    api.subirActa.mockRejectedValue(new Error('Sin espacio'));
    montar();
    await elegirFoto();
    await act(async () => { boton('Guardar resultado').click(); });
    expect(api.actualizarCitacion).toHaveBeenCalled();
    expect(onGuardado.mock.calls[0][0].actaFallo).toBe('Sin espacio');
  });

  it('sin foto no sube nada', async () => {
    montar();
    await act(async () => { boton('Guardar resultado').click(); });
    expect(api.subirActa).not.toHaveBeenCalled();
    expect(api.leerActa).not.toHaveBeenCalled();
  });

  it('si la lectura falla, avisa y se puede seguir a mano', async () => {
    api.leerActa.mockRejectedValue(new Error('No se pudo leer el acta; completa el resultado a mano.'));
    montar();
    await elegirFoto();
    expect(contenedor.textContent).toContain('No se pudo leer el acta');
    expect(boton('Guardar resultado').disabled).toBe(false);
  });

  it('un resultado ya registrado no se pisa con la foto', async () => {
    montar({
      citacion: {
        ...CITACION, estado: 'realizada', acuerdos: 'Lo ya registrado', compromiso: true, revisar_el: '2026-12-30',
      },
    });
    await elegirFoto();
    expect(acuerdos().value).toBe('Lo ya registrado');
    expect(compromiso().checked).toBe(true);
  });
});
