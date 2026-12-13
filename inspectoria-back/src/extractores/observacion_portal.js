// Escritura en la ventana "Observaciones" del portal (Libro de clases): ingresar, editar y eliminar
// una observación con el mismo formulario y los mismos botones que usa el inspector, y releer las
// de un alumno. Es la ÚNICA escritura de la app en el portal: todo lo demás es solo lectura.
// La ruta que lo usa (routes/sync.js) relee y comprueba el cambio después de escribir.
const { irAMenu } = require('./sesion_portal.js');
const {
  leerTabla, leerTablaPaginada, marcarTabla, esperarRedibujo, redibujada, deshabilitado, MAX_PAGINAS,
} = require('./tabla_portal.js');
const { SELECTORES: LECTURA, TOTAL } = require('./extraer_observaciones.js');
const { parsearObservaciones, coincideObservacion } = require('../services/observaciones');
const {
  normalizarRut, normalizarCurso, normalizarTexto, formatearRut,
} = require('../services/asistencia');

// Sacados de public/index.html del portal de prueba (formObs, borrarObs, vObs). Acepta CSS o XPath
// ('//…'): si el portal real cambia, pegar aquí los selectores nuevos.
const SELECTORES = {
  ...LECTURA, // tabla, siguiente, total (los mismos de la lectura)
  contenido: '#tbl > *', // lo que el portal redibuja: la tabla o "No hay observaciones…"
  buscar: '#oQ', // busca en alumno, RUT y texto
  mostrar: '#oN', // registros por página
  nueva: '#oNueva',
  dialogo: 'dialog.dlg',
  curso: '#dCur',
  alumno: '#dAl', // value = RUT como lo muestra el portal (con puntos)
  fecha: '#dFe', // <input type="date">
  ingresadaPor: '#dPor', // texto libre; si el portal real lo pone solo, se omite
  asignatura: '#dAs',
  tipo: '#dTi', // "ANOTACIÓN NEGATIVA"…
  etapa: '#dEt',
  revisado: '#dRev',
  texto: '#dTx',
  error: '#dErr', // mensaje de validación del formulario
  guardar: '#dOk',
  cancelar: '#dCan',
  editar: 'button[title="Editar"]', // dentro de la fila
  eliminar: 'button[title="Eliminar"]', // dentro de la fila; pide confirm()
};
const TIMEOUT = 15000;
const TIMEOUT_GUARDAR = 20000;

function errorObservacion(codigo, mensaje, causa) {
  const error = new Error(mensaje);
  error.code = codigo;
  if (causa) error.cause = causa;
  return error;
}
const estructura = (mensaje, causa) => errorObservacion('ESTRUCTURA_CAMBIADA', mensaje, causa);

/**
 * Opciones de un <select> ([{ valor, texto }]) → el valor de la que corresponde a `buscado`
 * (por el texto visible o por el value, comparando con `normalizar`), o null.
 */
function elegirOpcion(opciones, buscado, normalizar = normalizarTexto) {
  const meta = normalizar(buscado ?? '');
  if (!meta) return null;
  const opcion = opciones.find((o) => normalizar(o.texto) === meta) || opciones.find((o) => normalizar(o.valor) === meta);
  return opcion ? opcion.valor : null;
}
const rutComparable = (rut) => normalizarRut(rut).toUpperCase();

const opcionesDe = (page, selector) => page.locator(selector).first().locator('option')
  .evaluateAll((opciones) => opciones.map((o) => ({ valor: o.value, texto: (o.textContent || '').trim() })));

const etiquetaTotal = (page) => page.locator(SELECTORES.total).filter({ hasText: TOTAL }).first();
const leerTotal = async (page) => Number((await etiquetaTotal(page).innerText()).match(TOTAL)[1]);

// Marca lo que hay en la ventana, ejecuta `accion` y espera a que el portal lo redibuje
async function cambiarYEsperar(page, accion, opciones) {
  await marcarTabla(page, SELECTORES.contenido);
  await accion();
  return esperarRedibujo(page, SELECTORES.contenido, opciones);
}

// Abre la ventana desde el menú: el portal vuelve a pedir las observaciones (datos frescos)
async function abrirVentana(page) {
  await irAMenu(page, 'observaciones');
  try {
    await etiquetaTotal(page).waitFor({ timeout: TIMEOUT });
  } catch (error) {
    throw estructura('El portal cambió y no se encontró la lista de observaciones.', error);
  }
}

// Deja en la lista solo las observaciones del alumno (buscador por RUT) y, si se puede, todas en una página
async function filtrarPorAlumno(page, rut) {
  try {
    const mostrar = page.locator(SELECTORES.mostrar).first();
    if (await mostrar.count()) {
      const mayor = (await opcionesDe(page, SELECTORES.mostrar))
        .filter((o) => Number.isFinite(Number(o.valor)))
        .reduce((max, o) => (!max || Number(o.valor) > Number(max.valor) ? o : max), null);
      if (mayor && (await mostrar.inputValue()) !== mayor.valor) {
        await cambiarYEsperar(page, () => mostrar.selectOption(mayor.valor));
      }
    }
    const buscar = page.locator(SELECTORES.buscar).first();
    const texto = formatearRut(rut);
    if ((await buscar.inputValue()) !== texto) await cambiarYEsperar(page, () => buscar.fill(texto));
  } catch (error) {
    throw estructura('El portal cambió y no se encontró el buscador de observaciones.', error);
  }
}

// Una fila de la tabla ya parseada (null si no se puede leer: no es una observación)
function parsearFila(headers, fila) {
  try {
    return parsearObservaciones({ headers, filas: [fila] })[0];
  } catch {
    return null;
  }
}

/** Busca la fila de `original` ({ rut, fecha, fecha_ingreso, texto }) y devuelve su locator. */
async function ubicarFila(page, original) {
  await abrirVentana(page);
  await filtrarPorAlumno(page, original.rut);
  if (await leerTotal(page)) {
    const tabla = page.locator(SELECTORES.tabla).first();
    await tabla.waitFor({ timeout: TIMEOUT });
    for (let pagina = 1; pagina <= MAX_PAGINAS; pagina += 1) {
      const { headers, filas } = await leerTabla(page, SELECTORES.tabla);
      const indices = filas
        .map((fila, i) => (fila.length > 1 && coincideObservacion(parsearFila(headers, fila), original) ? i : -1))
        .filter((i) => i >= 0);
      if (indices.length > 1) {
        throw errorObservacion('OBSERVACION_AMBIGUA', 'Hay más de una observación igual en el portal.');
      }
      if (indices.length === 1) return tabla.locator('tr:has(td)').nth(indices[0]);
      const siguiente = page.locator(SELECTORES.siguiente).first();
      if (!(await siguiente.isVisible()) || await deshabilitado(siguiente)) break;
      await cambiarYEsperar(page, () => siguiente.click(), { limite: 5000 });
    }
  }
  throw errorObservacion('OBSERVACION_NO_ENCONTRADA', 'La observación no está en el portal o la cambiaron.');
}

// Elige en un <select> del formulario la opción de `valor` (sin importar mayúsculas ni tildes)
async function elegir(page, clave, valor, nombre) {
  const opcion = elegirOpcion(await opcionesDe(page, SELECTORES[clave]), valor);
  if (opcion === null) throw errorObservacion('PORTAL_RECHAZO', `El portal no tiene "${valor}" en ${nombre}.`);
  await page.locator(SELECTORES[clave]).first().selectOption(opcion);
}

// Curso y alumno: primero el curso que tiene guardado la app; si no está ahí, los demás cursos
async function elegirAlumno(page, { rut, curso }) {
  const cursos = await opcionesDe(page, SELECTORES.curso);
  if (!cursos.length) throw estructura('El portal cambió y no se encontró el curso en el formulario.');
  const primero = curso ? elegirOpcion(cursos, curso, normalizarCurso) : null;
  const orden = [primero, ...cursos.map((c) => c.valor).filter((v) => v !== primero)].filter((v) => v !== null);
  for (const valorCurso of orden) {
    await page.locator(SELECTORES.curso).first().selectOption(valorCurso);
    const alumno = elegirOpcion(await opcionesDe(page, SELECTORES.alumno), rut, rutComparable);
    if (alumno !== null) {
      await page.locator(SELECTORES.alumno).first().selectOption(alumno);
      return;
    }
  }
  throw errorObservacion('ALUMNO_NO_EN_PORTAL', 'El alumno no aparece en ningún curso del portal.');
}

// Cierra el formulario sin guardar (tras un error): si quedara abierto, tapa el menú del portal
async function cerrarDialogo(page) {
  try {
    const dialogo = page.locator(SELECTORES.dialogo).first();
    if (!(await dialogo.isVisible())) return;
    const cancelar = page.locator(SELECTORES.cancelar).first();
    if (await cancelar.isVisible()) await cancelar.click({ timeout: 2000 });
    else await page.keyboard.press('Escape');
    await dialogo.waitFor({ state: 'hidden', timeout: 2000 });
  } catch { /* el navegador se cierra al terminar la tarea */ }
}

// Llena el formulario abierto. Al editar no se cambia el alumno ni quién la ingresó.
async function llenarFormulario(page, datos, { nueva }) {
  const campo = (clave) => page.locator(SELECTORES[clave]).first();
  try {
    await campo('dialogo').waitFor({ state: 'visible', timeout: TIMEOUT });
    if (nueva) {
      await elegirAlumno(page, datos);
      if (datos.ingresadaPor && await campo('ingresadaPor').count()) await campo('ingresadaPor').fill(datos.ingresadaPor);
    }
    await campo('fecha').fill(datos.fecha);
    await campo('asignatura').fill(datos.asignatura);
    await elegir(page, 'tipo', datos.tipo, 'el tipo de observación');
    await elegir(page, 'etapa', datos.etapa, 'la etapa');
    await campo('revisado').setChecked(Boolean(datos.revisado));
    await campo('texto').fill(datos.texto);
  } catch (error) {
    await cerrarDialogo(page);
    throw error.code ? error : estructura('El portal cambió y no se encontró el formulario de observaciones.', error);
  }
}

// Guarda el formulario: listo cuando el diálogo se cierra; si muestra un error, PORTAL_RECHAZO con
// su mensaje. Si no pasa nada, PORTAL_SIN_RESPUESTA (no se sabe si guardó: la ruta lo comprueba).
async function enviar(page) {
  try {
    await page.locator(SELECTORES.guardar).first().click({ timeout: TIMEOUT });
  } catch (error) {
    throw estructura('El portal cambió y no se encontró el botón para guardar la observación.', error);
  }
  const inicio = Date.now();
  while (Date.now() - inicio < TIMEOUT_GUARDAR) {
    if (!(await page.locator(SELECTORES.dialogo).first().isVisible().catch(() => false))) return;
    const error = page.locator(SELECTORES.error).first();
    if (await error.isVisible().catch(() => false)) {
      const mensaje = (await error.innerText().catch(() => '')).trim();
      await cerrarDialogo(page);
      throw errorObservacion('PORTAL_RECHAZO', mensaje || 'El portal no aceptó la observación.');
    }
    await page.waitForTimeout(100);
  }
  throw errorObservacion('PORTAL_SIN_RESPUESTA', 'El portal no respondió al guardar la observación.');
}

/** Ingresa una observación nueva. datos: { rut, curso, fecha, ingresadaPor, asignatura, tipo, etapa, revisado, texto } */
async function ingresarObservacion(page, datos) {
  await abrirVentana(page);
  try {
    await page.locator(SELECTORES.nueva).first().click({ timeout: TIMEOUT });
  } catch (error) {
    throw estructura('El portal cambió y no se encontró el botón "Ingresar nueva observación".', error);
  }
  await llenarFormulario(page, datos, { nueva: true });
  await enviar(page);
}

/** Edita la observación `original` ({ rut, fecha, fecha_ingreso, texto }) con los `datos` nuevos. */
async function editarObservacion(page, original, datos) {
  const fila = await ubicarFila(page, original);
  try {
    await fila.locator(SELECTORES.editar).first().click({ timeout: TIMEOUT });
  } catch (error) {
    throw estructura('El portal cambió y no se encontró el botón para editar la observación.', error);
  }
  await llenarFormulario(page, datos, { nueva: false });
  await enviar(page);
}

/** Elimina la observación `original`: acepta el confirm() del portal; un alert() después es un error. */
async function eliminarObservacion(page, original) {
  const fila = await ubicarFila(page, original);
  const avisos = [];
  let confirmado = false;
  // Playwright descarta los diálogos si nadie los atiende: el confirm se acepta a mano
  const alDialogo = async (dialogo) => {
    if (!confirmado && dialogo.type() === 'confirm') {
      confirmado = true;
      await dialogo.accept().catch(() => {});
    } else {
      avisos.push(dialogo.message());
      await dialogo.dismiss().catch(() => {});
    }
  };
  page.on('dialog', alDialogo);
  try {
    await marcarTabla(page, SELECTORES.contenido);
    try {
      await fila.locator(SELECTORES.eliminar).first().click({ timeout: TIMEOUT });
    } catch (error) {
      throw estructura('El portal cambió y no se encontró el botón para eliminar la observación.', error);
    }
    const inicio = Date.now();
    while (Date.now() - inicio < TIMEOUT_GUARDAR) {
      if (avisos.length) throw errorObservacion('PORTAL_RECHAZO', avisos[0] || 'El portal no eliminó la observación.');
      if (await redibujada(page, SELECTORES.contenido)) return;
      await page.waitForTimeout(100);
    }
    throw errorObservacion('PORTAL_SIN_RESPUESTA', 'El portal no respondió al eliminar la observación.');
  } finally {
    page.off('dialog', alDialogo);
  }
}

/** Relee las observaciones de un alumno ({ headers, filas, totalDeclarado }, para parsearObservaciones). */
async function leerObservacionesAlumno(page, rut) {
  await abrirVentana(page);
  await filtrarPorAlumno(page, rut);
  const totalDeclarado = await leerTotal(page);
  if (!totalDeclarado) return { headers: [], filas: [], totalDeclarado: 0 };
  await page.locator(SELECTORES.tabla).first().waitFor({ timeout: TIMEOUT });
  const { headers, filas } = await leerTablaPaginada(page, {
    tabla: SELECTORES.tabla, siguiente: SELECTORES.siguiente, total: totalDeclarado,
  });
  return { headers, filas, totalDeclarado };
}

module.exports = {
  ingresarObservacion, editarObservacion, eliminarObservacion, leerObservacionesAlumno, elegirOpcion, SELECTORES,
};
