const { irAMenu } = require('./sesion_portal.js');
const { leerTabla } = require('./tabla_portal.js');

/** Lee la tabla de la ventana "Atrasos" para un curso específico. Devuelve lo que espera parsearAtrasos(). */
async function extraerTablaAtrasos(page, curso) {
  await irAMenu(page, 'atrasos');

  const etiqueta = page.getByText(/\d+\s+registros/).first();   // "45 registros"
  await etiqueta.waitFor();

  // 1. Primero seleccionamos el curso en el selector
  const selectorCurso = page.locator('#fCurso');
  await selectorCurso.locator('option').filter({ hasText: curso }).waitFor({ state: 'attached' });
  await selectorCurso.selectOption({ label: curso });

  // 2. Esperamos a que la aplicación actualice los datos de la tabla (ajustable según tu backend)
  await page.waitForLoadState('networkidle');

  // 3. Obtenemos el total de registros *después* de aplicar el filtro del curso
  const totalDeclarado = +(await etiqueta.innerText()).match(/\d+/)[0];

  await page.locator('table').first().waitFor();
  const { headers, filas } = await leerTabla(page, 'table');
  return { headers, filas, totalDeclarado };
}

module.exports = { extraerTablaAtrasos };