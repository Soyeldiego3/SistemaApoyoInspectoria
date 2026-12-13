/* ================================================================
 * Motor de generación realista de asistencia, atrasos, retiros y reingresos.
 *
 * Ideas clave:
 *  - Cada alumno tiene rasgos fijos derivados de su RUT (propensión a faltar, a llegar
 *    tarde, a ser retirado). Así, continuar una generación otro día respeta su "perfil".
 *  - Las ausencias llegan en episodios cortos (1 a 5 días lectivos, casi siempre 1 o 2),
 *    con un tiempo de enfriamiento entre episodios: nunca se encadenan semanas completas.
 *  - Estacionalidad: más ausencias en invierno, lunes, viernes y días "puente"; brotes por
 *    curso; días difíciles (lluvia, transporte) con muchos más atrasos.
 *  - Cada alumno tiene exactamente un registro de asistencia por día lectivo (sin huecos),
 *    y los datos cumplen las reglas de coherencia del panel (T ⇔ atraso, retiro/reingreso
 *    solo con el alumno presente, nada en fines de semana, feriados ni vacaciones).
 * ================================================================ */
const fs = require('fs');
const path = require('path');

// 'bloques' guarda solo las excepciones por bloque horario (p. ej. un alumno presente que falta a una clase).
const ACT = ['asistencia', 'atrasos', 'retiros', 'reingresos', 'bloques'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const bad = message => Object.assign(new Error(message), { statusCode: 400 });

/* ---------- Azar reproducible ---------- */
const hashStr = text => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
const mulberry32 = seed => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
// Número fijo en [0, 1) para un texto: sirve para que días difíciles y brotes sean los mismos
// aunque se genere por partes (un día, un curso, un rango).
const azarDe = text => mulberry32(hashStr(text))();
const semillaNum = seed => (seed === '' || seed == null || !Number.isFinite(Number(seed)))
  ? ((Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0)
  : (Number(seed) >>> 0);

/* ---------- Fechas y formato ---------- */
const weekday = f => new Date(`${f}T12:00:00Z`).getUTCDay();
const sumarDias = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const hhmm = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
// Primer día del mes que está `meses - 1` meses antes del mes de `fecha`: lo anterior queda "listo".
// corteMeses('2026-12-11', 2) → '2026-11-01'.
const corteMeses = (fecha, meses) => {
  const d = new Date(Date.UTC(Number(fecha.slice(0, 4)), Number(fecha.slice(5, 7)) - 1 - (meses - 1), 1));
  return d.toISOString().slice(0, 10);
};
const checkRange = (desde, hasta) => {
  if (!ISO.test(desde || '') || !ISO.test(hasta || '') || desde > hasta) throw bad('Rango de fechas no válido.');
};
const rutDv = body => {
  let sum = 0, mul = 2;
  for (let i = body.length - 1; i >= 0; i -= 1) { sum += Number(body[i]) * mul; mul = mul === 7 ? 2 : mul + 1; }
  const dv = 11 - (sum % 11);
  return dv === 11 ? '0' : dv === 10 ? 'K' : String(dv);
};
const fmtRut = body => `${body.slice(0, -6)}.${body.slice(-6, -3)}.${body.slice(-3)}-${rutDv(body)}`;

const calendario = db => {
  const feriados = new Set(db.prepare('SELECT fecha FROM feriados').all().map(row => row.fecha));
  const lectivo = f => { const w = weekday(f); return w > 0 && w < 6 && !feriados.has(f); };
  const diasLectivos = (desde, hasta) => {
    const out = [];
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) if (lectivo(f)) out.push(f);
    return out;
  };
  // Día "puente": el día hábil anterior o siguiente es feriado o vacaciones.
  const puente = f => {
    const w = weekday(f);
    return feriados.has(sumarDias(f, w === 1 ? -3 : -1)) || feriados.has(sumarDias(f, w === 5 ? 3 : 1));
  };
  return { feriados, lectivo, diasLectivos, puente };
};

/* ---------- Catálogos ---------- */
const NOMBRES_F = ['Sofía', 'Isidora', 'Emilia', 'Agustina', 'Florencia', 'Josefa', 'Trinidad', 'Catalina', 'Valentina', 'Martina', 'Antonella',
  'Amanda', 'Javiera', 'Fernanda', 'Constanza', 'Maite', 'Renata', 'Ignacia', 'Antonia', 'Paz', 'Colomba', 'Laura', 'Rafaela', 'Julieta',
  'Magdalena', 'Francisca', 'Isabella', 'Daniela', 'Camila', 'Belén', 'Elisa', 'Josefina', 'Dominga', 'Pascal', 'Montserrat', 'Gabriela'];
const NOMBRES_M = ['Mateo', 'Benjamín', 'Tomás', 'Agustín', 'Vicente', 'Martín', 'Lucas', 'Maximiliano', 'Joaquín', 'Cristóbal', 'Gaspar',
  'Felipe', 'Santiago', 'Alonso', 'Bastián', 'Matías', 'Diego', 'Ignacio', 'Nicolás', 'Sebastián', 'Facundo', 'Julián', 'León', 'Emiliano',
  'Simón', 'Renato', 'Damián', 'Franco', 'Juan Pablo', 'José Tomás', 'Bruno', 'Javier', 'Sebastián', 'Gabriel', 'Lorenzo', 'Amaro'];
// Ordenados de más a menos frecuentes en Chile: se eligen con sesgo hacia el inicio.
const APELLIDOS = ['González', 'Muñoz', 'Rojas', 'Díaz', 'Pérez', 'Soto', 'Contreras', 'Silva', 'Martínez', 'Sepúlveda', 'Morales', 'Rodríguez',
  'López', 'Fuentes', 'Hernández', 'Torres', 'Araya', 'Flores', 'Espinoza', 'Valenzuela', 'Castillo', 'Tapia', 'Reyes', 'Gutiérrez', 'Castro',
  'Pizarro', 'Álvarez', 'Vásquez', 'Sánchez', 'Fernández', 'Ramírez', 'Carrasco', 'Gómez', 'Cortés', 'Herrera', 'Núñez', 'Jara', 'Vergara',
  'Rivera', 'Figueroa', 'Riquelme', 'García', 'Miranda', 'Bravo', 'Vera', 'Molina', 'Vega', 'Campos', 'Sandoval', 'Orellana', 'Cárdenas',
  'Olivares', 'Alarcón', 'Gallardo', 'Ortiz', 'Garrido', 'Salazar', 'Guzmán', 'Henríquez', 'Saavedra', 'Navarro', 'Aguilera', 'Parra',
  'Romero', 'Aravena', 'Vargas', 'Vidal', 'Pino', 'Bustos', 'Leiva', 'Toro', 'Ibáñez', 'Ruiz', 'Cáceres', 'Paredes', 'Lagos', 'Acuña'];
const MOTIVOS_RETIRO = [['Control médico', 34], ['Malestar de salud', 22], ['Trámite familiar', 20], ['Emergencia familiar', 12], ['Hora dental', 12]];
const QUIEN_RETIRA = [['Apoderado titular', 45], ['Apoderado suplente', 35], ['Madre', 10], ['Padre', 6], ['Abuela', 4]];
// Periodo (2 a 13, horario en index.html) al que falta un alumno que estaba presente: más en la tarde (sobre todo
// desde las 14:00) y después de los recreos, pocos al final del día.
const BLOQUE_FUGA = [[8, 18], [9, 14], [7, 12], [5, 10], [3, 8], [6, 8], [10, 8], [4, 7], [2, 5], [11, 5], [12, 3], [13, 2]];
const MOTIVOS_REINGRESO = [['Retraso de transporte', 38], ['Control médico', 32], ['Trámite familiar', 22], ['Examen médico', 8]];

/* ---------- Observaciones (anotaciones, citaciones, entrevistas) ----------
 * Independientes de la asistencia: no están en ACT. Son raras: la mayoría de los alumnos no tiene ninguna. */
const SQL_OBSERVACIONES = `CREATE TABLE IF NOT EXISTS observaciones (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  alumno_id     INTEGER NOT NULL REFERENCES alumnos(id),
  fecha         TEXT    NOT NULL,
  fecha_ingreso TEXT    NOT NULL,
  ingresada_por TEXT    NOT NULL,
  asignatura    TEXT    NOT NULL,
  tipo          TEXT    NOT NULL,
  observacion   TEXT    NOT NULL,
  etapa         TEXT    NOT NULL DEFAULT 'Ingreso' CHECK (etapa IN ('Ingreso','En seguimiento','Cerrada')),
  revisado      INTEGER NOT NULL DEFAULT 0 CHECK (revisado IN (0,1))
);
CREATE INDEX IF NOT EXISTS observaciones_fecha ON observaciones(fecha);`;
const TIPOS_OBS = ['ANOTACIÓN NEGATIVA', 'ANOTACIÓN POSITIVA', 'OBSERVACIÓN GENERAL', 'CITACIÓN APODERADO', 'ENTREVISTA ESTUDIANTE', 'ENTREVISTA APODERADO'];
const ETAPAS_OBS = ['Ingreso', 'En seguimiento', 'Cerrada'];
// Asignaturas con su peso (≈ horas semanales) por nivel: b16 = 1° a 6° básico, b78 = 7° y 8° básico, m12 = I y II medio,
// m34 = III y IV medio; III y IV solo para los intensivos de ese curso. Nombres como los registra el sistema real.
const ASIGNATURAS = [
  ['Lenguaje y Comunicación', { b16: 7 }],
  ['Lengua y Literatura', { b78: 6, m12: 6, m34: 3 }],
  ['Matemática', { b16: 6, b78: 6, m12: 7, m34: 3 }],
  ['Historia, Geografía y Ciencias Sociales', { b16: 3, b78: 4, m12: 4, m34: 2 }],
  ['Ciencias Naturales', { b16: 3, b78: 4 }],
  ['Biología', { m12: 2 }],
  ['Física', { m12: 2 }],
  ['Química', { m12: 2 }],
  ['Filosofía', { m34: 2 }],
  ['Ciencias para la Ciudadanía', { m34: 2 }],
  ['Idioma Extranjero: Inglés', { b16: 2, b78: 3, m12: 4, m34: 2 }],
  ['Educación Física y Salud', { b16: 4, b78: 2, m12: 2, m34: 2 }],
  ['Artes Visuales', { b16: 2, b78: 2, m12: 1, m34: 1 }],
  ['Música', { b16: 2, b78: 2, m12: 1, m34: 1 }],
  ['Tecnología', { b16: 1, b78: 1, m12: 1 }],
  ['Religión', { b16: 1, b78: 1, m12: 1, m34: 1 }],
  ['Orientación', { b16: 1, b78: 1, m12: 1, m34: 1 }],
  // Electivos de III y IV medio (plan diferenciado).
  ['Biología Celular y Molecular', { m34: 1 }],
  ['Biología de los Ecosistemas', { m34: 1 }],
  ['Ciencias de la Salud', { m34: 1 }],
  ['Comprensión Histórica del Presente', { m34: 1 }],
  ['Filosofía Política', { m34: 1 }],
  ['Límites, Derivadas e Integrales', { m34: 1 }],
  ['Participación y Argumentación en Democracia', { m34: 1 }],
  ['Taller de Literatura', { m34: 1 }],
  ['Teatro', { m34: 1 }],
  ['Lenguaje Artístico', { m34: 1 }],
  ['Comprensión Lectora Intensivo III', { III: 1 }],
  ['Biología Intensivo IV', { IV: 1 }]
];
// Profesor de cada asignatura (personas inventadas; un mismo profesor puede tener varias).
const DOCENTES = {
  'Lenguaje y Comunicación': 'ANA MARÍA REYES CONTRERAS',
  'Lengua y Literatura': 'CAROLINA PAZ MUÑOZ TAPIA',
  'Taller de Literatura': 'CAROLINA PAZ MUÑOZ TAPIA',
  'Comprensión Lectora Intensivo III': 'NATALIA FERNANDA ESPINOZA ROJAS',
  'Matemática': 'RODRIGO ANDRÉS SOTO VERGARA',
  'Límites, Derivadas e Integrales': 'GONZALO ANDRÉS PEÑA MORALES',
  'Historia, Geografía y Ciencias Sociales': 'MARCELA IVONNE FUENTES ARAYA',
  'Comprensión Histórica del Presente': 'MARCELA IVONNE FUENTES ARAYA',
  'Filosofía': 'IGNACIO JAVIER VALENZUELA SEPÚLVEDA',
  'Filosofía Política': 'IGNACIO JAVIER VALENZUELA SEPÚLVEDA',
  'Participación y Argumentación en Democracia': 'IGNACIO JAVIER VALENZUELA SEPÚLVEDA',
  'Ciencias Naturales': 'FELIPE IGNACIO ROJAS CARRASCO',
  'Biología': 'FELIPE IGNACIO ROJAS CARRASCO',
  'Biología Celular y Molecular': 'FRANCISCA JAVIERA SILVA MORALES',
  'Biología de los Ecosistemas': 'FRANCISCA JAVIERA SILVA MORALES',
  'Biología Intensivo IV': 'FRANCISCA JAVIERA SILVA MORALES',
  'Ciencias de la Salud': 'FRANCISCA JAVIERA SILVA MORALES',
  'Física': 'CLAUDIO ALBERTO MENDOZA RÍOS',
  'Química': 'MACARENA ISABEL CORTÉS DÍAZ',
  'Ciencias para la Ciudadanía': 'MACARENA ISABEL CORTÉS DÍAZ',
  'Idioma Extranjero: Inglés': 'DANIELA ALEJANDRA PIZARRO LEIVA',
  'Educación Física y Salud': 'CRISTIAN EDUARDO NAVARRO TORO',
  'Artes Visuales': 'PAULA ANDREA SALAZAR VIDAL',
  'Lenguaje Artístico': 'PAULA ANDREA SALAZAR VIDAL',
  'Teatro': 'TOMÁS EMILIO HERRERA FIGUEROA',
  'Música': 'JORGE LUIS CÁCERES BRAVO',
  'Tecnología': 'VALERIA SOLEDAD ORTIZ CAMPOS',
  'Religión': 'MARÍA JOSÉ OLIVARES PINO',
  'Orientación': 'LORENA BEATRIZ MOLINA GUZMÁN'
};
const PROFESORES = [...new Set(Object.values(DOCENTES))];
const ASIG_JEFE = 'Profesor(a) Jefe';
// Niveles de un curso según su nombre («7°A», «1°M B», «III°M A», «3° Medio A»…). Si no se reconoce, 7° y 8° básico.
const nivelesCurso = (nombre = '') => {
  const media = /^\s*(IV|I{1,3}|\d+)\s*°?\s*M/i.exec(nombre);
  if (media) {
    const n = { I: 1, II: 2, III: 3, IV: 4 }[media[1].toUpperCase()] || Number(media[1]);
    return n <= 2 ? ['m12'] : ['m34', n === 3 ? 'III' : 'IV'];
  }
  const basica = /^\s*(\d+)/.exec(nombre);
  return [basica && Number(basica[1]) <= 6 ? 'b16' : 'b78'];
};
// [asignatura, peso] para un curso: solo las de su nivel.
const asignaturasDe = nombreCurso => {
  const niveles = nivelesCurso(nombreCurso);
  return ASIGNATURAS.map(([a, pesos]) => [a, niveles.reduce((s, n) => s + (pesos[n] || 0), 0)]).filter(([, p]) => p > 0);
};
// Profesor jefe: un docente fijo por curso.
const jefeDe = cursoId => PROFESORES[Math.floor(azarDe(`jefe|${cursoId}`) * PROFESORES.length)];
// Quién ingresa la observación, para los roles que no dependen de la asignatura: [nombre, rol, asignatura].
const PERSONAL = [
  ['MAURICIO ESTEBAN HENRÍQUEZ PARRA', 'insp', 'Inspectoría General'],
  ['PATRICIA ELENA GALLARDO RIVERA', 'insp', 'Inspectoría General'],
  ['SEBASTIÁN ALONSO ARAVENA LAGOS', 'uce', 'UCE'],
  ['LORENA BEATRIZ MOLINA GUZMÁN', 'ori', 'Orientación']
];
// Plantillas: [tipo, categoría, quién la ingresa, texto]. Marcadores: {n} nombre de pila, {E}/{e} «El/el estudiante»
// o «La/la estudiante», {o} terminación o/a, {asig} asignatura de quien la ingresa, {dia} «el lunes 5 de octubre», {hora}.
const PLANTILLAS_OBS = [
  ['ANOTACIÓN NEGATIVA', 'conducta', 'profe', '{n} utiliza el celular durante la clase de {asig} pese a que se le pidió guardarlo en dos oportunidades. Al solicitarle que lo entregue, se niega y responde de forma desafiante.'],
  ['ANOTACIÓN NEGATIVA', 'conducta', 'profe', '{E} interrumpe reiteradamente la clase conversando en voz alta y lanzando papeles a sus compañeros. Se le llama la atención en tres ocasiones sin cambio de actitud.'],
  ['ANOTACIÓN NEGATIVA', 'conducta', 'profe', '{E} sale de la sala durante la clase de {asig} sin autorización y regresa veinte minutos después sin una justificación.'],
  ['ANOTACIÓN NEGATIVA', 'conducta', 'profe', 'Durante la evaluación de {asig}, {n} es sorprendid{o} utilizando un torpedo. Se le retira la prueba y se informa a UTP para aplicar el reglamento de evaluación.'],
  ['ANOTACIÓN NEGATIVA', 'conducta', 'profe', '{n} no trabaja durante la clase de {asig}: no saca sus materiales, no desarrolla la guía y se mantiene con audífonos pese a las indicaciones.'],
  ['ANOTACIÓN NEGATIVA', 'conducta', 'profe', '{E} responde de manera irrespetuosa al profesor cuando se le pide tomar asiento, usando garabatos frente al curso.'],
  ['ANOTACIÓN NEGATIVA', 'responsabilidad', 'profe', '{n} no presenta el trabajo de {asig} en la fecha acordada, por tercera vez en el semestre. Se le da un nuevo plazo y se informa al apoderado por libreta de comunicaciones.'],
  ['ANOTACIÓN NEGATIVA', 'responsabilidad', 'profe', '{E} no trae los materiales solicitados con anticipación para la clase de {asig}, lo que le impide realizar la actividad práctica.'],
  ['OBSERVACIÓN GENERAL', 'responsabilidad', 'profe', '{n} no se presenta a la evaluación de {asig} y no entrega justificativo. Se recalendariza según el reglamento de evaluación.'],
  ['OBSERVACIÓN GENERAL', 'responsabilidad', 'profe', 'Se informa al apoderado de {n}, mediante libreta de comunicaciones, la baja de sus calificaciones en {asig} durante el semestre. Se ofrece apoyo en horario de atención.'],
  ['ANOTACIÓN POSITIVA', 'positiva', 'profe', '{n} demuestra excelente disposición en la clase de {asig}, apoyando a compañeros que tenían dificultades con la actividad.'],
  ['ANOTACIÓN POSITIVA', 'positiva', 'profe', '{E} destaca por su participación y responsabilidad en el proyecto de {asig}, con un trabajo de muy buena calidad.'],
  ['ANOTACIÓN POSITIVA', 'positiva', 'profe', '{n} muestra una notable mejoría en su conducta y en su rendimiento en {asig} durante las últimas semanas. Se felicita su esfuerzo.'],
  ['ANOTACIÓN POSITIVA', 'positiva', 'profe', '{E} colabora voluntariamente en el orden de la sala y de los materiales al término de la clase.'],
  ['ANOTACIÓN POSITIVA', 'positiva', 'insp', '{n} entrega en inspectoría un celular que encontró en el patio durante el recreo. Se destaca su honestidad.'],
  ['CITACIÓN APODERADO', 'convivencia', 'insp', '{E} reconoce que {dia} se retiró del establecimiento a las {hora} horas sin autorización. Al encontrarse con el inspector en el pasillo, lo evadió y se dirigió a la salida junto a otro compañero. Uno de los inspectores sale a buscarl{o} y le solicita que regrese, a lo que accede. Se informa al apoderado y se le cita a entrevista con Inspectoría General.'],
  ['ANOTACIÓN NEGATIVA', 'convivencia', 'insp', 'Durante el recreo, {n} protagoniza un conflicto con un compañero de otro curso que termina en empujones. Se separa a los involucrados y se conversa con ambos en inspectoría. Se aplica medida formativa según el Reglamento Interno.'],
  ['ANOTACIÓN NEGATIVA', 'convivencia', 'insp', '{E} es sorprendid{o} fuera de la sala en horario de clases, en el sector de los baños, a las {hora} horas. Señala que no quería entrar a clases. Se le acompaña de vuelta a la sala.'],
  ['ANOTACIÓN NEGATIVA', 'convivencia', 'insp', '{n} ingresa al establecimiento sin el uniforme oficial y sin comunicación del apoderado. Se registra y se informa por libreta de comunicaciones.'],
  ['CITACIÓN APODERADO', 'convivencia', 'insp', 'Se cita al apoderado de {n} por agresión verbal reiterada hacia una compañera durante la jornada. El apoderado asiste, toma conocimiento de la situación y firma un compromiso de mejora.'],
  ['ENTREVISTA ESTUDIANTE', 'convivencia', 'uce', 'Se entrevista a {n} por un conflicto con compañeros de curso a través de redes sociales. Reconoce haber publicado comentarios ofensivos y se compromete a no repetir la conducta. Se mantendrá seguimiento desde la UCE.'],
  ['ENTREVISTA ESTUDIANTE', 'convivencia', 'uce', 'Entrevista con {n} luego de ser señalad{o} como partícipe de burlas hacia un compañero. Se trabaja la reparación del daño y se acuerda ofrecer disculpas. Se informa al profesor jefe.'],
  ['CITACIÓN APODERADO', 'inasistencias', 'insp', 'Se cita al apoderado por inasistencias reiteradas de {n}. A la fecha tiene una asistencia bajo el 85 % exigido para la promoción. Se acuerda un plan de acompañamiento y la entrega de los certificados médicos pendientes.'],
  ['ENTREVISTA APODERADO', 'inasistencias', 'insp', 'Entrevista con el apoderado de {n} por ausencias sin justificar. Indica problemas de salud en la familia; se compromete a enviar los justificativos y a mejorar la asistencia.'],
  ['OBSERVACIÓN GENERAL', 'inasistencias', 'insp', 'Se llama por teléfono al apoderado de {n} tras varios días de inasistencia sin aviso. No contesta; se envía comunicación escrita y se deja registro.'],
  ['ENTREVISTA APODERADO', 'inasistencias', 'ori', 'Se entrevista al apoderado de {n} junto a Orientación para revisar su asistencia y su rendimiento. Se acuerda seguimiento quincenal con el profesor jefe.'],
  ['CITACIÓN APODERADO', 'atrasos', 'insp', 'Se cita al apoderado de {n} por atrasos reiterados al inicio de la jornada. Se le informa que, según el Reglamento Interno, si sigue acumulando atrasos se aplicarán medidas formativas.'],
  ['OBSERVACIÓN GENERAL', 'atrasos', 'insp', '{n} acumula varios atrasos en el mes. Se conversa con {e}, quien indica problemas con el transporte. Se le recuerda que el ingreso es a las 08:00 horas.'],
  ['ANOTACIÓN NEGATIVA', 'atrasos', 'insp', '{E} llega a la sala después del recreo de las {hora} sin pase de inspectoría, por segunda vez en la semana.'],
  ['ENTREVISTA ESTUDIANTE', 'general', 'ori', '{n} se acerca a Orientación manifestando desmotivación y dificultades para concentrarse. Se realiza contención y se acuerda una nueva entrevista; se informará al apoderado.'],
  ['OBSERVACIÓN GENERAL', 'general', 'ori', 'El profesor jefe informa que {n} se ha mostrado retraíd{o} y con bajo ánimo durante las últimas semanas. Se deriva a Orientación para entrevista.'],
  ['OBSERVACIÓN GENERAL', 'general', 'jefe', 'En hora de jefatura, {n} comenta que se ha sentido sobrepasad{o} con las evaluaciones del período. Se conversa sobre cómo organizar sus tiempos y se informa a Orientación para su acompañamiento.'],
  ['ENTREVISTA APODERADO', 'inasistencias', 'jefe', 'Entrevista de jefatura con el apoderado de {n} para revisar sus inasistencias del mes. El apoderado se compromete a justificar las ausencias y a avisar con anticipación cuando {e} no pueda asistir.'],
  ['ENTREVISTA ESTUDIANTE', 'responsabilidad', 'jefe', 'Entrevista de jefatura con {n} por trabajos pendientes en varias asignaturas. Se arma con {e} un calendario de entregas y se informa al apoderado por libreta de comunicaciones.']
];
// Peso de cada categoría según el perfil del alumno (sesgo leve).
const CATEGORIAS_OBS = perfil => [
  ['conducta', 30], ['convivencia', 18], ['responsabilidad', 16], ['positiva', perfil === 'excelente' ? 60 : 18], ['general', 8],
  ['inasistencias', perfil === 'crónico' || perfil === 'crítico' ? 35 : 3], ['atrasos', perfil === 'atrasador' ? 30 : 4]
];
// Grupo de conducta fijo por alumno (derivado del RUT): peso 0 (nunca), 1 (ocasional) o 2,5 («caso»).
// [P(caso), P(ocasional)] por perfil con la cantidad «pocas»; las demás los multiplican por k.
const GRUPO_OBS = { excelente: [0, 0.03], regular: [0.01, 0.07], atrasador: [0.01, 0.07], irregular: [0.03, 0.12], 'crónico': [0.08, 0.18], 'crítico': [0.12, 0.2] };
// Cantidad de observaciones: k agranda los grupos (más alumnos con alguna), base es la probabilidad diaria (día
// presente) con peso 1, y tope y topeCurso son los máximos por alumno y por curso en una generación.
// Comentarios: lo que queda en un año completo con cursos de ~32 alumnos.
const CANTIDADES_OBS = {
  pocas:  { k: 1,   base: 0.0045, tope: 3, topeCurso: 8 },    // ≈ 4 por curso, ≈ 91 % de los alumnos sin ninguna
  normal: { k: 2,   base: 0.009,  tope: 5, topeCurso: 30 },   // ≈ 17 por curso, ≈ 77 % sin ninguna
  muchas: { k: 3.5, base: 0.014,  tope: 8, topeCurso: 75 }    // ≈ 48 por curso, ≈ 58 % sin ninguna
};
const CANTIDAD_OBS_DEFECTO = 'normal';
const pesoObs = (rut, perfil, k = 1) => {
  const u = azarDe(`conducta|${rut}`), [c, o] = GRUPO_OBS[perfil] || GRUPO_OBS.regular;
  const caso = Math.min(1, c * k), ocasional = Math.min(1 - caso, o * k);
  return u < caso ? 2.5 : u < caso + ocasional ? 1 : 0;
};
const DIAS_TXT = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_TXT = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const diaTxt = f => `el ${DIAS_TXT[weekday(f)]} ${Number(f.slice(8, 10))} de ${MESES_TXT[Number(f.slice(5, 7)) - 1]}`;
const ponderado = (lista, rng) => {
  let u = rng() * lista.reduce((s, [, p]) => s + p, 0);
  for (const [valor, peso] of lista) { u -= peso; if (u < 0) return valor; }
  return lista[0][0];
};

/* ---------- Modelo ---------- */
const CARGA_DEFECTO = 'baja';
const CARGAS = {
  // Fondo limpio: pocas faltas y, por defecto, tope anual de 10 por alumno (los casos graves se crean a mano).
  baja:     { aus: 0.4, atr: 1.0 },   // ≈ 97 % de asistencia, mismos atrasos que normal
  normal:   { aus: 1.0, atr: 1.0 },   // ≈ 93 % de asistencia, ~5 atrasos por alumno al año
  alta:     { aus: 1.6, atr: 1.5 },   // ≈ 89 %
  muy_alta: { aus: 2.2, atr: 2.0 }    // ≈ 87 %
};
const MES_AUS = { 1: 1, 2: 1, 3: 0.8, 4: 0.95, 5: 1.05, 6: 1.22, 7: 1.25, 8: 1.2, 9: 0.95, 10: 0.9, 11: 1.0, 12: 1.1 };
const DIA_AUS = [1, 1.2, 0.85, 0.85, 0.85, 1.3, 1];
// Largo de un episodio de ausencia (días lectivos). En conjunto queda cerca de 1:65 · 2:25 · 3:6 · 4:3 · 5:1,
// pero las rachas de 3 o más se concentran en los perfiles crónico y crítico.
const LARGOS = {
  excelente: [[1, 78], [2, 22]],
  regular:   [[1, 72], [2, 27], [3, 1]],
  irregular: [[1, 70], [2, 28], [3, 2]],
  'crónico': [[1, 55], [2, 30], [3, 10], [4, 4], [5, 1]],
  'crítico': [[1, 50], [2, 30], [3, 12], [4, 5], [5, 3]]
};
const largoMedio = lista => lista.reduce((s, [l, p]) => s + l * p, 0) / lista.reduce((s, [, p]) => s + p, 0);
const CONTINUA = [0.45, 0.44, 0.40, 0.375];                          // P(seguir ausente | lleva n días): empalme entre generaciones
const TOPE_RACHA = 5;
const AJUSTE = 1.1;                                                  // compensa los días de enfriamiento
const TOPE_FACTOR = 2;                                               // puente × brote × día difícil no suman más que esto
const TOPE_FALTAS_DEFECTO = { baja: 10 };                            // faltas por alumno al año si no se indica otro tope

const invierno = f => { const m = Number(f.slice(5, 7)); return m >= 6 && m <= 8; };
const diaDificil = f => azarDe(`dificil|${f}`) < (invierno(f) ? 0.12 : 0.04);
// Brote de enfermedad en un curso: 3 o 4 días de una semana. Nunca dos semanas seguidas en el mismo curso,
// para que en invierno no se acumulen.
const hayBrote = (cursoId, lunes) => azarDe(`brote|${cursoId}|${lunes}`) < (invierno(lunes) ? 0.08 : 0.025);
const brote = (cursoId, f) => {
  const lunes = sumarDias(f, 1 - weekday(f));
  if (!hayBrote(cursoId, lunes) || hayBrote(cursoId, sumarDias(lunes, -7))) return false;
  const k = `${cursoId}|${lunes}`;
  const ini = 1 + Math.floor(azarDe(`broteIni|${k}`) * 3);
  const largo = azarDe(`broteLargo|${k}`) < 0.5 ? 3 : 4;
  const w = weekday(f);
  return w >= ini && w < ini + largo;
};

// Perfiles: [nombre, proporción acumulada, propensión mínima a faltar, rango].
const PERFILES = [
  ['excelente', 0.15, 0.000, 0.015],
  ['regular',   0.61, 0.020, 0.040],
  ['irregular', 0.87, 0.060, 0.055],
  ['crónico',   0.965, 0.150, 0.080],
  ['crítico',   1.00, 0.240, 0.090]
];
function rasgos(rut, carga) {
  const r = mulberry32(hashStr(`rasgos|${rut}`));
  const c = CARGAS[carga] || CARGAS[CARGA_DEFECTO];
  const u = r();
  const [perfil, , min, rango] = PERFILES.find(([, hasta]) => u < hasta);
  const aus = min + r() * rango;
  const atrasador = r() < 0.15;
  const largos = LARGOS[perfil];
  return {
    perfil: atrasador && (perfil === 'regular' || perfil === 'excelente') ? 'atrasador' : perfil,
    aus: aus * c.aus,
    largos, largoMedio: largoMedio(largos),
    atr: (atrasador ? 0.06 + r() * 0.07 : 0.004 + r() * 0.014) * c.atr,
    ret: 0.004 + r() * 0.012,
    rei: 0.002 + r() * 0.008,
    // Probabilidad diaria de faltar a un bloque estando presente; ~8 % de los alumnos lo hace seguido
    // (se arranca de clases). Va al final para no cambiar los demás rasgos.
    fug: ({ excelente: 0.001, regular: 0.003, irregular: 0.01, 'crónico': 0.02, 'crítico': 0.03 }[perfil] + (r() < 0.08 ? 0.03 + r() * 0.03 : 0)) * c.aus
  };
}

/* Simula los días de un alumno. `existentes` (fecha → estado) marca días que no se tocan,
 * pero que cuentan para las rachas. `previo` es la racha de ausencias justo antes del rango.
 * `maxAus` (opcional): faltas que todavía puede tener; sin él, la secuencia es la de siempre. */
function simularAlumno({ al, dias, cal, rng, existentes, previo, maxAus = null }) {
  const t = al.rasgos;
  const out = new Array(dias.length).fill(null);
  let streak = previo || 0, racha = 0, cooldown = 0;
  const cinco = new Set();
  // Empalme: si venía ausente, el episodio puede continuar unos días.
  if (streak > 0 && streak < TOPE_RACHA) {
    while (streak + racha < TOPE_RACHA && rng() < CONTINUA[streak + racha - 1]) racha += 1;
    cooldown = racha + (streak + racha >= 3 ? 5 : 1);
  } else if (streak >= TOPE_RACHA) cooldown = 5;

  // Paso 1: presente o ausente.
  dias.forEach((f, i) => {
    if (existentes && existentes.has(f)) {
      streak = existentes.get(f) === 'A' ? streak + 1 : 0;
      racha = 0;
      return;
    }
    let ausente = false;
    if (racha > 0) { ausente = true; racha -= 1; if (cooldown > 0) cooldown -= 1; }
    else if (cooldown > 0) cooldown -= 1;
    else {
      const extra = Math.min(TOPE_FACTOR, (cal.puente(f) ? 1.6 : 1) * (brote(al.curso_id, f) ? 1.7 : 1) * (diaDificil(f) ? 1.2 : 1));
      const p = t.aus / t.largoMedio * AJUSTE * MES_AUS[Number(f.slice(5, 7))] * DIA_AUS[weekday(f)] * extra;
      if (rng() < Math.min(0.6, p)) {
        let largo = ponderado(t.largos, rng);
        const semestre = f.slice(5) < '07-15' ? 1 : 2;
        if (largo === TOPE_RACHA) { if (cinco.has(semestre)) largo = 4; else cinco.add(semestre); }
        largo = Math.min(largo, TOPE_RACHA - streak);
        if (largo > 0) { ausente = true; racha = largo - 1; cooldown = largo - 1 + (largo >= 3 ? 5 : 1); }
      }
    }
    if (ausente && streak >= TOPE_RACHA) ausente = false;
    streak = ausente ? streak + 1 : 0;
    out[i] = ausente ? 'A' : 'P';
  });

  // Piso de 70 % de asistencia en lo generado.
  const generados = out.map((e, i) => (e ? i : -1)).filter(i => i >= 0);
  const ausentes = generados.filter(i => out[i] === 'A');
  const maxA = Math.floor(generados.length * 0.30);
  if (generados.length >= 10 && ausentes.length > maxA) {
    ausentes.sort(() => rng() - 0.5).slice(0, ausentes.length - maxA).forEach(i => { out[i] = 'P'; });
  }

  // Tope de faltas: quita episodios completos, primero los más largos, hasta quedar dentro del tope.
  if (maxAus !== null) {
    let sobran = out.filter(e => e === 'A').length - maxAus;
    if (sobran > 0) {
      const eps = [];
      out.forEach((e, i) => {
        if (e !== 'A') return;
        const ult = eps[eps.length - 1];
        if (ult && ult.fin === i - 1) ult.fin = i; else eps.push({ ini: i, fin: i, u: rng() });
      });
      eps.sort((a, b) => (b.fin - b.ini) - (a.fin - a.ini) || a.u - b.u);
      for (const ep of eps) {
        if (sobran <= 0) break;
        for (let i = ep.ini; i <= ep.fin; i += 1) out[i] = 'P';
        sobran -= ep.fin - ep.ini + 1;
      }
    }
  }

  // Paso 2: detalle de los días presentes.
  return dias.map((f, i) => {
    const estado = out[i];
    if (!estado) return null;
    const fila = { fecha: f, estado };
    if (estado === 'A') return fila;
    const w = weekday(f), dificil = diaDificil(f);
    if (rng() < Math.min(0.6, t.atr * (dificil ? 3 : 1) * (w === 1 ? 1.2 : 1) * (invierno(f) ? 1.15 : 1))) {
      // La mayoría llega entre 08:05 y 08:35; en días difíciles los atrasos son mayores. Tope 09:45.
      const minutos = Math.min(105, 1 + Math.floor((-Math.log(1 - rng()) - Math.log(1 - rng())) * (dificil ? 13 : 8)));
      fila.estado = 'T';
      fila.atraso = { hora: hhmm(8 * 60 + minutos), justificado: rng() < (minutos >= 60 ? 0.6 : 0.25) ? 1 : 0 };
    }
    const enfermaManana = out[i + 1] === 'A';
    if (rng() < t.ret * (enfermaManana ? 8 : 1)) {
      const motivo = enfermaManana && rng() < 0.7 ? 'Malestar de salud' : ponderado(MOTIVOS_RETIRO, rng);
      const desde = motivo === 'Malestar de salud' ? 9 * 60 + 30 : 10 * 60;
      const hora = desde + 15 * Math.floor(rng() * ((15 * 60 + 30 - desde) / 15 + 1));
      fila.retiro = { hora: hhmm(hora), quien: ponderado(QUIEN_RETIRA, rng), motivo };
      if ((motivo === 'Control médico' || motivo === 'Hora dental') && hora <= 12 * 60 + 30 && rng() < 0.35) {
        fila.reingreso = { hora: hhmm(hora + 90 + 15 * Math.floor(rng() * 7)), motivo };
      }
    } else if (rng() < t.rei) {
      // Reingreso sin retiro: se reincorpora durante la mañana con pase de inspectoría.
      fila.reingreso = { hora: hhmm(9 * 60 + 15 * Math.floor(rng() * 13)), motivo: ponderado(MOTIVOS_REINGRESO, rng) };
    }
    return fila;
  }).filter(Boolean);
}

// Vacaciones de invierno por defecto: dos semanas. 2026 según el calendario escolar Mineduc de la
// Región Metropolitana (22 de junio al 3 de julio). Otros años: desde el lunes de la semana del 22 de junio.
const VACACIONES_INVIERNO = { 2026: { desde: '2026-06-22', hasta: '2026-07-03' } };
const vacacionesInvierno = anio => {
  if (VACACIONES_INVIERNO[anio]) return { ...VACACIONES_INVIERNO[anio] };
  const ref = `${anio}-06-22`, w = weekday(ref);
  const lunes = sumarDias(ref, w === 0 ? 1 : w === 6 ? 2 : 1 - w);
  return { desde: lunes, hasta: sumarDias(lunes, 11) };
};

// Arma una observación de un alumno para la fecha `f` (día en que estuvo presente).
// cal: para que la fecha de ingreso caiga en día hábil; hasta: tope de la fecha de ingreso; corte: con «listo», lo anterior queda cerrado.
// nombreCurso: elige las asignaturas de su nivel.
function crearObservacion({ al, f, hasta, cal, rng, corte, nombreCurso }) {
  const cat = ponderado(CATEGORIAS_OBS(al.rasgos.perfil), rng);
  const opciones = PLANTILLAS_OBS.filter(p => p[1] === cat);
  const [tipo, , rol, texto] = opciones[Math.floor(rng() * opciones.length)];
  // Un solo número al azar para quién la ingresa, sea cual sea el rol (no cambia la secuencia de lo que sigue).
  const uQuien = rng();
  let quien, asignatura;
  if (rol === 'profe') { asignatura = ponderado(asignaturasDe(nombreCurso), () => uQuien); quien = DOCENTES[asignatura]; }
  else if (rol === 'jefe') { asignatura = ASIG_JEFE; quien = jefeDe(al.curso_id); }
  else { const equipo = PERSONAL.filter(p => p[1] === rol); [quien, , asignatura] = equipo[Math.floor(uQuien * equipo.length)]; }
  const mujer = NOMBRES_F.some(n => al.nombres === n || al.nombres.startsWith(`${n} `));
  const pila = NOMBRES_F.concat(NOMBRES_M).filter(n => al.nombres === n || al.nombres.startsWith(`${n} `)).sort((a, b) => b.length - a.length)[0] || al.nombres.split(' ')[0];
  const hora = hhmm(9 * 60 + 5 * Math.floor(rng() * 85));   // 09:00 a 16:00
  const observacion = texto.replace(/\{(\w+)\}/g, (_, k) => ({
    n: pila, E: mujer ? 'La estudiante' : 'El estudiante', e: mujer ? 'la estudiante' : 'el estudiante', o: mujer ? 'a' : 'o',
    asig: asignatura, dia: diaTxt(f), hora
  }[k] ?? ''));
  // Fecha de ingreso: casi siempre el mismo día; a veces días después (nunca después de `hasta` ni en fin de semana).
  const u = rng();
  let ingreso = sumarDias(f, u < 0.6 ? 0 : u < 0.85 ? 1 + Math.floor(rng() * 3) : 4 + Math.floor(rng() * 17));
  while (!cal.lectivo(ingreso) && ingreso < hasta) ingreso = sumarDias(ingreso, 1);
  if (ingreso > hasta) ingreso = hasta;
  if (ingreso < f) ingreso = f;
  const noche = rng() < 0.1;
  const minutos = noche ? 20 * 60 + Math.floor(rng() * 210) : 8 * 60 + 30 + Math.floor(rng() * 600);
  const fechaIngreso = `${ingreso} ${hhmm(minutos)}:${String(Math.floor(rng() * 60)).padStart(2, '0')}`;
  let etapa, revisado;
  if (corte && f < corte) { etapa = 'Cerrada'; revisado = 1; }
  else {
    etapa = ponderado([['Ingreso', 70], ['En seguimiento', 20], ['Cerrada', 10]], rng);
    revisado = etapa === 'Cerrada' || rng() < 0.2 ? 1 : 0;
  }
  return { fecha: f, fechaIngreso, quien, asignatura, tipo, observacion, etapa, revisado };
}

/* ---------- Operaciones sobre la base ---------- */
function createGenerador(db) {
  db.exec(SQL_OBSERVACIONES);
  const tx = fn => {
    db.prepare('BEGIN').run();
    try { const result = fn(); db.prepare('COMMIT').run(); return result; }
    catch (error) { db.prepare('ROLLBACK').run(); throw error; }
  };

  // Genera asistencia para [desde, hasta]. modo: 'rellenar' (solo días-alumno sin ningún registro)
  // o 'reemplazar' (borra el rango y lo vuelve a generar). No abre transacción.
  // listo: los atrasos anteriores al corte (deja `mesesPendientes` meses sin tocar, contando el de `hasta`)
  // quedan justificados, también los que ya existían. bloques: genera faltas a bloques sueltos.
  // observaciones: anotaciones, citaciones… en días presentes recién generados. Cantidad: 'pocas', 'normal' o 'muchas'
  // (true = CANTIDAD_OBS_DEFECTO; false o 'ninguna' = no genera).
  // topeFaltas: máximo de faltas por alumno en el año de `desde` (cuenta las que ya hay). Sin indicar: 10 con carga
  // baja y sin tope con las demás; null: sin tope. Cada alumno recibe el tope, tope − 1 o tope − 2.
  function generar({ desde, hasta, cursoId = null, carga = CARGA_DEFECTO, modo = 'rellenar', seed, listo = false, mesesPendientes = 2, bloques = true, observaciones = true, topeFaltas }) {
    checkRange(desde, hasta);
    const cal = calendario(db);
    const dias = cal.diasLectivos(desde, hasta);
    if (!dias.length) throw bad('El rango no contiene días lectivos (lunes a viernes sin feriados ni vacaciones).');
    if (dias.length > 400) throw bad('El rango es demasiado largo (máximo 400 días lectivos).');
    if (!CARGAS[carga]) carga = CARGA_DEFECTO;
    const tope = topeFaltas === undefined ? (TOPE_FALTAS_DEFECTO[carga] ?? null) : topeFaltas === null || topeFaltas === '' ? null : Number(topeFaltas);
    if (tope !== null && !(Number.isInteger(tope) && tope >= 0 && tope <= 60)) throw bad('Máximo de faltas por alumno no válido (0 a 60, o vacío para no poner tope).');
    const cantObs = observaciones === false || observaciones === 'ninguna' ? null
      : CANTIDADES_OBS[observaciones === true || observaciones == null ? CANTIDAD_OBS_DEFECTO : observaciones];
    if (cantObs === undefined) throw bad('Cantidad de observaciones no válida (ninguna, pocas, normal o muchas).');
    const curso = Number(cursoId) || null;
    const semilla = semillaNum(seed);
    const rng = mulberry32(semilla);
    // Azar aparte para los bloques: así la misma semilla sigue dando los mismos P/A/T de siempre.
    const rngB = mulberry32(semilla ^ 0x5BD1E995);
    const rngO = mulberry32(semilla ^ 0x27D4EB2F);   // ídem para las observaciones
    const corte = listo ? corteMeses(hasta, mesesPendientes) : null;
    const alumnos = db.prepare(`SELECT id, rut, nombres, curso_id FROM alumnos ${curso ? 'WHERE curso_id = ?' : ''} ORDER BY id`).all(...(curso ? [curso] : []));
    const rep = { dias: dias.length, alumnos: alumnos.length, borrados: 0, asistencia: 0, P: 0, A: 0, T: 0, atrasos: 0, retiros: 0, reingresos: 0, bloques: 0, observaciones: 0, omitidosExistentes: 0, perfiles: {} };
    if (corte) { rep.corte = corte; rep.atrasosJustificados = 0; }
    rep.topeFaltas = tope;
    if (!alumnos.length) return rep;

    const cond = `fecha BETWEEN ? AND ?${curso ? ' AND alumno_id IN (SELECT id FROM alumnos WHERE curso_id = ?)' : ''}`;
    const params = curso ? [desde, hasta, curso] : [desde, hasta];
    if (modo === 'reemplazar') [...ACT, 'observaciones'].forEach(t => { rep.borrados += Number(db.prepare(`DELETE FROM ${t} WHERE ${cond}`).run(...params).changes); });

    // Días ya ocupados (cualquier tabla). Si solo hay atraso/retiro/reingreso, cuenta como presente.
    const existentes = new Map();
    const marcar = (id, f, e) => { if (!existentes.has(id)) existentes.set(id, new Map()); const m = existentes.get(id); if (!m.has(f) || e !== 'P') m.set(f, e); };
    db.prepare(`SELECT alumno_id, fecha, estado FROM asistencia WHERE ${cond}`).all(...params).forEach(r => marcar(r.alumno_id, r.fecha, r.estado));
    ['atrasos', 'retiros', 'reingresos', 'bloques'].forEach(t => db.prepare(`SELECT alumno_id, fecha FROM ${t} WHERE ${cond}`).all(...params)
      .forEach(r => { if (!existentes.get(r.alumno_id)?.has(r.fecha)) marcar(r.alumno_id, r.fecha, 'P'); }));

    const ultimos = db.prepare('SELECT estado FROM asistencia WHERE alumno_id = ? AND fecha < ? ORDER BY fecha DESC LIMIT 6');
    const anio = desde.slice(0, 4);
    const faltasAnio = db.prepare(`SELECT COUNT(*) AS n FROM asistencia WHERE alumno_id = ? AND estado = 'A' AND fecha BETWEEN '${anio}-01-01' AND '${anio}-12-31'`);
    const insS = db.prepare('INSERT INTO asistencia (alumno_id, fecha, estado) VALUES (?, ?, ?)');
    const insT = db.prepare('INSERT INTO atrasos (alumno_id, fecha, hora_llegada, justificado) VALUES (?, ?, ?, ?)');
    const insR = db.prepare('INSERT INTO retiros (alumno_id, fecha, hora_retiro, retira, motivo) VALUES (?, ?, ?, ?, ?)');
    const insI = db.prepare('INSERT INTO reingresos (alumno_id, fecha, hora_reingreso, motivo) VALUES (?, ?, ?, ?)');
    const insB = db.prepare('INSERT OR IGNORE INTO bloques (alumno_id, fecha, bloque, estado) VALUES (?, ?, ?, ?)');
    const insO = db.prepare(`INSERT INTO observaciones (alumno_id, fecha, fecha_ingreso, ingresada_por, asignatura, tipo, observacion, etapa, revisado)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    const obsCurso = new Map();   // curso_id → observaciones creadas en esta generación
    const nombresCurso = new Map(db.prepare('SELECT id, nombre FROM cursos').all().map(c => [c.id, c.nombre]));
    for (const al of alumnos) {
      al.rasgos = rasgos(al.rut, carga);
      rep.perfiles[al.rasgos.perfil] = (rep.perfiles[al.rasgos.perfil] || 0) + 1;
      const previos = ultimos.all(al.id, dias[0]);
      let previo = 0;
      while (previo < previos.length && previos[previo].estado === 'A') previo += 1;
      const ex = existentes.get(al.id);
      if (ex) rep.omitidosExistentes += [...ex.keys()].filter(f => cal.lectivo(f)).length;
      // Faltas que le quedan en el año (las ya guardadas cuentan; en modo reemplazar el rango ya se borró).
      const maxAus = tope === null ? null : Math.max(0, Math.max(0, tope - Math.floor(azarDe(`topeFaltas|${al.rut}`) * 3)) - faltasAnio.get(al.id).n);
      const pesoO = cantObs ? pesoObs(al.rut, al.rasgos.perfil, cantObs.k) : 0;
      let nObs = 0;
      for (const fila of simularAlumno({ al, dias, cal, rng, existentes: ex, previo, maxAus })) {
        insS.run(al.id, fila.fecha, fila.estado); rep.asistencia += 1; rep[fila.estado] += 1;
        if (fila.atraso) {
          const justificado = corte && fila.fecha < corte ? 1 : fila.atraso.justificado;
          insT.run(al.id, fila.fecha, fila.atraso.hora, justificado); rep.atrasos += 1;
          if (justificado && !fila.atraso.justificado) rep.atrasosJustificados += 1;
        }
        if (fila.retiro) { insR.run(al.id, fila.fecha, fila.retiro.hora, fila.retiro.quien, fila.retiro.motivo); rep.retiros += 1; }
        if (fila.reingreso) { insI.run(al.id, fila.fecha, fila.reingreso.hora, fila.reingreso.motivo); rep.reingresos += 1; }
        // Falta a un bloque estando presente (solo días sin retiro ni reingreso, que ya cambian los bloques).
        if (bloques && fila.estado !== 'A' && rngB() < al.rasgos.fug && !fila.retiro && !fila.reingreso) {
          rep.bloques += Number(insB.run(al.id, fila.fecha, ponderado(BLOQUE_FUGA, rngB), 'A').changes);
        }
        // Observación: solo en días presentes (los alumnos con peso 0, la mayoría, no tienen).
        if (pesoO && fila.estado !== 'A' && nObs < cantObs.tope && (obsCurso.get(al.curso_id) || 0) < cantObs.topeCurso && rngO() < cantObs.base * pesoO) {
          const o = crearObservacion({ al, f: fila.fecha, hasta, cal, rng: rngO, corte, nombreCurso: nombresCurso.get(al.curso_id) });
          insO.run(al.id, o.fecha, o.fechaIngreso, o.quien, o.asignatura, o.tipo, o.observacion, o.etapa, o.revisado);
          nObs += 1; rep.observaciones += 1; obsCurso.set(al.curso_id, (obsCurso.get(al.curso_id) || 0) + 1);
        }
      }
    }
    // Atrasos que ya existían antes del corte: también quedan justificados.
    if (corte) {
      rep.atrasosJustificados += Number(db.prepare(`UPDATE atrasos SET justificado = 1 WHERE justificado = 0 AND fecha < ?${curso ? ' AND alumno_id IN (SELECT id FROM alumnos WHERE curso_id = ?)' : ''}`)
        .run(...(curso ? [corte, curso] : [corte])).changes);
    }
    rep.estadisticas = estadisticas({ desde, hasta, cursoId: curso, tope });
    return rep;
  }

  // Indicadores para comprobar que los datos son creíbles.
  // tope (opcional): para contar alumnos sobre el máximo de faltas pedido.
  function estadisticas({ desde, hasta, cursoId = null, tope = null }) {
    const cal = calendario(db);
    const dias = new Set(cal.diasLectivos(desde, hasta));
    const curso = Number(cursoId) || null;
    const alumnos = db.prepare(`SELECT id FROM alumnos ${curso ? 'WHERE curso_id = ?' : ''}`).all(...(curso ? [curso] : [])).map(r => r.id);
    const filas = db.prepare(`SELECT s.alumno_id, s.fecha, s.estado FROM asistencia s JOIN alumnos a ON a.id = s.alumno_id
      WHERE s.fecha BETWEEN ? AND ? ${curso ? 'AND a.curso_id = ?' : ''} ORDER BY s.alumno_id, s.fecha`).all(...(curso ? [desde, hasta, curso] : [desde, hasta]));
    const por = new Map(alumnos.map(id => [id, { n: 0, a: 0, racha: 0, max: 0, rachas3: 0 }]));
    const meses = new Map();   // 'AAAA-MM' → { n, a }
    let enDiasLectivos = 0;
    const cierra = s => { if (s.racha >= 3) s.rachas3 += 1; s.racha = 0; };
    for (const r of filas) {
      const s = por.get(r.alumno_id);
      if (!s || !dias.has(r.fecha)) continue;
      enDiasLectivos += 1; s.n += 1;
      const mes = r.fecha.slice(0, 7);
      if (!meses.has(mes)) meses.set(mes, { n: 0, a: 0 });
      meses.get(mes).n += 1;
      if (r.estado === 'A') { s.a += 1; s.racha += 1; s.max = Math.max(s.max, s.racha); meses.get(mes).a += 1; } else cierra(s);
    }
    const tramos = { '95% o más': 0, '90 a 95%': 0, '85 a 90%': 0, 'menos de 85%': 0 };
    let minimo = null, sinDatos = 0, rachaMax = 0, totalA = 0, totalN = 0, rachas3 = 0, rachas3Max = 0, pocasFaltas = 0;
    for (const s of por.values()) {
      cierra(s);
      rachaMax = Math.max(rachaMax, s.max); totalA += s.a; totalN += s.n;
      rachas3 += s.rachas3; rachas3Max = Math.max(rachas3Max, s.rachas3);
      if (!s.n) { sinDatos += 1; continue; }
      if (s.a <= 4) pocasFaltas += 1;
      const pct = 100 * (s.n - s.a) / s.n;
      minimo = minimo === null ? pct : Math.min(minimo, pct);
      tramos[pct >= 95 ? '95% o más' : pct >= 90 ? '90 a 95%' : pct >= 85 ? '85 a 90%' : 'menos de 85%'] += 1;
    }
    const uno = x => Math.round(10 * x) / 10;
    const atrasos = db.prepare(`SELECT COUNT(*) AS n FROM atrasos t JOIN alumnos a ON a.id = t.alumno_id
      WHERE t.fecha BETWEEN ? AND ? ${curso ? 'AND a.curso_id = ?' : ''}`).get(...(curso ? [desde, hasta, curso] : [desde, hasta])).n;
    const conDatos = alumnos.length - sinDatos;
    const faltas = [...por.values()].filter(s => s.n).map(s => s.a).sort((a, b) => a - b);
    const percentil = q => (faltas.length ? faltas[Math.floor(q * (faltas.length - 1))] : null);
    const obs = db.prepare(`SELECT c.nombre AS curso, o.alumno_id, COUNT(*) AS n FROM observaciones o JOIN alumnos a ON a.id = o.alumno_id
      JOIN cursos c ON c.id = a.curso_id WHERE o.fecha BETWEEN ? AND ? ${curso ? 'AND a.curso_id = ?' : ''} GROUP BY o.alumno_id ORDER BY c.id`).all(...(curso ? [desde, hasta, curso] : [desde, hasta]));
    const obsCurso = {};
    obs.forEach(r => { obsCurso[r.curso] = (obsCurso[r.curso] || 0) + r.n; });
    return {
      diasLectivos: dias.size, alumnos: alumnos.length, esperados: dias.size * alumnos.length, huecos: dias.size * alumnos.length - enDiasLectivos,
      sinDatos, promedio: totalN ? uno(100 * (totalN - totalA) / totalN) : null,
      minimo: minimo === null ? null : uno(minimo), rachaMax, tramos,
      // % de inasistencia de cada mes del rango
      inasistenciaMes: Object.fromEntries([...meses].sort().map(([m, x]) => [m, uno(100 * x.a / x.n)])),
      rachas3: { total: rachas3, porAlumno: conDatos ? Math.round(100 * rachas3 / conDatos) / 100 : null, maximo: rachas3Max },
      pocasFaltas,                                          // alumnos con 0 a 4 faltas en el rango
      faltasPorAlumno: { mediana: percentil(0.5), p90: percentil(0.9), max: faltas.length ? faltas[faltas.length - 1] : null,
        sobreTope: tope === null ? null : faltas.filter(a => a > tope).length },
      atrasosPorAlumno: conDatos ? uno(atrasos / conDatos) : null,
      // Deben ser raras: ≈ 1 a 8 por curso en un año, la gran mayoría de los alumnos sin ninguna.
      observaciones: { total: obs.reduce((s, r) => s + r.n, 0), porCurso: obsCurso, alumnosConObs: obs.length, maxPorAlumno: obs.reduce((m, r) => Math.max(m, r.n), 0) }
    };
  }

  function respaldar(prefijo) {
    const main = db.prepare('PRAGMA database_list').all().find(r => r.name === 'main');
    if (!main || !main.file) return null;
    const dir = path.join(path.dirname(main.file), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const sello = new Date().toISOString().replace(/[:T.]/g, '-').slice(0, 23);
    const archivo = path.join(dir, `${prefijo}-${sello}.sqlite`);
    db.prepare('VACUUM INTO ?').run(archivo);
    return path.relative(path.dirname(main.file), archivo).replace(/\\/g, '/');
  }

  const edadCurso = nombre => {
    const media = /^(\d+)\s*°\s*M/i.exec(nombre);
    if (media) return 13 + Number(media[1]);
    const basica = /^(\d+)/.exec(nombre);
    return basica ? Number(basica[1]) + 5 : 12;
  };

  function crearAlumnos(porCurso, rng) {
    const cursos = db.prepare('SELECT id, nombre FROM cursos ORDER BY id').all();
    if (!cursos.length) throw bad('No hay cursos.');
    const usados = new Set(db.prepare('SELECT rut FROM alumnos').all().map(r => r.rut));
    const ins = db.prepare('INSERT INTO alumnos (rut, nombres, apellidos, curso_id) VALUES (?, ?, ?, ?)');
    const pick = list => list[Math.floor(rng() * list.length)];
    const apellido = () => APELLIDOS[Math.floor(APELLIDOS.length * Math.pow(rng(), 1.7))];
    let total = 0;
    for (const curso of cursos) {
      const n = Math.max(10, Math.min(45, porCurso + Math.round((rng() * 2 - 1) * 3)));
      // RUT según año de nacimiento aproximado del nivel (más joven → número mayor).
      const base = 24300000 - (edadCurso(curso.nombre) - 12) * 450000;
      for (let i = 0; i < n; i += 1) {
        const lista = rng() < 0.5 ? NOMBRES_F : NOMBRES_M;
        const primero = pick(lista);
        let segundo = pick(lista);
        while (segundo === primero) segundo = pick(lista);
        const nombres = rng() < 0.4 ? `${primero} ${segundo}` : primero;
        const ap1 = apellido();
        let ap2 = apellido();
        while (ap2 === ap1) ap2 = apellido();
        let rut;
        do rut = fmtRut(String(Math.floor(base + (rng() * 2 - 1) * 350000))); while (usados.has(rut));
        usados.add(rut);
        ins.run(rut, nombres, `${ap1} ${ap2}`, curso.id);
        total += 1;
      }
    }
    return total;
  }

  // Borra alumnos y actividad, crea un curso completo nuevo y genera el año. Hace respaldo antes.
  // vacaciones: { desde, hasta }; sin indicar → dos semanas de invierno por defecto; null → sin vacaciones.
  function regenerarTodo({ desde, hasta, alumnosPorCurso, carga, vacaciones, seed, listo, mesesPendientes, bloques, observaciones, topeFaltas }) {
    checkRange(desde, hasta);
    if (vacaciones === undefined) vacaciones = vacacionesInvierno(Number(desde.slice(0, 4)));
    if (vacaciones) checkRange(vacaciones.desde, vacaciones.hasta);
    const porCurso = Math.max(10, Math.min(45, Number.parseInt(alumnosPorCurso, 10) || 32));
    const semilla = semillaNum(seed);
    const respaldo = respaldar('antes-de-regenerar');
    const rep = tx(() => {
      // observaciones antes que alumnos (clave foránea).
      const borrados = Object.fromEntries([...ACT, 'observaciones', 'alumnos'].map(t => [t, Number(db.prepare(`DELETE FROM ${t}`).run().changes)]));
      let diasVacaciones = 0;
      if (vacaciones) {
        const ins = db.prepare('INSERT OR IGNORE INTO feriados (fecha) VALUES (?)');
        for (let f = vacaciones.desde; f <= vacaciones.hasta; f = sumarDias(f, 1)) {
          const w = weekday(f);
          if (w > 0 && w < 6) diasVacaciones += Number(ins.run(f).changes);
        }
      }
      const alumnosNuevos = crearAlumnos(porCurso, mulberry32(semilla ^ 0x9E3779B9));
      return { ...generar({ desde, hasta, carga, modo: 'reemplazar', seed: semilla, listo, mesesPendientes, bloques, observaciones, topeFaltas }), borradosAntes: borrados, alumnosNuevos, diasVacaciones };
    });
    return { ...rep, respaldo, semilla };
  }

  return {
    generar: options => tx(() => generar(options)),
    regenerarTodo,
    estadisticas,
    calendario: () => calendario(db),
    tx
  };
}

module.exports = { createGenerador, SQL_OBSERVACIONES, TIPOS_OBS, ETAPAS_OBS, ACT, ISO, bad, checkRange, weekday, sumarDias, hhmm, corteMeses, vacacionesInvierno, rasgos, CARGA_DEFECTO };
