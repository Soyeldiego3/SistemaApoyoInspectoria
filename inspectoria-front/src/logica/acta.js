// Foto del acta de una reunión: lógica pura del autocompletado del resultado de la citación con lo que
// leyó el OCR del PC (POST /api/evidencias/leer-acta). Se prueba en __tests__/acta.test.js.
// Lo leído solo rellena el formulario (el inspector lo revisa y guarda): nunca pisa lo que se escribió a mano.

/**
 * Qué cambiar en el formulario del resultado con los datos leídos del acta.
 * @param {{ acuerdos: string, compromiso: boolean, revisarEl: string }} actual  valores del formulario
 * @param {{ acuerdos?: string, compromiso?: boolean|null, revisarEl?: string|null, hayTexto?: boolean }} datos
 *   respuesta de leerActa().datos
 * @param {{ editados?: { acuerdos?: boolean, compromiso?: boolean, revisarEl?: boolean } }} opciones
 *   editados: en true lo que el usuario escribió o cambió (o ya estaba guardado): no se pisa.
 * @returns {{ cambios: object, avisos: string[], completados: string[] }}
 *   avisos: solo los de lo que NO se cambió por estar editado (los de lectura vienen del back).
 */
export function autocompletarActa(actual, datos, { editados = {} } = {}) {
  const cambios = {};
  const avisos = [];
  const completados = [];
  if (!datos?.hayTexto) return { cambios, avisos, completados };

  if (datos.acuerdos && datos.acuerdos !== actual.acuerdos) {
    if (editados.acuerdos) avisos.push('Ya había acuerdos escritos: no los cambié. Bórralos si prefieres lo leído de la foto.');
    else {
      cambios.acuerdos = datos.acuerdos;
      completados.push('acuerdos');
    }
  }
  if (typeof datos.compromiso === 'boolean' && datos.compromiso !== actual.compromiso) {
    if (editados.compromiso) avisos.push('No cambié la casilla del compromiso que ya habías marcado.');
    else {
      cambios.compromiso = datos.compromiso;
      completados.push('compromiso');
    }
  }
  if (datos.revisarEl && datos.revisarEl !== actual.revisarEl) {
    if (editados.revisarEl) avisos.push('No cambié la fecha de revisión que ya habías elegido.');
    else {
      cambios.revisarEl = datos.revisarEl;
      completados.push('fecha de revisión');
    }
  }
  return { cambios, avisos, completados };
}
