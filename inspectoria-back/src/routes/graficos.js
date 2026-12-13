const express = require('express');
const db = require('../db/conexion');
const {
  obtenerRangosFuentes,
  obtenerIncidentes,
  obtenerRegistrosAsistencia,
} = require('../services/incidentes');
const {
  ErrorInforme, datosInforme, generarInformePdf, nombreInforme,
} = require('../services/informe_mensual');
const { ErrorCalendario, datosCalendario, generarCalendarioPdf } = require('../services/calendario_impresion');

const router = express.Router();
const TOP_ALUMNOS = 5;
const FECHA_OK = /^\d{4}-\d{2}-\d{2}$/;
const MES_OK = /^\d{4}-(0[1-9]|1[0-2])$/;
const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'];

// Recorta el rango de una fuente al período pedido; sin cruce -> sin datos
function recortar(fuente, desde, hasta) {
  if (!fuente.desde) return { desde: null, hasta: null };
  const d = desde && desde > fuente.desde ? desde : fuente.desde;
  const h = hasta && hasta < fuente.hasta ? hasta : fuente.hasta;
  return d <= h ? { desde: d, hasta: h } : { desde: null, hasta: null };
}

// Orden escolar: básica (7°, 8°) antes que media (1°M … 4°M), luego por letra.
// Un nombre con otro formato queda al final, en orden alfabético.
function ordenCurso(a, b) {
  const nivel = (nombre) => {
    const m = /^(\d+)\s*[°º]\s*(M)?\s*([A-Z])$/i.exec(nombre.trim());
    return m ? [m[2] ? 100 + Number(m[1]) : Number(m[1]), m[3].toUpperCase()] : [999, nombre];
  };
  const [na, la] = nivel(a.curso);
  const [nb, lb] = nivel(b.curso);
  return na - nb || la.localeCompare(lb);
}

// Los TOP_ALUMNOS alumnos con más registros sin justificar; campo = 'atrasos' | 'inasistencias'
function topSinJustificar(lista, campo) {
  const porAlumno = new Map();
  for (const i of lista) {
    if (i.justificado) continue;
    const alumno = porAlumno.get(i.rut) || { rut: i.rut, nombres: i.nombres, apellidos: i.apellidos, curso: i.curso, [campo]: 0 };
    alumno[campo] += 1;
    porAlumno.set(i.rut, alumno);
  }
  return [...porAlumno.values()]
    .sort((a, b) => b[campo] - a[campo] || a.apellidos.localeCompare(b.apellidos))
    .slice(0, TOP_ALUMNOS);
}

// Cuenta elementos agrupados por una clave, conservando el orden en que aparecen.
function contarPor(lista, clave) {
  const conteo = new Map();
  for (const elemento of lista) conteo.set(clave(elemento), (conteo.get(clave(elemento)) || 0) + 1);
  return conteo;
}

// Datos para la sección Gráficos. Cada gráfico usa el período de su propia fuente
// (asistencia y atrasos tienen rangos distintos en la base).
router.get('/', (req, res) => {
  const { curso, desde, hasta } = req.query;
  if (curso !== undefined && (typeof curso !== 'string' || curso.length > 50)) {
    return res.status(400).json({ error: 'El curso indicado no es válido.' });
  }
  // Período opcional (semana o mes elegido en el front): deben venir ambas fechas y en orden
  if ((desde !== undefined || hasta !== undefined)
    && (!FECHA_OK.test(String(desde)) || !FECHA_OK.test(String(hasta)) || desde > hasta)) {
    return res.status(400).json({ error: 'El período indicado no es válido.' });
  }

  try {
    const fuentes = obtenerRangosFuentes(db);
    const rangoAsistencia = recortar(fuentes.asistencia, desde, hasta);
    const rangoAtrasos = recortar(fuentes.atrasos, desde, hasta);
    // Fecha más antigua de la base: hasta dónde se puede retroceder en el front
    const inicios = [fuentes.asistencia.desde, fuentes.atrasos.desde].filter(Boolean).sort();
    const filtroCurso = curso || undefined;
    // Los gráficos por curso muestran siempre todos los cursos (el elegido se resalta en el front);
    // el resto de los gráficos usa solo las filas del curso elegido.
    const delCurso = (lista) => (filtroCurso ? lista.filter((x) => x.curso === filtroCurso) : lista);

    // Asistencia por curso: % de registros "presente" sobre el total del curso
    const registros = obtenerRegistrosAsistencia(db, rangoAsistencia);
    const totalesCurso = new Map();
    for (const registro of registros) {
      const total = totalesCurso.get(registro.curso) || { registros: 0, presentes: 0 };
      total.registros += 1;
      if (registro.estado === 'P') total.presentes += 1;
      totalesCurso.set(registro.curso, total);
    }
    const asistenciaPorCurso = [...totalesCurso.entries()]
      .map(([nombre, total]) => ({
        curso: nombre,
        asistencia: Number((total.presentes / total.registros * 100).toFixed(1)),
      }))
      .sort(ordenCurso);

    const todosAtrasos = obtenerIncidentes(db, { ...rangoAtrasos, tipo: 'atrasos' });
    const inasistencias = delCurso(obtenerIncidentes(db, { ...rangoAsistencia, tipo: 'inasistencias' }));
    const atrasos = delCurso(todosAtrasos);

    // Todos los días con registro de asistencia (aunque tengan 0 inasistencias), ordenados por fecha.
    // Así el calendario distingue "0 inasistencias" de "sin datos ese día". "2026-11-03" -> "03-11"
    const porFecha = contarPor(inasistencias, (i) => i.fecha);
    const fechasConRegistro = [...new Set(delCurso(registros).map((r) => r.fecha))].sort();
    const inasistenciasPorDia = fechasConRegistro.map((fecha) => ({
      fecha,
      dia: `${fecha.slice(8, 10)}-${fecha.slice(5, 7)}`,
      inasistencias: porFecha.get(fecha) || 0,
    }));

    // Total de inasistencias por día de la semana (lunes a viernes); getDay(): 1 = lunes
    const porDiaSemana = contarPor(inasistencias, (i) => new Date(`${i.fecha}T00:00:00`).getDay());
    const inasistenciasPorDiaSemana = DIAS_SEMANA.map((dia, indice) => ({
      dia,
      inasistencias: porDiaSemana.get(indice + 1) || 0,
    }));

    const atrasosPorCurso = [...contarPor(todosAtrasos, (a) => a.curso).entries()]
      .map(([nombre, total]) => ({ curso: nombre, atrasos: total }))
      .sort(ordenCurso);

    // Justificados vs sin justificar, separado por tipo (el front alterna entre ambos con flechas)
    const contarJustificados = (lista) => {
      const justificados = lista.filter((i) => i.justificado).length;
      return { justificados, sinJustificar: lista.length - justificados };
    };
    const justificacion = { inasistencias: contarJustificados(inasistencias), atrasos: contarJustificados(atrasos) };

    // % de asistencia de cada alumno, solo con un curso elegido (con todos serían cientos de filas).
    // De menor a mayor: los casos críticos quedan arriba.
    let asistenciaPorAlumno = [];
    if (filtroCurso) {
      const totalesAlumno = new Map();
      for (const registro of delCurso(registros)) {
        const total = totalesAlumno.get(registro.rut) || { registros: 0, presentes: 0 };
        total.registros += 1;
        if (registro.estado === 'P') total.presentes += 1;
        totalesAlumno.set(registro.rut, total);
      }
      const alumnosCurso = db.prepare(`
        SELECT DISTINCT a.rut, a.nombres, a.apellidos
        FROM matricula m
        JOIN alumno a ON a.rut = m.rut_alumno
        JOIN curso c ON c.id_curso = m.id_curso
        WHERE c.nombre = ?
      `).all(filtroCurso);
      asistenciaPorAlumno = alumnosCurso
        .filter((a) => totalesAlumno.has(a.rut))
        .map((a) => {
          const total = totalesAlumno.get(a.rut);
          return { ...a, asistencia: Number((total.presentes / total.registros * 100).toFixed(1)) };
        })
        .sort((a, b) => a.asistencia - b.asistencia || a.apellidos.localeCompare(b.apellidos));
    }

    const topAtrasos = topSinJustificar(atrasos, 'atrasos');
    const topInasistencias = topSinJustificar(inasistencias, 'inasistencias');

    res.json({
      periodo: { asistencia: rangoAsistencia, atrasos: rangoAtrasos },
      disponible: { desde: inicios[0] || null },
      asistenciaPorCurso,
      atrasosPorCurso,
      justificacion,
      inasistenciasPorDia,
      inasistenciasPorDiaSemana,
      asistenciaPorAlumno,
      topAtrasos,
      topInasistencias,
    });
  } catch (error) {
    console.error('Error al consultar datos de gráficos:', error.message);
    res.status(500).json({ error: 'No se pudieron cargar los gráficos.' });
  }
});

// Alumnos con inasistencia en un día (panel que se abre al hacer clic en el calendario)
router.get('/dia', (req, res) => {
  const { fecha, curso } = req.query;
  if (!FECHA_OK.test(String(fecha))) {
    return res.status(400).json({ error: 'La fecha indicada no es válida.' });
  }
  if (curso !== undefined && (typeof curso !== 'string' || curso.length > 50)) {
    return res.status(400).json({ error: 'El curso indicado no es válido.' });
  }

  try {
    const alumnos = obtenerIncidentes(db, { desde: fecha, hasta: fecha, curso: curso || undefined, tipo: 'inasistencias' })
      .map((i) => ({
        rut: i.rut,
        nombres: i.nombres,
        apellidos: i.apellidos,
        curso: i.curso,
        justificado: Boolean(i.justificado),
      }))
      .sort((a, b) => ordenCurso(a, b) || a.apellidos.localeCompare(b.apellidos));
    res.json({ fecha, alumnos });
  } catch (error) {
    console.error('Error al consultar inasistencias del día:', error.message);
    res.status(500).json({ error: 'No se pudieron cargar las inasistencias del día.' });
  }
});

// Informe mensual (botón "Informe mensual" de Gráficos): ?mes=YYYY-MM y curso opcional (sin curso,
// todo el colegio). Ver services/informe_mensual.js. Devuelve { mes, curso } o null si ya respondió 400.
function parametrosInforme(req, res) {
  const { mes, curso } = req.query;
  if (typeof mes !== 'string' || !MES_OK.test(mes)) {
    res.status(400).json({ error: 'El mes indicado no es válido.' });
    return null;
  }
  if (curso !== undefined && (typeof curso !== 'string' || curso.length > 50)) {
    res.status(400).json({ error: 'El curso indicado no es válido.' });
    return null;
  }
  return { mes, curso: curso || undefined };
}

// Datos del informe para la vista previa (components/InformeMensual.jsx): lo mismo que lleva el PDF
router.get('/informe-mensual/datos', (req, res) => {
  const parametros = parametrosInforme(req, res);
  if (!parametros) return undefined;
  try {
    const datos = datosInforme(db, parametros);
    datos.mes.porCurso.sort(ordenCurso);
    return res.json(datos);
  } catch (error) {
    if (error instanceof ErrorInforme) return res.status(error.status).json({ error: error.message });
    console.error('Error al preparar el informe mensual:', error.message);
    return res.status(500).json({ error: 'No se pudo preparar el informe mensual.' });
  }
});

// El mismo informe en PDF (botón "PDF" de la vista previa)
router.get('/informe-mensual', async (req, res) => {
  const parametros = parametrosInforme(req, res);
  if (!parametros) return;

  try {
    const datos = datosInforme(db, parametros);
    datos.mes.porCurso.sort(ordenCurso);
    const buffer = await generarInformePdf(datos);
    const nombre = nombreInforme(datos);
    const ascii = nombre.normalize('NFD').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    res.send(buffer);
  } catch (error) {
    if (error instanceof ErrorInforme) return res.status(error.status).json({ error: error.message });
    console.error('Error al generar el informe mensual:', error.message);
    res.status(500).json({ error: 'No se pudo generar el informe mensual.' });
  }
});

// Calendario o informe de inasistencias para imprimir (Gráficos → "Inasistencias día a día" →
// Imprimir): ?desde&hasta (la semana o el mes que se ve, máximo 62 días), curso opcional y
// vista=calendario|informe. Ver services/calendario_impresion.js. null si ya respondió 400.
const VISTAS_CALENDARIO = ['calendario', 'informe'];
const MAX_DIAS_CALENDARIO = 62;
function parametrosCalendario(req, res) {
  const {
    desde, hasta, curso, vista = 'calendario',
  } = req.query;
  if (!FECHA_OK.test(String(desde)) || !FECHA_OK.test(String(hasta)) || desde > hasta
    || Number.isNaN(Date.parse(desde)) || Number.isNaN(Date.parse(hasta))) {
    res.status(400).json({ error: 'El período indicado no es válido.' });
    return null;
  }
  if ((Date.parse(hasta) - Date.parse(desde)) / 86400000 > MAX_DIAS_CALENDARIO) {
    res.status(400).json({ error: 'El período es demasiado largo: el calendario se imprime por semana o por mes.' });
    return null;
  }
  if (curso !== undefined && (typeof curso !== 'string' || curso.length > 50)) {
    res.status(400).json({ error: 'El curso indicado no es válido.' });
    return null;
  }
  if (!VISTAS_CALENDARIO.includes(vista)) {
    res.status(400).json({ error: 'Elige si imprimir el calendario o el informe.' });
    return null;
  }
  return {
    desde, hasta, curso: curso || undefined, vista,
  };
}
// Los alumnos de cada día, en el mismo orden que el panel del día (/dia)
function datosCalendarioOrdenados(parametros) {
  const datos = datosCalendario(db, parametros);
  for (const dia of datos.dias || []) dia.alumnos.sort((a, b) => ordenCurso(a, b) || a.apellidos.localeCompare(b.apellidos));
  return datos;
}

router.get('/calendario', (req, res) => {
  const parametros = parametrosCalendario(req, res);
  if (!parametros) return undefined;
  try {
    return res.json(datosCalendarioOrdenados(parametros));
  } catch (error) {
    if (error instanceof ErrorCalendario) return res.status(error.status).json({ error: error.message });
    console.error('Error al preparar el calendario para imprimir:', error.message);
    return res.status(500).json({ error: 'No se pudo preparar el documento.' });
  }
});

router.get('/calendario.pdf', async (req, res) => {
  const parametros = parametrosCalendario(req, res);
  if (!parametros) return undefined;
  try {
    const datos = datosCalendarioOrdenados(parametros);
    const buffer = await generarCalendarioPdf(datos);
    const ascii = datos.nombreArchivo.normalize('NFD').replace(/[^\x20-\x7E]/g, '').replace(/"/g, '');
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(datos.nombreArchivo)}`,
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    return res.send(buffer);
  } catch (error) {
    if (error instanceof ErrorCalendario) return res.status(error.status).json({ error: error.message });
    console.error('Error al generar el calendario en PDF:', error.message);
    return res.status(500).json({ error: 'No se pudo generar el PDF.' });
  }
});

module.exports = router;
