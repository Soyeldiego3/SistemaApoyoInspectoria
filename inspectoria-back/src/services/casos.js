// Casos y citaciones (Fase 4): seguimiento de un alumno por un motivo y citaciones al apoderado.
// Las rutas están en routes/casos.js; la carta en PDF en services/carta_citacion.js.
// Todas las consultas son parametrizadas y cada entrada se valida antes de escribir (OWASP, PR-05).
const { normalizarRut, transaccion } = require('./asistencia');
const { obtenerIncidentes } = require('./incidentes');
const { TIPOS_ALERTA } = require('./alertas');
const { esFeriado } = require('./feriados');

const MOTIVOS = ['inasistencias', 'atrasos', 'patron', 'otro'];
const ESTADOS_CITACION = ['agendada', 'realizada', 'no_asistio', 'cancelada'];
const RUT = /^[0-9kK.-]{3,15}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const CLAVE_ALERTA = new RegExp(`^([0-9kK.-]{3,15}):(${TIPOS_ALERTA.join('|')})(?::[0-9]{1,4})?$`);
const LUGAR_POR_DEFECTO = 'Oficina de Inspectoría';
const DIAS_AGENDA = 14;
// Cada citación ocupa 30 minutos de Inspectoría: no se agendan dos a menos de eso el mismo día.
// Horario: de 08:00 a 17:30 (la última termina a las 18:00), en bloques de :00 o :30.
const BLOQUE_MINUTOS = 30;
const HORARIO_DESDE = 8 * 60;
const HORARIO_HASTA = 17 * 60 + 30;
const aMinutos = (hora) => {
  const [h, m] = hora.split(':').map(Number);
  return h * 60 + m;
};

class ErrorCaso extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

const ahora = () => new Date().toISOString();
const pad = (n) => String(n).padStart(2, '0');
// Fecha local del PC en YYYY-MM-DD (sin pasar por UTC, que en Chile puede cambiar el día)
const fechaLocal = (fecha = new Date()) => `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
const sumarDias = (iso, dias) => {
  const [a, m, d] = iso.split('-').map(Number);
  return fechaLocal(new Date(a, m - 1, d + dias));
};

// Texto opcional: null si viene vacío; error si no es texto o supera el largo máximo
function textoOpcional(valor, max, campo) {
  if (valor === undefined || valor === null || valor === '') return null;
  if (typeof valor !== 'string' || valor.length > max) {
    throw new ErrorCaso(400, `${campo} no es válido (máximo ${max} caracteres).`);
  }
  return valor.trim() || null;
}

function fechaValida(valor, campo) {
  if (typeof valor !== 'string' || !FECHA.test(valor) || Number.isNaN(Date.parse(valor))) {
    throw new ErrorCaso(400, `${campo} no es válida.`);
  }
  return valor;
}

// Estado del caso según sus citaciones: una agendada pendiente → citado; si no, una reunión
// realizada → seguimiento; si no hay ninguna de las dos → abierto
function estadoSegunCitaciones(db, idCaso) {
  const filas = db.prepare('SELECT estado FROM citacion WHERE id_caso = ?').all(idCaso).map((f) => f.estado);
  if (filas.includes('agendada')) return 'citado';
  if (filas.includes('realizada')) return 'seguimiento';
  return 'abierto';
}

function obtenerFilaCaso(db, idCaso) {
  const caso = db.prepare('SELECT * FROM caso WHERE id_caso = ?').get(idCaso);
  if (!caso) throw new ErrorCaso(404, 'El caso no existe.');
  return caso;
}

// ¿El alumno figura en los datos sincronizados? Sí, si tiene matrícula en el año más reciente
// (la misma regla que las exportaciones). Al cerrar la app se borran las matrículas: sin datos
// sincronizados no se puede saber, y se devuelve null (no se marca ni se bloquea nada).
const anioDatos = (db) => db.prepare('SELECT MAX(anio) AS anio FROM matricula').get().anio ?? null;

function alumnoEnDatos(db, rut) {
  const anio = anioDatos(db);
  if (anio === null) return null;
  return Boolean(db.prepare('SELECT 1 FROM matricula WHERE rut_alumno = ? AND anio = ?').get(rut, anio));
}

// Para las listas: los RUT matriculados en el año (una sola consulta), o null sin datos
function rutsMatriculados(db) {
  const anio = anioDatos(db);
  if (anio === null) return null;
  return new Set(db.prepare('SELECT DISTINCT rut_alumno FROM matricula WHERE anio = ?').all(anio).map((f) => f.rut_alumno));
}
const enDatosDe = (matriculados, rut) => (matriculados ? matriculados.has(rut) : null);
const SIN_ALUMNO = 'El alumno no figura en los datos sincronizados del año (puede haberse retirado).';

// Reincidencia: inasistencias y atrasos sin justificar POSTERIORES a la última reunión realizada,
// para los casos en seguimiento. Una sola consulta para todos (desde la reunión más antigua).
// Solo ve lo que está sincronizado en la base.
function calcularReincidencia(db, casos) {
  const seguidos = casos.filter((c) => c.estado === 'seguimiento' && c.ultimaReunion);
  const resultado = new Map();
  if (!seguidos.length) return resultado;
  const hoy = fechaLocal();
  const desde = seguidos.map((c) => c.ultimaReunion.fecha).sort()[0];
  if (desde >= hoy) return resultado;
  const sinJustificar = obtenerIncidentes(db, { desde: sumarDias(desde, 1), hasta: hoy }).filter((i) => !i.justificado);
  for (const caso of seguidos) {
    const posteriores = sinJustificar.filter((i) => i.rut === caso.rut && i.fecha > caso.ultimaReunion.fecha);
    const inasistencias = posteriores.filter((i) => i.tipo === 'inasistencia').length;
    const atrasos = posteriores.filter((i) => i.tipo === 'atraso').length;
    if (inasistencias || atrasos) resultado.set(caso.id_caso, { inasistencias, atrasos });
  }
  return resultado;
}

// Agrega a cada caso sus citaciones, la próxima agendada, la última reunión, la reincidencia y
// enDatos (si el alumno figura en los datos sincronizados: true | false | null sin datos)
function completarCasos(db, casos, citaciones) {
  const matriculados = rutsMatriculados(db);
  const porCaso = new Map();
  for (const cit of citaciones) {
    if (!porCaso.has(cit.id_caso)) porCaso.set(cit.id_caso, []);
    porCaso.get(cit.id_caso).push({ ...cit, compromiso: cit.compromiso === null ? null : Boolean(cit.compromiso) });
  }
  const conCitaciones = casos.map((caso) => {
    const lista = porCaso.get(caso.id_caso) || [];
    const agendadas = lista.filter((c) => c.estado === 'agendada');
    const realizadas = lista.filter((c) => c.estado === 'realizada');
    return {
      ...caso,
      citaciones: lista,
      proximaCitacion: agendadas[0] || null,
      ultimaReunion: realizadas.at(-1) || null,
    };
  });
  const reincidencia = calcularReincidencia(db, conCitaciones);
  return conCitaciones.map((caso) => ({
    ...caso,
    reincide: reincidencia.get(caso.id_caso) || null,
    enDatos: enDatosDe(matriculados, caso.rut),
  }));
}

// ---- Consultas ----

// estado: 'abiertos' (todo menos cerrados) | 'cerrado' | vacío (todos). rut: los casos de un alumno.
function listarCasos(db, { estado, rut } = {}) {
  const condiciones = [];
  const parametros = {};
  if (estado === 'abiertos') condiciones.push("c.estado <> 'cerrado'");
  else if (estado === 'cerrado') condiciones.push("c.estado = 'cerrado'");
  else if (estado) throw new ErrorCaso(400, 'Filtro de estado no válido.');
  if (rut !== undefined && rut !== '') {
    if (typeof rut !== 'string' || !RUT.test(rut)) throw new ErrorCaso(400, 'RUT no válido.');
    condiciones.push('c.rut = @rut');
    parametros.rut = normalizarRut(rut);
  }
  const donde = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const casos = db.prepare(`SELECT c.* FROM caso c ${donde} ORDER BY c.actualizado_en DESC`).all(parametros);
  const citaciones = casos.length
    ? db.prepare(`
        SELECT ci.* FROM citacion ci
        WHERE ci.id_caso IN (SELECT c.id_caso FROM caso c ${donde})
        ORDER BY ci.fecha, ci.hora
      `).all(parametros)
    : [];
  return completarCasos(db, casos, citaciones);
}

function obtenerCaso(db, idCaso) {
  const caso = obtenerFilaCaso(db, idCaso);
  // id_acta: la foto del acta firmada de esa reunión (evidencia con id_citacion), si se subió
  const citaciones = db.prepare(`
    SELECT ci.*, (SELECT e.id_evidencia FROM evidencia e WHERE e.id_citacion = ci.id_citacion
                  ORDER BY e.id_evidencia DESC LIMIT 1) AS id_acta
    FROM citacion ci WHERE ci.id_caso = ? ORDER BY ci.fecha, ci.hora
  `).all(idCaso);
  return completarCasos(db, [caso], citaciones)[0];
}

// Citaciones agendadas del rango (por defecto, de hoy a 14 días) y las vencidas: agendadas con
// fecha pasada a las que aún no se les registra el resultado de la reunión. Cada fila lleva enDatos.
// Con historial (vista semanal de la agenda y su impresión), el rango trae también las reuniones
// ya registradas (realizada / no asistió); las canceladas nunca.
const ESTADOS_AGENDA = "('agendada')";
const ESTADOS_HISTORIAL = "('agendada','realizada','no_asistio')";
function agenda(db, { desde, hasta, historial } = {}) {
  const hoy = fechaLocal();
  const inicio = desde ? fechaValida(desde, 'La fecha de inicio') : hoy;
  const fin = hasta ? fechaValida(hasta, 'La fecha de término') : sumarDias(hoy, DIAS_AGENDA);
  const conHistorial = historial === true || historial === '1' || historial === 'true';
  const matriculados = rutsMatriculados(db);
  // estados: una de las dos constantes de arriba (nunca un valor de la petición)
  const consulta = (estados, condicion, parametros) => db.prepare(`
    SELECT ci.*, c.rut, c.nombres, c.apellidos, c.curso, c.motivo
    FROM citacion ci JOIN caso c ON c.id_caso = ci.id_caso
    WHERE ci.estado IN ${estados} AND ${condicion}
    ORDER BY ci.fecha, ci.hora
  `).all(parametros).map((fila) => ({ ...fila, enDatos: enDatosDe(matriculados, fila.rut) }));
  return {
    desde: inicio,
    hasta: fin,
    citaciones: consulta(conHistorial ? ESTADOS_HISTORIAL : ESTADOS_AGENDA, 'ci.fecha BETWEEN @inicio AND @fin', { inicio, fin }),
    vencidas: consulta(ESTADOS_AGENDA, 'ci.fecha < @hoy', { hoy }),
  };
}

// ---- Cambios ----

// Copia el nombre y el curso del alumno al abrir el caso. El alumno debe figurar en los datos
// sincronizados (matriculado en el año más reciente): no se cita a quien se retiró.
function crearCaso(db, { rut, motivo, descripcion, clave_alerta: claveAlerta } = {}, usuario = null) {
  if (typeof rut !== 'string' || !RUT.test(rut)) throw new ErrorCaso(400, 'RUT no válido.');
  if (!MOTIVOS.includes(motivo)) throw new ErrorCaso(400, 'Motivo no válido.');
  let clave = null;
  if (claveAlerta !== undefined && claveAlerta !== null && claveAlerta !== '') {
    if (typeof claveAlerta !== 'string' || !CLAVE_ALERTA.test(claveAlerta)) throw new ErrorCaso(400, 'Alerta no válida.');
    clave = claveAlerta;
  }
  const anio = anioDatos(db);
  if (anio === null) throw new ErrorCaso(409, 'Todavía no hay datos sincronizados. Sincroniza primero.');
  const alumno = db.prepare(`
    SELECT a.rut, a.nombres, a.apellidos, c.nombre AS curso
    FROM alumno a
    JOIN matricula m ON m.rut_alumno = a.rut AND m.anio = ?
    JOIN curso c ON c.id_curso = m.id_curso
    WHERE a.rut = ?
    LIMIT 1
  `).get(anio, normalizarRut(rut));
  if (!alumno) throw new ErrorCaso(404, `${SIN_ALUMNO} Si es un alumno nuevo, sincroniza primero.`);
  const momento = ahora();
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO caso (rut, nombres, apellidos, curso, motivo, descripcion, estado, clave_alerta,
                      creado_en, creado_por, actualizado_en)
    VALUES (@rut, @nombres, @apellidos, @curso, @motivo, @descripcion, 'abierto', @clave,
            @momento, @usuario, @momento)
  `).run({
    ...alumno,
    motivo,
    descripcion: textoOpcional(descripcion, 1000, 'La descripción'),
    clave,
    momento,
    usuario,
  });
  return Number(lastInsertRowid);
}

// Solo se edita la descripción, se cierra (con comentario) o se reabre. Al reabrir, el estado
// vuelve al que corresponde según sus citaciones.
function actualizarCaso(db, idCaso, { descripcion, estado, cierre } = {}) {
  const caso = obtenerFilaCaso(db, idCaso);
  const cambios = {};
  if (descripcion !== undefined) cambios.descripcion = textoOpcional(descripcion, 1000, 'La descripción');
  if (estado !== undefined) {
    if (estado === 'cerrado') {
      if (caso.estado === 'cerrado') throw new ErrorCaso(409, 'El caso ya está cerrado.');
      cambios.estado = 'cerrado';
      cambios.cierre = textoOpcional(cierre, 1000, 'El comentario de cierre');
      cambios.cerrado_en = ahora();
    } else if (estado === 'abierto') {
      if (caso.estado !== 'cerrado') throw new ErrorCaso(409, 'El caso no está cerrado.');
      cambios.estado = estadoSegunCitaciones(db, idCaso);
      cambios.cierre = null;
      cambios.cerrado_en = null;
    } else {
      throw new ErrorCaso(400, 'Un caso solo se puede cerrar o reabrir.');
    }
  }
  if (!Object.keys(cambios).length) throw new ErrorCaso(400, 'No hay cambios.');
  // Las columnas vienen de la lista fija de arriba (nunca del usuario)
  const columnas = Object.keys(cambios).map((col) => `${col} = @${col}`).join(', ');
  db.prepare(`UPDATE caso SET ${columnas}, actualizado_en = @momento WHERE id_caso = @idCaso`)
    .run({ ...cambios, momento: ahora(), idCaso });
  return obtenerCaso(db, idCaso);
}

// Nueva citación: el caso pasa a "citado". Si el caso nació de una alerta, la alerta queda
// como "Apoderado citado" con una nota que lo explica.
// No se permite si ese día ya hay otra citación agendada a menos de 30 minutos (en cualquier
// lugar: atiende Inspectoría). Las canceladas o ya registradas no ocupan horario.
function crearCitacion(db, idCaso, { fecha, hora, lugar } = {}, usuario = null) {
  const caso = obtenerFilaCaso(db, idCaso);
  if (caso.estado === 'cerrado') throw new ErrorCaso(409, 'El caso está cerrado. Reábrelo para citar al apoderado.');
  // Sin datos sincronizados (null) no se puede saber: se permite
  if (alumnoEnDatos(db, caso.rut) === false) throw new ErrorCaso(409, `${SIN_ALUMNO} Sincroniza o cierra el caso.`);
  fechaValida(fecha, 'La fecha de la citación');
  // Solo de lunes a viernes (la fecha se arma en hora local para no cambiar de día por UTC)
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const diaSemana = new Date(anio, mes - 1, dia).getDay();
  if (diaSemana === 0 || diaSemana === 6) throw new ErrorCaso(400, 'Las citaciones se agendan de lunes a viernes.');
  const feriado = esFeriado(fecha);
  if (feriado) throw new ErrorCaso(400, `Ese día es feriado (${feriado}): elige otro día.`);
  if (typeof hora !== 'string' || !HORA.test(hora)) throw new ErrorCaso(400, 'La hora de la citación no es válida.');
  const minutosHora = aMinutos(hora);
  if (minutosHora < HORARIO_DESDE || minutosHora > HORARIO_HASTA || minutosHora % BLOQUE_MINUTOS) {
    throw new ErrorCaso(400, 'La hora debe ser entre las 08:00 y las 17:30, en bloques de 30 minutos (por ejemplo 10:00 o 10:30).');
  }
  const lugarFinal = textoOpcional(lugar, 120, 'El lugar') || LUGAR_POR_DEFECTO;
  const momento = ahora();
  return transaccion(db, () => {
    // Se revisa dentro de la transacción: dos citaciones simultáneas no pueden quedar encimadas
    const choque = db.prepare(`
      SELECT ci.hora, c.nombres, c.apellidos
      FROM citacion ci JOIN caso c ON c.id_caso = ci.id_caso
      WHERE ci.fecha = ? AND ci.estado = 'agendada'
      ORDER BY ci.hora
    `).all(fecha).find((otra) => Math.abs(aMinutos(otra.hora) - aMinutos(hora)) < BLOQUE_MINUTOS);
    if (choque) {
      throw new ErrorCaso(409, `Ese día ya hay una citación a las ${choque.hora} (${choque.nombres} ${choque.apellidos}). `
        + `Cada citación ocupa ${BLOQUE_MINUTOS} minutos: elige otra hora.`);
    }
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO citacion (id_caso, fecha, hora, lugar, estado, creado_en, creado_por, actualizado_en)
      VALUES (@idCaso, @fecha, @hora, @lugar, 'agendada', @momento, @usuario, @momento)
    `).run({ idCaso, fecha, hora, lugar: lugarFinal, momento, usuario });
    db.prepare("UPDATE caso SET estado = 'citado', actualizado_en = @momento WHERE id_caso = @idCaso")
      .run({ momento, idCaso });
    const coincidencia = caso.clave_alerta && CLAVE_ALERTA.exec(caso.clave_alerta);
    if (coincidencia) {
      db.prepare(`
        INSERT INTO alerta_gestion (clave, rut, estado, nota, actualizado_en, usuario)
        VALUES (@clave, @rut, 'citado', @nota, @momento, @usuario)
        ON CONFLICT(clave) DO UPDATE SET estado = excluded.estado, nota = excluded.nota,
          actualizado_en = excluded.actualizado_en, usuario = excluded.usuario
      `).run({
        clave: caso.clave_alerta,
        rut: coincidencia[1],
        nota: `Caso N° ${idCaso}: citación el ${fecha.split('-').reverse().join('-')} a las ${hora}.`,
        momento,
        usuario,
      });
    }
    return Number(lastInsertRowid);
  });
}

// Resultado de la citación: realizada (con acuerdos, compromiso y fecha de revisión), no asistió
// o cancelada. El estado del caso se recalcula (salvo que esté cerrado).
function actualizarCitacion(db, idCitacion, { estado, acuerdos, compromiso, revisar_el: revisarEl } = {}) {
  const citacion = db.prepare('SELECT * FROM citacion WHERE id_citacion = ?').get(idCitacion);
  if (!citacion) throw new ErrorCaso(404, 'La citación no existe.');
  if (!ESTADOS_CITACION.includes(estado)) throw new ErrorCaso(400, 'Estado de citación no válido.');
  if (compromiso !== undefined && compromiso !== null && typeof compromiso !== 'boolean') {
    throw new ErrorCaso(400, 'El compromiso debe ser sí o no.');
  }
  const realizada = estado === 'realizada';
  const revisar = realizada && revisarEl ? fechaValida(revisarEl, 'La fecha de revisión') : null;
  const momento = ahora();
  transaccion(db, () => {
    db.prepare(`
      UPDATE citacion SET estado = @estado, acuerdos = @acuerdos, compromiso = @compromiso,
        revisar_el = @revisar, actualizado_en = @momento
      WHERE id_citacion = @idCitacion
    `).run({
      estado,
      acuerdos: textoOpcional(acuerdos, 2000, 'Los acuerdos'),
      compromiso: realizada && typeof compromiso === 'boolean' ? Number(compromiso) : null,
      revisar,
      momento,
      idCitacion,
    });
    const caso = obtenerFilaCaso(db, citacion.id_caso);
    if (caso.estado !== 'cerrado') {
      db.prepare('UPDATE caso SET estado = @estado, actualizado_en = @momento WHERE id_caso = @idCaso')
        .run({ estado: estadoSegunCitaciones(db, citacion.id_caso), momento, idCaso: citacion.id_caso });
    }
  });
  return obtenerCaso(db, citacion.id_caso);
}

// Datos para la carta: caso, citación y faltas sin justificar del alumno → faltas: { total, recientes }
// total: en todo lo sincronizado; recientes: en los últimos 30 días. Con motivo "otro", faltas es null.
function datosCarta(db, idCitacion) {
  const citacion = db.prepare('SELECT * FROM citacion WHERE id_citacion = ?').get(idCitacion);
  if (!citacion) throw new ErrorCaso(404, 'La citación no existe.');
  const caso = obtenerFilaCaso(db, citacion.id_caso);
  let faltas = null;
  if (caso.motivo !== 'otro') {
    const hoy = fechaLocal();
    const desde30 = sumarDias(hoy, -30);
    // Una sola consulta con todo lo sincronizado; de ahí salen también los últimos 30 días
    const sinJustificar = obtenerIncidentes(db, { desde: '2000-01-01', hasta: hoy })
      .filter((i) => i.rut === caso.rut && !i.justificado);
    const contar = (lista) => ({
      inasistencias: lista.filter((i) => i.tipo === 'inasistencia').length,
      atrasos: lista.filter((i) => i.tipo === 'atraso').length,
    });
    faltas = { total: contar(sinJustificar), recientes: contar(sinJustificar.filter((i) => i.fecha >= desde30)) };
  }
  return { caso, citacion, faltas };
}

module.exports = {
  ErrorCaso,
  MOTIVOS,
  listarCasos,
  obtenerCaso,
  agenda,
  crearCaso,
  actualizarCaso,
  estadoSegunCitaciones,
  crearCitacion,
  actualizarCitacion,
  datosCarta,
};
