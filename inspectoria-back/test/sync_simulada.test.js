// Sincronización completa (routes/sync.js → sincronizarCompleta) contra un portal SIMULADO:
// se reemplazan los extractores de Playwright por funciones falsas que devuelven Excel reales
// (generados con xlsx). Cubre el año completo, el avance que ve la barra y la fase 2 del inicio
// (rango con soloFaltantes: solo los meses que faltan, sin atrasos).
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const xlsx = require('xlsx');

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CURSOS = ['7°A', '7°B', '8°A'];
const ANIO = new Date().getFullYear();
const MES_ACTUAL = new Date().getMonth();

// Excel mensual como el del portal: A2 con curso/mes y una tabla con un alumno
function excelMensual(curso, mesNombre) {
  const filas = [
    ['Asistencia mensual'],
    [`Curso ${curso} · ${mesNombre} ${ANIO} · Etapa: Cerrada`],
    ['Alumno', 'RUT', 'M 10', 'Presentes', 'Ausentes'],
    [`Prueba ${curso.replace(/\W/g, '')}, Ana`, `1${CURSOS.indexOf(curso)}.111.111-1`, '●', 1, 0],
  ];
  const wb = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(filas), 'Hoja1');
  return xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

// Lo que pidió la sincronización al portal simulado
const pedidos = { asistencia: [], atrasos: 0 };

function simular(ruta, exportaciones) {
  const archivo = require.resolve(path.join('..', 'src', 'extractores', ruta));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
}

simular('sesion_portal', { abrirSesion: async () => ({ page: {}, cerrar: async () => {} }) });
simular('extraer_cursos', { extraerCursos: async () => CURSOS });
simular('extraer_asistencia', {
  descargarAsistencia: async (page, curso, mesNombre) => {
    pedidos.asistencia.push(`${curso} ${mesNombre}`);
    return excelMensual(curso, mesNombre);
  },
});
simular('extraer_atrasos', {
  extraerTablaAtrasos: async () => {
    pedidos.atrasos += 1;
    return {
      headers: ['Fecha', 'Alumno', 'RUT', 'Curso', 'Hora de llegada', 'Justificado'],
      filas: [],
      totalDeclarado: 0,
    };
  },
});
simular('extraer_asistencia_clase', { extraerAsistenciaClaseDia: async () => ({ tablas: [], errores: [] }) });

const tareas = require('../src/services/tareas_sync');
const { sincronizarCompleta } = require('../src/routes/sync');
const { abrirDb } = require('../src/services/asistencia');

const CREDENCIALES = { usuario: 'inspector', pass: 'clave', urlPortal: 'http://portal.invalid' };

function reiniciar() {
  pedidos.asistencia = [];
  pedidos.atrasos = 0;
}

test('año completo: descarga cada curso y mes, informa el avance y guarda todos los cursos', async () => {
  reiniciar();
  const detalles = [];
  const original = tareas.actualizarDetalle;
  tareas.actualizarDetalle = (texto) => detalles.push(texto);
  try {
    const { estado, datos } = await sincronizarCompleta({ ...CREDENCIALES, periodo: 'anio' });
    assert.equal(estado, 200, JSON.stringify(datos));
    assert.equal(datos.cursosProcesados, CURSOS.length);
    assert.deepEqual(datos.advertencias, []);
    const meses = datos.meses.length;
    assert.equal(pedidos.asistencia.length, CURSOS.length * meses);
    assert.equal(pedidos.atrasos, CURSOS.length);
    // El avance llega hasta el total: cursos × meses + atrasos de cada curso
    const total = CURSOS.length * (meses + 1);
    assert.equal(detalles.length, total);
    assert.equal(detalles.at(-1), `Descargando del portal: ${total} de ${total}…`);
  } finally {
    tareas.actualizarDetalle = original;
  }

  const db = abrirDb();
  const cursos = db.prepare('SELECT nombre FROM curso ORDER BY nombre').all().map((fila) => fila.nombre);
  db.close();
  assert.deepEqual(cursos, [...CURSOS].sort());
});

test('fase 2 (rango + soloFaltantes): solo baja los meses que faltan y no relee atrasos', async (t) => {
  // Necesita al menos un mes entre marzo y el mes actual−2 (de mayo en adelante)
  if (MES_ACTUAL < 4) return t.skip('antes de mayo no hay meses que completar');
  // Se borra un mes ya guardado (marzo) para que sea el único faltante del rango
  const db = abrirDb();
  db.prepare("DELETE FROM asistencia WHERE substr(fecha, 1, 7) = ?").run(`${ANIO}-03`);
  db.close();

  reiniciar();
  const ultimo = new Date(ANIO, MES_ACTUAL - 1, 0).getDate(); // último día del mes actual−2
  const hasta = `${ANIO}-${String(MES_ACTUAL - 1).padStart(2, '0')}-${ultimo}`;
  const { estado, datos } = await sincronizarCompleta({
    ...CREDENCIALES, desde: `${ANIO}-03-01`, hasta, soloFaltantes: true,
  });
  assert.equal(estado, 200, JSON.stringify(datos));
  assert.deepEqual(datos.meses, ['Marzo']);
  assert.deepEqual(pedidos.asistencia.sort(), CURSOS.map((curso) => `${curso} Marzo`).sort());
  assert.equal(pedidos.atrasos, 0);
});

test('fase 2 sin meses pendientes: no abre el portal', async (t) => {
  if (MES_ACTUAL < 4) return t.skip('antes de mayo no hay meses que completar');
  reiniciar();
  const { estado, datos } = await sincronizarCompleta({
    ...CREDENCIALES, desde: `${ANIO}-03-01`, hasta: `${ANIO}-03-31`, soloFaltantes: true,
  });
  assert.equal(estado, 200);
  assert.deepEqual(datos.meses, []);
  assert.equal(pedidos.asistencia.length, 0);
});
