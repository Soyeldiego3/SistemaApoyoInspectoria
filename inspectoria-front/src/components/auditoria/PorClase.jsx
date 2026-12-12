import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, RefreshCw } from 'lucide-react';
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
import { diaSemana, fechaCorta } from '../../utilidades/fechas.js';
import { useDiaEscolar } from '../../hooks/feriados.js';
import { memoriaAuditar } from '../../logica/filtrosAuditar.js';
import { coincide, plural } from '../../utilidades/texto.js';

// Pestaña "Por clase" de Auditoría: asistencia por bloque horario ("Asistencia por clase" del portal).
// Usa los filtros de Auditoría: curso, tipo (faltas/atrasos), búsqueda y un día o una semana.
// - Un día con un curso: tabla alumno × bloque, con los ausentes y atrasos de cada bloque al final.
// - Un día con "Todos los cursos": una tarjeta plegable por curso con esa tabla.
// - Una semana (`semana`): por curso, alumno × día (lunes a viernes) con un cuadrito por bloque.
// Lee lo guardado en la BD. "Actualizar" (día) trae del portal todos los cursos del día y
// "Traer la semana" solo los días que faltan, con un solo inicio de sesión.

const ESTADOS = {
  P: { texto: 'Presente', clase: 'ok' },
  A: { texto: 'Ausente', clase: 'bad' },
  T: { texto: 'Atraso', clase: 'warn' },
};

const etiquetaBloque = (b) => `${b.hora_inicio}–${b.hora_fin}`;
// '2026-12-08' → 'Mar 08'
const diaCorto = (fecha) => `${diaSemana(fecha).slice(0, 3)} ${fecha.slice(8)}`;

// Bloques en que faltó y volvió: ausente en un bloque y presente o atrasado en uno posterior
// (misma regla que la alerta de Auditoría; no cuenta un retiro anticipado)
const bloquesPerdidos = (estados) => estados.filter((e, i) => e === 'A'
  && estados.slice(i + 1).some((s) => s === 'P' || s === 'T')).length;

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

// Lunes a viernes entre desde y hasta (columnas de la semana; los feriados y futuros van atenuados)
function diasHabiles(desde, hasta) {
  const dias = [];
  const [a, m, d] = desde.split('-').map(Number);
  for (const dia = new Date(a, m - 1, d); ; dia.setDate(dia.getDate() + 1)) {
    const fecha = `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`;
    if (fecha > hasta) break;
    if (dia.getDay() !== 0 && dia.getDay() !== 6) dias.push(fecha);
  }
  return dias;
}

// Filtro "Tipo" de Auditoría aplicado a un alumno ("Faltas y atrasos" = todos)
const pasaTipo = (a, tipo) => (
  tipo === 'inasistencias' ? a.faltas > 0
    : tipo === 'atrasos' ? a.atrasos > 0
      : true
);

// Clic en cualquier parte de la fila (menos en un enlace o botón propio) → ficha del alumno
const alClicFila = (abrir, rut) => (e) => {
  if (!e.target.closest('a, button')) abrir(rut);
};

const filtrarFilas = (filas, { visible, tipo, soloParciales }) => filas.filter((a) => visible(a)
  && pasaTipo(a, tipo) && (!soloParciales || a.parcial));

export default function PorClase({
  curso, fecha, semana, q, tipo, rutaRetorno, hayFiltros, onLimpiar, onElegirDia, onActualizado,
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
  const ficha = (rut) => ({
    to: `/alumnos/${encodeURIComponent(rut)}`,
    state: { returnTo: rutaRetorno, returnLabel: 'Auditoría' },
  });
  // Toda la fila abre la ficha (el nombre sigue siendo el enlace para el teclado)
  const abrirFicha = (rut) => {
    const { to, state } = ficha(rut);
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
    contenido = (
      <SemanaCursos datos={vigentes} q={q} tipo={tipo} soloParciales={soloParciales} visible={visible}
        ficha={ficha} abrir={abrirFicha} hayFiltros={hayFiltros} onLimpiar={onLimpiar} onElegirDia={onElegirDia} />
    );
  } else if (!curso) {
    contenido = (
      <ResumenCursos cursos={vigentes.cursos} q={q} tipo={tipo} soloParciales={soloParciales} visible={visible}
        ficha={ficha} abrir={abrirFicha} hayFiltros={hayFiltros} onLimpiar={onLimpiar} />
    );
  } else {
    contenido = (
      <TablaCurso bloques={vigentes.bloques} tipo={tipo} soloParciales={soloParciales}
        visible={(a) => visible(a, curso)} ficha={ficha} abrir={abrirFicha} hayFiltros={hayFiltros} onLimpiar={onLimpiar} />
    );
  }

  return (
    <>
      <div className="row">
        <p className="muted" style={{ margin: 0 }}>
          {modo === 'semana'
            ? `Semana del ${fechaCorta(semanaDesde)} al ${fechaCorta(semanaHasta)}`
            : fecha ? `${diaSemana(fecha)} ${fechaCorta(fecha)}` : ''}
        </p>
        {modo === 'dia' && vigentes && !sinDatos && botonTraer('btn ghost alumnos-exportar', 'Actualizar')}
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

function Leyenda() {
  return (
    <p className="legend clase-leyenda" style={{ margin: 0 }}>
      <span><b className="estado-P">P</b> Presente</span>
      <span><b className="estado-A">A</b> Ausente</span>
      <span><b className="estado-T">T</b> Atraso</span>
      <span><b>–</b> Sin registro</span>
    </p>
  );
}

function LeyendaSemana() {
  return (
    <p className="legend clase-leyenda" style={{ margin: 0 }}>
      <span><i className="clase-cuadro estado-P" aria-hidden="true" /> Presente</span>
      <span><i className="clase-cuadro estado-A" aria-hidden="true" /> Ausente</span>
      <span><i className="clase-cuadro estado-T" aria-hidden="true" /> Atraso</span>
      <span><b>·</b> Sin datos</span>
      <span>Un cuadrito por bloque. Toca un día para verlo completo.</span>
    </p>
  );
}

// Tabla alumno × bloque con P / A / T y, al final, los ausentes y atrasos de cada bloque
function Matriz({ bloques, filas, ficha, abrir }) {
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
          {filas.map((a) => (
            <tr key={a.rut} className="clase-fila" onClick={alClicFila(abrir, a.rut)}>
              <th scope="row">
                {/* Nombre y aviso en una línea; si no caben, el aviso baja (flex-wrap) */}
                <span className="clase-alumno">
                  <Link {...ficha(a.rut)}>{a.apellidos}, {a.nombres}</Link>
                  {a.parcial && <span className="tag bad clase-parcial">Faltó a {plural(a.ausencias, 'bloque')}</span>}
                </span>
              </th>
              {a.estados.map((estado, i) => (
                <td key={bloques[i].hora_inicio} className={estado ? `estado-${estado}` : undefined}
                  title={estado ? `${etiquetaBloque(bloques[i])}: ${ESTADOS[estado]?.texto || estado}` : 'Sin registro'}>
                  {estado || '–'}
                </td>
              ))}
            </tr>
          ))}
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

// Tabla alumno × día (lunes a viernes): en cada día un cuadrito de color por bloque
function MatrizSemana({ columnas, cuenta, filas, ficha, abrir, onElegirDia }) {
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
          {filas.map((a) => (
            <tr key={a.rut} className="clase-fila" onClick={alClicFila(abrir, a.rut)}>
              <th scope="row">
                <Link {...ficha(a.rut)}>{a.apellidos}, {a.nombres}</Link>
                {a.parcial && <span className="tag bad clase-parcial">Faltó y volvió {plural(a.diasPerdidos, 'día')}</span>}
              </th>
              {columnas.map((d) => {
                if (!cuenta.has(d)) return <td key={d} className="clase-dia-fuera" />;
                const bloques = a.dias[d];
                if (!bloques) return <td key={d} title="Sin datos">·</td>;
                const faltas = bloques.filter((b) => b.estado === 'A').length;
                const atrasos = bloques.filter((b) => b.estado === 'T').length;
                return (
                  <td key={d}>
                    <span className="clase-cuadros" role="img"
                      aria-label={`${diaCorto(d)}: ${plural(faltas, 'ausencia')}, ${plural(atrasos, 'atraso')} en ${plural(bloques.length, 'bloque')}`}>
                      {bloques.map((b) => (
                        <i key={b.hora_inicio} className={`clase-cuadro estado-${b.estado}`}
                          title={`${diaCorto(d)} · ${etiquetaBloque(b)}: ${ESTADOS[b.estado]?.texto || b.estado}`} />
                      ))}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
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
function CursosPlegables({
  grupos, q, tipo, soloParciales, hayFiltros, onLimpiar, leyenda, cuerpo,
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
  cursos, q, tipo, soloParciales, visible, ficha, abrir, hayFiltros, onLimpiar,
}) {
  const grupos = cursos.map(({ curso, bloques }) => {
    const matriz = alumnosPorBloque(bloques);
    return {
      curso,
      bloques,
      parciales: matriz.filter((a) => a.parcial).length,
      filas: filtrarFilas(matriz, { visible: (a) => visible(a, curso), tipo, soloParciales }),
    };
  });
  return (
    <CursosPlegables grupos={grupos} q={q} tipo={tipo} soloParciales={soloParciales}
      hayFiltros={hayFiltros} onLimpiar={onLimpiar} leyenda={<Leyenda />}
      cuerpo={(g) => <Matriz bloques={g.bloques} filas={g.filas} ficha={ficha} abrir={abrir} />} />
  );
}

// Una semana: uno o todos los cursos
function SemanaCursos({
  datos, q, tipo, soloParciales, visible, ficha, abrir, hayFiltros, onLimpiar, onElegirDia,
}) {
  const columnas = diasHabiles(datos.desde, datos.hasta);
  const cuenta = new Set(datos.dias);
  const grupos = datos.cursos.map(({ curso, alumnos }) => {
    const filas = alumnos.map(resumenSemana);
    return {
      curso,
      parciales: filas.filter((a) => a.parcial).length,
      filas: filtrarFilas(filas, { visible: (a) => visible(a, curso), tipo, soloParciales }),
    };
  });
  return (
    <CursosPlegables grupos={grupos} q={q} tipo={tipo} soloParciales={soloParciales}
      hayFiltros={hayFiltros} onLimpiar={onLimpiar} leyenda={<LeyendaSemana />}
      cuerpo={(g) => (
        <MatrizSemana columnas={columnas} cuenta={cuenta} filas={g.filas} ficha={ficha} abrir={abrir} onElegirDia={onElegirDia} />
      )} />
  );
}

// Un día, un curso
function TablaCurso({
  bloques, tipo, soloParciales, visible, ficha, abrir, hayFiltros, onLimpiar,
}) {
  const matriz = alumnosPorBloque(bloques);
  const filas = filtrarFilas(matriz, { visible, tipo, soloParciales });
  return (
    <>
      <p className="muted" style={{ margin: 0 }}><TextoParciales cantidad={matriz.filter((a) => a.parcial).length} /></p>
      <Contador cantidad={filas.length} singular="alumno" hayFiltros={hayFiltros} onLimpiar={onLimpiar} />
      <Leyenda />
      <Matriz bloques={bloques} filas={filas} ficha={ficha} abrir={abrir} />
    </>
  );
}
