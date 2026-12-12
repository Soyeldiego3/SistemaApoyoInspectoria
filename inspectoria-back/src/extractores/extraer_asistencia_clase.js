const { irAMenu } = require('./sesion_portal.js');
const {
  leerTabla, textoDe, marcarTabla, esperarActualizacion,
} = require('./tabla_portal.js');

// Selectores de la ventana "Asistencia por clase".
// Playwright acepta CSS ('#cCurso') o XPath: todo selector que empieza con '//' se trata como XPath.
const SELECTORES = {
  curso: '//*[@id="cCurso"]',   // <select> Curso
  fecha: '//*[@id="cFecha"]',   // <input type="date"> Fecha
  bloque: '//*[@id="cBloque"]',  // <select> Bloque
  tabla: '//*[@id="tbl"]/table',   // <table> con N.°, Alumno, RUT, Estado
  resumen: '//*[@id="cnt"]', // texto "20 presentes · 2 ausentes · 0 atrasos"
};

function errorEstructura(mensaje, causa) {
  const error = new Error(mensaje);
  error.code = 'ESTRUCTURA_CAMBIADA';
  if (causa) error.cause = causa;
  return error;
}

async function leerOpcionesBloque(page) {
  const select = page.locator(SELECTORES.bloque);
  await select.waitFor();
  const opciones = await select.locator('option').evaluateAll((elements) =>
    elements.map((option) => ({ label: option.textContent.trim(), value: option.value })));
  // Descarta opciones vacías tipo "Seleccione..."
  return opciones.filter(({ label, value }) => value !== '' && /\d{1,2}:\d{2}/.test(label));
}

// Texto de la tabla + resumen: si cambia, el portal ya dibujó el curso o bloque nuevo
const firmaVista = async (page) => `${await textoDe(page, SELECTORES.tabla)}\u0000${await textoDe(page, SELECTORES.resumen)}`;

// Tras elegir curso o bloque: el portal redibuja sin red; con datos idénticos se sigue al vencer el límite
const esperarVista = (page, antes) => esperarActualizacion(page, SELECTORES.tabla, () => firmaVista(page), antes);

async function leerCurso(page, curso, fecha) {
  const selectCurso = page.locator(SELECTORES.curso);
  // Límite corto: si el curso no existe en esta vista, se anota el error y se sigue con el resto
  await selectCurso.locator('option').filter({ hasText: curso }).first().waitFor({ state: 'attached', timeout: 5000 });
  // Cambiar de curso también redibuja la tabla: se espera ese redibujado para no confundirlo
  // con el del primer bloque
  const antesCurso = await firmaVista(page);
  await marcarTabla(page, SELECTORES.tabla);
  await selectCurso.selectOption({ label: curso });
  // <input type="date"> se llena siempre en ISO, aunque el navegador lo muestre "25 - 11 - 2026"
  await page.locator(SELECTORES.fecha).fill(fecha);
  await esperarVista(page, antesCurso);

  const tablas = [];
  for (const { label, value } of await leerOpcionesBloque(page)) {
    const antes = await firmaVista(page);
    await marcarTabla(page, SELECTORES.tabla);
    await page.locator(SELECTORES.bloque).selectOption({ value });
    await esperarVista(page, antes);
    await page.locator(SELECTORES.tabla).first().waitFor();
    const { headers, filas } = await leerTabla(page, SELECTORES.tabla);
    const resumen = (await page.locator(SELECTORES.resumen).first().innerText()).trim();
    tablas.push({ curso, fecha, bloque: label, headers, filas, resumen });
  }
  return tablas;
}

/**
 * Asistencia por clase de varios cursos en una fecha (YYYY-MM-DD), con la sesión ya abierta.
 * Abre el menú una sola vez. Si un curso falla se anota en `errores` y se sigue con el resto.
 * Devuelve { tablas: [{ curso, fecha, bloque, headers, filas, resumen }], errores: [{ curso, mensaje }] }.
 */
async function extraerAsistenciaClaseDia(page, { fecha, cursos }) {
  await irAMenu(page, 'clase');
  const tablas = [];
  const errores = [];
  for (const curso of cursos) {
    try {
      tablas.push(...await leerCurso(page, curso, fecha));
    } catch (error) {
      errores.push({ curso, mensaje: error.message });
    }
  }
  // Si fallaron todos, lo más probable es que el portal cambió: se avisa como tal
  if (cursos.length && errores.length === cursos.length) {
    throw errorEstructura('El portal cambió y no se pudo leer la asistencia por clase.', new Error(errores[0].mensaje));
  }
  return { tablas, errores };
}

module.exports = { extraerAsistenciaClaseDia, SELECTORES };
