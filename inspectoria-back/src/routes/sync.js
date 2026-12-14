const express = require('express');
const dbReadOnly = require('../db/conexion');
const { abrirSesion } = require('../extractores/sesion_portal');
const { descargarAsistencia } = require('../extractores/extraer_asistencia');
const { extraerTablaAtrasos } = require('../extractores/extraer_atrasos');
const { extraerCursos } = require('../extractores/extraer_cursos');
const { extraerAsistenciaClaseDia } = require('../extractores/extraer_asistencia_clase');
const { extraerObservaciones } = require('../extractores/extraer_observaciones');
const {
  parsearAsistencia, abrirDb, guardar, transaccion, normalizarRut,
} = require('../services/asistencia');
const { parsearAtrasos, guardarAtrasos } = require('../services/atrasos');
const { parsearAsistenciaClase, guardarAsistenciaClase } = require('../services/asistencia_clase');
const {
  ingresarObservacion, editarObservacion, eliminarObservacion, leerObservacionesAlumno,
} = require('../extractores/observacion_portal');
const {
  parsearObservaciones, guardarObservaciones, guardarObservacionesAlumno, obtenerObservacion, cursoDeAlumno,
  coincideObservacion, validarObservacion, ErrorObservacion,
} = require('../services/observaciones');
const credencialesPortal = require('../services/credenciales_portal');
const configuracion = require('../services/configuracion');
const tareas = require('../services/tareas_sync');
const { esDelPc } = require('../services/red');
const auditoriaSistema = require('../services/auditoria_sistema');
const { conReintentos } = require('../services/reintentos');
const { diasDeClase } = require('../services/feriados');
const { semestresDelAnio } = require('../services/calendario_escolar');

const router = express.Router();
const URL_PORTAL_CONFIGURADA = process.env.PORTAL_URL;

// Desde el teléfono solo se usan las credenciales guardadas en el PC
router.use((req, res, next) => {
  if (req.body && !esDelPc(req)) {
    for (const clave of ['usuario', 'pass', 'urlPortal', 'recordar', 'enMemoria']) delete req.body[clave];
  }
  next();
});
let dbWritable;
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function obtenerDbWritable() {
  if (!dbWritable) dbWritable = abrirDb();
  return dbWritable;
}

const INICIO_ANIO_ESCOLAR = 2; // marzo (índice 0-based)
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

// Meses (YYYY-MM) que ya tienen asistencia guardada
function mesesConDatos(db) {
  return new Set(db.prepare('SELECT DISTINCT substr(fecha, 1, 7) AS mes FROM asistencia').all().map((fila) => fila.mes));
}

// Decide qué meses descargar (índices 0-based del año en curso).
// - por defecto: el mes anterior y el actual (sin pasar de marzo). El resto del año solo se
//   descarga a pedido (periodo 'anio' en Ajustes, o desde/hasta en Auditoría).
// - periodo 'anio': de marzo al mes actual, todos (fuerza volver a descargarlos)
// - periodo 'semestre': igual, pero desde el mes en que empezó el semestre actual (Ajustes → Año
//   escolar; en el 1.er semestre o en las vacaciones de invierno, desde marzo)
// - desde/hasta: los meses del rango dentro de marzo..mes actual; con soloFaltantes
//   se omiten los que ya tienen asistencia guardada
function calcularMeses(db, { periodo, desde, hasta, soloFaltantes }, ahora = new Date()) {
  const anio = ahora.getFullYear();
  const actual = ahora.getMonth();
  const advertencias = [];
  const rango = (inicio, fin) => {
    const lista = [];
    for (let m = inicio; m <= fin; m += 1) lista.push(m);
    return lista;
  };

  if (FECHA_ISO.test(desde || '') && FECHA_ISO.test(hasta || '')) {
    const [anioDesde, mesDesde] = desde.split('-').map(Number);
    const [anioHasta, mesHasta] = hasta.split('-').map(Number);
    let inicio = anioDesde < anio ? 0 : mesDesde - 1;
    let fin = anioHasta > anio ? 11 : mesHasta - 1;
    if (anioDesde < anio || inicio < INICIO_ANIO_ESCOLAR) {
      advertencias.push('El portal solo entrega el año escolar en curso (desde marzo).');
      inicio = Math.max(inicio, INICIO_ANIO_ESCOLAR);
    }
    if (anioHasta > anio || fin > actual) fin = actual;
    let meses = inicio <= fin && anioHasta >= anio ? rango(inicio, fin) : [];
    if (soloFaltantes && meses.length) {
      const conDatos = mesesConDatos(db);
      meses = meses.filter((m) => !conDatos.has(`${anio}-${String(m + 1).padStart(2, '0')}`));
    }
    return { modo: 'rango', meses, advertencias };
  }

  if (periodo === 'anio' && actual > INICIO_ANIO_ESCOLAR) {
    return { modo: 'anio', meses: rango(INICIO_ANIO_ESCOLAR, actual), advertencias };
  }
  if (periodo === 'semestre' && actual > INICIO_ANIO_ESCOLAR) {
    const hoy = `${anio}-${String(actual + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`;
    const segundo = semestresDelAnio(anio)[1];
    const inicio = hoy >= segundo.desde ? Number(segundo.desde.slice(5, 7)) - 1 : INICIO_ANIO_ESCOLAR;
    return { modo: 'semestre', meses: rango(Math.min(inicio, actual), actual), advertencias };
  }
  // Antes de marzo no hay año escolar: solo el mes actual (como siempre)
  if (actual <= INICIO_ANIO_ESCOLAR) return { modo: 'normal', meses: [actual], advertencias };
  // Por defecto: el mes anterior y el actual (sin pasar de marzo). El resto del año solo a pedido.
  return { modo: 'normal', meses: rango(Math.max(INICIO_ANIO_ESCOLAR, actual - 1), actual), advertencias };
}

// Fecha local del PC en YYYY-MM-DD
function fechaLocal(fecha = new Date()) {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
}

function registrarEjecucion(exitosa) {
  obtenerDbWritable().prepare(`
    INSERT INTO sync_ejecucion (fecha, exitosa)
    VALUES (?, ?)
  `).run(fechaLocal(), exitosa ? 1 : 0);
}

// Parsea lo extraído de "Asistencia por clase". Lo que no se puede leer pasa a advertencias
// en vez de tumbar el resto. Entrada: { tablas, errores } de extraerAsistenciaClaseDia().
function parsearTablasClase({ tablas, errores }) {
  const advertencias = errores.map(({ curso, mensaje }) => {
    console.error(`Asistencia por clase, ${curso}:`, mensaje);
    return `${curso}: no se pudo leer la asistencia por clase.`;
  });
  const datos = [];
  for (const tabla of tablas) {
    try {
      datos.push(parsearAsistenciaClase(tabla));
    } catch (error) {
      advertencias.push(`${tabla.curso} ${tabla.bloque}: ${error.message}`);
    }
  }
  return { datos, advertencias };
}

// Credenciales del body (si vienen) o las guardadas. Devuelve { credenciales, guardadas } o { error }.
function resolverCredenciales(body) {
  const { usuario, pass, urlPortal } = body ?? {};
  const tieneCredencialesBody = typeof usuario === 'string' && usuario.trim()
    && typeof pass === 'string' && pass;
  if ((usuario !== undefined || pass !== undefined) && !tieneCredencialesBody) {
    return { error: {
      ok: false,
      codigo: 'CREDENCIALES_REQUERIDAS',
      mensaje: 'Usuario y contraseña del portal son obligatorios.',
    } };
  }
  const guardadas = !tieneCredencialesBody;
  const credenciales = tieneCredencialesBody
    ? { usuario: usuario.trim(), pass, urlPortal }
    : credencialesPortal.leerDisponibles();
  if (!credenciales) {
    return { error: {
      ok: false,
      codigo: 'CREDENCIALES_REQUERIDAS',
      mensaje: 'Ingresa o actualiza las credenciales del portal para sincronizar.',
    } };
  }
  if (guardadas && credenciales.invalidas) {
    return { error: {
      ok: false,
      codigo: 'CREDENCIALES_REQUERIDAS',
      mensaje: 'Las credenciales guardadas son inválidas. Actualízalas para sincronizar.',
    } };
  }
  if (!credenciales.urlPortal) credenciales.urlPortal = URL_PORTAL_CONFIGURADA;
  return { credenciales, guardadas };
}

// Traduce los errores del portal a { estado, datos }; null si no es un error del portal.
function errorPortal(error) {
  if (error.code === 'LOGIN_RECHAZADO') {
    return { estado: 422, datos: { ok: false, codigo: 'LOGIN_RECHAZADO', mensaje: 'El portal rechazó las credenciales.' } };
  }
  const mensajes = {
    PORTAL_INACCESIBLE: 'No se pudo conectar con el portal.',
    NAVEGADOR_NO_DISPONIBLE: 'No se encontró Microsoft Edge disponible.',
    ESTRUCTURA_CAMBIADA: 'El portal cambió y no se pudo extraer la información.',
  };
  if (!mensajes[error.code]) return null;
  const estado = error.code === 'NAVEGADOR_NO_DISPONIBLE' ? 503 : 502;
  return { estado, datos: { ok: false, codigo: error.code, mensaje: mensajes[error.code] } };
}

router.get('/cursos', (req, res) => {
  try {
    const cursos = dbReadOnly
      .prepare('SELECT nombre FROM curso ORDER BY nombre')
      .all()
      .map((curso) => curso.nombre);

    res.json({ cursos });
  } catch (error) {
    console.error('Error al consultar cursos:', error.message);
    res.status(500).json({ error: 'No se pudieron cargar los cursos.' });
  }
});

// ---- Tareas ----
// Las extracciones corren como tarea (services/tareas_sync.js): una a la vez.
// Sin `segundoPlano` la petición espera el resultado (como siempre, lo usa el PC).
// Con `segundoPlano: true` responde 202 { tarea } al tiro y el resultado se consulta en
// GET /tarea/:id; así el teléfono le pide la sincronización al PC sin depender de una
// petición de minutos que se corta al bloquear la pantalla.

function enCurso(res) {
  return res.status(409).json({
    ok: false,
    codigo: 'SINCRONIZACION_EN_CURSO',
    mensaje: 'Ya hay una sincronización en curso.',
    tarea: tareas.obtenerActual(),
  });
}

// Solo parámetros de la extracción (nunca credenciales) para mostrarlos en la tarea
function parametrosPublicos(body, claves) {
  return Object.fromEntries(claves.filter((clave) => body?.[clave] !== undefined).map((clave) => [clave, body[clave]]));
}

async function correrTarea(req, res, { tipo, parametros }, fn) {
  if (tareas.ocupado()) return enCurso(res);
  const segundoPlano = req.body?.segundoPlano === true;
  const origen = esDelPc(req) ? 'pc' : 'telefono';
  const { tarea, terminado } = tareas.ejecutar({ tipo, parametros, origen }, fn);
  // En segundo plano, si faltan credenciales se responde el error al tiro (no toca el portal)
  if (segundoPlano && !resolverCredenciales(req.body).error) return res.status(202).json({ ok: true, tarea });
  const { estado, datos } = await terminado;
  return res.status(estado).json(datos);
}

router.get('/tarea', (req, res) => {
  res.json({ tarea: tareas.obtenerActual() });
});

router.get('/tarea/:id', (req, res) => {
  const tarea = tareas.obtener(req.params.id);
  if (!tarea) {
    return res.status(404).json({ ok: false, codigo: 'TAREA_NO_ENCONTRADA', mensaje: 'La sincronización ya no está disponible.' });
  }
  res.json({ tarea });
});

// Sincronización completa (asistencia de los meses, atrasos y asistencia por clase de hoy).
// Devuelve { estado, datos } para responder.
async function sincronizarCompleta(body) {
  const inicioSync = Date.now();
  let sesion;
  const responder = (estado, datos, exitosa = false) => {
    try {
      registrarEjecucion(exitosa);
    } catch (error) {
      console.error('Error al registrar la ejecución de sincronización:', error.message);
    }
    return { estado, datos };
  };
  try {
    const {
      recordar, enMemoria, periodo, desde, hasta, soloFaltantes,
    } = body ?? {};
    const resuelto = resolverCredenciales(body);
    if (resuelto.error) return responder(400, resuelto.error);
    const { credenciales } = resuelto;

    const mes = MESES[new Date().getMonth()];
    const db = obtenerDbWritable();
    const plan = calcularMeses(db, { periodo, desde, hasta, soloFaltantes });
    const advertencias = [...plan.advertencias];
    const meses = plan.meses.map((m) => MESES[m]);
    // A pedido (rango): el mes actual no es obligatorio y los atrasos no se vuelven a leer,
    // porque el portal solo entrega una ventana de ~1 mes de atrasos.
    const aPedido = plan.modo === 'rango';
    if (aPedido && !meses.length) {
      return responder(200, {
        mensaje: 'No hay meses pendientes por descargar en ese rango.',
        mes,
        meses: [],
        advertencias,
        totalCursos: 0,
        cursosProcesados: 0,
        totalAlumnos: 0,
        filasAsistencia: 0,
        filasAtrasos: 0,
        errores: [],
      }, true);
    }
    sesion = await abrirSesion(credenciales);
    credencialesPortal.registrarExito(credenciales);
    if (recordar) credencialesPortal.guardar(credenciales);
    else if (enMemoria) credencialesPortal.guardarEnMemoria(credenciales);
    const cursos = await extraerCursos(sesion.page);
    if (!cursos.length) {
      return responder(404, {
        ok: false,
        codigo: 'ESTRUCTURA_CAMBIADA',
        mensaje: 'El portal cambió y no se encontraron cursos.',
      });
    }

    const paquetes = [];
    // Avance para la barra de sincronización (GET /tarea): una descarga por curso y mes, más
    // los atrasos de cada curso fuera del modo a pedido
    const totalDescargas = cursos.length * (meses.length + (aPedido ? 0 : 1));
    let descargas = 0;
    const avanzar = () => {
      descargas += 1;
      tareas.actualizarDetalle(`Descargando del portal: ${descargas} de ${totalDescargas}…`);
    };

    for (const curso of cursos) {
      try {
        // Meses anteriores: si el portal no los entrega se avisa, pero no se cae la sincronización.
        // En modo normal/anual el mes actual sí es obligatorio, igual que antes.
        const datosMeses = [];
        for (const m of meses) {
          try {
            datosMeses.push(parsearAsistencia(await descargarAsistencia(sesion.page, curso, m)));
          } catch (error) {
            if (!aPedido && m === mes) throw error;
            advertencias.push(`${curso}: no se pudo descargar ${m}.`);
            console.error(`Sincronización, ${curso} ${m}:`, error.message);
          } finally {
            avanzar();
          }
        }
        if (aPedido) {
          if (datosMeses.length) paquetes.push({ data: datosMeses.at(-1), anteriores: datosMeses.slice(0, -1), atrasos: null });
          continue;
        }
        const data = datosMeses.at(-1);
        const atrasos = parsearAtrasos(await extraerTablaAtrasos(sesion.page, curso));
        avanzar();
        const fechasAtrasos = atrasos.map((atraso) => atraso.fecha);
        const mm = String(data.mes).padStart(2, '0');
        const ultimoDia = new Date(data.anio, data.mes, 0).getDate();
        paquetes.push({
          data,
          anteriores: datosMeses.slice(0, -1),
          atrasos,
          rango: {
            // Atrasos es una ventana móvil del portal, no el mes del Excel.
            desde: fechasAtrasos.length ? fechasAtrasos.reduce((min, fecha) => fecha < min ? fecha : min) : `${data.anio}-${mm}-01`,
            hasta: fechasAtrasos.length ? fechasAtrasos.reduce((max, fecha) => fecha > max ? fecha : max) : `${data.anio}-${mm}-${ultimoDia}`,
            curso: data.curso,
          },
        });
      } catch (error) {
        const fallo = new Error(`No se pudo extraer el curso ${curso}.`);
        fallo.code = 'SYNC_FAILED';
        fallo.cause = error;
        throw fallo;
      }
    }

    if (aPedido && !paquetes.length) {
      const fallo = new Error('No se pudo descargar ningún mes del rango pedido.');
      fallo.code = 'SYNC_FAILED';
      throw fallo;
    }

    // Asistencia por clase de hoy, con la misma sesión. Es un extra: si falla, se avisa
    // pero la sincronización sigue. Solo en días de clases (no fin de semana, feriado ni vacaciones).
    let clase = { datos: [], advertencias: [] };
    if (!aPedido && diasDeClase(fechaLocal(), fechaLocal()).length) {
      try {
        clase = parsearTablasClase(await extraerAsistenciaClaseDia(sesion.page, { fecha: fechaLocal(), cursos }));
      } catch (error) {
        console.error('Asistencia por clase de hoy:', error.cause?.message || error.message);
        clase.advertencias.push('No se pudo traer la asistencia por clase de hoy.');
      }
      advertencias.push(...clase.advertencias);
    }

    // Observaciones del libro de clases, también un extra. null = no se tocan las ya guardadas.
    let observaciones = null;
    if (!aPedido) {
      try {
        observaciones = parsearObservaciones(await extraerObservaciones(sesion.page, {
          alAvanzar: (pagina) => tareas.actualizarDetalle(`Leyendo observaciones: página ${pagina}…`),
        }));
      } catch (error) {
        console.error('Observaciones:', error.cause?.message || error.message);
        advertencias.push('No se pudieron traer las observaciones.');
      }
    }

    let totalAlumnos = 0;
    let filasAsistencia = 0;
    let filasAtrasos = 0;
    let filasClase = 0;
    let filasObservaciones = 0;
    // No se borra lo anterior: guardar() reemplaza curso+mes y guardarAtrasos() su ventana,
    // así los meses ya descargados (p. ej. a pedido desde Auditar) se conservan.
    // El borrado total sigue ocurriendo al cerrar la app (limpiarAlCerrar).
    transaccion(db, () => {
      for (const paquete of paquetes) {
        for (const anterior of paquete.anteriores) filasAsistencia += guardar(db, anterior, { transaccionar: false });
        filasAsistencia += guardar(db, paquete.data, { transaccionar: false });
        totalAlumnos += paquete.data.alumnos.length;
        if (paquete.atrasos) {
          filasAtrasos += guardarAtrasos(db, paquete.atrasos, { ...paquete.rango, transaccionar: false });
        }
      }
      for (const data of clase.datos) filasClase += guardarAsistenciaClase(db, data, { transaccionar: false });
      if (observaciones) filasObservaciones = guardarObservaciones(db, observaciones, { transaccionar: false });
    });

    configuracion.guardar({ ultimaSincronizacionExitosa: new Date().toISOString() });
    // Cuánto tardó (para comparar la sincronización del año completo con la de 2 meses)
    const duracionMs = Date.now() - inicioSync;
    console.log(`Sincronización (${plan.modo}): ${meses.length} mes(es) × ${cursos.length} curso(s) en ${Math.round(duracionMs / 1000)} s.`);
    return responder(200, {
      mensaje: 'Proceso completado',
      mes,
      meses,
      duracionMs,
      advertencias,
      totalCursos: cursos.length,
      cursosProcesados: paquetes.length,
      totalAlumnos,
      filasAsistencia,
      filasAtrasos,
      filasClase,
      filasObservaciones,
      errores: [],
    }, true);
  } catch (error) {
    const portal = errorPortal(error);
    if (portal) return responder(portal.estado, portal.datos);
    if (error.code === 'SYNC_FAILED') {
      console.error('Error de extracción:', error.cause?.message || error.message);
      return responder(502, {
        ok: false,
        codigo: 'SYNC_FAILED',
        mensaje: 'La sincronización falló y se conservaron los datos anteriores.',
      });
    }
    console.error('Error en sincronización:', error.message);
    return responder(500, {
      ok: false,
      codigo: 'SYNC_FAILED',
      mensaje: 'No se pudo completar la sincronización.',
    });
  } finally {
    await sesion?.cerrar();
  }
}

// SLA 1: la sincronización completa se reintenta sola ante fallas transitorias
// (services/reintentos.js): 3 intentos, esperando 30 s y luego 90 s (menos de 5 min en total).
// Cada intento queda en sync_ejecucion (el KPI TSE cuenta intentos ejecutados).
// SYNC_ESPERAS_MS (ej. "100,100") permite acortar las esperas en pruebas.
const ESPERAS_REINTENTO_MS = (process.env.SYNC_ESPERAS_MS || '30000,90000')
  .split(',').map(Number).filter((n) => Number.isFinite(n) && n >= 0);
const CODIGOS_REINTENTABLES = ['PORTAL_INACCESIBLE', 'SYNC_FAILED'];

function sincronizarConReintentos(body) {
  return conReintentos(() => sincronizarCompleta(body), {
    esperasMs: ESPERAS_REINTENTO_MS,
    esReintentable: (respuesta) => CODIGOS_REINTENTABLES.includes(respuesta.datos?.codigo),
    alReintentar: ({ intento, de, codigo, esperaMs }) => {
      console.warn(`Sincronización: el intento ${intento} de ${de} falló (${codigo}); se reintenta en ${Math.round(esperaMs / 1000)} s.`);
      try {
        auditoriaSistema.registrar('sync.reintento', null, { intento, de, codigo, esperaMs });
      } catch { /* sin log */ }
      tareas.actualizarDetalle(`El intento ${intento} falló; se vuelve a intentar en ${Math.round(esperaMs / 1000)} s…`);
    },
    alIniciarIntento: ({ intento, de }) => tareas.actualizarDetalle(`Reintentando (${intento} de ${de})…`),
  });
}

router.post('/descargar-e-importar', (req, res) => correrTarea(req, res, {
  tipo: 'completa',
  parametros: parametrosPublicos(req.body, ['periodo', 'desde', 'hasta', 'soloFaltantes']),
}, () => sincronizarConReintentos(req.body)));

// Asistencia por clase de TODOS los cursos en una o varias fechas, con un solo inicio de sesión.
// `fechas`: los días a traer (la vista semanal pide solo los que faltan; ver fechasClaseFaltantes).
// Devuelve { estado, datos }. No cuenta como sincronización (sync_ejecucion).
async function traerAsistenciaClase(body, fechas) {
  if (!fechas.length) {
    return { estado: 200, datos: { ok: true, fechas: [], cursos: [], bloques: 0, filas: 0, advertencias: [], duracionMs: 0 } };
  }
  const resuelto = resolverCredenciales(body);
  if (resuelto.error) return { estado: 400, datos: resuelto.error };

  const inicio = Date.now();
  let sesion;
  try {
    sesion = await abrirSesion(resuelto.credenciales);
    credencialesPortal.registrarExito(resuelto.credenciales);
    const cursos = await extraerCursos(sesion.page);
    const datos = [];
    const advertencias = [];
    for (const [i, fecha] of fechas.entries()) {
      if (fechas.length > 1) tareas.actualizarDetalle(`Asistencia por clase: día ${i + 1} de ${fechas.length}…`);
      const dia = parsearTablasClase(await extraerAsistenciaClaseDia(sesion.page, { fecha, cursos }));
      if (!dia.datos.length) advertencias.push(`El portal no tiene asistencia por clase para el ${fecha.split('-').reverse().join('-')}.`);
      datos.push(...dia.datos);
      advertencias.push(...dia.advertencias);
    }

    const db = obtenerDbWritable();
    const filas = transaccion(db, () => datos.reduce(
      (total, data) => total + guardarAsistenciaClase(db, data, { transaccionar: false }), 0));
    const cursosConDatos = [...new Set(datos.map((data) => data.curso))];
    console.log(`Asistencia por clase ${fechas.join(', ')}: ${cursosConDatos.length} curso(s), ${datos.length} bloque(s) en ${Math.round((Date.now() - inicio) / 1000)} s.`);
    return {
      estado: 200,
      datos: {
        ok: true, fecha: fechas[0], fechas, cursos: cursosConDatos, bloques: datos.length, filas, advertencias,
        duracionMs: Date.now() - inicio,
      },
    };
  } catch (error) {
    console.error('Asistencia por clase:', error.cause?.message || error.message);
    const portal = errorPortal(error);
    if (portal) return portal;
    return {
      estado: 502,
      datos: {
        ok: false,
        codigo: 'SYNC_FAILED',
        mensaje: 'No se pudo extraer la asistencia por clase; se conservaron los datos anteriores.',
      },
    };
  } finally {
    await sesion?.cerrar();
  }
}

// Días de clases del rango que todavía no tienen asistencia por clase guardada
function fechasClaseFaltantes(desde, hasta) {
  const conDatos = new Set(obtenerDbWritable()
    .prepare('SELECT DISTINCT fecha FROM asistencia_clase WHERE fecha BETWEEN ? AND ?').pluck().all(desde, hasta));
  return diasDeClase(desde, hasta).filter((fecha) => !conDatos.has(fecha));
}

const MAX_DIAS_CLASE = 14;
const diasEntre = (desde, hasta) => {
  const fecha = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); };
  return Math.round((fecha(hasta) - fecha(desde)) / 86400000);
};

// Body: { fecha: 'YYYY-MM-DD' } o { desde, hasta } (máx. 14 días; solo trae los días de clases que
// faltan) + credenciales opcionales + segundoPlano opcional.
router.post('/asistencia-clase', (req, res) => {
  const { fecha, desde, hasta } = req.body ?? {};
  if (desde !== undefined || hasta !== undefined) {
    const fuera = !FECHA_ISO.test(desde || '') || !FECHA_ISO.test(hasta || '') || hasta < desde
      || diasEntre(desde, hasta) >= MAX_DIAS_CLASE;
    if (fuera) {
      return res.status(400).json({ ok: false, codigo: 'DATOS_INVALIDOS', mensaje: `Indica desde y hasta (YYYY-MM-DD), de ${MAX_DIAS_CLASE} días como máximo.` });
    }
    return correrTarea(req, res, { tipo: 'clase', parametros: { desde, hasta } },
      () => traerAsistenciaClase(req.body, fechasClaseFaltantes(desde, hasta)));
  }
  if (!FECHA_ISO.test(fecha || '')) {
    return res.status(400).json({ ok: false, codigo: 'DATOS_INVALIDOS', mensaje: 'Indica la fecha (YYYY-MM-DD).' });
  }
  // Un día sin clases (fin de semana, feriado, vacaciones o futuro) no se pide al portal
  return correrTarea(req, res, { tipo: 'clase', parametros: { fecha } },
    () => traerAsistenciaClase(req.body, diasDeClase(fecha, fecha)));
});

// ---- Escritura en el portal: observaciones del libro de clases ----
// Es la ÚNICA escritura de la app en el portal (todo lo demás es solo lectura). Ingresa, edita o
// elimina con el mismo formulario que usa el inspector (extractores/observacion_portal.js). Corre
// como tarea, con el mismo candado que la sincronización (un navegador a la vez), y desde el
// teléfono en segundo plano con las credenciales del PC. Después relee las observaciones del
// alumno: comprueba que el cambio quedó y reemplaza solo las suyas en la BD local.
// No se reintenta: repetir una escritura podría duplicar la observación.
// La tarea solo lleva { accion } y la respuesta no trae RUT ni texto (GET /tarea la ve cualquier sesión).

const ACCIONES_OBSERVACION = {
  ingresar: { evento: 'observacion.ingresada', hecho: 'ingresada', avance: 'Guardando la observación en el portal…' },
  editar: { evento: 'observacion.editada', hecho: 'editada', avance: 'Guardando los cambios en el portal…' },
  eliminar: { evento: 'observacion.eliminada', hecho: 'eliminada', avance: 'Eliminando la observación del portal…' },
};
const ERRORES_OBSERVACION = {
  PORTAL_RECHAZO: { estado: 422 }, // el mensaje es el del portal
  ALUMNO_NO_EN_PORTAL: { estado: 422, mensaje: 'El alumno no aparece en el portal; no se pudo ingresar la observación.' },
  OBSERVACION_NO_ENCONTRADA: { estado: 409, mensaje: 'La observación cambió o ya no está en el portal.' },
  OBSERVACION_AMBIGUA: { estado: 409, mensaje: 'Hay más de una observación igual en el portal; cámbiala directamente allí.' },
};
// La observación ya no es la que tenía la app: igual se relee al alumno para dejar la ficha al día
const DESACTUALIZADA = ['OBSERVACION_NO_ENCONTRADA', 'OBSERVACION_AMBIGUA'];
const SIN_CONFIRMAR = {
  ok: false,
  codigo: 'PORTAL_SIN_CONFIRMAR',
  mensaje: 'El portal no confirmó el cambio. Revisa la ficha después de sincronizar antes de volver a intentarlo.',
};

// ¿La lista releída del portal muestra el cambio?
function cambioConfirmado(accion, lista, { rut, original, datos }) {
  if (accion === 'eliminar') return !lista.some((o) => coincideObservacion(o, original));
  const buscada = { rut, fecha: datos.fecha, texto: datos.texto };
  // Al editar, la fecha de ingreso no cambia: distingue la editada de otra con el mismo texto
  if (accion === 'editar') buscada.fecha_ingreso = original.fecha_ingreso;
  return lista.some((o) => coincideObservacion(o, buscada));
}

// Escribe en el portal y relee. Devuelve { estado, datos } como las demás tareas.
async function escribirObservacion(body, {
  accion, rut, curso, original, datos, usuario,
}) {
  const resuelto = resolverCredenciales(body);
  if (resuelto.error) return { estado: 400, datos: resuelto.error };
  const { evento, hecho, avance } = ACCIONES_OBSERVACION[accion];
  const advertencias = [];
  let sesion;
  try {
    tareas.actualizarDetalle('Abriendo el portal…');
    sesion = await abrirSesion(resuelto.credenciales);
    credencialesPortal.registrarExito(resuelto.credenciales);

    tareas.actualizarDetalle(avance);
    let incierto = false; // el portal no respondió: no se sabe si guardó, se comprueba releyendo
    let desactualizada = null; // cambió en el portal: no se escribió nada, pero se relee igual
    try {
      if (accion === 'ingresar') await ingresarObservacion(sesion.page, { ...datos, rut, curso });
      else if (accion === 'editar') await editarObservacion(sesion.page, original, datos);
      else await eliminarObservacion(sesion.page, original);
    } catch (error) {
      if (error.code === 'PORTAL_SIN_RESPUESTA') incierto = true;
      else if (DESACTUALIZADA.includes(error.code)) desactualizada = error;
      else throw error;
    }

    tareas.actualizarDetalle('Actualizando las observaciones del alumno…');
    let lista = null;
    try {
      lista = parsearObservaciones(await leerObservacionesAlumno(sesion.page, rut))
        .filter((o) => o.rut.toUpperCase() === rut.toUpperCase());
    } catch (error) {
      console.error('Observaciones del alumno:', error.cause?.message || error.message);
      if (desactualizada) throw desactualizada;
      if (incierto) return { estado: 504, datos: SIN_CONFIRMAR };
      advertencias.push(`Quedó ${hecho} en el portal, pero la ficha se actualizará con la próxima sincronización.`);
    }
    if (lista) {
      // Lo releído es lo que hay en el portal: se guarda aunque no se vea el cambio
      guardarObservacionesAlumno(obtenerDbWritable(), rut, lista);
      if (desactualizada) throw Object.assign(desactualizada, { releida: true });
      if (!cambioConfirmado(accion, lista, { rut, original, datos })) return { estado: 502, datos: SIN_CONFIRMAR };
    }

    try {
      const { tipo, fecha } = datos || original;
      auditoriaSistema.registrar(evento, usuario, { rut, tipo, fecha });
    } catch { /* sin log */ }
    return { estado: 200, datos: { ok: true, accion: hecho, advertencias } };
  } catch (error) {
    const conocido = ERRORES_OBSERVACION[error.code];
    if (conocido) {
      let mensaje = conocido.mensaje || error.message;
      if (DESACTUALIZADA.includes(error.code)) {
        mensaje += error.releida
          ? ' La ficha quedó con lo que hay ahora en el portal: revísala antes de volver a intentarlo.'
          : ' Sincroniza y revisa la ficha antes de volver a intentarlo.';
      }
      return { estado: conocido.estado, datos: { ok: false, codigo: error.code, mensaje } };
    }
    const portal = errorPortal(error);
    if (portal) return portal;
    console.error('Observación en el portal:', error.cause?.message || error.message);
    return {
      estado: 502,
      datos: { ok: false, codigo: 'SYNC_FAILED', mensaje: 'No se pudo completar la operación en el portal.' },
    };
  } finally {
    await sesion?.cerrar();
  }
}

// Los datos se validan ANTES de abrir el portal (y sin tomar el candado)
function errorDeDatos(res, error) {
  if (!(error instanceof ErrorObservacion)) throw error;
  return res.status(error.status).json({ ok: false, codigo: error.codigo, mensaje: error.message });
}

// La observación guardada con ese id, siempre que sea la que el usuario vio en la ficha (`vista`:
// { fecha, fecha_ingreso, texto }). Los ids no son estables: al releer al alumno o sincronizar se
// vuelven a insertar y SQLite puede dar el mismo id a OTRA observación; sin esta comprobación se
// editaría o eliminaría otra en el portal.
function observacionGuardada(id, vista) {
  const numero = Number(id);
  const original = Number.isInteger(numero) && numero > 0 ? obtenerObservacion(obtenerDbWritable(), numero) : null;
  if (!original) {
    throw new ErrorObservacion(404, 'La observación ya no está en la ficha; actualízala y vuelve a intentarlo.',
      'OBSERVACION_NO_ENCONTRADA');
  }
  if (!vista || typeof vista !== 'object' || typeof vista.texto !== 'string') {
    throw new ErrorObservacion(400, 'Falta la observación que se quiere cambiar.');
  }
  if (!coincideObservacion(original, { ...vista, rut: original.rut })) {
    throw new ErrorObservacion(409, 'La observación cambió en la ficha (se actualizó desde el portal). Vuelve a abrirla.',
      'OBSERVACION_NO_ENCONTRADA');
  }
  return original;
}

const tareaObservacion = (req, res, accion, opciones) => correrTarea(req, res, {
  tipo: 'observacion', parametros: { accion },
}, () => escribirObservacion(req.body, { accion, usuario: req.usuario?.nombre || null, ...opciones }));

// Body: { rut, fecha, ingresadaPor, asignatura, tipo, etapa, revisado, texto } + segundoPlano opcional
router.post('/observaciones', (req, res) => {
  let rut;
  let curso;
  let datos;
  try {
    rut = typeof req.body?.rut === 'string' ? normalizarRut(req.body.rut) : '';
    curso = rut ? cursoDeAlumno(obtenerDbWritable(), rut) : null;
    if (!curso) throw new ErrorObservacion(404, 'El alumno no está en los datos sincronizados.', 'ALUMNO_NO_ENCONTRADO');
    datos = validarObservacion(req.body, { nueva: true });
  } catch (error) {
    return errorDeDatos(res, error);
  }
  return tareaObservacion(req, res, 'ingresar', { rut, curso, datos });
});

// Body: { original: { fecha, fecha_ingreso, texto } (la que se vio en la ficha), fecha, asignatura,
// tipo, etapa, revisado, texto }. El alumno y quién la ingresó no cambian.
router.put('/observaciones/:id', (req, res) => {
  let original;
  let datos;
  try {
    original = observacionGuardada(req.params.id, req.body?.original);
    datos = validarObservacion(req.body, { nueva: false });
  } catch (error) {
    return errorDeDatos(res, error);
  }
  return tareaObservacion(req, res, 'editar', { rut: original.rut, original, datos });
});

// Body: { original: { fecha, fecha_ingreso, texto } }. POST y no DELETE: así el cuerpo llega igual
// por el túnel y la red local
router.post('/observaciones/:id/eliminar', (req, res) => {
  let original;
  try {
    original = observacionGuardada(req.params.id, req.body?.original);
  } catch (error) {
    return errorDeDatos(res, error);
  }
  return tareaObservacion(req, res, 'eliminar', { rut: original.rut, original });
});

module.exports = router;
module.exports.calcularMeses = calcularMeses;
// Solo para pruebas (test/sync_simulada.test.js, con el portal simulado)
module.exports.sincronizarCompleta = sincronizarCompleta;
module.exports.traerAsistenciaClase = traerAsistenciaClase;
module.exports.fechasClaseFaltantes = fechasClaseFaltantes;
