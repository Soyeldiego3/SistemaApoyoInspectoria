const express = require('express');
const db = require('../db/conexion');
const {
  normalizarTipo,
  resolverRango,
  obtenerIncidentes,
  obtenerRegistrosAsistencia,
} = require('../services/incidentes');
const {
  MIN_DIAS_REGISTRADOS,
  DIAS_TENDENCIA_RECIENTE,
  PESO_INASISTENCIA,
  PESO_ATRASO,
  PESO_RACHA_AUSENCIAS,
  PESO_TENDENCIA,
  ASISTENCIA_MINIMA,
  ASISTENCIA_ALERTA,
  RACHA_ALTA,
  RECIENTES_MEDIA,
  ATRASOS_MEDIA,
  ATRASOS_ALTA,
  ALERTAS,
} = require('../config/auditoria');
const configuracion = require('../services/configuracion');
const { obtenerRangosFuentes } = require('../services/incidentes');
const { abrirDb } = require('../services/asistencia');
const {
  detectarAlertas, aplicarGestion, asistenciaEnRiesgo, TIPOS_ALERTA, ESTADOS_GESTION,
} = require('../services/alertas');
const auditoriaSistema = require('../services/auditoria_sistema');
const { semestresDelAnio } = require('../services/calendario_escolar');

const router = express.Router();

const ORDEN_NIVEL = { alta: 0, media: 1, baja: 2 };

function sumarDias(fecha, dias) {
  const valor = new Date(`${fecha}T00:00:00Z`);
  valor.setUTCDate(valor.getUTCDate() + dias);
  return valor.toISOString().slice(0, 10);
}

// ?semestre=1|2 (filtros por semestre de Auditoría): el semestre del año de `hasta` según Ajustes →
// Año escolar → { numero, desde, hasta }, o null. Con él, el % de asistencia es del semestre.
function semestrePedido(query) {
  const numero = Number(query.semestre);
  const hasta = typeof query.hasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.hasta) ? query.hasta : null;
  if (!hasta || (numero !== 1 && numero !== 2)) return null;
  return semestresDelAnio(Number(hasta.slice(0, 4))).find((s) => s.numero === numero);
}

function metadata(rango, tipo) {
  return {
    tipo: normalizarTipo(tipo),
    rango: rango.elegido,
    rangoSugerido: rango.sugerido,
    rangosFuentes: rango.fuentes,
    advertencias: rango.advertencias,
    faltantes: rango.faltantes,
    coberturaCompleta: rango.coberturaCompleta,
  };
}


function resumirAsistencia(registros) {
  const porAlumno = new Map();
  for (const registro of registros) {
    const clave = `${registro.rut}::${registro.curso}`;
    if (!porAlumno.has(clave)) porAlumno.set(clave, []);
    porAlumno.get(clave).push(registro);
  }
  const resultado = new Map();
  for (const [clave, filas] of porAlumno) {
    let actual = 0;
    let racha = 0;
    let presentes = 0;
    for (const fila of filas) {
      const falta = fila.estado === 'A' || fila.estado === 'F';
      // Igual que la ficha del alumno: todo día registrado que no es falta cuenta como asistido
      if (!falta) presentes += 1;
      if (falta && !fila.justificado) {
        actual += 1;
        racha = Math.max(racha, actual);
      } else {
        actual = 0;
      }
    }
    resultado.set(clave, { dias: filas.length, presentes, racha });
  }
  return resultado;
}

// Nivel de prioridad con reglas explicables. Devuelve el nivel, las razones que lo gatillan y
// las mismas razones en versión corta (motivosCortos, para la tabla de Inicio: "3 faltas seguidas").
// `de`: de qué es el % de asistencia ('del año' o 'del semestre')
function calcularNivel(alumno, tipo, de = 'del año') {
  const c = alumno.componentes;
  const razones = { alta: [], media: [] };
  const cortos = { alta: [], media: [] };
  const agregar = (nivel, razon, corto) => {
    razones[nivel].push(razon);
    cortos[nivel].push(corto);
  };
  const miraInasistencias = tipo !== 'atrasos';
  const miraAtrasos = tipo !== 'inasistencias';
  const asistenciaConfiable = alumno.diasRegistrados >= MIN_DIAS_REGISTRADOS;

  if (miraInasistencias && asistenciaConfiable && alumno.porcentajeAsistencia != null) {
    if (alumno.porcentajeAsistencia < ASISTENCIA_MINIMA) {
      agregar('alta', `Asistencia ${de} menor a ${ASISTENCIA_MINIMA}%`, `Asist. < ${ASISTENCIA_MINIMA} %`);
    } else if (alumno.porcentajeAsistencia < ASISTENCIA_ALERTA) {
      agregar('media', `Asistencia ${de} menor a ${ASISTENCIA_ALERTA}%`, `Asist. < ${ASISTENCIA_ALERTA} %`);
    }
  }
  if (miraInasistencias && c.ausenciasConsecutivas >= RACHA_ALTA) {
    agregar('alta', `${c.ausenciasConsecutivas} faltas seguidas sin justificar`, `${c.ausenciasConsecutivas} faltas seguidas`);
  }
  if (miraAtrasos && c.atrasosSinJustificar >= ATRASOS_ALTA) {
    agregar('alta', `${c.atrasosSinJustificar} atrasos sin justificar`, `${c.atrasosSinJustificar} atrasos s/j`);
  } else if (miraAtrasos && c.atrasosSinJustificar >= ATRASOS_MEDIA) {
    agregar('media', `${c.atrasosSinJustificar} atrasos sin justificar`, `${c.atrasosSinJustificar} atrasos s/j`);
  }
  if (c.tendenciaReciente >= RECIENTES_MEDIA) {
    const cuando = DIAS_TENDENCIA_RECIENTE === 7 ? 'en la última semana' : `en los últimos ${DIAS_TENDENCIA_RECIENTE} días`;
    agregar('media', `${c.tendenciaReciente} faltas o atrasos sin justificar ${cuando}`, `${c.tendenciaReciente} ${cuando}`);
  }

  if (razones.alta.length) return { nivel: 'alta', razonesNivel: razones.alta, motivosCortos: cortos.alta };
  if (razones.media.length) return { nivel: 'media', razonesNivel: razones.media, motivosCortos: cortos.media };
  return { nivel: 'baja', razonesNivel: [], motivosCortos: [] };
}

router.get('/estado', (req, res) => {
  try {
    const rangos = obtenerRangosFuentes(db);
    let ultimaSincronizacionExitosa = null;
    try {
      ultimaSincronizacionExitosa = configuracion.leer().ultimaSincronizacionExitosa || null;
    } catch (error) {
      console.error('No se pudo leer la fecha de sincronización:', error.message);
    }

    if (!ultimaSincronizacionExitosa) {
      const ultimaExitosa = db.prepare(`
        SELECT fecha
        FROM sync_ejecucion
        WHERE exitosa = 1
        ORDER BY fecha DESC
        LIMIT 1
      `).get();
      if (ultimaExitosa) ultimaSincronizacionExitosa = `${ultimaExitosa.fecha}T00:00:00.000Z`;
    }

    // Último día con asistencia por clase (la tabla puede no existir en bases antiguas)
    let ultimaFechaClase = null;
    try {
      ultimaFechaClase = db.prepare('SELECT MAX(fecha) AS fecha FROM asistencia_clase').get()?.fecha || null;
    } catch {
      ultimaFechaClase = null;
    }

    res.json({
      ultimaFechaClase,
      primeraFechaAsistencia: rangos.asistencia.desde || null,
      ultimaFechaAsistencia: rangos.asistencia.hasta || null,
      ultimaFechaAtrasos: rangos.atrasos.hasta || null,
      // Meses (YYYY-MM) con asistencia o atrasos descargados, del más reciente al más antiguo
      mesesConDatos: db.prepare(`
        SELECT substr(fecha, 1, 7) AS mes FROM asistencia
        UNION
        SELECT substr(fecha, 1, 7) AS mes FROM atraso
        ORDER BY mes DESC
      `).all().map((fila) => fila.mes),
      ultimaSincronizacionExitosa,
    });
  } catch (error) {
    console.error('Error al consultar estado de auditoría:', error.message);
    res.status(500).json({ error: 'No se pudo consultar el estado de los datos.' });
  }
});

router.get('/prioridad', (req, res) => {
  try {
    const tipo = normalizarTipo(req.query.tipo);
    const rango = resolverRango(db, req.query);
    const base = {
      ...metadata(rango, tipo),
      // Para que el front explique cómo se ordena la lista
      criterios: {
        pesos: {
          inasistencia: PESO_INASISTENCIA,
          atraso: PESO_ATRASO,
          racha: PESO_RACHA_AUSENCIAS,
          reciente: PESO_TENDENCIA,
        },
        asistenciaMinima: ASISTENCIA_MINIMA,
        asistenciaAlerta: ASISTENCIA_ALERTA,
        rachaAlta: RACHA_ALTA,
        recientesMedia: RECIENTES_MEDIA,
        atrasosMedia: ATRASOS_MEDIA,
        atrasosAlta: ATRASOS_ALTA,
        diasRecientes: DIAS_TENDENCIA_RECIENTE,
        minDiasRegistrados: MIN_DIAS_REGISTRADOS,
      },
    };
    const resumenVacio = {
      incidencias: 0, inasistencias: 0, atrasos: 0, sinJustificar: 0, alumnosAfectados: 0,
      niveles: { alta: 0, media: 0, baja: 0 },
    };
    if (!rango.elegido?.desde || !rango.elegido?.hasta) {
      return res.json({ ...base, resumen: resumenVacio, alumnos: [] });
    }

    const filtros = { ...rango.elegido, curso: req.query.curso, tipo };
    const incidentes = obtenerIncidentes(db, filtros);
    // La racha se mira en el período. El % de asistencia se calcula de dos formas:
    // - del mes: desde el día 1 del mes en que empieza el período (informativo)
    // - del año: desde el 1 de enero hasta el final del período (define la prioridad,
    //   porque el 85% mínimo para la promoción es anual)
    // - con ?semestre=1|2, en vez del año: desde el inicio del semestre (también define la prioridad)
    // Así "Hoy" o "Esta semana" no muestran 0% por un solo día.
    const semestre = semestrePedido(req.query);
    const asistenciaPeriodo = resumirAsistencia(obtenerRegistrosAsistencia(db, filtros));
    const inicioMes = `${rango.elegido.desde.slice(0, 7)}-01`;
    const inicioAnio = semestre ? semestre.desde : `${rango.elegido.hasta.slice(0, 4)}-01-01`;
    const asistenciaMes = resumirAsistencia(obtenerRegistrosAsistencia(db, { ...filtros, desde: inicioMes }));
    const asistenciaAnio = resumirAsistencia(obtenerRegistrosAsistencia(db, { ...filtros, desde: inicioAnio }));
    // base: 'semestre' → anioDesde es el inicio del semestre (numero: 1 | 2)
    Object.assign(base.criterios, {
      mesDesde: inicioMes,
      anioDesde: inicioAnio,
      hasta: rango.elegido.hasta,
      base: semestre ? 'semestre' : 'anio',
      semestre: semestre?.numero ?? null,
    });
    const alumnos = new Map();
    const recienteDesde = sumarDias(rango.elegido.hasta, -(DIAS_TENDENCIA_RECIENTE - 1));

    for (const incidente of incidentes) {
      if (!alumnos.has(incidente.rut)) {
        alumnos.set(incidente.rut, {
          rut: incidente.rut,
          nombres: incidente.nombres,
          apellidos: incidente.apellidos,
          curso: incidente.curso,
          componentes: {
            inasistenciasSinJustificar: 0,
            atrasosSinJustificar: 0,
            ausenciasConsecutivas: 0,
            tendenciaReciente: 0,
          },
        });
      }
      const alumno = alumnos.get(incidente.rut);
      if (!incidente.justificado && incidente.tipo === 'inasistencia') {
        alumno.componentes.inasistenciasSinJustificar += 1;
      }
      if (!incidente.justificado && incidente.tipo === 'atraso') {
        alumno.componentes.atrasosSinJustificar += 1;
      }
      if (!incidente.justificado && incidente.fecha >= recienteDesde) {
        alumno.componentes.tendenciaReciente += 1;
      }
    }

    const ranking = [...alumnos.values()].map((alumno) => {
      const vacio = { dias: 0, presentes: 0, racha: 0 };
      const clave = `${alumno.rut}::${alumno.curso}`;
      const periodo = asistenciaPeriodo.get(clave) || vacio;
      const mes = asistenciaMes.get(clave) || vacio;
      const anio = asistenciaAnio.get(clave) || vacio;
      const porcentaje = (r) => (r.dias ? Number((r.presentes / r.dias * 100).toFixed(1)) : null);
      alumno.componentes.ausenciasConsecutivas = periodo.racha;
      // porcentajeAsistencia/diasRegistrados = del año o del semestre (los usa calcularNivel)
      alumno.diasRegistrados = anio.dias;
      alumno.porcentajeAsistencia = porcentaje(anio);
      alumno.diasMes = mes.dias;
      alumno.porcentajeMes = porcentaje(mes);
      const c = alumno.componentes;
      alumno.puntaje = c.inasistenciasSinJustificar * PESO_INASISTENCIA
        + c.atrasosSinJustificar * PESO_ATRASO
        + c.ausenciasConsecutivas * PESO_RACHA_AUSENCIAS
        + c.tendenciaReciente * PESO_TENDENCIA;
      Object.assign(alumno, calcularNivel(alumno, tipo, semestre ? 'del semestre' : 'del año'));
      const motivos = [];
      if (c.inasistenciasSinJustificar) motivos.push(`${c.inasistenciasSinJustificar} inasistencia(s) sin justificar`);
      if (c.atrasosSinJustificar) motivos.push(`${c.atrasosSinJustificar} atraso(s) sin justificar`);
      if (c.ausenciasConsecutivas) motivos.push(`racha máxima de ${c.ausenciasConsecutivas} ausencia(s) sin justificar`);
      if (c.tendenciaReciente) motivos.push(`${c.tendenciaReciente} incidencia(s) reciente(s)`);
      alumno.motivo = motivos.join('; ');
      return alumno;
    }).sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel]
      || b.puntaje - a.puntaje
      || a.apellidos.localeCompare(b.apellidos));

    const sinJustificar = incidentes.filter((incidente) => !incidente.justificado);
    res.json({
      ...base,
      resumen: {
        incidencias: incidentes.length,
        inasistencias: incidentes.filter((i) => i.tipo === 'inasistencia').length,
        atrasos: incidentes.filter((i) => i.tipo === 'atraso').length,
        sinJustificar: sinJustificar.length,
        alumnosAfectados: new Set(sinJustificar.map((incidente) => incidente.rut)).size,
        niveles: {
          alta: ranking.filter((a) => a.nivel === 'alta').length,
          media: ranking.filter((a) => a.nivel === 'media').length,
          baja: ranking.filter((a) => a.nivel === 'baja').length,
        },
      },
      alumnos: ranking,
    });
  } catch (error) {
    console.error('Error en auditoría de prioridad:', error.message);
    res.status(500).json({ error: 'No se pudo calcular la prioridad.' });
  }
});

router.get('/cursos', (req, res) => {
  try {
    const tipo = normalizarTipo(req.query.tipo);
    const rango = resolverRango(db, req.query);
    const base = metadata(rango, tipo);
    if (!rango.elegido?.desde || !rango.elegido?.hasta) {
      return res.json({
        ...base,
        resumen: { incidencias: 0, sinJustificar: 0, alumnosAfectados: 0 },
        cursos: [],
      });
    }

    const filtros = { ...rango.elegido, tipo };
    const incidentes = obtenerIncidentes(db, filtros);
    const registros = obtenerRegistrosAsistencia(db, filtros);
    const cursos = db.prepare(`
      SELECT c.nombre AS curso, COUNT(DISTINCT m.rut_alumno) AS alumnosMatriculados
      FROM curso c
      JOIN matricula m ON m.id_curso = c.id_curso
      WHERE m.anio = (SELECT MAX(anio) FROM matricula)
      GROUP BY c.id_curso, c.nombre
      ORDER BY c.nombre
    `).all();
    const porCurso = new Map(cursos.map((curso) => [curso.curso, {
      ...curso,
      diasRegistrados: new Set(),
      incidentes: [],
    }]));

    for (const registro of registros) porCurso.get(registro.curso)?.diasRegistrados.add(registro.fecha);
    for (const incidente of incidentes) {
      if (!porCurso.has(incidente.curso)) continue;
      porCurso.get(incidente.curso).incidentes.push(incidente);
    }

    const resumenes = [...porCurso.values()].map((curso) => {
      const diasRegistrados = curso.diasRegistrados.size;
      const denominador = diasRegistrados * curso.alumnosMatriculados;
      const ausencias = curso.incidentes.filter((i) => i.tipo === 'inasistencia').length;
      const atrasos = curso.incidentes.filter((i) => i.tipo === 'atraso').length;
      const sinJustificar = curso.incidentes.filter((i) => !i.justificado).length;
      const porcentaje = (valor) => denominador ? Number((valor / denominador * 100).toFixed(1)) : null;
      return {
        curso: curso.curso,
        alumnosMatriculados: curso.alumnosMatriculados,
        diasRegistrados,
        denominador,
        pocosDatos: diasRegistrados < MIN_DIAS_REGISTRADOS,
        ausencias,
        atrasos,
        incidencias: curso.incidentes.length,
        sinJustificar,
        alumnosAfectados: new Set(curso.incidentes.filter((i) => !i.justificado).map((i) => i.rut)).size,
        porcentajeInasistencia: porcentaje(ausencias),
        porcentajeAtrasos: porcentaje(atrasos),
        porcentajeSinJustificar: curso.incidentes.length
          ? Number((sinJustificar / curso.incidentes.length * 100).toFixed(1))
          : null,
      };
    });

    const totalDenominador = resumenes.reduce((total, curso) => total + curso.denominador, 0);
    const totalAusencias = resumenes.reduce((total, curso) => total + curso.ausencias, 0);
    const promedioGeneral = totalDenominador ? totalAusencias / totalDenominador * 100 : null;
    for (const curso of resumenes) {
      curso.desviacionPromedio = promedioGeneral == null || curso.porcentajeInasistencia == null
        ? null
        : Number((curso.porcentajeInasistencia - promedioGeneral).toFixed(1));
    }

    const resumenGeneral = {
      incidencias: resumenes.reduce((total, curso) => total + curso.incidencias, 0),
      inasistencias: resumenes.reduce((total, curso) => total + curso.ausencias, 0),
      atrasos: resumenes.reduce((total, curso) => total + curso.atrasos, 0),
      sinJustificar: resumenes.reduce((total, curso) => total + curso.sinJustificar, 0),
      alumnosAfectados: new Set(incidentes.filter((i) => !i.justificado).map((i) => i.rut)).size,
    };

    res.json({
      ...base,
      umbralDiasRegistrados: MIN_DIAS_REGISTRADOS,
      promedioGeneralInasistencia: promedioGeneral == null ? null : Number(promedioGeneral.toFixed(1)),
      resumen: resumenGeneral,
      cursos: resumenes,
    });
  } catch (error) {
    console.error('Error en comparación de cursos:', error.message);
    res.status(500).json({ error: 'No se pudo comparar los cursos.' });
  }
});

// ---- Alertas de patrones ----

// Conexión escribible solo para la gestión de alertas; también asegura que la tabla exista.
let dbWritable;
function obtenerDbWritable() {
  if (!dbWritable) dbWritable = abrirDb();
  return dbWritable;
}

function leerGestiones() {
  return obtenerDbWritable().prepare('SELECT * FROM alerta_gestion').all();
}

function calcularAlertas(query) {
  const rango = resolverRango(db, { ...query, tipo: 'inasistencias' });
  const { alertas, datosSuficientes, diasConDatos } = rango.elegido?.desde
    ? detectarAlertas(db, { ...rango.elegido, curso: query.curso, semestre: semestrePedido(query) })
    : { alertas: [], datosSuficientes: false, diasConDatos: 0 };
  return { rango, alertas: aplicarGestion(alertas, leerGestiones()), datosSuficientes, diasConDatos };
}

router.get('/alertas', (req, res) => {
  try {
    const { rango, alertas, datosSuficientes, diasConDatos } = calcularAlertas(req.query);
    const porTipo = Object.fromEntries(TIPOS_ALERTA.map((t) => [t, alertas.filter((a) => a.tipo === t).length]));
    res.json({
      ...metadata(rango, 'inasistencias'),
      datosSuficientes,
      diasConDatos,
      minDiasRango: ALERTAS.minDiasRango,
      resumen: {
        total: alertas.length,
        nuevas: alertas.filter((a) => a.estado === 'nueva').length,
        gestionadas: alertas.filter((a) => a.estado !== 'nueva').length,
        // Alumnos con algún motivo pendiente (la lista del front se agrupa por alumno)
        alumnosPendientes: new Set(alertas.filter((a) => a.estado === 'nueva').map((a) => a.rut)).size,
        porTipo,
      },
      alertas,
    });
  } catch (error) {
    console.error('Error al calcular alertas:', error.message);
    res.status(500).json({ error: 'No se pudieron calcular las alertas.' });
  }
});

// Número rojo del menú: ALUMNOS con alguna alerta pendiente en el rango y el curso pedidos (los de
// Auditoría; un alumno con varios motivos cuenta una vez, como en la lista agrupada); sin rango, todo
router.get('/alertas/conteo', (req, res) => {
  try {
    const { desde, hasta, semestre } = req.query;
    const curso = typeof req.query.curso === 'string' && req.query.curso.length <= 50 ? req.query.curso : undefined;
    const { alertas } = calcularAlertas(desde && hasta ? {
      desde, hasta, curso, semestre,
    } : {});
    res.json({ nuevas: new Set(alertas.filter((a) => a.estado === 'nueva').map((a) => a.rut)).size });
  } catch (error) {
    console.error('Error al contar alertas:', error.message);
    res.status(500).json({ error: 'No se pudieron contar las alertas.' });
  }
});

// Alerta temprana para Inicio: alumnos bajo el 85 % (nivel 'bajo') o en riesgo, 85–90 % (nivel
// 'riesgo'), con la asistencia del año hasta hoy, del % más bajo al más alto.
// cobertura: desde qué fecha hay asistencia del año y si falta descargar algún mes.
// Con ?semestre=1|2 (Inicio), el % es del semestre de este año (Ajustes → Año escolar) y los días que
// quedan para recuperarlo se cuentan hasta su fin. base: 'semestre' | 'anio'.
router.get('/riesgo-asistencia', (req, res) => {
  try {
    const ahora = new Date();
    const hoy = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`;
    const curso = typeof req.query.curso === 'string' && req.query.curso.length <= 40 ? req.query.curso : undefined;
    const semestre = semestrePedido({ semestre: req.query.semestre, hasta: hoy });
    const { alumnos, faltanMeses } = asistenciaEnRiesgo(db, {
      hasta: hoy, curso, inicio: semestre?.desde, fin: semestre?.hasta,
    });
    const desde = db.prepare('SELECT MIN(fecha) AS fecha FROM asistencia WHERE fecha >= ?')
      .get(semestre ? semestre.desde : `${hoy.slice(0, 4)}-01-01`)?.fecha || null;
    res.json({
      base: semestre ? 'semestre' : 'anio',
      semestre: semestre?.numero ?? null,
      alumnos: alumnos.map(({ fechasFaltas, riesgo, ...alumno }) => ({ ...alumno, ...riesgo })),
      resumen: {
        bajo: alumnos.filter((a) => a.riesgo.nivel === 'bajo').length,
        riesgo: alumnos.filter((a) => a.riesgo.nivel === 'riesgo').length,
      },
      cobertura: { desde, faltanMeses },
    });
  } catch (error) {
    console.error('Error al calcular el riesgo de asistencia:', error.message);
    res.status(500).json({ error: 'No se pudo calcular el riesgo de asistencia.' });
  }
});

const CLAVE_ALERTA = new RegExp(`^([0-9kK.-]{3,15}):(${TIPOS_ALERTA.join('|')})(?::[0-9]{1,4})?$`);

router.put('/alertas/:clave', (req, res) => {
  try {
    const { clave } = req.params;
    const coincidencia = CLAVE_ALERTA.exec(clave);
    if (!coincidencia) return res.status(400).json({ error: 'Alerta inválida.' });
    const { estado = null, nota = '' } = req.body ?? {};
    if (estado !== null && !ESTADOS_GESTION.includes(estado)) {
      return res.status(400).json({ error: 'Estado de alerta inválido.' });
    }
    if (typeof nota !== 'string' || nota.length > 500) {
      return res.status(400).json({ error: 'La nota debe tener como máximo 500 caracteres.' });
    }
    const conexion = obtenerDbWritable();
    if (estado === null) {
      conexion.prepare('DELETE FROM alerta_gestion WHERE clave = ?').run(clave);
    } else {
      conexion.prepare(`
        INSERT INTO alerta_gestion (clave, rut, estado, nota, actualizado_en, usuario)
        VALUES (@clave, @rut, @estado, @nota, @actualizado_en, @usuario)
        ON CONFLICT(clave) DO UPDATE SET estado = excluded.estado, nota = excluded.nota,
          actualizado_en = excluded.actualizado_en, usuario = excluded.usuario
      `).run({
        clave,
        rut: coincidencia[1],
        estado,
        nota: nota.trim() || null,
        actualizado_en: new Date().toISOString(),
        usuario: req.usuario?.nombre || null,
      });
    }
    try {
      auditoriaSistema.registrar('auditoria.alerta_gestionada', req.usuario?.nombre, { clave, estado });
    } catch (error) {
      console.error('No se pudo registrar la gestión de la alerta:', error.message);
    }
    const gestion = conexion.prepare('SELECT * FROM alerta_gestion WHERE clave = ?').get(clave) || null;
    res.json({ ok: true, gestion });
  } catch (error) {
    console.error('Error al gestionar alerta:', error.message);
    res.status(500).json({ error: 'No se pudo guardar la gestión de la alerta.' });
  }
});

module.exports = router;
