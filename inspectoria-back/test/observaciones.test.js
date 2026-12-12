// Observaciones del libro de clases: parser de la tabla del portal, guardado y limpieza al cerrar.
// Datos inventados.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsearObservaciones, guardarObservaciones } = require('../src/services/observaciones');
const { abrirDb } = require('../src/services/asistencia');
const { borrarDatosSincronizados } = require('../src/services/limpieza');
const { detectarAlertas } = require('../src/services/alertas');

const HEADERS = ['Alumno ▼', 'Curso', 'Fecha\nobservación', 'Fecha ingreso', 'Ingresada por', 'Asignatura',
  'Tipo observación', 'Observación', 'Etapa', 'Revisado', 'Acción'];
const fila = (cambios = {}) => {
  const base = {
    alumno: 'PÉREZ SOTO, ANA MARÍA\n12.345.678-5', curso: '1°M B', fecha: '01-12-2026',
    ingreso: '11-12-2026 9:21:49', autor: 'PAULA ANDREA SALAZAR VIDAL', asignatura: 'Artes Visuales',
    tipo: 'OBSERVACIÓN GENERAL', texto: '  Trabaja   bien en clases ', etapa: 'Ingreso', revisado: 'no',
  };
  return Object.values({ ...base, ...cambios }).concat('');
};

test('parsea la tabla del portal y normaliza sus datos', () => {
  const [o] = parsearObservaciones({ headers: HEADERS, filas: [fila()], totalDeclarado: 1 });
  assert.equal(o.rut, '12345678-5');
  assert.equal(o.apellidos, 'PÉREZ SOTO');
  assert.equal(o.nombres, 'ANA MARÍA');
  assert.equal(o.fecha, '2026-12-01');
  assert.equal(o.fecha_ingreso, '2026-12-11 09:21:49');
  assert.equal(o.ingresada_por, 'Paula Andrea Salazar Vidal');
  assert.equal(o.tipo, 'Observación general');
  assert.equal(o.texto, 'Trabaja bien en clases');
  assert.equal(o.revisado, 0);
});

test('acepta fechas con barra y el checkbox marcado', () => {
  const [o] = parsearObservaciones({
    headers: HEADERS, filas: [fila({ fecha: '05/11/2026', ingreso: '05/11/2026', revisado: 'si' })],
  });
  assert.equal(o.fecha, '2026-11-05');
  assert.equal(o.fecha_ingreso, '2026-11-05');
  assert.equal(o.revisado, 1);
});

test('sin observaciones en el portal no hay tabla y no es un error', () => {
  assert.deepEqual(parsearObservaciones({ headers: [], filas: [], totalDeclarado: 0 }), []);
});

test('falla si falta una columna, si el total no coincide o si la fila no trae RUT', () => {
  assert.throws(() => parsearObservaciones({ headers: HEADERS.filter((h) => h !== 'Etapa'), filas: [] }),
    /Columnas no encontradas en Observaciones: etapa/);
  assert.throws(() => parsearObservaciones({ headers: HEADERS, filas: [fila()], totalDeclarado: 2 }),
    /declara 2 observaciones/);
  assert.throws(() => parsearObservaciones({ headers: HEADERS, filas: [fila({ alumno: 'SIN RUT' })] }),
    /RUT no encontrado/);
});

test('alerta de anotaciones: 3 negativas del período = media, 5 = alta; positivas y fuera del período no cuentan', () => {
  const db = abrirDb();
  const base = {
    nombres: 'Ana', apellidos: 'Prueba', curso: '7°A', fecha_ingreso: null, ingresada_por: 'Docente',
    asignatura: 'Matemática', texto: 'Texto', etapa: 'Ingreso', revisado: 0,
  };
  const varias = (rut, tipo, fechas) => fechas.map((fecha) => ({ ...base, rut, tipo, fecha }));
  guardarObservaciones(db, [
    ...varias('11111111-1', 'Anotación negativa', ['2026-11-03', '2026-11-10', '2026-11-17']),
    ...varias('22222222-2', 'Anotación negativa', ['2026-11-02', '2026-11-04', '2026-11-06', '2026-11-09', '2026-11-11']),
    ...varias('33333333-3', 'Anotación negativa', ['2026-11-05', '2026-11-12', '2026-10-20']),
    ...varias('44444444-4', 'Anotación positiva', ['2026-11-05', '2026-11-12', '2026-11-19']),
  ]);
  const { alertas } = detectarAlertas(db, { desde: '2026-11-01', hasta: '2026-11-30' });
  db.close();
  const anotaciones = alertas.filter((a) => a.tipo === 'anotaciones');
  assert.deepEqual(anotaciones.map((a) => [a.rut, a.prioridad]).sort(),
    [['11111111-1', 'media'], ['22222222-2', 'alta']]);
  const media = anotaciones.find((a) => a.rut === '11111111-1');
  assert.equal(media.titulo, '3 anotaciones negativas');
  assert.equal(media.detalle, 'Asignaturas: Matemática (3). La última, el 17-11-2026.');
  assert.equal(media.clave, '11111111-1:anotaciones');
});

test('guardar reemplaza todas las observaciones y la limpieza al cerrar las borra', () => {
  const db = abrirDb();
  const lista = (texto) => parsearObservaciones({ headers: HEADERS, filas: [fila({ texto })] });
  assert.equal(guardarObservaciones(db, lista('Primera')), 1);
  assert.equal(guardarObservaciones(db, lista('Segunda')), 1);
  assert.deepEqual(db.prepare('SELECT texto FROM observacion').pluck().all(), ['Segunda']);
  const anio = db.prepare("SELECT anio FROM matricula WHERE rut_alumno = '12345678-5'").pluck().get();
  assert.equal(anio, 2026);

  borrarDatosSincronizados(db);
  assert.equal(db.prepare('SELECT COUNT(*) FROM observacion').pluck().get(), 0);
  db.close();
});
