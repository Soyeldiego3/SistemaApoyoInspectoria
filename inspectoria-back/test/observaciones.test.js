// Observaciones del libro de clases: parser de la tabla del portal, guardado y limpieza al cerrar.
// Datos inventados.
require('./entorno');
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parsearObservaciones, guardarObservaciones, guardarObservacionesAlumno, obtenerObservacion, cursoDeAlumno,
  coincideObservacion, validarObservacion, TIPOS, ETAPAS,
} = require('../src/services/observaciones');
const { elegirOpcion } = require('../src/extractores/observacion_portal');
const { normalizarRut, normalizarCurso } = require('../src/services/asistencia');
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

// ---- Ingresar / editar en el portal: validación, guardado por alumno y búsqueda de la fila ----
const HOY = '2026-12-11'; // viernes
const valida = (cambios = {}) => ({
  fecha: '2026-12-09', ingresadaPor: 'Inspector', asignatura: 'Matemática', tipo: 'Anotación negativa',
  etapa: 'Ingreso', revisado: false, texto: 'Usa el celular en clases.', ...cambios,
});
const motivo = (cambios, opciones = {}) => {
  try {
    validarObservacion(valida(cambios), { hoy: HOY, ...opciones });
    return null;
  } catch (error) {
    assert.equal(error.status, 400);
    return error.message;
  }
};

test('validarObservacion: limpia y acepta el tipo y la etapa como los muestra el portal', () => {
  const datos = validarObservacion(valida({
    tipo: 'ANOTACIÓN NEGATIVA', etapa: 'en seguimiento', asignatura: '  Matemática ', texto: ' Texto \r\n con salto ',
    revisado: true,
  }), { hoy: HOY });
  assert.deepEqual(datos, {
    fecha: '2026-12-09', asignatura: 'Matemática', tipo: 'Anotación negativa', etapa: 'En seguimiento', revisado: true,
    texto: 'Texto \n con salto', ingresadaPor: 'Inspector',
  });
  // La etapa es Ingreso si no viene; al editar no se pide ni se devuelve quién la ingresó
  assert.equal(validarObservacion(valida({ etapa: undefined }), { hoy: HOY }).etapa, 'Ingreso');
  const edicion = validarObservacion(valida({ ingresadaPor: undefined }), { hoy: HOY, nueva: false });
  assert.equal('ingresadaPor' in edicion, false);
  // revisado solo es true si viene true (no "si", 1…)
  assert.equal(validarObservacion(valida({ revisado: 'si' }), { hoy: HOY }).revisado, false);
  assert.equal(TIPOS.length, 6);
  assert.deepEqual(ETAPAS, ['Ingreso', 'En seguimiento', 'Cerrada']);
});

test('validarObservacion: la fecha debe ser un día de clases que ya ocurrió', () => {
  assert.match(motivo({ fecha: '2026-12-12' }), /no es un día de clases: es sábado/);
  assert.match(motivo({ fecha: '2026-12-08' }), /es feriado \(Inmaculada Concepción\)/);
  assert.match(motivo({ fecha: '2026-07-01' }), /no es un día de clases: está en vacaciones/);
  assert.match(motivo({ fecha: '2026-12-14' }), /todavía no ocurre/);
  assert.match(motivo({ fecha: '2026-02-30' }), /no es válida/);
  assert.match(motivo({ fecha: '09-12-2026' }), /no es válida/);
});

test('validarObservacion: tipo, etapa y campos obligatorios con su largo máximo', () => {
  assert.match(motivo({ tipo: 'Felicitación' }), /Tipo de observación no válido/);
  assert.match(motivo({ etapa: 'Archivada' }), /Etapa no válida/);
  assert.match(motivo({ asignatura: '   ' }), /Falta la asignatura/);
  assert.match(motivo({ texto: '' }), /Falta el texto de la observación/);
  assert.match(motivo({ ingresadaPor: '' }), /Falta el nombre de quien la ingresa/);
  assert.equal(motivo({ ingresadaPor: '' }, { nueva: false }), null);
  assert.match(motivo({ texto: 'x'.repeat(4001) }), /máximo 4000/);
  assert.match(motivo({ asignatura: 'x'.repeat(121) }), /máximo 120/);
  assert.equal(motivo({ texto: 'x'.repeat(4000) }), null);
});

test('guardarObservacionesAlumno reemplaza solo las del alumno; obtenerObservacion trae su RUT y curso', () => {
  const db = abrirDb();
  const base = {
    nombres: 'Ana', apellidos: 'Prueba', curso: '7°A', fecha: '2026-12-01', fecha_ingreso: '2026-12-01 10:00:00',
    ingresada_por: 'Docente', asignatura: 'Matemática', tipo: 'Observación general', etapa: 'Ingreso', revisado: 0,
  };
  guardarObservaciones(db, [
    { ...base, rut: '11111111-1', texto: 'De Ana' },
    { ...base, rut: '22222222-2', nombres: 'Beto', curso: '8°B', texto: 'De Beto' },
  ]);
  // La lista releída del portal puede traer filas de otro alumno (el buscador también busca en el texto)
  guardarObservacionesAlumno(db, '11.111.111-1', [
    { ...base, rut: '11111111-1', texto: 'Ana 1' },
    { ...base, rut: '11111111-1', texto: 'Ana 2', fecha_ingreso: '2026-12-02 11:00:00' },
    { ...base, rut: '22222222-2', curso: '8°B', texto: 'No es de Ana' },
  ]);
  const textos = db.prepare(`SELECT m.rut_alumno, o.texto FROM observacion o
    JOIN matricula m ON m.id_matricula = o.id_matricula ORDER BY o.texto`).all();
  assert.deepEqual(textos.map((t) => `${t.rut_alumno} ${t.texto}`),
    ['11111111-1 Ana 1', '11111111-1 Ana 2', '22222222-2 De Beto']);

  const id = db.prepare("SELECT id_observacion FROM observacion WHERE texto = 'Ana 2'").pluck().get();
  const o = obtenerObservacion(db, id);
  assert.equal(o.rut, '11111111-1');
  assert.equal(o.curso, '7°A');
  assert.equal(o.fecha_ingreso, '2026-12-02 11:00:00');
  assert.equal(obtenerObservacion(db, 999999), null);
  assert.equal(cursoDeAlumno(db, '22.222.222-2'), '8°B');
  assert.equal(cursoDeAlumno(db, '33333333-3'), null);

  // Sin filas: el alumno queda sin observaciones
  guardarObservacionesAlumno(db, '11111111-1', []);
  assert.equal(db.prepare("SELECT COUNT(*) FROM observacion WHERE texto LIKE 'Ana%'").pluck().get(), 0);
  db.prepare('DELETE FROM observacion').run();
  db.close();
});

test('coincideObservacion: misma observación aunque cambien espacios o el formato del RUT; no si cambió el texto', () => {
  const original = { rut: '12345678-k', fecha: '2026-12-01', fecha_ingreso: '2026-12-11 09:21:49', texto: 'Trabaja bien' };
  const fila = { rut: '12.345.678-K', fecha: '2026-12-01', fecha_ingreso: '2026-12-11 09:21:49', texto: ' Trabaja   bien ' };
  assert.equal(coincideObservacion(fila, original), true);
  assert.equal(coincideObservacion({ ...fila, texto: 'Trabaja bien.' }, original), false);
  assert.equal(coincideObservacion({ ...fila, fecha_ingreso: '2026-12-11 09:21:50' }, original), false);
  assert.equal(coincideObservacion({ ...fila, fecha: '2026-12-02' }, original), false);
  assert.equal(coincideObservacion({ ...fila, rut: '11111111-1' }, original), false);
  // Sin fecha de ingreso (una recién ingresada) basta con RUT, fecha y texto
  assert.equal(coincideObservacion(fila, { ...original, fecha_ingreso: undefined }), true);
  assert.equal(coincideObservacion(null, original), false);
});

test('elegirOpcion: elige en los select del portal sin importar mayúsculas, tildes ni el formato', () => {
  const tipos = ['ANOTACIÓN NEGATIVA', 'OBSERVACIÓN GENERAL'].map((t) => ({ valor: t, texto: t }));
  assert.equal(elegirOpcion(tipos, 'Observación general'), 'OBSERVACIÓN GENERAL');
  assert.equal(elegirOpcion(tipos, 'Felicitación'), null);
  assert.equal(elegirOpcion(tipos, ''), null);
  // Alumno: el value es el RUT con puntos y el texto, el nombre
  const alumnos = [{ valor: '23.670.846-2', texto: 'Núñez Guzmán, Renata' }, { valor: '9.123.456-K', texto: 'Soto, Ana' }];
  const rut = (r) => normalizarRut(r).toUpperCase();
  assert.equal(elegirOpcion(alumnos, '23670846-2', rut), '23.670.846-2');
  assert.equal(elegirOpcion(alumnos, '9123456-k', rut), '9.123.456-K');
  assert.equal(elegirOpcion([{ valor: '1°M A', texto: '1°M A' }], '1°M  A', normalizarCurso), '1°M A');
});
