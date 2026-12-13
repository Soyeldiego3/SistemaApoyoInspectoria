const { irAMenu } = require('./sesion_portal.js');
const { leerTablaPaginada } = require('./tabla_portal.js');

// Selectores de la ventana "Observaciones" (Libro de clases). Acepta CSS o XPath ('//…'):
const SELECTORES = {
  tabla: '#tbl > table.obs',             // Alumno (nombre + RUT), Curso, Fecha observación, …, Revisado, Acción
  siguiente: '#oPag [data-pag="1"]',    
  total: '#cnt',                    
};
const TOTAL = /(\d+)\s+registros?/;

/** Lee todas las páginas de Observaciones. Devuelve lo que espera parsearObservaciones(). */
async function extraerObservaciones(page, { alAvanzar } = {}) {
  await irAMenu(page, 'observaciones');
  const etiqueta = page.locator(SELECTORES.total).filter({ hasText: TOTAL }).first();
  await etiqueta.waitFor();
  const totalDeclarado = Number((await etiqueta.innerText()).match(TOTAL)[1]);
  if (totalDeclarado === 0) return { headers: [], filas: [], totalDeclarado };
  await page.locator(SELECTORES.tabla).first().waitFor();
  const { headers, filas } = await leerTablaPaginada(page, {
    tabla: SELECTORES.tabla,
    siguiente: SELECTORES.siguiente,
    total: totalDeclarado,
    alAvanzar,
  });
  return { headers, filas, totalDeclarado };
}

module.exports = { extraerObservaciones, SELECTORES, TOTAL };
