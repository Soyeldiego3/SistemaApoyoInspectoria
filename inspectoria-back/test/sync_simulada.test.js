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
const pedidos = { asistencia: [], atrasos: 0, clase: [], sesiones: 0 };
// Lo que devuelve la ventana Observaciones simulada; un Error hace fallar la extracción
let respuestaObservaciones;
const OBSERVACIONES = {
  headers: ['Alumno', 'Curso', 'Fecha observación', 'Fecha ingreso', 'Ingresada por', 'Asignatura',
    'Tipo observación', 'Observación', 'Etapa', 'Revisado', 'Acción'],
  filas: [['Prueba 7A, Ana 10.111.111-1', '7°A', '01-12-2026', '01-12-2026 10:00:00', 'DOCENTE FICTICIO',
    'Matemática', 'OBSERVACIÓN GENERAL', 'Texto de prueba', 'Ingreso', 'no', '']],
  totalDeclarado: 1,
};

function simular(ruta, exportaciones) {
  const archivo = require.resolve(path.join('..', 'src', 'extractores', ruta));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
}

simular('sesion_portal', {
  abrirSesion: async () => {
    pedidos.sesiones += 1;
    return { page: {}, cerrar: async () => {} };
  },
});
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
simular('extraer_asistencia_clase', {
  extraerAsistenciaClaseDia: async (page, { fecha }) => {
    pedidos.clase.push(fecha);
    return { tablas: [], errores: [] };
  },
});

simular('extraer_observaciones', {
  extraerObservaciones: async (page, { alAvanzar }) => {
    alAvanzar(1);
    if (respuestaObservaciones instanceof Error) throw respuestaObservaciones;
    return respuestaObservaciones;
  },
});

const tareas = require('../src/services/tareas_sync');
const { sincronizarCompleta, traerAsistenciaClase, fechasClaseFaltantes } = require('../src/routes/sync');
const { abrirDb, guardar } = require('../src/services/asistencia');

const CREDENCIALES = { usuario: 'inspector', pass: 'clave', urlPortal: 'http://portal.invalid' };

function reiniciar() {
  pedidos.asistencia = [];
  pedidos.atrasos = 0;
  pedidos.clase = [];
  pedidos.sesiones = 0;
  respuestaObservaciones = OBSERVACIONES;
}

const observacionesGuardadas = () => {
  const db = abrirDb();
  const filas = db.prepare('SELECT tipo, texto, ingresada_por FROM observacion').all();
  db.close();
  return filas;
};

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
    const descargas = detalles.filter((d) => d.startsWith('Descargando'));
    assert.equal(descargas.length, total);
    assert.equal(descargas.at(-1), `Descargando del portal: ${total} de ${total}…`);
    assert.equal(detalles.at(-1), 'Leyendo observaciones: página 1…');
    assert.equal(datos.filasObservaciones, 1);
  } finally {
    tareas.actualizarDetalle = original;
  }

  const db = abrirDb();
  const cursos = db.prepare('SELECT nombre FROM curso ORDER BY nombre').all().map((fila) => fila.nombre);
  db.close();
  assert.deepEqual(cursos, [...CURSOS].sort());
  assert.deepEqual(observacionesGuardadas(), [
    { tipo: 'Observación general', texto: 'Texto de prueba', ingresada_por: 'Docente Ficticio' },
  ]);
});

test('si fallan las observaciones: avisa, sigue y conserva las guardadas', async () => {
  reiniciar();
  respuestaObservaciones = new Error('selector no encontrado');
  const { estado, datos } = await sincronizarCompleta(CREDENCIALES);
  assert.equal(estado, 200, JSON.stringify(datos));
  assert.ok(datos.advertencias.includes('No se pudieron traer las observaciones.'));
  assert.equal(datos.filasObservaciones, 0);
  assert.equal(observacionesGuardadas().length, 1);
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

test('asistencia por clase de una semana: una sesión y solo los días que faltan', async () => {
  // Semana del lunes 24 al viernes 28 de agosto de 2026; el miércoles ya está guardado
  const db = abrirDb();
  guardar(db, {
    curso: '7°A', anio: 2026, mes: 8,
    alumnos: [{ rut: '11111111-1', nombres: 'Ana', apellidos: 'Prueba', registros: [{ fecha: '2026-08-26', estado: 'P' }] }],
  });
  const idMat = db.prepare("SELECT id_matricula FROM matricula WHERE rut_alumno = '11111111-1'").pluck().get();
  db.prepare("INSERT INTO asistencia_clase (id_matricula, fecha, hora_inicio, hora_fin, estado) VALUES (?, '2026-08-26', '08:00', '08:45', 'P')").run(idMat);
  db.close();

  const faltan = fechasClaseFaltantes('2026-08-24', '2026-08-30');
  assert.deepEqual(faltan, ['2026-08-24', '2026-08-25', '2026-08-27', '2026-08-28']);

  reiniciar();
  const detalles = [];
  const original = tareas.actualizarDetalle;
  tareas.actualizarDetalle = (texto) => detalles.push(texto);
  try {
    const { estado, datos } = await traerAsistenciaClase(CREDENCIALES, faltan);
    assert.equal(estado, 200, JSON.stringify(datos));
    assert.deepEqual(datos.fechas, faltan);
  } finally {
    tareas.actualizarDetalle = original;
  }
  assert.equal(pedidos.sesiones, 1);
  assert.deepEqual(pedidos.clase, faltan);
  assert.equal(detalles.at(-1), 'Asistencia por clase: día 4 de 4…');

  // Sin días pendientes no se abre el portal
  reiniciar();
  const { estado } = await traerAsistenciaClase(CREDENCIALES, []);
  assert.equal(estado, 200);
  assert.equal(pedidos.sesiones, 0);
});
