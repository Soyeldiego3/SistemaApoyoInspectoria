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
// Bloque (2 a 5) al que falta un alumno que estaba presente: más después de almuerzo.
const BLOQUE_FUGA = [[4, 40], [5, 25], [3, 20], [2, 15]];
const MOTIVOS_REINGRESO = [['Retraso de transporte', 38], ['Control médico', 32], ['Trámite familiar', 22], ['Examen médico', 8]];
const ponderado = (lista, rng) => {
  let u = rng() * lista.reduce((s, [, p]) => s + p, 0);
  for (const [valor, peso] of lista) { u -= peso; if (u < 0) return valor; }
  return lista[0][0];
};

/* ---------- Modelo ---------- */
const CARGA_DEFECTO = 'normal';
const CARGAS = {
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
 * pero que cuentan para las rachas. `previo` es la racha de ausencias justo antes del rango. */
function simularAlumno({ al, dias, cal, rng, existentes, previo }) {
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

/* ---------- Operaciones sobre la base ---------- */
function createGenerador(db) {
  const tx = fn => {
    db.prepare('BEGIN').run();
    try { const result = fn(); db.prepare('COMMIT').run(); return result; }
    catch (error) { db.prepare('ROLLBACK').run(); throw error; }
  };

  // Genera asistencia para [desde, hasta]. modo: 'rellenar' (solo días-alumno sin ningún registro)
  // o 'reemplazar' (borra el rango y lo vuelve a generar). No abre transacción.
  // listo: los atrasos anteriores al corte (deja `mesesPendientes` meses sin tocar, contando el de `hasta`)
  // quedan justificados, también los que ya existían. bloques: genera faltas a bloques sueltos.
  function generar({ desde, hasta, cursoId = null, carga = CARGA_DEFECTO, modo = 'rellenar', seed, listo = false, mesesPendientes = 2, bloques = true }) {
    checkRange(desde, hasta);
    const cal = calendario(db);
    const dias = cal.diasLectivos(desde, hasta);
    if (!dias.length) throw bad('El rango no contiene días lectivos (lunes a viernes sin feriados ni vacaciones).');
    if (dias.length > 400) throw bad('El rango es demasiado largo (máximo 400 días lectivos).');
    if (!CARGAS[carga]) carga = CARGA_DEFECTO;
    const curso = Number(cursoId) || null;
    const semilla = semillaNum(seed);
    const rng = mulberry32(semilla);
    // Azar aparte para los bloques: así la misma semilla sigue dando los mismos P/A/T de siempre.
    const rngB = mulberry32(semilla ^ 0x5BD1E995);
    const corte = listo ? corteMeses(hasta, mesesPendientes) : null;
    const alumnos = db.prepare(`SELECT id, rut, curso_id FROM alumnos ${curso ? 'WHERE curso_id = ?' : ''} ORDER BY id`).all(...(curso ? [curso] : []));
    const rep = { dias: dias.length, alumnos: alumnos.length, borrados: 0, asistencia: 0, P: 0, A: 0, T: 0, atrasos: 0, retiros: 0, reingresos: 0, bloques: 0, omitidosExistentes: 0, perfiles: {} };
    if (corte) { rep.corte = corte; rep.atrasosJustificados = 0; }
    if (!alumnos.length) return rep;

    const cond = `fecha BETWEEN ? AND ?${curso ? ' AND alumno_id IN (SELECT id FROM alumnos WHERE curso_id = ?)' : ''}`;
    const params = curso ? [desde, hasta, curso] : [desde, hasta];
    if (modo === 'reemplazar') ACT.forEach(t => { rep.borrados += Number(db.prepare(`DELETE FROM ${t} WHERE ${cond}`).run(...params).changes); });

    // Días ya ocupados (cualquier tabla). Si solo hay atraso/retiro/reingreso, cuenta como presente.
    const existentes = new Map();
    const marcar = (id, f, e) => { if (!existentes.has(id)) existentes.set(id, new Map()); const m = existentes.get(id); if (!m.has(f) || e !== 'P') m.set(f, e); };
    db.prepare(`SELECT alumno_id, fecha, estado FROM asistencia WHERE ${cond}`).all(...params).forEach(r => marcar(r.alumno_id, r.fecha, r.estado));
    ['atrasos', 'retiros', 'reingresos', 'bloques'].forEach(t => db.prepare(`SELECT alumno_id, fecha FROM ${t} WHERE ${cond}`).all(...params)
      .forEach(r => { if (!existentes.get(r.alumno_id)?.has(r.fecha)) marcar(r.alumno_id, r.fecha, 'P'); }));

    const ultimos = db.prepare('SELECT estado FROM asistencia WHERE alumno_id = ? AND fecha < ? ORDER BY fecha DESC LIMIT 6');
    const insS = db.prepare('INSERT INTO asistencia (alumno_id, fecha, estado) VALUES (?, ?, ?)');
    const insT = db.prepare('INSERT INTO atrasos (alumno_id, fecha, hora_llegada, justificado) VALUES (?, ?, ?, ?)');
    const insR = db.prepare('INSERT INTO retiros (alumno_id, fecha, hora_retiro, retira, motivo) VALUES (?, ?, ?, ?, ?)');
    const insI = db.prepare('INSERT INTO reingresos (alumno_id, fecha, hora_reingreso, motivo) VALUES (?, ?, ?, ?)');
    const insB = db.prepare('INSERT OR IGNORE INTO bloques (alumno_id, fecha, bloque, estado) VALUES (?, ?, ?, ?)');

    for (const al of alumnos) {
      al.rasgos = rasgos(al.rut, carga);
      rep.perfiles[al.rasgos.perfil] = (rep.perfiles[al.rasgos.perfil] || 0) + 1;
      const previos = ultimos.all(al.id, dias[0]);
      let previo = 0;
      while (previo < previos.length && previos[previo].estado === 'A') previo += 1;
      const ex = existentes.get(al.id);
      if (ex) rep.omitidosExistentes += [...ex.keys()].filter(f => cal.lectivo(f)).length;
      for (const fila of simularAlumno({ al, dias, cal, rng, existentes: ex, previo })) {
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
      }
    }
    // Atrasos que ya existían antes del corte: también quedan justificados.
    if (corte) {
      rep.atrasosJustificados += Number(db.prepare(`UPDATE atrasos SET justificado = 1 WHERE justificado = 0 AND fecha < ?${curso ? ' AND alumno_id IN (SELECT id FROM alumnos WHERE curso_id = ?)' : ''}`)
        .run(...(curso ? [corte, curso] : [corte])).changes);
    }
    rep.estadisticas = estadisticas({ desde, hasta, cursoId: curso });
    return rep;
  }

  // Indicadores para comprobar que los datos son creíbles.
  function estadisticas({ desde, hasta, cursoId = null }) {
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
    return {
      diasLectivos: dias.size, alumnos: alumnos.length, esperados: dias.size * alumnos.length, huecos: dias.size * alumnos.length - enDiasLectivos,
      sinDatos, promedio: totalN ? uno(100 * (totalN - totalA) / totalN) : null,
      minimo: minimo === null ? null : uno(minimo), rachaMax, tramos,
      // % de inasistencia de cada mes del rango
      inasistenciaMes: Object.fromEntries([...meses].sort().map(([m, x]) => [m, uno(100 * x.a / x.n)])),
      rachas3: { total: rachas3, porAlumno: conDatos ? Math.round(100 * rachas3 / conDatos) / 100 : null, maximo: rachas3Max },
      pocasFaltas,                                          // alumnos con 0 a 4 faltas en el rango
      atrasosPorAlumno: conDatos ? uno(atrasos / conDatos) : null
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
  function regenerarTodo({ desde, hasta, alumnosPorCurso, carga, vacaciones, seed, listo, mesesPendientes, bloques }) {
    checkRange(desde, hasta);
    if (vacaciones === undefined) vacaciones = vacacionesInvierno(Number(desde.slice(0, 4)));
    if (vacaciones) checkRange(vacaciones.desde, vacaciones.hasta);
    const porCurso = Math.max(10, Math.min(45, Number.parseInt(alumnosPorCurso, 10) || 32));
    const semilla = semillaNum(seed);
    const respaldo = respaldar('antes-de-regenerar');
    const rep = tx(() => {
      const borrados = Object.fromEntries([...ACT, 'alumnos'].map(t => [t, Number(db.prepare(`DELETE FROM ${t}`).run().changes)]));
      let diasVacaciones = 0;
      if (vacaciones) {
        const ins = db.prepare('INSERT OR IGNORE INTO feriados (fecha) VALUES (?)');
        for (let f = vacaciones.desde; f <= vacaciones.hasta; f = sumarDias(f, 1)) {
          const w = weekday(f);
          if (w > 0 && w < 6) diasVacaciones += Number(ins.run(f).changes);
        }
      }
      const alumnosNuevos = crearAlumnos(porCurso, mulberry32(semilla ^ 0x9E3779B9));
      return { ...generar({ desde, hasta, carga, modo: 'reemplazar', seed: semilla, listo, mesesPendientes, bloques }), borradosAntes: borrados, alumnosNuevos, diasVacaciones };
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

module.exports = { createGenerador, ACT, ISO, bad, checkRange, weekday, sumarDias, hhmm, corteMeses, vacacionesInvierno, rasgos, CARGA_DEFECTO };
