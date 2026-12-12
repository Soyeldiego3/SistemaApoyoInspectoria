// Documento adjunto al justificativo (evidencia): lógica pura del autocompletado con los datos que
// leyó el OCR del PC (POST /api/evidencias/leer). Se prueba en __tests__/evidencia.test.js.
import { fechaCorta } from '../utilidades/fechas.js';

// Buscador oficial de prestadores de salud (Superintendencia de Salud). No tiene API: se abre la
// página y el inspector busca a mano (el RUT del médico queda copiado).
export const URL_BUSCAR_MEDICO = 'https://rnpi.superdesalud.gob.cl/';
export const TIPO_LICENCIA = 'EL APODERADO JUSTIFICA CON LICENCIA MÉDICA';
export const ACEPTA_ARCHIVOS = 'image/jpeg,image/png,image/webp,image/*,application/pdf';

const seCruzan = (a, b) => a.desde <= b.hasta && b.desde <= a.hasta;

// '12.345.678-5' → '12345678-5' si el dígito verificador es correcto; si no, null (igual que el back)
export function rutValido(texto) {
  const m = /^(\d{7,8})-([\dK])$/.exec(String(texto ?? '').replace(/[.\s]/g, '').toUpperCase());
  if (!m) return null;
  let suma = 0;
  let multiplicador = 2;
  for (const c of m[1].split('').reverse()) {
    suma += Number(c) * multiplicador;
    multiplicador = multiplicador === 7 ? 2 : multiplicador + 1;
  }
  const resto = 11 - (suma % 11);
  const dv = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);
  return dv === m[2] ? `${m[1]}-${m[2]}` : null;
}

/**
 * Qué cambiar en el formulario con los datos leídos del documento, sin pisar lo que el usuario ya
 * editó a mano.
 * @param {{ tipo: string, fechas: {desde, hasta}, medicoNombre: string, medicoRut: string }} actual
 * @param {object} datos  respuesta de leerEvidencia().datos
 * @param {{ editados?: object, tiposPermitidos?: string[], varios?: boolean }} opciones
 *   editados: { tipo, fechas, medicoNombre, medicoRut } en true si el usuario los cambió.
 *   varios: hay varios tramos elegidos (las fechas no se pueden ajustar).
 * @returns {{ cambios: object, avisos: string[], completados: string[] }}
 */
export function autocompletar(actual, datos, { editados = {}, tiposPermitidos = [], varios = false } = {}) {
  const cambios = {};
  const avisos = [];
  const completados = [];
  if (!datos) return { cambios, avisos, completados };

  if (!datos.hayTexto) {
    avisos.push('No se pudieron leer datos del documento; complétalos a mano.');
    return { cambios, avisos, completados };
  }
  if (datos.rutAlumnoCoincide === false) {
    avisos.push('El RUT del documento no coincide con el del alumno. Revisa que sea el documento correcto.');
  }

  if (datos.tipo && !editados.tipo && tiposPermitidos.includes(datos.tipo) && datos.tipo !== actual.tipo) {
    cambios.tipo = datos.tipo;
    completados.push('tipo');
  }

  if (datos.desde && datos.hasta) {
    const leidas = { desde: datos.desde, hasta: datos.hasta };
    const texto = `${fechaCorta(leidas.desde)} al ${fechaCorta(leidas.hasta)}`;
    const iguales = actual.fechas?.desde === leidas.desde && actual.fechas?.hasta === leidas.hasta;
    if (varios || editados.fechas) {
      if (!iguales) avisos.push(`El documento indica del ${texto}; revisa las fechas.`);
    } else if (actual.fechas?.desde && actual.fechas?.hasta && !seCruzan(actual.fechas, leidas)) {
      // No se reemplazan los días elegidos por fechas que no tienen nada que ver con ellos
      avisos.push(`El documento indica del ${texto}, que no coincide con los días elegidos.`);
    } else if (!iguales) {
      cambios.fechas = leidas;
      completados.push('fechas');
    }
  }

  if (datos.medicoNombre && !editados.medicoNombre && !actual.medicoNombre) {
    cambios.medicoNombre = datos.medicoNombre;
    completados.push('médico');
  }
  if (datos.medicoRut && !editados.medicoRut && !actual.medicoRut) {
    cambios.medicoRut = datos.medicoRut;
    if (!completados.includes('médico')) completados.push('médico');
  }

  if (!completados.length && !avisos.length) {
    avisos.push('No se encontraron datos reconocibles en el documento; complétalos a mano.');
  }
  return { cambios, avisos, completados };
}

// Rango que cubre el documento: del primer al último día de los tramos justificados
export const rangoDocumento = (rangos) => (rangos.length
  ? { desde: rangos.map((r) => r.desde).sort()[0], hasta: rangos.map((r) => r.hasta).sort().at(-1) }
  : null);

// Tamaño legible: 1.234.567 → "1,2 MB"
export function tamanoLegible(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

// Copia el RUT del médico (si hay) y abre el buscador en otra pestaña (en la app de escritorio,
// en el navegador del sistema: desktop/main.js)
export async function buscarMedico(rut) {
  if (rut) {
    try { await navigator.clipboard?.writeText(rut); } catch { /* sin permiso: se busca igual */ }
  }
  window.open(URL_BUSCAR_MEDICO, '_blank', 'noopener,noreferrer');
}
