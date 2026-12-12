const express = require('express');
const { abrirDb } = require('../services/asistencia');
const { obtenerIncidentes } = require('../services/incidentes');
const { motivoSinClases } = require('../services/feriados');
const { SIN_JUSTIFICAR, sqlJustificado } = require('../services/justificativos');

const router = express.Router();
let db;

function obtenerDb() {
  if (!db) db = abrirDb();
  return db;
}

function fechaLocal(fecha) {
  const anio = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return `${anio}-${mes}-${dia}`;
}

function porcentaje(exitosos, total) {
  return total ? Number((exitosos / total * 100).toFixed(1)) : null;
}

function obtenerDiasSemana(hoy) {
  const inicio = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  inicio.setDate(inicio.getDate() - ((inicio.getDay() + 6) % 7));
  const dias = [];

  for (const fecha = new Date(inicio); fecha <= hoy; fecha.setDate(fecha.getDate() + 1)) {
    dias.push({
      fecha: fechaLocal(fecha),
      dia: ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][fecha.getDay()],
    });
  }

  return dias;
}

const MINIMO_ATRASOS = 3;
// Momento ISO guardado (creado_en, cerrado_en) → mes local YYYY-MM (sin desfase UTC)
const mesDe = (iso) => fechaLocal(new Date(iso)).slice(0, 7);
// ¿Algún caso del alumno estuvo vigente durante el mes (creado antes de que termine y no cerrado antes)?
const casoVigente = (casos, mes) => casos.some((c) => mesDe(c.creado_en) <= mes && (!c.cerrado_en || mesDe(c.cerrado_en) >= mes));
const sumar = (mapa, mes) => mapa.set(mes, (mapa.get(mes) || 0) + 1);

// KPI TADR: por mes (YYYY-MM), alumnos con 3+ atrasos sin justificar.
// - elegibles: según la tabla atraso (SQL). detectados: los que marca obtenerIncidentes (el mismo
//   cálculo de Auditoría e Inicio); la meta del informe es detectar el 100 %.
// - atendidos: los detectados con un caso vigente ese mes (cualquier motivo; una citación
//   siempre pertenece a un caso).
function obtenerReincidenciasPorMes(conexion, { desde, hasta }) {
  const elegibles = new Map(conexion.prepare(`
    SELECT mes, COUNT(*) AS total
    FROM (
      SELECT substr(t.fecha, 1, 7) AS mes, m.rut_alumno
      FROM atraso t
      JOIN matricula m ON m.id_matricula = t.id_matricula
      WHERE t.fecha BETWEEN ? AND ?
        AND t.justificado_portal = 0
        AND NOT ${sqlJustificado('m.rut_alumno', 't.fecha', 'atraso')}
      GROUP BY substr(t.fecha, 1, 7), m.rut_alumno
      HAVING COUNT(DISTINCT t.id_atraso) >= ${MINIMO_ATRASOS}
    )
    GROUP BY mes
    ORDER BY mes
  `).all(desde, hasta).map((fila) => [fila.mes, fila.total]));

  const porAlumnoMes = new Map();
  for (const incidente of obtenerIncidentes(conexion, { desde, hasta, tipo: 'atrasos' })) {
    if (incidente.justificado) continue;
    const clave = `${incidente.fecha.slice(0, 7)}::${incidente.rut}`;
    porAlumnoMes.set(clave, (porAlumnoMes.get(clave) || 0) + 1);
  }

  const casosPorRut = new Map();
  for (const caso of conexion.prepare('SELECT rut, creado_en, cerrado_en FROM caso').all()) {
    if (!casosPorRut.has(caso.rut)) casosPorRut.set(caso.rut, []);
    casosPorRut.get(caso.rut).push(caso);
  }

  const detectados = new Map();
  const atendidos = new Map();
  for (const [clave, total] of porAlumnoMes) {
    if (total < MINIMO_ATRASOS) continue;
    const [mes, rut] = clave.split('::');
    sumar(detectados, mes);
    if (casoVigente(casosPorRut.get(rut) || [], mes)) sumar(atendidos, mes);
  }

  return { elegibles, detectados, atendidos };
}

router.get('/', (req, res) => {
  try {
    const conexion = obtenerDb();
    const ahora = new Date();
    const hoy = fechaLocal(ahora);
    const anio = hoy.slice(0, 4);
    const mesActual = hoy.slice(0, 7);
    const diasSemana = obtenerDiasSemana(ahora);
    const desdeSemana = diasSemana[0].fecha;

    const conteoAsistencia = conexion.prepare(`
      SELECT
        SUM(CASE WHEN estado = 'P' THEN 1 ELSE 0 END) AS presentes,
        SUM(CASE WHEN estado IN ('A', 'F') THEN 1 ELSE 0 END) AS inasistencias
      FROM asistencia
      WHERE fecha = ?
    `).get(hoy);
    const inasistenciasSemana = conexion.prepare(`
      SELECT COUNT(*) AS total
      FROM asistencia
      WHERE fecha BETWEEN ? AND ? AND estado IN ('A', 'F')
    `).get(desdeSemana, hoy).total;
    const atrasosPorFecha = new Map(conexion.prepare(`
      SELECT fecha, COUNT(*) AS atrasos
      FROM atraso
      WHERE fecha BETWEEN ? AND ?
      GROUP BY fecha
    `).all(desdeSemana, hoy).map((fila) => [fila.fecha, fila.atrasos]));
    const sincronizacionesSemana = new Map(conexion.prepare(`
      SELECT fecha, COUNT(*) AS intentos, SUM(exitosa) AS exitosas
      FROM sync_ejecucion
      WHERE fecha BETWEEN ? AND ?
      GROUP BY fecha
    `).all(desdeSemana, hoy).map((fila) => [fila.fecha, fila]));

    const sincronizaciones = conexion.prepare(`
      SELECT COUNT(*) AS intentos, COALESCE(SUM(exitosa), 0) AS exitosas
      FROM sync_ejecucion
    `).get();
    const sincronizacionesPorDia = conexion.prepare(`
      SELECT fecha, COUNT(*) AS intentos, SUM(exitosa) AS exitosas
      FROM sync_ejecucion
      GROUP BY fecha
      ORDER BY fecha DESC
      LIMIT 7
    `).all().reverse();
    const { elegibles, detectados, atendidos } = obtenerReincidenciasPorMes(conexion, { desde: `${anio}-01-01`, hasta: hoy });
    const totalElegibles = elegibles.get(mesActual) || 0;
    const totalAlertas = detectados.get(mesActual) || 0;
    const totalAtendidos = atendidos.get(mesActual) || 0;
    const rto = conexion.prepare(`
      SELECT AVG(duracion_ms) AS promedio_ms, COUNT(duracion_ms) AS mediciones
      FROM justificativo
      WHERE tipo_documento <> @sinJustificar
    `).get({ sinJustificar: SIN_JUSTIFICAR });
    const rtoPorMes = conexion.prepare(`
      SELECT substr(creado_en, 1, 7) AS mes, AVG(duracion_ms) AS promedio_ms
      FROM justificativo
      WHERE duracion_ms IS NOT NULL AND creado_en IS NOT NULL
        AND tipo_documento <> @sinJustificar
      GROUP BY substr(creado_en, 1, 7)
      ORDER BY mes
    `).all({ sinJustificar: SIN_JUSTIFICAR });
    const valorTse = porcentaje(sincronizaciones.exitosas, sincronizaciones.intentos);
    const valorTadr = porcentaje(totalAlertas, totalElegibles);
    const valorRto = rto.mediciones
      ? Number((rto.promedio_ms / 1000).toFixed(2))
      : null;
    const porcentajeRto = valorRto == null
      ? 0
      : Math.max(0, Math.min(100, 100 - valorRto * 10));

    // Inicio (bandeja): últimos 20 días con registro de asistencia, para los mini gráficos.
    // % de asistencia = registros "presente" sobre el total del día (mismo criterio que Gráficos).
    const diasAsistencia = conexion.prepare(`
      SELECT fecha,
        SUM(CASE WHEN estado = 'P' THEN 1 ELSE 0 END) AS presentes,
        SUM(CASE WHEN estado IN ('A', 'F') THEN 1 ELSE 0 END) AS inasistencias,
        COUNT(*) AS registros
      FROM asistencia
      WHERE fecha <= ?
      GROUP BY fecha
      ORDER BY fecha DESC
      LIMIT 20
    `).all(hoy).reverse();
    const atrasosSerie = diasAsistencia.length
      ? new Map(conexion.prepare(`
          SELECT fecha, COUNT(*) AS atrasos
          FROM atraso
          WHERE fecha BETWEEN ? AND ?
          GROUP BY fecha
        `).all(diasAsistencia[0].fecha, diasAsistencia.at(-1).fecha).map((fila) => [fila.fecha, fila.atrasos]))
      : new Map();
    const serie = diasAsistencia.map((fila) => ({
      fecha: fila.fecha,
      asistencia: porcentaje(fila.presentes, fila.registros),
      inasistencias: fila.inasistencias,
      atrasos: atrasosSerie.get(fila.fecha) || 0,
    }));
    // "Hoy" = el último día con datos (hoy, o el anterior si hoy aún no hay), y su variación
    const ultimoDia = serie.at(-1) || null;
    const diaAnterior = serie.at(-2) || null;
    const resumenHoy = ultimoDia && {
      ...ultimoDia,
      esHoy: ultimoDia.fecha === hoy,
      variacion: diaAnterior ? {
        asistencia: Number((ultimoDia.asistencia - diaAnterior.asistencia).toFixed(1)),
        inasistencias: ultimoDia.inasistencias - diaAnterior.inasistencias,
        atrasos: ultimoDia.atrasos - diaAnterior.atrasos,
      } : null,
    };
    // Pendientes del mes: justificados vs sin justificar (inasistencias y atrasos)
    const incidentesMes = obtenerIncidentes(conexion, { desde: `${mesActual}-01`, hasta: hoy });
    const pendientesMes = {
      justificadas: incidentesMes.filter((i) => i.justificado).length,
      inasistenciasSinJustificar: incidentesMes.filter((i) => !i.justificado && i.tipo === 'inasistencia').length,
      atrasosSinJustificar: incidentesMes.filter((i) => !i.justificado && i.tipo === 'atraso').length,
    };

    res.json({
      kpis: {
        tse: {
          valor: valorTse,
          ayuda: sincronizaciones.intentos
            ? `${sincronizaciones.exitosas} de ${sincronizaciones.intentos} intentos · Meta ≥ 95%`
            : 'Sin intentos registrados · Meta ≥ 95%',
        },
        // valor: % detectado (meta 100 %). conteo.atendidos: de los detectados, los que tienen un caso
        // vigente este mes (abierto, o creado/cerrado en el mes); Inicio lo muestra como "1/3".
        tadr: {
          valor: valorTadr,
          conteo: { elegibles: totalElegibles, detectados: totalAlertas, atendidos: totalAtendidos },
        },
        rto: {
          valor: valorRto,
          pct: porcentajeRto,
          ayuda: rto.mediciones
            ? `${rto.mediciones} justificativos medidos · Meta < 10 s`
            : 'Sin mediciones todavía · Meta < 10 s',
        },
      },
      reincidencias: totalAlertas,
      serie,
      hoy: resumenHoy,
      // Por qué hoy no hay clases (fin de semana, feriado, vacaciones) o null: título de "Cómo va el día"
      sinClasesHoy: motivoSinClases(hoy),
      pendientesMes,
      inasistenciasSemana,
      inasistencias: [
        { name: 'Presentes', value: conteoAsistencia.presentes || 0, color: '#30d19b' },
        { name: 'Inasistencias', value: conteoAsistencia.inasistencias || 0, color: '#ff5a5f' },
      ],
      atrasos: diasSemana.map(({ fecha, dia }) => ({
        dia,
        atrasos: atrasosPorFecha.get(fecha) || 0,
      })),
      sincronizaciones: diasSemana.map(({ fecha, dia }) => {
        const registro = sincronizacionesSemana.get(fecha);
        return {
          dia,
          tse: registro ? porcentaje(registro.exitosas, registro.intentos) : null,
        };
      }),
      graficos: {
        tse: sincronizacionesPorDia.map((fila) => ({
          dia: fila.fecha.slice(5),
          tse: porcentaje(fila.exitosas, fila.intentos),
        })),
        tadr: [...elegibles.entries()].map(([mes, total]) => ({
          dia: mes,
          tadr: porcentaje(detectados.get(mes) || 0, total),
          atendidos: porcentaje(atendidos.get(mes) || 0, detectados.get(mes) || 0),
        })),
        rto: rtoPorMes.map((fila) => ({
          dia: fila.mes,
          rto: Number((fila.promedio_ms / 1000).toFixed(2)),
        })),
      },
    });
  } catch (error) {
    console.error('Error al consultar datos del dashboard:', error.message);
    res.status(500).json({ error: 'No se pudieron cargar los datos del dashboard.' });
  }
});

module.exports = router;
module.exports.obtenerReincidenciasPorMes = obtenerReincidenciasPorMes; // para las pruebas
