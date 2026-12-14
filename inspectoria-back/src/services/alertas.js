// Alertas de patrones de inasistencia (Auditar → Alertas).
//
// Detecta, por alumno y dentro de un rango:
// - mismo_dia: falta casi siempre el mismo día de la semana
// - fin_de_semana: sus faltas se pegan a fines de semana o días sin clases ("puentes")
// - licencias: muchas licencias médicas aprobadas (o varias de un solo día)
// - caida: su asistencia de las últimas semanas cayó respecto al resto del rango
// - falta_bloque: faltó a clases y volvió el mismo día (asistencia por clase)
// - anotaciones: muchas anotaciones negativas en el libro de clases (observaciones del portal)
// - asistencia_riesgo: alerta temprana, asistencia del año bajo el 90 % o bajo el 85 % (mínimo
//   para la promoción), con el margen que le queda (services/riesgo_asistencia.js)
//
// Las faltas justificadas también cuentan para los patrones de calendario: el patrón
// existe igual; en el detalle se indica cuántas están justificadas.

const { obtenerRegistrosAsistencia, resolverRango } = require('./incidentes');
const { codigoDeTipo, CODIGOS } = require('./justificativos');
const {
  riesgoAsistencia, porcentajeTruncado, textoPorcentaje, textoRecuperar,
} = require('./riesgo_asistencia');
const { TIPO_NEGATIVA } = require('./observaciones');
const { ALERTAS, ASISTENCIA_MINIMA } = require('../config/auditoria');

const TIPOS_ALERTA = ['mismo_dia', 'fin_de_semana', 'licencias', 'caida', 'falta_bloque', 'asistencia_riesgo', 'anotaciones'];
const ESTADOS_GESTION = ['revisada', 'citado', 'descartada'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_PLURAL = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
const CODIGO_LICENCIA = Number(Object.entries(CODIGOS).find(([, texto]) => texto.includes('LICENCIA'))[0]);

// 'YYYY-MM-DD' utilidades en UTC (sin desfases de zona horaria)
function aFecha(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}
const aIso = (fecha) => fecha.toISOString().slice(0, 10);
function sumarDias(iso, n) {
  const fecha = aFecha(iso);
  fecha.setUTCDate(fecha.getUTCDate() + n);
  return aIso(fecha);
}
const diaSemana = (iso) => aFecha(iso).getUTCDay();
const esFalta = (registro) => registro.estado === 'A' || registro.estado === 'F';
const pct = (parte, total) => (total ? Math.round(parte / total * 100) : 0);
const maxFecha = (fechas) => fechas.reduce((max, f) => (f > max ? f : max), '');

function clave(rut, tipo, variante) {
  return variante == null ? `${rut}:${tipo}` : `${rut}:${tipo}:${variante}`;
}

// Días de clase del colegio: días con alguna fila de asistencia (cualquier curso).
// Un día de semana sin filas, dentro del período con datos, se toma como "sin clases"
// (feriado o interferiado). Fuera del período con datos no se sabe, así que se asume
// que hubo clases para no inventar puentes en los bordes.
function calendarioClases(db) {
  const dias = new Set(db.prepare('SELECT DISTINCT fecha FROM asistencia').all().map((f) => f.fecha));
  const fechas = [...dias].sort();
  const primero = fechas[0];
  const ultimo = fechas.at(-1);
  const hayClases = (iso) => {
    const dia = diaSemana(iso);
    if (dia === 0 || dia === 6) return false;
    if (!primero || iso < primero || iso > ultimo) return true;
    return dias.has(iso);
  };
  return { dias, hayClases, ultimo };
}

function nombreAlumno(alumnos, rut) {
  return alumnos.get(rut) || { nombres: '', apellidos: rut };
}

function detectarMismoDia(rut, filas) {
  const umbral = ALERTAS.mismoDia;
  const faltas = filas.filter(esFalta);
  if (faltas.length < umbral.minFaltas) return null;
  const registrosPorDia = new Map();
  const faltasPorDia = new Map();
  for (const fila of filas) {
    const dia = diaSemana(fila.fecha);
    registrosPorDia.set(dia, (registrosPorDia.get(dia) || 0) + 1);
    if (esFalta(fila)) {
      if (!faltasPorDia.has(dia)) faltasPorDia.set(dia, []);
      faltasPorDia.get(dia).push(fila);
    }
  }
  const [dia, delDia] = [...faltasPorDia.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  const n = delDia.length;
  if (n < umbral.minEseDia || n / faltas.length < umbral.proporcion) return null;
  const tasaDia = n / registrosPorDia.get(dia);
  const otrosRegistros = filas.length - registrosPorDia.get(dia);
  const tasaOtros = otrosRegistros ? (faltas.length - n) / otrosRegistros : 0;
  if (tasaOtros > 0 && tasaDia < umbral.factor * tasaOtros) return null;
  const justificadas = delDia.filter((f) => f.justificado).length;
  return {
    clave: clave(rut, 'mismo_dia', dia),
    tipo: 'mismo_dia',
    prioridad: n >= umbral.alta ? 'alta' : 'media',
    titulo: `${n} de sus ${faltas.length} faltas fueron un ${DIAS[dia]}`,
    detalle: `Faltó el ${pct(n, registrosPorDia.get(dia))}% de los ${DIAS_PLURAL[dia]} con clases`
      + ` y el ${pct(faltas.length - n, otrosRegistros)}% del resto de los días.`
      + (justificadas ? ` ${justificadas} de esas faltas están justificadas.` : ''),
    evidencia: delDia.map((f) => f.fecha),
  };
}

function detectarFinDeSemana(rut, filas, calendario, fechasMismoDia) {
  const umbral = ALERTAS.finDeSemana;
  const faltas = filas.filter(esFalta);
  if (faltas.length < umbral.minFaltas) return null;
  const pegadas = faltas.filter((f) => !calendario.hayClases(sumarDias(f.fecha, -1))
    || !calendario.hayClases(sumarDias(f.fecha, 1)));
  if (pegadas.length < umbral.minFaltas || pegadas.length / faltas.length < umbral.proporcion) return null;
  // Si todas ya las explica "falta siempre el mismo día" (p. ej. solo lunes), no se repite
  if (pegadas.every((f) => fechasMismoDia.has(f.fecha))) return null;
  const feriados = pegadas.filter((f) => {
    const dia = diaSemana(f.fecha);
    return dia !== 1 && dia !== 5;
  }).length;
  const justificadas = pegadas.filter((f) => f.justificado).length;
  return {
    clave: clave(rut, 'fin_de_semana'),
    tipo: 'fin_de_semana',
    prioridad: 'media',
    titulo: `${pegadas.length} de sus ${faltas.length} faltas fueron justo antes o después de un fin de semana o feriado`,
    detalle: (feriados ? `${feriados} junto a feriados o interferiados. ` : '')
      + (justificadas ? `${justificadas} de esas faltas están justificadas.` : 'Ninguna está justificada.'),
    evidencia: pegadas.map((f) => f.fecha),
  };
}

function detectarCaida(rut, filas, referencia) {
  const umbral = ALERTAS.caida;
  if (filas.length < umbral.minDiasRango) return null;
  const desdeReciente = sumarDias(referencia, -(umbral.diasRecientes - 1));
  const recientes = filas.filter((f) => f.fecha >= desdeReciente && f.fecha <= referencia);
  const anteriores = filas.filter((f) => f.fecha < desdeReciente);
  if (recientes.length < umbral.minDiasRecientes || anteriores.length < umbral.minDiasRecientes) return null;
  const asistencia = (lista) => lista.filter((f) => f.estado === 'P').length / lista.length * 100;
  const antes = asistencia(anteriores);
  const ahora = asistencia(recientes);
  if (antes - ahora < umbral.puntos) return null;
  const semanas = Math.round(umbral.diasRecientes / 7);
  // Título en días concretos ("faltó 6 de sus últimos 10 días de clases"); el cambio de % va al detalle
  const faltasRecientes = recientes.filter(esFalta);
  return {
    clave: clave(rut, 'caida'),
    tipo: 'caida',
    prioridad: 'alta',
    titulo: `Faltó ${faltasRecientes.length} de sus últimos ${recientes.length} días de clases`,
    detalle: `Su asistencia bajó de ${Math.round(antes)} % a ${Math.round(ahora)} % (últimas ${semanas} semanas,`
      + ` hasta el ${referencia.split('-').reverse().join('-')}).`,
    evidencia: faltasRecientes.map((f) => f.fecha),
  };
}

// Licencias médicas aprobadas que se cruzan con el rango (persisten aunque se borre la asistencia)
function detectarLicencias(db, { desde, hasta, curso }) {
  const umbral = ALERTAS.licencias;
  const filas = db.prepare(`
    SELECT j.rut_alumno AS rut, j.tipo_documento, j.fecha_inicio, j.fecha_fin,
      a.nombres, a.apellidos,
      (SELECT c.nombre FROM matricula m JOIN curso c ON c.id_curso = m.id_curso
        WHERE m.rut_alumno = j.rut_alumno ORDER BY m.anio DESC LIMIT 1) AS curso
    FROM justificativo j
    JOIN alumno a ON a.rut = j.rut_alumno
    WHERE j.estado_documento = 'APROBADO'
      AND (j.aplica_a IS NULL OR j.aplica_a = 'inasistencia')
      AND j.fecha_inicio <= @hasta AND j.fecha_fin >= @desde
    ORDER BY j.fecha_inicio
  `).all({ desde, hasta });

  const porAlumno = new Map();
  for (const fila of filas) {
    if (codigoDeTipo(fila.tipo_documento) !== CODIGO_LICENCIA) continue;
    if (!fila.curso || (curso && fila.curso !== curso)) continue;
    if (!porAlumno.has(fila.rut)) porAlumno.set(fila.rut, []);
    porAlumno.get(fila.rut).push(fila);
  }

  const alertas = [];
  for (const [rut, licencias] of porAlumno) {
    const duracion = (l) => Math.round((aFecha(l.fecha_fin) - aFecha(l.fecha_inicio)) / 86400000) + 1;
    const cortas = licencias.filter((l) => duracion(l) <= umbral.diasCorta).length;
    if (licencias.length < umbral.minLicencias && cortas < umbral.minCortas) continue;
    const dias = licencias.reduce((total, l) => total + duracion(l), 0);
    const { nombres, apellidos, curso: cursoAlumno } = licencias[0];
    alertas.push({
      clave: clave(rut, 'licencias', hasta.slice(0, 4)),
      tipo: 'licencias',
      prioridad: licencias.length >= umbral.alta ? 'alta' : 'media',
      rut, nombres, apellidos, curso: cursoAlumno,
      titulo: `${licencias.length} licencia${licencias.length === 1 ? '' : 's'} médica${licencias.length === 1 ? '' : 's'}`
        + (cortas ? ` (${cortas} de ${umbral.diasCorta === 1 ? '1 día' : `hasta ${umbral.diasCorta} días`})` : ''),
      detalle: `Cubren ${dias} día${dias === 1 ? '' : 's'} en total.`
        + (cortas >= umbral.minCortas ? ' Varias licencias cortas pueden merecer una conversación con el apoderado.' : ''),
      evidencia: licencias.map((l) => l.fecha_inicio),
    });
  }
  return alertas;
}

// Faltó a un bloque y después volvió a clases el mismo día (P o T en un bloque posterior).
// No cuentan las ausencias al final del día (probable retiro anticipado) ni la falta al día completo.
function detectarFaltasBloque(db, { desde, hasta, curso }) {
  const umbral = ALERTAS.faltaBloque;
  const filas = db.prepare(`
    SELECT al.rut, al.nombres, al.apellidos, c.nombre AS curso,
      ac.fecha, ac.hora_inicio, ac.hora_fin, ac.estado
    FROM asistencia_clase ac
    JOIN matricula m ON m.id_matricula = ac.id_matricula
    JOIN alumno al   ON al.rut = m.rut_alumno
    JOIN curso c     ON c.id_curso = m.id_curso
    WHERE ac.fecha BETWEEN @desde AND @hasta AND (@curso IS NULL OR c.nombre = @curso)
    ORDER BY al.rut, ac.fecha, ac.hora_inicio
  `).all({ desde, hasta, curso: curso || null });

  // rut::curso -> fecha -> bloques del día en orden
  const porAlumno = new Map();
  for (const fila of filas) {
    const k = `${fila.rut}::${fila.curso}`;
    if (!porAlumno.has(k)) porAlumno.set(k, { ...fila, dias: new Map() });
    const dias = porAlumno.get(k).dias;
    if (!dias.has(fila.fecha)) dias.set(fila.fecha, []);
    dias.get(fila.fecha).push(fila);
  }

  const alertas = [];
  for (const { rut, nombres, apellidos, curso: cursoAlumno, dias } of porAlumno.values()) {
    const fechas = [];
    const porBloque = new Map();
    for (const [fecha, bloques] of dias) {
      const perdidos = bloques.filter((b, i) => b.estado === 'A'
        && bloques.slice(i + 1).some((s) => s.estado === 'P' || s.estado === 'T'));
      if (!perdidos.length) continue;
      fechas.push(fecha);
      for (const b of perdidos) {
        const nombre = `${b.hora_inicio}–${b.hora_fin}`;
        porBloque.set(nombre, (porBloque.get(nombre) || 0) + 1);
      }
    }
    if (fechas.length < umbral.minDias) continue;
    const total = [...porBloque.values()].reduce((a, b) => a + b, 0);
    const [bloque, veces] = [...porBloque.entries()].sort((a, b) => b[1] - a[1])[0];
    alertas.push({
      clave: clave(rut, 'falta_bloque'),
      tipo: 'falta_bloque',
      prioridad: fechas.length >= umbral.alta ? 'alta' : 'media',
      rut, nombres, apellidos, curso: cursoAlumno,
      titulo: `Faltó a clases en ${fechas.length} días en que sí asistió al colegio`,
      detalle: `${total} bloque${total === 1 ? '' : 's'} perdido${total === 1 ? '' : 's'} antes de volver a clases.`
        + (veces > 1 ? ` El más repetido: ${bloque} (${veces} veces).` : ''),
      evidencia: fechas,
    });
  }
  return alertas;
}

// ---- Alerta temprana de asistencia ----
const fechaCorta = (iso) => iso.split('-').reverse().join('-');

// Anotaciones negativas del libro de clases en el rango, por alumno
function detectarAnotaciones(db, { desde, hasta, curso }) {
  const umbral = ALERTAS.anotaciones;
  const filas = db.prepare(`
    SELECT al.rut, al.nombres, al.apellidos, c.nombre AS curso, o.fecha, o.asignatura
    FROM observacion o
    JOIN matricula m ON m.id_matricula = o.id_matricula
    JOIN alumno al   ON al.rut = m.rut_alumno
    JOIN curso c     ON c.id_curso = m.id_curso
    WHERE o.tipo = @negativa AND o.fecha BETWEEN @desde AND @hasta AND (@curso IS NULL OR c.nombre = @curso)
    ORDER BY al.rut, o.fecha
  `).all({ desde, hasta, curso: curso || null, negativa: TIPO_NEGATIVA });

  const porAlumno = new Map();
  for (const fila of filas) {
    if (!porAlumno.has(fila.rut)) porAlumno.set(fila.rut, []);
    porAlumno.get(fila.rut).push(fila);
  }

  const alertas = [];
  for (const [rut, anotaciones] of porAlumno) {
    if (anotaciones.length < umbral.minNegativas) continue;
    const porAsignatura = new Map();
    for (const { asignatura } of anotaciones) {
      const nombre = asignatura || 'Sin asignatura';
      porAsignatura.set(nombre, (porAsignatura.get(nombre) || 0) + 1);
    }
    const asignaturas = [...porAsignatura].sort((a, b) => b[1] - a[1]).map(([n, veces]) => `${n} (${veces})`);
    const { nombres, apellidos, curso: cursoAlumno } = anotaciones[0];
    alertas.push({
      clave: clave(rut, 'anotaciones'),
      tipo: 'anotaciones',
      prioridad: anotaciones.length >= umbral.alta ? 'alta' : 'media',
      rut, nombres, apellidos, curso: cursoAlumno,
      titulo: `${anotaciones.length} anotaciones negativas`,
      detalle: `Asignaturas: ${asignaturas.join(', ')}. La última, el ${fechaCorta(anotaciones.at(-1).fecha)}.`,
      evidencia: anotaciones.map((a) => a.fecha),
    });
  }
  return alertas;
}

// Asistencia del año (1 de enero → hasta) de los alumnos en riesgo o bajo el mínimo:
// { alumnos: [{ rut, nombres, apellidos, curso, dias, faltas, justificadas, desde, fechasFaltas,
//   riesgo }], faltanMeses } ordenados del % más bajo al más alto. faltanMeses: true si falta
// descargar algún mes del año escolar (el % es solo de lo descargado). La usan las alertas e Inicio.
// Con `inicio` y `fin` (un semestre) el % se cuenta desde `inicio` y los días que quedan para
// recuperarlo, hasta `fin`; sin ellos, el año.
function asistenciaEnRiesgo(db, {
  hasta, curso, inicio, fin,
}) {
  const anio = hasta.slice(0, 4);
  const desde = inicio || `${anio}-01-01`;
  const porAlumno = new Map();
  for (const registro of obtenerRegistrosAsistencia(db, { desde, hasta, curso })) {
    const k = `${registro.rut}::${registro.curso}`;
    if (!porAlumno.has(k)) porAlumno.set(k, { rut: registro.rut, curso: registro.curso, filas: [] });
    porAlumno.get(k).filas.push(registro);
  }
  const nombres = new Map(db.prepare('SELECT rut, nombres, apellidos FROM alumno').all().map((a) => [a.rut, a]));
  const alumnos = [];
  for (const { rut, curso: cursoAlumno, filas } of porAlumno.values()) {
    const faltas = filas.filter(esFalta);
    const riesgo = riesgoAsistencia({
      dias: filas.length, presentes: filas.length - faltas.length, ultimaFecha: filas.at(-1).fecha, fin,
    });
    if (!riesgo) continue;
    // Última falta con la que el % del año pasó de ≥85 % a <85 % (solo si hoy sigue bajo; se cuenta
    // desde que hay días suficientes para que el % sea confiable)
    let fechaCruce = null;
    if (riesgo.nivel === 'bajo') {
      let dias = 0;
      let presentes = 0;
      let estabaBajo = false;
      for (const fila of filas) {
        dias += 1;
        if (!esFalta(fila)) presentes += 1;
        if (dias < ALERTAS.asistencia.minDias) continue;
        const bajo = presentes * 100 < ASISTENCIA_MINIMA * dias;
        if (bajo && !estabaBajo) fechaCruce = fila.fecha;
        estabaBajo = bajo;
      }
    }
    alumnos.push({
      rut,
      curso: cursoAlumno,
      ...nombreAlumno(nombres, rut),
      dias: filas.length,
      faltas: faltas.length,
      justificadas: faltas.filter((f) => f.justificado).length,
      desde: filas[0].fecha, // las filas vienen ordenadas por fecha
      fechasFaltas: faltas.map((f) => f.fecha),
      fechasSinJustificar: faltas.filter((f) => !f.justificado).map((f) => f.fecha),
      fechaCruce,
      riesgo,
    });
  }
  alumnos.sort((a, b) => a.riesgo.porcentaje - b.riesgo.porcentaje || a.apellidos.localeCompare(b.apellidos));
  const inicioEscolar = `${anio}-03-01`;
  const { faltantes } = resolverRango(db, {
    desde: desde > inicioEscolar ? desde : inicioEscolar, hasta, tipo: 'inasistencias',
  });
  return { alumnos, faltanMeses: Boolean(faltantes.asistencia?.meses?.length) };
}

const NOMBRE_SEMESTRE = { 1: '1.er semestre', 2: '2.º semestre' };

// El % es del año escolar (o del semestre, si se filtra por semestre: `semestre` = { numero, desde,
// hasta }), pero solo se alerta a quienes faltaron dentro del período elegido (con "Últimos 30 días",
// los que siguen faltando; con un semestre, todos los en riesgo en él)
function detectarAsistenciaRiesgo(db, {
  desde, hasta, curso, semestre,
}) {
  const { alumnos, faltanMeses } = asistenciaEnRiesgo(db, {
    hasta, curso, inicio: semestre?.desde, fin: semestre?.hasta,
  });
  const de = semestre ? `del ${NOMBRE_SEMESTRE[semestre.numero]}` : 'del año';
  return alumnos.filter((a) => a.fechasFaltas.some((fecha) => fecha >= desde)).map((a) => {
    const { riesgo } = a;
    const porcentaje = textoPorcentaje(riesgo.porcentaje);
    const titulo = riesgo.nivel === 'bajo'
      ? `Asistencia ${de} ${porcentaje} %, bajo el ${ASISTENCIA_MINIMA} %: ${textoRecuperar(riesgo, semestre ? 'este semestre' : 'este año')}`
      : `Asistencia ${de} ${porcentaje} %: con ${riesgo.margen + 1} ${riesgo.margen + 1 === 1 ? 'falta' : 'faltas'} más `
        + `baja del ${ASISTENCIA_MINIMA} %`;
    // La gestión del semestre es aparte de la del año ('2026-s2')
    const variante = semestre ? `${hasta.slice(0, 4)}-s${semestre.numero}` : hasta.slice(0, 4);
    return {
      clave: clave(a.rut, 'asistencia_riesgo', variante),
      tipo: 'asistencia_riesgo',
      prioridad: riesgo.nivel === 'bajo' ? 'alta' : 'media',
      rut: a.rut, nombres: a.nombres, apellidos: a.apellidos, curso: a.curso,
      titulo,
      detalle: `${a.faltas} ${a.faltas === 1 ? 'falta' : 'faltas'}`
        + (a.justificadas ? ` (${a.justificadas} justificada${a.justificadas === 1 ? '' : 's'})` : '')
        + ` en ${a.dias} días con clases desde el ${fechaCorta(a.desde)}`
        + (faltanMeses ? ' (faltan meses por descargar)' : '')
        + `. El ${ASISTENCIA_MINIMA} % es el mínimo de asistencia para la promoción`
        // Las justificadas no suben el %, pero pesan si el director autoriza la promoción con menos
        + (riesgo.nivel === 'bajo' && a.justificadas
          ? `; contando las justificadas como asistencia tendría ${
            textoPorcentaje(porcentajeTruncado(a.dias - a.faltas + a.justificadas, a.dias))
          } %, y el director puede autorizarla con menos (Decreto 67).`
          : '.'),
      // Las faltas del año o del semestre (chips y conteos)
      evidencia: [...a.fechasFaltas],
      // Lo que devuelve a pendientes una alerta ya atendida: una falta nueva SIN justificar o haber
      // bajado del 85 % después (una falta ya justificada no le pide nada nuevo al inspector)
      reabreCon: [...a.fechasSinJustificar, a.fechaCruce].filter(Boolean),
      fechasSinJustificar: [...a.fechasSinJustificar],
      fechaCruce: a.fechaCruce,
    };
  });
}

// Devuelve { alertas, datosSuficientes, diasConDatos }. `semestre` (opcional): { numero, desde, hasta }
// para que la alerta de asistencia use el % del semestre
function detectarAlertas(db, {
  desde, hasta, curso, semestre,
}) {
  if (!desde || !hasta) return { alertas: [], datosSuficientes: false, diasConDatos: 0 };
  const calendario = calendarioClases(db);
  const diasConDatos = [...calendario.dias].filter((d) => d >= desde && d <= hasta).length;
  const datosSuficientes = diasConDatos >= ALERTAS.minDiasRango;
  const alumnos = new Map(db.prepare('SELECT rut, nombres, apellidos FROM alumno').all().map((a) => [a.rut, a]));
  const alertas = [];

  if (datosSuficientes) {
    const referencia = hasta < calendario.ultimo ? hasta : calendario.ultimo;
    const porAlumno = new Map();
    for (const registro of obtenerRegistrosAsistencia(db, { desde, hasta, curso })) {
      const k = `${registro.rut}::${registro.curso}`;
      if (!porAlumno.has(k)) porAlumno.set(k, { rut: registro.rut, curso: registro.curso, filas: [] });
      porAlumno.get(k).filas.push(registro);
    }
    for (const { rut, curso: cursoAlumno, filas } of porAlumno.values()) {
      const base = { rut, curso: cursoAlumno, ...nombreAlumno(alumnos, rut) };
      const mismoDia = detectarMismoDia(rut, filas);
      const fechasMismoDia = new Set(mismoDia?.evidencia || []);
      for (const alerta of [
        mismoDia,
        detectarFinDeSemana(rut, filas, calendario, fechasMismoDia),
        detectarCaida(rut, filas, referencia),
      ]) {
        if (alerta) alertas.push({ ...base, ...alerta });
      }
    }
  }
  // Las licencias, la asistencia por clase, la asistencia del año y las anotaciones no dependen del calendario
  // de asistencia diaria del período (la del año sí se limita a quienes faltaron en él)
  alertas.push(...detectarLicencias(db, { desde, hasta, curso }));
  alertas.push(...detectarFaltasBloque(db, { desde, hasta, curso }));
  alertas.push(...detectarAsistenciaRiesgo(db, {
    desde, hasta, curso, semestre,
  }));
  alertas.push(...detectarAnotaciones(db, { desde, hasta, curso }));

  for (const alerta of alertas) {
    alerta.evidencia.sort();
    alerta.ultimaEvidencia = maxFecha(alerta.evidencia);
    alerta.nombres = alerta.nombres ?? '';
  }
  return { alertas, datosSuficientes, diasConDatos };
}

// Cruza las alertas con su gestión. Una alerta gestionada vuelve a "nueva" si aparece
// evidencia posterior a la fecha en que se gestionó (alerta.reabreCon si la regla lo define;
// si no, toda la evidencia). cayoBajoMinimo: la de asistencia volvió por bajar del 85 % después.
function aplicarGestion(alertas, gestiones) {
  const porClave = new Map(gestiones.map((g) => [g.clave, g]));
  const orden = { alta: 0, media: 1 };
  return alertas.map((alerta) => {
    const gestion = porClave.get(alerta.clave) || null;
    if (!gestion) return { ...alerta, estado: 'nueva', gestion: null, casosNuevos: 0, cayoBajoMinimo: false };
    // Fecha local del PC (actualizado_en está en UTC; de noche en Chile ya sería "mañana")
    const momento = new Date(gestion.actualizado_en);
    const desdeGestion = `${momento.getFullYear()}-${String(momento.getMonth() + 1).padStart(2, '0')}-${String(momento.getDate()).padStart(2, '0')}`;
    const nuevas = new Set((alerta.reabreCon ?? alerta.evidencia).filter((fecha) => fecha > desdeGestion));
    const cayoBajoMinimo = Boolean(alerta.fechaCruce && alerta.fechaCruce > desdeGestion);
    // casosNuevos: faltas nuevas que cuentan (el cruce bajo el 85 % no es una falta aparte)
    const casosNuevos = alerta.tipo === 'asistencia_riesgo'
      ? (alerta.fechasSinJustificar || []).filter((fecha) => fecha > desdeGestion).length
      : nuevas.size;
    return {
      ...alerta,
      estado: nuevas.size ? 'nueva' : gestion.estado,
      gestion,
      casosNuevos,
      cayoBajoMinimo,
    };
  }).sort((a, b) => (a.estado === 'nueva' ? 0 : 1) - (b.estado === 'nueva' ? 0 : 1)
    || orden[a.prioridad] - orden[b.prioridad]
    || b.ultimaEvidencia.localeCompare(a.ultimaEvidencia));
}

module.exports = {
  detectarAlertas, aplicarGestion, asistenciaEnRiesgo, TIPOS_ALERTA, ESTADOS_GESTION,
};
