// Lectura de tablas HTML del portal, compartida por los extractores
const MARCA = 'data-extractor-leida';
const MAX_PAGINAS = 100;

/** Encabezados y filas de una tabla (con o sin <thead>). Un <select> se lee por su opción y un checkbox como 'si'/'no'. */
function leerTabla(page, selector) {
  return page.locator(selector).first().evaluate((table) => {
    const texto = (celda) => {
      const select = celda.querySelector('select');
      if (select) return (select.selectedOptions[0]?.textContent || '').trim();
      const check = celda.querySelector('input[type="checkbox"]');
      if (check && !celda.innerText.trim()) return check.checked ? 'si' : 'no';
      return celda.innerText.trim();
    };
    const filas = [...table.rows];
    const cabecera = filas.find((tr) => tr.querySelector('th') && !tr.querySelector('td'));
    return {
      headers: cabecera ? [...cabecera.cells].map(texto) : [],
      filas: filas.filter((tr) => tr.querySelector('td')).map((tr) => [...tr.cells].map(texto)),
    };
  });
}

// Texto visible de los elementos ('' si todavía no existen)
const textoDe = (page, selector) => page.locator(selector)
  .evaluateAll((elementos) => elementos.map((e) => e.innerText).join('\n'));

// Marca la tabla actual: si el portal la vuelve a dibujar, la nueva no trae la marca
function marcarTabla(page, selector) {
  return page.locator(selector).evaluateAll((tablas, marca) => tablas.forEach((t) => t.setAttribute(marca, '1')), MARCA);
}

/**
 * Espera a que la tabla se redibuje (sin la marca) o a que `firma()` cambie respecto de `antes`.
 * Devuelve false si vence `limite` sin cambios (el portal dibuja sin red: networkidle no sirve).
 */
async function esperarActualizacion(page, selector, firma, antes, { limite = 1500, intervalo = 50 } = {}) {
  const inicio = Date.now();
  while (Date.now() - inicio < limite) {
    const estado = await page.locator(selector).evaluateAll((tablas, marca) => {
      if (!tablas.length) return 'ninguna';
      return tablas.every((t) => !t.hasAttribute(marca)) ? 'nueva' : 'marcada';
    }, MARCA);
    if (estado === 'nueva') return true;
    if (estado === 'marcada' && await firma() !== antes) return true;
    await page.waitForTimeout(intervalo);
  }
  return false;
}

/** ¿Ya no queda nada marcado con marcarTabla? (el portal redibujó: hay elementos nuevos, sin la marca) */
const redibujada = (page, selector) => page.locator(selector)
  .evaluateAll((elementos, marca) => elementos.length > 0 && elementos.every((e) => !e.hasAttribute(marca)), MARCA);

/**
 * Espera a que el portal redibuje lo marcado con marcarTabla (sirve aunque la tabla pase a ser un
 * "No hay registros"). Devuelve false si vence `limite`: quien llama decide si eso es un error.
 */
async function esperarRedibujo(page, selector, { limite = 3000, intervalo = 50 } = {}) {
  const inicio = Date.now();
  while (Date.now() - inicio < limite) {
    if (await redibujada(page, selector)) return true;
    await page.waitForTimeout(intervalo);
  }
  return false;
}

const deshabilitado = (boton) => boton.evaluate((el) => el.disabled || el.getAttribute('aria-disabled') === 'true'
  || Boolean(el.closest('.disabled, [disabled]')));

/** Lee todas las páginas de una tabla pulsando `siguiente` hasta reunir `total` filas. */
async function leerTablaPaginada(page, { tabla, siguiente, total, alAvanzar }) {
  const filas = [];
  let headers = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina += 1) {
    alAvanzar?.(pagina);
    const actual = await leerTabla(page, tabla);
    headers = actual.headers;
    filas.push(...actual.filas.filter((f) => f.length > 1)); // una sola celda = "sin registros"
    if (filas.length >= total) break;
    const boton = page.locator(siguiente).first();
    if (!(await boton.isVisible()) || await deshabilitado(boton)) break;
    const firma = () => textoDe(page, tabla);
    const antes = await firma();
    await marcarTabla(page, tabla);
    await boton.click();
    if (!(await esperarActualizacion(page, tabla, firma, antes, { limite: 5000 }))) {
      throw new Error(`La tabla no cambió al pasar a la página ${pagina + 1}.`);
    }
  }
  return { headers, filas };
}

module.exports = {
  leerTabla, leerTablaPaginada, textoDe, marcarTabla, esperarActualizacion, redibujada, esperarRedibujo, deshabilitado,
  MAX_PAGINAS,
};
