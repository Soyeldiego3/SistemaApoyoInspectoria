import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronLeft, RefreshCw } from 'lucide-react';
import Contador from '../ui/Contador.jsx';
import { EmptyState } from '../ui/Skeleton.jsx';
import SinClases from '../ui/SinClases.jsx';
import {
  extraerAsistenciaClase, getAsistenciaClase, getAsistenciaClaseSemana, iniciarTareaClase,
} from '../../servicios/api.js';
import {
  MENSAJES_PORTAL, esPc, esperarTarea, sincronizarPortal, tareaEnCurso,
} from '../../servicios/portal.js';
import { useDetalleSync } from '../../hooks/detalleSync.js';
import { llevarALaVista } from '../../hooks/pantalla.js';
import { diaSemana, fechaCorta } from '../../utilidades/fechas.js';
import { rangoSemanaClase } from '../../utilidades/periodos.js';
import { useDiaEscolar } from '../../hooks/feriados.js';
import { memoriaAuditar } from '../../logica/filtrosAuditar.js';
import {
  ESTADOS_CLASE, VISTAS_FICHA_DIA, bloquesPerdidos, detalleDia, diasHabiles, etiquetaBloque, resumenDia, vistaFichaDia,
} from '../../logica/claseAlumno.js';
import { coincide, plural } from '../../utilidades/texto.js';

// Pestaña "Por clase" de Auditoría: asistencia por bloque horario ("Asistencia por clase" del portal).
// Usa los filtros de Auditoría: curso, tipo (faltas/atrasos), búsqueda y un día o una semana.
// - Un día con un curso: tabla alumno × bloque, con los ausentes y atrasos de cada bloque al final.
//   Tocar una fila abre la ficha del alumno en ese día (?vista=…&fecha=; la pestaña la elige
//   vistaFichaDia); el nombre, la ficha tal cual.
// - Un día con "Todos los cursos": una tarjeta plegable por curso con esa tabla.
// - Una semana (`semana`): por curso, alumno × día (lunes a viernes) con un resumen en texto de cada
//   día (Presente / Ausente / Faltó 2 de 13 / Atraso; el title dice qué bloques). Tocar un día abre la
//   vista de ese día con el alumno marcado (`destacado`, lo guarda Audit) y a la vista; desde el día,
//   "Ver esta semana" vuelve. Así se ve el detalle de "Faltó 1 de 13 · 1 atraso" con todo el curso.
// Lee lo guardado en la BD. "Actualizar" (día) trae del portal todos los cursos del día y
// "Traer la semana" solo los días que faltan, con un solo inicio de sesión.

const ESTADOS = ESTADOS_CLASE;
// '2026-12-08' → 'Mar 08'
const diaCorto = (fecha) => `${diaSemana(fecha).slice(0, 3)} ${fecha.slice(8)}`;

// Alumnos con su estado en cada bloque de un día
function alumnosPorBloque(bloques) {
  const porRut = new Map();
  bloques.forEach((b, i) => {
    for (const a of b.alumnos) {
      if (!porRut.has(a.rut)) porRut.set(a.rut, { ...a, estados: Array(bloques.length).fill(null) });
      porRut.get(a.rut).estados[i] = a.estado;
    }
  });
  return [...porRut.values()]
    .map((a) => {
      const ausencias = bloquesPerdidos(a.estados);
      return {
        ...a,
        ausencias,
        parcial: ausencias > 0,
        faltas: a.estados.filter((e) => e === 'A').length,
        atrasos: a.estados.filter((e) => e === 'T').length,
      };
    })
    .sort((x, y) => `${x.apellidos} ${x.nombres}`.localeCompare(`${y.apellidos} ${y.nombres}`, 'es'));
}

// Ausentes y atrasos de cada bloque (curso completo, sin filtros): fila final de la tabla
const totalesPorBloque = (bloques) => bloques.map((b) => ({
  A: b.alumnos.filter((a) => a.estado === 'A').length,
  T: b.alumnos.filter((a) => a.estado === 'T').length,
}));

// Un alumno en la semana: faltas, atrasos y días en que faltó a clases y volvió
function resumenSemana(alumno) {
  let faltas = 0;
  let atrasos = 0;
  let diasPerdidos = 0;
  for (const bloques of Object.values(alumno.dias)) {
    const estados = bloques.map((b) => b.estado);
    faltas += estados.filter((e) => e === 'A').length;
    atrasos += estados.filter((e) => e === 'T').length;
    if (bloquesPerdidos(estados)) diasPerdidos += 1;
  }
  return { ...alumno, faltas, atrasos, diasPerdidos, parcial: diasPerdidos > 0 };
}

// Filtro "Tipo" de Auditoría aplicado a un alumno ("Faltas y atrasos" = todos)
const pasaTipo = (a, tipo) => (
  tipo === 'inasistencias' ? a.faltas > 0
    : tipo === 'atrasos' ? a.atrasos > 0
      : true
);

// Clic en la fila (menos en un enlace o botón propio) → ficha del alumno. Con `enDia` (vista del día:
// { vista, fecha }), los bloques abren la ficha en ese día y el nombre, la ficha tal cual.
const alClicFila = (abrir, rut, enDia) => (e) => {
  if (e.target.closest('a, button')) return;
  if (enDia && !e.target.closest('th')) abrir(rut, enDia);
  else abrir(rut);
};

// Bloques de un alumno en un día ({ hora_inicio, hora_fin, estado }), sin los que no tienen registro
const bloquesDe = (a, bloques) => bloques
  .map((b, i) => ({ hora_inicio: b.hora_inicio, hora_fin: b.hora_fin, estado: a.estados[i] }))
  .filter((b) => b.estado);

// El alumno marcado (`destacado`: rut elegido en la semana) se muestra aunque el tipo o "solo quienes
// faltaron y volvieron" lo escondan en ese día; la búsqueda sí aplica
const filtrarFilas = (filas, {
  visible, tipo, soloParciales, destacado,
}) => filas.filter((a) => visible(a)
  && (a.rut === destacado || (pasaTipo(a, tipo) && (!soloParciales || a.parcial))));

const AYUDA_DIA = 'Toca una fila para ver ese día en la ficha del alumno; el nombre abre la ficha completa.';

// destacado: { rut, curso, fecha } del alumno elegido en la semana (o null)
// onElegirDia(dia, alumno?): abre ese día (con alumno = { rut, curso }, marcado) · onVerSemana(id)
export default function PorClase({
  curso, fecha, semana, q, tipo, rutaRetorno, hayFiltros, onLimpiar, onElegirDia, onVerSemana, onActualizado,
  destacado = null,
}) {
  const navigate = useNavigate();
  const semanaDesde = semana?.desde || '';
  const semanaHasta = semana?.hasta || '';
  const modo = semanaDesde ? 'semana' : 'dia';
  // Día con curso: { curso, fecha, bloques }; día, todos los cursos: { fecha, cursos: [{ curso, bloques }] };
  // semana: { desde, hasta, dias, faltantes, cursos: [{ curso, alumnos }] }. `modo` evita dibujar
  // con la forma equivocada mientras carga lo nuevo.
  const [datos, setDatos] = useState(null);
  const [soloParciales, setSoloParciales] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [extrayendo, setExtrayendo] = useState(false);
  const [error, setError] = useState('');
  const [avisos, setAvisos] = useState([]);
  const activoRef = useRef(true);
  const controllerRef = useRef(null);
  const consultaRef = useRef(0);
  const detalle = useDetalleSync(extrayendo && modo === 'semana');
  // Un día sin clases (fin de semana, feriado, vacaciones) no se pide al portal
  const diaEscolar = useDiaEscolar(modo === 'dia' ? fecha : '');
  // params: { vista, fecha } para abrir la ficha en una pestaña y un día (vista del día)
  const ficha = (rut, params) => ({
    to: `/alumnos/${encodeURIComponent(rut)}${params ? `?${new URLSearchParams(params)}` : ''}`,
    state: { returnTo: rutaRetorno, returnLabel: 'Auditoría' },
  });
  // Toda la fila abre la ficha (el nombre sigue siendo el enlace para el teclado)
  const abrirFicha = (rut, params) => {
    const { to, state } = ficha(rut, params);
    navigate(to, { state });
  };

  const cargar = useCallback(async () => {
    const consulta = ++consultaRef.current;
    if (!fecha && !semanaDesde) { setDatos(null); return; }
    setCargando(true);
    setError('');
    try {
      const respuesta = semanaDesde
        ? await getAsistenciaClaseSemana({ curso, desde: semanaDesde, hasta: semanaHasta })
        : await getAsistenciaClase({ curso, fecha });
      if (consulta === consultaRef.current) setDatos({ ...respuesta, modo: semanaDesde ? 'semana' : 'dia' });
    } catch (e) {
      if (consulta !== consultaRef.current) return;
      setDatos(null);
      setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message);
    } finally {
      if (consulta === consultaRef.current) setCargando(false);
    }
  }, [curso, fecha, semanaDesde, semanaHasta]);

  useEffect(() => {
    setAvisos([]);
    cargar();
  }, [cargar]);

  // Lo que se pide al portal: un día o los días que falten de la semana
  const pedido = modo === 'semana' ? { desde: semanaDesde, hasta: semanaHasta } : fecha;
  const parametros = modo === 'semana' ? { desde: semanaDesde, hasta: semanaHasta } : { fecha };

  // En el teléfono se le pide al PC como tarea; `enCurso` = una que el PC ya está haciendo
  const traerDelPortal = async (enCurso) => {
    setExtrayendo(true);
    setError('');
    setAvisos([]);
    try {
      const respuesta = enCurso
        ? await esperarTarea(enCurso.id, { signal: controllerRef.current?.signal })
        : await sincronizarPortal({
          navigate,
          signal: controllerRef.current?.signal,
          accion: () => extraerAsistenciaClase(pedido),
          tareaTelefono: { tipo: 'clase', parametros, iniciar: () => iniciarTareaClase(pedido) },
        });
      if (respuesta && activoRef.current) {
        const traidos = respuesta.cursos?.length || 0;
        const dias = respuesta.fechas?.length || 0;
        setAvisos([
          ...(traidos ? [`Se trajo la asistencia por clase de ${plural(traidos, 'curso')}${dias > 1 ? ` (${plural(dias, 'día')})` : ''}.`] : []),
          ...(respuesta.advertencias || []),
        ]);
        await cargar();
        onActualizado?.();
      }
    } catch (e) {
      if (e.name !== 'AbortError' && activoRef.current) setError(MENSAJES_PORTAL[e.code] || e.message);
    } finally {
      if (activoRef.current) setExtrayendo(false);
    }
  };

  // Teléfono: si al entrar el PC ya está trayendo este día o esta semana (p. ej. se recargó la
  // página o se volvió a la pestaña), se espera esa misma tarea en vez de pedir otra
  useEffect(() => {
    activoRef.current = true;
    controllerRef.current = new AbortController();
    if (!esPc) {
      tareaEnCurso().then((tarea) => {
        const p = tarea?.parametros || {};
        const misma = semanaDesde ? p.desde === semanaDesde && p.hasta === semanaHasta : p.fecha === fecha;
        if (tarea?.tipo === 'clase' && misma && activoRef.current) traerDelPortal(tarea);
      });
    }
    return () => {
      activoRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  const botonTraer = (clase, texto) => (
    <button type="button" className={clase} onClick={() => traerDelPortal()}
      disabled={extrayendo || (!fecha && !semanaDesde)}
      title={modo === 'semana'
        ? 'Descarga la asistencia por clase de todos los cursos en los días que faltan de esta semana'
        : 'Descarga solo la asistencia por clase (bloques) de todos los cursos de este día'}>
      <RefreshCw size={16} className={extrayendo ? 'audit-spin' : undefined} style={{ verticalAlign: -3, marginRight: 8 }} />
      {extrayendo ? (detalle || 'Actualizando…') : texto}
    </button>
  );

  const vigentes = datos?.modo === modo ? datos : null;
  const visible = (a, nombreCurso) => coincide(q, a.rut, a.nombres, a.apellidos, nombreCurso);
  const faltantes = modo === 'semana' ? vigentes?.faltantes || [] : [];
  const textoTraerSemana = `Traer la semana (${plural(faltantes.length, 'día')})`;
  const sinDatos = modo === 'semana' ? !vigentes?.cursos?.length
    : curso ? !vigentes?.bloques?.length : !vigentes?.cursos?.length;

  // Alumno marcado: en la semana que contiene su día, o en ese mismo día
  const enRango = destacado && (modo === 'semana'
    ? destacado.fecha >= semanaDesde && destacado.fecha <= semanaHasta
    : destacado.fecha === fecha);
  const marcado = enRango ? { rut: destacado.rut, curso: destacado.curso } : null;
  // Su fila se lleva a la vista la primera vez que aparece (ref de la fila: aparece también cuando su
  // curso se despliega), una vez por vista; al volver de la ficha, otra vez
  const llevada = useRef('');
  const claveMarcado = marcado ? `${modo}|${fecha || semanaDesde}|${marcado.rut}` : '';
  const llevarFila = (fila) => {
    if (!fila || !claveMarcado || llevada.current === claveMarcado) return;
    llevada.current = claveMarcado;
    llevarALaVista(fila);
  };
  // Un día de esta semana o de la anterior: "Ver esta semana" / "Ver la semana anterior"
  const semanaDelDia = modo === 'dia' && fecha && onVerSemana
    ? ['semana', 'semanaAnterior'].find((id) => {
      const r = rangoSemanaClase(id);
      return fecha >= r.desde && fecha <= r.hasta;
    })
    : null;
  const comunes = {
    tipo, soloParciales, ficha, abrir: abrirFicha, hayFiltros, onLimpiar, marcado, llevarFila,
  };

  let contenido;
  if (!fecha && !semanaDesde) {
    contenido = <p className="muted">Elige un día.</p>;
  } else if (!vigentes && (cargando || !error)) {
    contenido = <EmptyState texto="Cargando asistencia por clase…" />;
  } else if (!vigentes) {
    contenido = null;
  } else if (sinDatos && modo === 'semana' && !vigentes.dias?.length) {
    // Toda la semana es feriado o vacaciones (el back no cuenta esos días como días de clases)
    contenido = (
      <section className="card" role="status">
        <h2>Semana sin clases</h2>
        <p className="muted" style={{ margin: '8px 0 0' }}>
          No hay días de clases en esta semana: son feriados o vacaciones (Ajustes → Año escolar).
        </p>
      </section>
    );
  } else if (sinDatos && modo === 'dia' && diaEscolar === undefined) {
    contenido = <EmptyState texto="Cargando asistencia por clase…" />;
  } else if (sinDatos && modo === 'dia' && diaEscolar?.sinClases) {
    contenido = (
      <SinClases fecha={fecha} sinClases={diaEscolar.sinClases} anterior={diaEscolar.anteriorDeClases}
        onVer={(dia) => onElegirDia?.(dia)} />
    );
  } else if (sinDatos) {
    contenido = (
      <section className="card" role="status">
        <h2>{modo === 'semana' ? 'Sin datos para esta semana' : 'Sin datos para este día'}</h2>
        <p className="muted" style={{ margin: '8px 0 14px' }}>
          {modo === 'semana'
            ? faltantes.length
              ? 'Aún no se ha traído la asistencia por clase de estos días. Se traerán todos los cursos de una vez.'
              : 'El portal no tiene asistencia por clase en estos días.'
            : `Aún no se ha traído la asistencia por clase ${curso ? `de ${curso} ` : ''}del ${fechaCorta(fecha)}. Se traerán todos los cursos de una vez.`}
        </p>
        {(modo === 'dia' || faltantes.length > 0)
          && botonTraer('btn', modo === 'semana' ? textoTraerSemana : 'Actualizar desde el portal')}
      </section>
    );
  } else if (modo === 'semana') {
    contenido = <SemanaCursos {...comunes} datos={vigentes} q={q} visible={visible} onElegirDia={onElegirDia} />;
  } else if (!curso) {
    contenido = <ResumenCursos {...comunes} cursos={vigentes.cursos} fecha={fecha} q={q} visible={visible} />;
  } else {
    contenido = (
      <TablaCurso {...comunes} bloques={vigentes.bloques} fecha={fecha} visible={(a) => visible(a, curso)} />
    );
  }

  return (
    <>
      <div className="row">
        <div className="clase-fecha-linea">
          <p className="muted" style={{ margin: 0 }}>
            {modo === 'semana'
              ? `Semana del ${fechaCorta(semanaDesde)} al ${fechaCorta(semanaHasta)}`
              : fecha ? `${diaSemana(fecha)} ${fechaCorta(fecha)}` : ''}
          </p>
          {semanaDelDia && (
            <button type="button" className="linkbtn" onClick={() => onVerSemana(semanaDelDia)}>
              <ChevronLeft size={16} aria-hidden="true" />
              {semanaDelDia === 'semana' ? 'Ver esta semana' : 'Ver la semana anterior'}
            </button>
          )}
        </div>
        {modo === 'dia' && vigentes && !sinDatos && botonTraer('btn ghost clase-actualizar', 'Actualizar')}
      </div>
      {error && <p className="msg error" role="alert">{error}</p>}
      {avisos.map((aviso) => <p key={aviso} className="msg" role="status">{aviso}</p>)}
      {modo === 'semana' && vigentes && !sinDatos && faltantes.length > 0 && (
        <div className="msg aviso" role="status">
          <p>Faltan datos de: {faltantes.map(diaCorto).join(', ')}.</p>
          {botonTraer('btn', textoTraerSemana)}
        </div>
      )}
      {vigentes && !sinDatos && (
        <label className="clase-check muted">
          <input type="checkbox" checked={soloParciales} onChange={(e) => setSoloParciales(e.target.checked)} />
          Ver solo quienes faltaron a una clase y volvieron
        </label>
      )}
      {contenido}
    </>
  );
}

// "N alumnos faltaron a una clase y volvieron"
function TextoParciales({ cantidad }) {
  return (
    <span title="Ausentes en un bloque y presentes o atrasados en uno posterior (no cuenta un retiro anticipado)">
      {plural(cantidad, 'alumno')} {cantidad === 1 ? 'faltó' : 'faltaron'} a una clase y {cantidad === 1 ? 'volvió' : 'volvieron'}
    </span>
  );
}

// ayuda: texto opcional al final (Auditoría; la ficha → "Por clase" también usa esta leyenda, sin él)
export function Leyenda({ ayuda }) {
  return (
    <p className="legend clase-leyenda" style={{ margin: 0 }}>
      <span><b className="estado-P">P</b> Presente</span>
      <span><b className="estado-A">A</b> Ausente</span>
      <span><b className="estado-T">T</b> Atraso</span>
      <span><b>–</b> Sin registro</span>
      {ayuda && <span>{ayuda}</span>}
    </p>
  );
}

function LeyendaSemana() {
  return (
    <p className="legend clase-leyenda" style={{ margin: 0 }}>
      <span className="clase-resumen-presente">Presente</span>
      <span><span className="clase-resumen-ausente">Ausente</span> todo el día</span>
      <span><span className="clase-resumen-parcial">Faltó</span> a algunos bloques</span>
      <span className="clase-resumen-atraso">Atraso</span>
      <span>Toca una celda para ver ese día por bloque, con todo el curso (pasa el cursor para ver qué bloques); el nombre abre la ficha.</span>
    </p>
  );
}

// Tabla alumno × bloque con P / A / T y, al final, los ausentes y atrasos de cada bloque.
// Tocar los bloques de un alumno abre su ficha en ese día (`fecha`): todo ausente → Inasistencias,
// solo atrasos → Atrasos y el resto → Por clase (vistaFichaDia); el nombre abre la ficha tal cual.
// marcado: alumno elegido en la semana (fila marcada; llevarFila la lleva a la vista).
function Matriz({
  bloques, filas, fecha, ficha, abrir, marcado, llevarFila,
}) {
  const totales = totalesPorBloque(bloques);
  return (
    <div className="card clase-tabla-caja">
      <table className="clase-tabla" style={{ minWidth: 240 + bloques.length * 64 }}>
        <colgroup>
          <col className="clase-col-alumno" />
          {bloques.map((b) => <col key={b.hora_inicio} />)}
        </colgroup>
        <thead>
          <tr>
            <th>Alumno</th>
            {bloques.map((b) => <th key={b.hora_inicio}>{b.hora_inicio}</th>)}
          </tr>
        </thead>
        <tbody>
          {filas.map((a) => {
            const enDia = fecha ? { vista: vistaFichaDia(resumenDia(bloquesDe(a, bloques)).estado), fecha } : null;
            const pista = enDia ? `\nToca para ver este día en la ficha (${VISTAS_FICHA_DIA[enDia.vista]})` : '';
            const esMarcado = a.rut === marcado?.rut;
            return (
              <tr key={a.rut} className={`clase-fila${esMarcado ? ' clase-fila-destacada' : ''}`}
                ref={esMarcado ? llevarFila : undefined} onClick={alClicFila(abrir, a.rut, enDia)}>
                <th scope="row">
                  {/* Nombre y aviso en una línea; si no caben, el aviso baja (flex-wrap) */}
                  <span className="clase-alumno">
                    <Link {...ficha(a.rut)}>{a.apellidos}, {a.nombres}</Link>
                    {a.parcial && <span className="tag bad clase-parcial">Faltó a {plural(a.ausencias, 'bloque')}</span>}
                  </span>
                </th>
                {a.estados.map((estado, i) => (
                  <td key={bloques[i].hora_inicio} className={estado ? `estado-${estado}` : undefined}
                    title={`${estado ? `${etiquetaBloque(bloques[i])}: ${ESTADOS[estado]?.texto || estado}` : 'Sin registro'}${pista}`}>
                    {estado || '–'}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" title="Todo el curso, sin filtros">Ausentes</th>
            {totales.map((t, i) => (
              <td key={bloques[i].hora_inicio} className={t.A ? 'total-A' : undefined}
                title={`${etiquetaBloque(bloques[i])}: ${plural(t.A, 'ausente')}`}>{t.A}</td>
            ))}
          </tr>
          {totales.some((t) => t.T) && (
            <tr>
              <th scope="row" title="Todo el curso, sin filtros">Atrasos</th>
              {totales.map((t, i) => (
                <td key={bloques[i].hora_inicio} className={t.T ? 'total-T' : undefined}
                  title={`${etiquetaBloque(bloques[i])}: ${plural(t.T, 'atraso')}`}>{t.T}</td>
              ))}
            </tr>
          )}
        </tfoot>
      </table>
      {!filas.length && <p className="muted" style={{ textAlign: 'center' }}>Nadie coincide con los filtros.</p>}
    </div>
  );
}

// Tabla alumno × día (lunes a viernes): en cada día un resumen en texto (resumenDia), con qué
// bloques en el title. En texto y no un cuadrito por bloque: con 13 bloques no cabían en la columna.
// Cada día abre la vista de ese día con el alumno marcado (onElegirDia(dia, { rut, curso })): ahí se ve
// el detalle por bloque con todo el curso. Toda la celda responde, no solo el texto; el nombre abre la
// ficha tal cual.
function MatrizSemana({
  columnas, cuenta, filas, curso, ficha, abrir, onElegirDia, marcado, llevarFila,
}) {
  return (
    <div className="card clase-tabla-caja">
      <table className="clase-tabla clase-semana" style={{ minWidth: 240 + columnas.length * 96 }}>
        <colgroup>
          <col className="clase-col-alumno" />
          {columnas.map((d) => <col key={d} />)}
        </colgroup>
        <thead>
          <tr>
            <th>Alumno</th>
            {columnas.map((d) => (
              <th key={d}>
                {cuenta.has(d) ? (
                  <button type="button" className="clase-dia-btn" onClick={() => onElegirDia(d)}
                    title={`Ver el ${diaSemana(d).toLowerCase()} ${fechaCorta(d)} por bloque`}>
                    {diaCorto(d)}
                  </button>
                ) : (
                  <span className="clase-dia-fuera" title="Feriado o día que aún no llega">{diaCorto(d)}</span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((a) => {
            const esMarcado = a.rut === marcado?.rut;
            return (
              <tr key={a.rut} className={`clase-fila${esMarcado ? ' clase-fila-destacada' : ''}`}
                ref={esMarcado ? llevarFila : undefined} onClick={alClicFila(abrir, a.rut)}>
                <th scope="row">
                  <Link {...ficha(a.rut)}>{a.apellidos}, {a.nombres}</Link>
                  {a.parcial && <span className="tag bad clase-parcial">Faltó y volvió {plural(a.diasPerdidos, 'día')}</span>}
                </th>
                {columnas.map((d) => {
                  if (!cuenta.has(d)) return <td key={d} className="clase-dia-fuera" />;
                  const resumen = resumenDia(a.dias[d]);
                  const verDia = () => onElegirDia(d, { rut: a.rut, curso });
                  // Clic en el relleno de la celda: lo mismo que el botón (y no la ficha de la fila)
                  const alClic = (e) => {
                    e.stopPropagation();
                    if (!e.target.closest('button')) verDia();
                  };
                  return (
                    <td key={d} className={`clase-resumen-celda clase-resumen-${resumen.estado}`} onClick={alClic}
                      title={`${detalleDia(diaCorto(d), a.dias[d])}\nToca para ver ese día por bloque`}>
                      <button type="button" onClick={verDia}
                        aria-label={`${resumen.texto.replace(/ /g, ' ')}${resumen.extra ? `, ${resumen.extra}` : ''} el ${diaSemana(d).toLowerCase()} ${fechaCorta(d)}: ver el día por bloque (${a.nombres} ${a.apellidos})`}>
                        {resumen.texto}
                        {resumen.extra && <span className="clase-resumen-extra">{resumen.extra}</span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!filas.length && <p className="muted" style={{ textAlign: 'center' }}>Nadie coincide con los filtros.</p>}
    </div>
  );
}

// Cursos plegables (día con todos los cursos y semana). Sin filtros se abre solo el primero (o el
// único) y lo abierto a mano se recuerda (memoriaAuditar.clasesAbiertas); con búsqueda o "Solo los
// que faltaron a una clase y volvieron" se abren todos los que tienen coincidencias.
// grupos: [{ curso, parciales, filas }]; cuerpo(g): el contenido de un curso abierto.
// abrirCurso: el del alumno marcado (elegido en la semana): se despliega solo al aparecer.
function CursosPlegables({
  grupos, q, tipo, soloParciales, hayFiltros, onLimpiar, leyenda, cuerpo, abrirCurso = '',
}) {
  const [guardados, setGuardados] = useState(memoriaAuditar.clasesAbiertas);
  const [conFiltro, setConFiltro] = useState({ clave: '', abiertos: null });
  const conFilas = grupos.filter((g) => g.filas.length);
  const total = conFilas.reduce((suma, g) => suma + g.filas.length, 0);

  const filtrando = Boolean(q.trim()) || soloParciales;
  const claveFiltro = [q, soloParciales, tipo].join('|');
  const porDefecto = new Set((filtrando || conFilas.length === 1 ? conFilas : conFilas.slice(0, 1)).map((g) => g.curso));
  const abiertos = filtrando
    ? (conFiltro.clave === claveFiltro && conFiltro.abiertos) || porDefecto
    : (conFilas.length > 1 && guardados) || porDefecto;
  const fijar = (nuevos) => {
    if (filtrando) {
      setConFiltro({ clave: claveFiltro, abiertos: nuevos });
    } else {
      memoriaAuditar.clasesAbiertas = nuevos;
      setGuardados(nuevos);
    }
  };
  const alternar = (curso) => {
    const nuevos = new Set(abiertos);
    if (nuevos.has(curso)) nuevos.delete(curso); else nuevos.add(curso);
    fijar(nuevos);
  };
  // Una vez por alumno marcado (o al volver a esta vista): después lo abre o cierra el usuario
  useEffect(() => {
    if (abrirCurso && conFilas.some((g) => g.curso === abrirCurso) && !abiertos.has(abrirCurso)) {
      fijar(new Set([...abiertos, abrirCurso]));
    }
  }, [abrirCurso]);
  const todosAbiertos = conFilas.every((g) => abiertos.has(g.curso));
  const abrirTodos = conFilas.length > 1 && (
    <button type="button" className="linkbtn"
      onClick={() => fijar(todosAbiertos ? new Set() : new Set(conFilas.map((g) => g.curso)))}>
      {todosAbiertos ? 'Cerrar todos' : 'Abrir todos'}
    </button>
  );

  return (
    <>
      <Contador cantidad={total} singular="alumno" hayFiltros={hayFiltros} onLimpiar={onLimpiar} accion={abrirTodos} />
      {leyenda}
      {!total && <p className="muted">Nadie coincide con los filtros.</p>}
      <div className="clase-grupos">
        {conFilas.map((g) => {
          const abierto = abiertos.has(g.curso);
          const idCuerpo = `clase-grupo-${g.curso.replace(/[^\w-]/g, '')}`;
          return (
            <section key={g.curso} className={`clase-grupo${abierto ? ' abierto' : ''}`}>
              <h3 className="clase-grupo-encabezado">
                <button type="button" className="clase-grupo-boton" aria-expanded={abierto} aria-controls={idCuerpo}
                  onClick={() => alternar(g.curso)}>
                  <ChevronDown size={18} className="clase-grupo-flecha" aria-hidden="true" />
                  <span className="clase-grupo-titulo">{g.curso}</span>
                  <span className="muted">{plural(g.filas.length, 'alumno')}</span>
                  {g.parciales > 0 && (
                    <span className="tag bad"><TextoParciales cantidad={g.parciales} /></span>
                  )}
                </button>
              </h3>
              {abierto && <div id={idCuerpo}>{cuerpo(g)}</div>}
            </section>
          );
        })}
      </div>
    </>
  );
}

// Un día, todos los cursos
function ResumenCursos({
  cursos, fecha, q, tipo, soloParciales, visible, ficha, abrir, hayFiltros, onLimpiar, marcado, llevarFila,
}) {
  const grupos = cursos.map(({ curso, bloques }) => {
    const matriz = alumnosPorBloque(bloques);
    return {
      curso,
      bloques,
      parciales: matriz.filter((a) => a.parcial).length,
      filas: filtrarFilas(matriz, {
        visible: (a) => visible(a, curso), tipo, soloParciales, destacado: marcado?.rut,
      }),
    };
  });
  return (
    <CursosPlegables grupos={grupos} q={q} tipo={tipo} soloParciales={soloParciales}
      hayFiltros={hayFiltros} onLimpiar={onLimpiar} leyenda={<Leyenda ayuda={AYUDA_DIA} />} abrirCurso={marcado?.curso}
      cuerpo={(g) => (
        <Matriz bloques={g.bloques} filas={g.filas} fecha={fecha} ficha={ficha} abrir={abrir}
          marcado={marcado} llevarFila={llevarFila} />
      )} />
  );
}

// Una semana: uno o todos los cursos
function SemanaCursos({
  datos, q, tipo, soloParciales, visible, ficha, abrir, hayFiltros, onLimpiar, onElegirDia, marcado, llevarFila,
}) {
  const columnas = diasHabiles(datos.desde, datos.hasta);
  const cuenta = new Set(datos.dias);
  const grupos = datos.cursos.map(({ curso, alumnos }) => {
    const filas = alumnos.map(resumenSemana);
    return {
      curso,
      parciales: filas.filter((a) => a.parcial).length,
      filas: filtrarFilas(filas, {
        visible: (a) => visible(a, curso), tipo, soloParciales, destacado: marcado?.rut,
      }),
    };
  });
  return (
    <CursosPlegables grupos={grupos} q={q} tipo={tipo} soloParciales={soloParciales}
      hayFiltros={hayFiltros} onLimpiar={onLimpiar} leyenda={<LeyendaSemana />} abrirCurso={marcado?.curso}
      cuerpo={(g) => (
        <MatrizSemana columnas={columnas} cuenta={cuenta} filas={g.filas} curso={g.curso} ficha={ficha} abrir={abrir}
          onElegirDia={onElegirDia} marcado={marcado} llevarFila={llevarFila} />
      )} />
  );
}

// Un día, un curso
function TablaCurso({
  bloques, fecha, tipo, soloParciales, visible, ficha, abrir, hayFiltros, onLimpiar, marcado, llevarFila,
}) {
  const matriz = alumnosPorBloque(bloques);
  const filas = filtrarFilas(matriz, {
    visible, tipo, soloParciales, destacado: marcado?.rut,
  });
  return (
    <>
      <p className="muted" style={{ margin: 0 }}><TextoParciales cantidad={matriz.filter((a) => a.parcial).length} /></p>
      <Contador cantidad={filas.length} singular="alumno" hayFiltros={hayFiltros} onLimpiar={onLimpiar} />
      <Leyenda ayuda={AYUDA_DIA} />
      <Matriz bloques={bloques} filas={filas} fecha={fecha} ficha={ficha} abrir={abrir}
        marcado={marcado} llevarFila={llevarFila} />
    </>
  );
}
