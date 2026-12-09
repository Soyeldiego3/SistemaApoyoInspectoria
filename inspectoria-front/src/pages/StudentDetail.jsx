import { useEffect, useState } from 'react';
import { useParams, Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, ClipboardCheck, FileDown, List, Printer,
} from 'lucide-react';
import AttendanceRow from '../components/AttendanceRow.jsx';
import CitarApoderado from '../components/CitarApoderado.jsx';
import DocumentosAlumno from '../components/DocumentosAlumno.jsx';
import FichaImpresion, { ContenidoFicha } from '../components/FichaImpresion.jsx';
import VistaPreviaArchivo from '../components/VistaPreviaArchivo.jsx';
import CalendarioAlumno from '../components/CalendarioAlumno.jsx';
import JustifySheet, { SIN_JUSTIFICAR, motivoCorto } from '../components/JustifySheet.jsx';
import Chips from '../components/Chips.jsx';
import EncabezadoPagina from '../components/EncabezadoPagina.jsx';
import Subsecciones from '../components/Subsecciones.jsx';
import TarjetaKpi from '../components/TarjetaKpi.jsx';
import { EmptyState } from '../components/Skeleton.jsx';
import {
  crearJustificativo, eliminarEvidencia, getAlumno, getArchivoEvidencia, getCasos, getEvidencias, getFichaPdf,
  subirEvidencia,
} from '../api.js';
import { rangoDocumento } from '../evidencia.js';
import { useAvisos } from '../avisos.jsx';
import { descargar } from '../descargas.js';
import {
  ESTADOS_CASO, etiquetaMotivo, fechaDeIso, fechaHora, propuestaSegunFaltas,
} from '../casos.js';
import { mesesAbiertosPorDefecto, tituloMes } from '../fechas.js';
import { formatearRut } from '../texto.js';
import { memoriaAuditar } from '../filtrosAuditar.js';

// "Ver patrones": Alertas se abre con todas las alertas del alumno, también las ya atendidas
function prepararAuditoria() {
  memoriaAuditar.filtroAlertas = 'todas';
  memoriaAuditar.tipoAlerta = 'todos';
  memoriaAuditar.prioridadAlerta = 'todas';
}

// Tramos de los días elegidos para justificar: fechas seguidas de la selección, cortadas donde hay
// una falta del mismo tipo que NO se eligió (así se justifica solo lo elegido, no lo de entre medio).
// elegidas y todas: fechas 'YYYY-MM-DD' ordenadas → [{ desde, hasta }]
function tramosDe(elegidas, todas) {
  const elegidasSet = new Set(elegidas);
  const tramos = [];
  for (const fecha of elegidas) {
    const ultimo = tramos.at(-1);
    const corta = !ultimo || todas.some((f) => f > ultimo.hasta && f < fecha && !elegidasSet.has(f));
    if (corta) tramos.push({ desde: fecha, hasta: fecha });
    else ultimo.hasta = fecha;
  }
  return tramos;
}

const VISTAS = ['inasistencias', 'atrasos'];
const FILTROS_VER = ['pendientes', 'todas'];
const APLICA_A = { inasistencias: 'inasistencia', atrasos: 'atraso' };
const SIN_SELECCION = { inasistencias: [], atrasos: [] };

// Tipo de visualización (lista o calendario), recordado entre sesiones como en una tienda
const MODO_STORAGE_KEY = 'inspectoria.alumno.modo';
const MODOS = [
  { id: 'lista', label: 'Ver como lista', Icono: List },
  { id: 'calendario', label: 'Ver como calendario', Icono: CalendarDays },
];
const leerModo = () => {
  try { return localStorage.getItem(MODO_STORAGE_KEY) === 'calendario' ? 'calendario' : 'lista'; } catch { return 'lista'; }
};

function ModoVista({ valor, onChange }) {
  return (
    <div className="modo-vista" role="group" aria-label="Tipo de vista">
      {MODOS.map(({ id, label, Icono }) => (
        <button key={id} type="button" className={valor === id ? 'on' : ''} aria-pressed={valor === id}
          title={label} aria-label={label} onClick={() => onChange(id)}>
          <Icono size={18} />
        </button>
      ))}
    </div>
  );
}

// Casos del alumno (Fase 4): los abiertos primero; cada fila abre el caso y "Ficha" en sus migas vuelve aquí
function CasosAlumno({ casos, retorno }) {
  if (!casos.length) return null;
  const ordenados = [...casos].sort((a, b) => (a.estado === 'cerrado') - (b.estado === 'cerrado'));
  return (
    <section className="card">
      <div className="card-cab"><h2>Casos</h2></div>
      <div className="list">
        {ordenados.map((c) => {
          const estado = ESTADOS_CASO[c.estado];
          return (
            <Link key={c.id_caso} to={`/casos/${c.id_caso}`} state={{ returnTo: retorno, returnLabel: 'Ficha' }}
              className="item enlace">
              <div>
                <b>{etiquetaMotivo(c.motivo)}</b>
                <span className="muted">
                  Abierto el {fechaDeIso(c.creado_en)}
                  {c.proximaCitacion ? ` · Citación ${fechaHora(c.proximaCitacion)}` : ''}
                </span>
              </div>
              <div className="tags">
                <span className={`tag ${estado?.clase || ''}`}>{estado?.label || c.estado}</span>
                {c.reincide && c.estado !== 'cerrado' && <span className="tag bad">Reincide</span>}
                <ChevronRight size={18} className="curso-flecha" aria-hidden="true" />
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

// Alerta temprana de asistencia (resumen.riesgo, lo calcula el back): bajo el 85 % del año
// (mínimo para la promoción) o en riesgo (85–90 %), con el margen que le queda
function AvisoRiesgo({ riesgo }) {
  if (!riesgo) return null;
  const pct = String(riesgo.porcentaje).replace('.', ',');
  if (riesgo.nivel === 'bajo') {
    return (
      <p className="msg error" role="status">
        <b>Asistencia del año {pct} %, bajo el 85 %</b> (mínimo para la promoción). Necesita {riesgo.diasParaRecuperar}{' '}
        {riesgo.diasParaRecuperar === 1 ? 'día' : 'días seguidos'} de asistencia para volver al 85 %.
      </p>
    );
  }
  const faltas = riesgo.margen + 1;
  return (
    <p className="msg aviso" role="status">
      <span><b>Asistencia del año {pct} %:</b> con {faltas} {faltas === 1 ? 'falta' : 'faltas'} más baja del 85 % (mínimo para la promoción).</span>
    </p>
  );
}

function Resumen({ resumen }) {
  const pct = resumen?.porcentajeAsistencia;
  const reincidente = (resumen?.atrasosSinJustificar ?? 0) >= 3;
  const pendientes = (n, total, todoOk) => (total === 0
    ? <span className="tag ok">Sin registros</span>
    : <span className={`tag ${n > 0 ? 'bad' : 'ok'}`}>{n > 0 ? `${n} sin justificar` : todoOk}</span>);
  // Tres indicadores en una tarjeta (TarjetaKpi, cifras animadas con NumberFlow)
  return (
    <section className="card">
      <div className="grupo-kpi">
        <TarjetaKpi etiqueta="Inasistencias" valor={resumen?.inasistencias ?? null}>
          {resumen && <div className="tags start">{pendientes(resumen.inasistenciasSinJustificar, resumen.inasistencias, 'Todas justificadas')}</div>}
        </TarjetaKpi>
        <TarjetaKpi etiqueta="Atrasos" valor={resumen?.atrasos ?? null}>
          {resumen && (
            <div className="tags start">
              {pendientes(resumen.atrasosSinJustificar, resumen.atrasos, 'Todos justificados')}
              {reincidente && <span className="tag bad">Reincidente</span>}
            </div>
          )}
        </TarjetaKpi>
        <TarjetaKpi etiqueta="Asistencia" valor={pct == null ? null : Math.round(pct * 100)} sufijo="%"
          ayuda={resumen?.diasRegistrados > 0
            ? `${resumen.diasRegistrados - resumen.inasistencias} de ${resumen.diasRegistrados} días cargados` : undefined}>
          {/* Barra de asistencia: roja bajo el 85 % (mínimo para la promoción) */}
          {pct != null && (
            <div className="bar">
              <i style={{ width: `${Math.round(pct * 100)}%`, background: pct < 0.85 ? 'var(--bad)' : 'var(--ok)' }} />
            </div>
          )}
        </TarjetaKpi>
      </div>
    </section>
  );
}

// Ficha del alumno: resumen arriba y dos pestañas separadas (inasistencias / atrasos).
// Cada pestaña justifica solo sus propios registros.
export default function StudentDetail() {
  const { rut } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const avisar = useAvisos();
  // Cola "anterior / siguiente": la lista desde donde se abrió la ficha (Alumnos, Inicio, Auditoría).
  // Se navega con replace: el "atrás" del navegador sigue volviendo a la lista.
  const cola = Array.isArray(location.state?.cola) ? location.state.cola : [];
  const posCola = cola.indexOf(decodeURIComponent(rut));
  const irACola = (i) => navigate(`/alumnos/${encodeURIComponent(cola[i])}${location.search}`,
    { replace: true, state: location.state });
  const [searchParams, setSearchParams] = useSearchParams();
  const [alumno, setAlumno] = useState(null);
  const [resumen, setResumen] = useState(null);
  const [inasistencias, setInasistencias] = useState([]);
  const [atrasos, setAtrasos] = useState([]);
  const [fechasRegistradas, setFechasRegistradas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [sel, setSel] = useState(SIN_SELECCION);
  const [abierto, setAbierto] = useState(false);
  // Meses abiertos/cerrados a mano ('vista:YYYY-MM' → boolean); el resto usa el valor por defecto
  const [mesesManual, setMesesManual] = useState({});
  const [modo, setModo] = useState(leerModo);
  // Mes visible en la vista calendario ('YYYY-MM'); null = el más reciente con datos
  const [mesCal, setMesCal] = useState(null);
  // Casos del alumno y panel "Citar apoderado" (components/CitarApoderado.jsx)
  const [casos, setCasos] = useState([]);
  const [recargaCasos, setRecargaCasos] = useState(0);
  const [solicitudCita, setSolicitudCita] = useState(null);
  // Vista previa de impresión de la ficha (botón "Imprimir"), con "PDF" para descargarla
  const [vistaImpresion, setVistaImpresion] = useState(false);
  const [descargandoPdf, setDescargandoPdf] = useState(false);
  const descargarPdf = async () => {
    setDescargandoPdf(true);
    try {
      const { blob, nombre } = await getFichaPdf(decodeURIComponent(rut));
      descargar(blob, alumno ? `Ficha ${alumno.apellidos} ${alumno.nombres}.pdf` : nombre);
    } catch (e) {
      avisar({ tipo: 'error', texto: e.message || 'No se pudo descargar la ficha en PDF.' });
    } finally {
      setDescargandoPdf(false);
    }
  };
  // Documentos adjuntos (evidencia): lista, panel "Adjuntar documento" y vista previa de uno
  const [evidencias, setEvidencias] = useState([]);
  const [adjuntando, setAdjuntando] = useState(false);
  const [vistaDoc, setVistaDoc] = useState(null); // { titulo, archivo?, error? }
  const [abriendoDoc, setAbriendoDoc] = useState(null);
  const cargarEvidencias = () => getEvidencias(decodeURIComponent(rut))
    .then((r) => setEvidencias(r.evidencias || []))
    .catch(() => setEvidencias([]));
  // Sube el documento con el rango que cubre (del primer al último día justificado)
  const subirDocumento = ({ documento, rangos, tipo, aplicaA, medicoNombre, medicoRut }) => subirEvidencia(
    decodeURIComponent(rut), documento.blob, documento.nombre,
    { ...rangoDocumento(rangos), tipo, aplicaA, medicoNombre, medicoRut },
  );
  const verDocumento = async (e) => {
    setAbriendoDoc(e.id);
    setVistaDoc({ titulo: e.nombre });
    try {
      setVistaDoc({ titulo: e.nombre, archivo: await getArchivoEvidencia(e.id) });
    } catch (err) {
      setVistaDoc({ titulo: e.nombre, error: err.message || 'No se pudo abrir el documento.' });
    } finally {
      setAbriendoDoc(null);
    }
  };
  const eliminarDocumento = async (e) => {
    if (!window.confirm(`¿Eliminar el documento "${e.nombre}"? Se borra del equipo y no se puede recuperar. La justificación no cambia.`)) return;
    try {
      await eliminarEvidencia(e.id);
      avisar({ tipo: 'ok', texto: 'Documento eliminado.' });
    } catch (err) {
      avisar({ tipo: 'error', texto: err.message || 'No se pudo eliminar el documento.' });
    }
    await Promise.all([cargar(), cargarEvidencias()]);
  };
  const guardarDocumento = (datos) => subirDocumento(datos)
    .then((r) => {
      avisar({ tipo: 'ok', texto: r?.repetido ? 'Ese documento ya estaba adjunto.' : 'Documento guardado.' });
      setAdjuntando(false);
      return Promise.all([cargar(), cargarEvidencias()]);
    })
    .catch((e) => avisar({ tipo: 'error', texto: e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message }));

  const cambiarModo = (m) => {
    setModo(m);
    try { localStorage.setItem(MODO_STORAGE_KEY, m); } catch { /* sin almacenamiento: solo no se recuerda */ }
  };

  const cargar = () => {
    setCargando(true);
    setError('');
    return getAlumno(decodeURIComponent(rut))
      .then((data) => {
        setAlumno(data.alumno);
        setResumen(data.resumen);
        setInasistencias(data.inasistencias);
        setAtrasos(data.atrasos);
        setFechasRegistradas(data.fechasRegistradas || []);
      })
      .catch((e) => setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message))
      .finally(() => setCargando(false));
  };

  useEffect(() => {
    setSel(SIN_SELECCION); setMensaje(''); setMesesManual({}); setMesCal(null); setEvidencias([]);
    cargar();
    cargarEvidencias();
  }, [rut]);

  // Casos del alumno (todos los estados). Si falla, la tarjeta simplemente no aparece.
  useEffect(() => {
    let activo = true;
    getCasos({ rut: decodeURIComponent(rut) })
      .then((r) => { if (activo) setCasos(r.casos || []); })
      .catch(() => { if (activo) setCasos([]); });
    return () => { activo = false; };
  }, [rut, recargaCasos]);

  // Motivo y descripción propuestos según lo que tiene sin justificar
  const citarApoderado = () => setSolicitudCita({
    alumno: { rut: alumno.rut, nombres: alumno.nombres, apellidos: alumno.apellidos, curso: alumno.curso },
    inicial: propuestaSegunFaltas({
      inasistencias: resumen?.inasistenciasSinJustificar || 0,
      atrasos: resumen?.atrasosSinJustificar || 0,
    }),
  });

  // Pestaña en la URL (?vista=atrasos). Sin parámetro, se abre la que tenga pendientes.
  const vistaUrl = searchParams.get('vista');
  const vista = VISTAS.includes(vistaUrl)
    ? vistaUrl
    : resumen && resumen.inasistenciasSinJustificar === 0 && resumen.atrasosSinJustificar > 0
      ? 'atrasos'
      : 'inasistencias';
  const cambiarParams = (cambios) => {
    const params = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(cambios)) {
      if (v == null) params.delete(k); else params.set(k, v);
    }
    setSearchParams(params, { replace: true, state: location.state });
    setMensaje('');
  };
  // Al cambiar de pestaña, el filtro vuelve a su valor por defecto para esa pestaña
  const cambiarVista = (v) => cambiarParams({ vista: v, ver: null });

  // Registros de la pestaña actual y filtro "Sin justificar / Todas" (?ver=)
  const registros = vista === 'atrasos' ? atrasos : inasistencias;
  const pendientesVista = registros.filter((r) => !r.justificado).length;
  const verUrl = searchParams.get('ver');
  const ver = FILTROS_VER.includes(verUrl) ? verUrl : pendientesVista > 0 ? 'pendientes' : 'todas';
  const cambiarVer = (v) => {
    cambiarParams({ ver: v });
    setSel((s) => ({ ...s, [vista]: [] }));
  };
  const visibles = ver === 'pendientes' ? registros.filter((r) => !r.justificado) : registros;

  // Agrupados por mes, en el orden del backend (más reciente primero)
  const meses = [];
  for (const r of visibles) {
    const clave = r.fecha.slice(0, 7);
    if (meses.at(-1)?.clave !== clave) meses.push({ clave, filas: [] });
    meses.at(-1).filas.push(r);
  }
  // Totales por mes (de todos los registros de la pestaña, no solo los visibles)
  const totalesMes = {};
  for (const r of registros) {
    const t = (totalesMes[r.fecha.slice(0, 7)] ??= { total: 0, pendientes: 0 });
    t.total += 1;
    if (!r.justificado) t.pendientes += 1;
  }
  // Abiertos por defecto: el mes actual y el anterior (fechas.js); lo que se abre o cierra a mano manda
  const abiertosPorDefecto = mesesAbiertosPorDefecto(meses.map((m) => m.clave));
  const mesAbierto = (clave) => {
    const k = `${vista}:${clave}`;
    if (k in mesesManual) return mesesManual[k];
    return abiertosPorDefecto.has(clave);
  };
  const alternarMes = (clave) => setMesesManual((m) => ({ ...m, [`${vista}:${clave}`]: !mesAbierto(clave) }));

  const alternar = (clave) => setSel((s) => ({
    ...s,
    [vista]: s[vista].includes(clave) ? s[vista].filter((x) => x !== clave) : [...s[vista], clave],
  }));
  // Calendario: un día puede tener varios atrasos; se seleccionan o quitan todos juntos
  const elegirVarios = (claves) => setSel((s) => {
    const actuales = s[vista];
    const todas = claves.every((c) => actuales.includes(c));
    return {
      ...s,
      [vista]: todas ? actuales.filter((c) => !claves.includes(c)) : [...new Set([...actuales, ...claves])],
    };
  });
  const seleccion = sel[vista];
  const filasSeleccion = vista === 'atrasos'
    ? atrasos.filter((t) => seleccion.includes(t.id_atraso))
    : inasistencias.filter((d) => seleccion.includes(d.fecha));
  const fechasSeleccion = [...new Set(filasSeleccion.map((f) => f.fecha))].sort();
  // Los atrasos se justifican por fecha: si un día tiene dos y se elige uno, quedan ambos justificados
  const tramos = tramosDe(fechasSeleccion, [...new Set(registros.map((r) => r.fecha))].sort());
  // Si todo lo seleccionado ya está justificado, la acción es cambiar o quitar la justificación
  const todoJustificado = filasSeleccion.length > 0 && filasSeleccion.every((f) => f.justificado);

  const guardar = ({
    tipo, rangos, duracionMs, aplicaA, documento, medicoNombre, medicoRut,
  }) => {
    setError('');
    let documentoFallo = false;
    return crearJustificativo(decodeURIComponent(rut), { tipo, rangos, duracionMs, aplicaA })
      .then(async (respuesta) => {
        // El documento va después: si falla, el justificativo queda guardado igual
        if (documento && tipo !== SIN_JUSTIFICAR) {
          try {
            await subirDocumento({ documento, rangos, tipo, aplicaA, medicoNombre, medicoRut });
          } catch {
            documentoFallo = true;
          }
          cargarEvidencias();
        }
        await cargar();
        return respuesta;
      })
      .then((respuesta) => {
        const n = respuesta?.fechasSinRegistro?.length || 0;
        const falta = vista === 'atrasos' ? 'atraso' : 'inasistencia';
        // Aviso flotante; si hubo días sin registro dura más, porque es información a revisar.
        // Con cola, ofrece pasar directo al siguiente alumno de la lista.
        const aviso = tipo === SIN_JUSTIFICAR ? { tipo: 'ok', texto: 'Marcado como no justificado.' }
          : n ? {
            tipo: 'info',
            duracion: 8000,
            texto: `Justificativo guardado. ${n === 1 ? '1 día' : `${n} días`} del rango no ${n === 1 ? 'figura' : 'figuran'} como ${falta} en los datos sincronizados (se guardó igual).`,
          }
            : { tipo: 'ok', texto: 'Justificativo guardado correctamente.' };
        const haySiguiente = posCola >= 0 && posCola < cola.length - 1;
        if (documentoFallo) {
          avisar({ tipo: 'error', duracion: 10000, texto: 'Justificativo guardado, pero no se pudo guardar el documento. Puedes adjuntarlo desde "Documentos adjuntos".' });
        }
        avisar({ ...aviso, accion: haySiguiente ? { label: 'Siguiente alumno ›', onClick: () => irACola(posCola + 1) } : null });
        setAbierto(false);
        setSel((s) => ({ ...s, [vista]: [] }));
      })
      .catch((e) => setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message));
  };

  // Pestañas de la ficha; el número es lo que queda sin justificar (no se muestra si es 0)
  const pendientesDe = (n) => (n > 0 ? n : null);
  const opciones = [
    { id: 'inasistencias', label: 'Inasistencias', cantidad: pendientesDe(resumen?.inasistenciasSinJustificar) },
    { id: 'atrasos', label: 'Atrasos', cantidad: pendientesDe(resumen?.atrasosSinJustificar) },
  ];

  const nombreSeleccion = vista === 'atrasos'
    ? (seleccion.length === 1 ? 'atraso' : 'atrasos')
    : (seleccion.length === 1 ? 'inasistencia' : 'inasistencias');

  const fila = (r) => (vista === 'atrasos'
    ? (
      <AttendanceRow key={r.id_atraso} fecha={r.fecha} hora={r.hora_llegada}
        justificado={Boolean(r.justificado)} motivo={motivoCorto(r.motivo)} adjunto={Boolean(r.adjunto)}
        textoJustificado={r.justificado_portal ? 'Justificado (portal)' : 'Justificado'}
        seleccionable={!r.justificado_portal /* lo justificado en el portal no se cambia aquí */}
        seleccionado={seleccion.includes(r.id_atraso)}
        onClick={() => !r.justificado_portal && alternar(r.id_atraso)} />
    )
    : (
      <AttendanceRow key={r.fecha} fecha={r.fecha}
        justificado={Boolean(r.justificado)} motivo={motivoCorto(r.motivo)} adjunto={Boolean(r.adjunto)}
        seleccionable
        seleccionado={seleccion.includes(r.fecha)}
        onClick={() => alternar(r.fecha)} />
    ));

  const filtrosVer = [
    { id: 'pendientes', label: `Sin justificar (${pendientesVista})` },
    { id: 'todas', label: `${vista === 'atrasos' ? 'Todos' : 'Todas'} (${registros.length})` },
  ];

  let vacio = null;
  if (visibles.length === 0) {
    if (cargando) vacio = <EmptyState texto="Cargando…" filas={4} />;
    else if (registros.length === 0) {
      vacio = <EmptyState filas={0}
        texto={vista === 'atrasos' ? 'Este alumno no tiene atrasos registrados.' : 'Este alumno no tiene inasistencias registradas.'} />;
    } else {
      vacio = (
        <section className="card" role="status">
          <p className="muted">
            {vista === 'atrasos' ? 'Todos los atrasos están justificados.' : 'Todas las inasistencias están justificadas.'}
          </p>
          <button type="button" className="linkbtn" style={{ marginTop: 8 }} onClick={() => cambiarVer('todas')}>
            Ver {vista === 'atrasos' ? 'todos' : 'todas'}
          </button>
        </section>
      );
    }
  }

  return (
    <>
      <div className="ficha-nav">
        {/* Migas: "Auditoría › Nombre"; el primer tramo vuelve a donde se estaba (filtros incluidos) */}
        <nav className="migas" aria-label="Ruta de navegación">
          <Link to={location.state?.returnTo || '/alumnos'}>
            <ChevronLeft size={16} aria-hidden="true" />{location.state?.returnLabel || 'Alumnos'}
          </Link>
          <ChevronRight size={14} className="migas-separador" aria-hidden="true" />
          <span aria-current="page">{alumno ? `${alumno.nombres} ${alumno.apellidos}` : 'Alumno'}</span>
        </nav>
        {posCola >= 0 && cola.length > 1 && (
          <div className="cola-nav" role="group" aria-label="Recorrer la lista">
            <button type="button" className="iconbtn" onClick={() => irACola(posCola - 1)} disabled={posCola === 0}
              aria-label="Alumno anterior" title="Alumno anterior"><ChevronLeft size={18} /></button>
            <span>{posCola + 1} de {cola.length}</span>
            <button type="button" className="iconbtn" onClick={() => irACola(posCola + 1)} disabled={posCola === cola.length - 1}
              aria-label="Alumno siguiente" title="Alumno siguiente"><ChevronRight size={18} /></button>
          </div>
        )}
      </div>
      <EncabezadoPagina titulo={alumno ? `${alumno.nombres} ${alumno.apellidos}` : 'Alumno'}
        subtitulo={alumno ? `${alumno.curso} · ${formatearRut(alumno.rut)}` : formatearRut(decodeURIComponent(rut))}
        acciones={alumno && (
          <>
            {/* Abre un caso y cita al apoderado (avisa si ya tiene un caso abierto) */}
            <button type="button" className="btn ghost" onClick={citarApoderado} title="Abrir un caso y citar al apoderado">
              <CalendarPlus size={16} aria-hidden="true" /> Citar apoderado
            </button>
            <Link className="btn ghost" onClick={prepararAuditoria} title="Abrir Auditoría → Alertas con este alumno"
              to={`/auditar?tab=alertas&rango=completo&q=${encodeURIComponent(alumno.rut)}`}>
              <ClipboardCheck size={16} aria-hidden="true" /> Ver patrones
            </Link>
            {/* Vista previa de la ficha completa (FichaImpresion); desde ahí se imprime o se guarda como PDF */}
            <button type="button" className="btn ghost" onClick={() => setVistaImpresion(true)} title="Ver e imprimir la ficha completa del alumno">
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        )} />

      <Resumen resumen={resumen} />
      <AvisoRiesgo riesgo={resumen?.riesgo} />

      <CasosAlumno casos={casos} retorno={`${location.pathname}${location.search}`} />

      {alumno && (
        <DocumentosAlumno evidencias={evidencias} abriendo={abriendoDoc} onVer={verDocumento}
          onEliminar={eliminarDocumento} onAdjuntar={() => setAdjuntando(true)} />
      )}

      <Subsecciones opciones={opciones} valor={vista} onChange={cambiarVista} etiqueta="Registros del alumno" />

      {(registros.length > 0 || fechasRegistradas.length > 0) && (
        <div className="vista-controles">
          {modo === 'lista' && registros.length > 0
            ? <Chips opciones={filtrosVer} valor={ver} onChange={cambiarVer} />
            : <span />}
          <ModoVista valor={modo} onChange={cambiarModo} />
        </div>
      )}

      {error && <p className="msg" role="alert" style={{ color: 'var(--bad)' }}>{error}</p>}
      {mensaje && <p className="msg" role="status">{mensaje}</p>}
      {modo === 'calendario' && (registros.length > 0 || fechasRegistradas.length > 0) ? (
        <CalendarioAlumno vista={vista} registros={registros} fechasRegistradas={fechasRegistradas}
          mes={mesCal} onCambiarMes={setMesCal} seleccion={seleccion} onElegir={elegirVarios} />
      ) : vacio || (
        <div className="meses" role="tabpanel">
          {meses.map(({ clave, filas }) => {
            const { total = 0, pendientes = 0 } = totalesMes[clave] || {};
            const abiertoMes = mesAbierto(clave);
            const nombre = vista === 'atrasos'
              ? (total === 1 ? 'atraso' : 'atrasos')
              : (total === 1 ? 'inasistencia' : 'inasistencias');
            const todoOk = vista === 'atrasos' ? 'todos justificados' : 'todas justificadas';
            return (
              <section key={clave} className="mes">
                <h3>
                  <button type="button" className="mes-titulo" aria-expanded={abiertoMes}
                    aria-controls={`mes-${clave}`} onClick={() => alternarMes(clave)}>
                    <ChevronRight size={16} className="mes-chevron" aria-hidden />
                    {tituloMes(clave)}
                    <span className="muted">
                      {' · '}{total} {nombre}{' · '}
                      {pendientes > 0
                        ? <span style={{ color: 'var(--bad)' }}>{pendientes} sin justificar</span>
                        : todoOk}
                    </span>
                  </button>
                </h3>
                {abiertoMes && <div className="list" id={`mes-${clave}`}>{filas.map(fila)}</div>}
              </section>
            );
          })}
        </div>
      )}

      {seleccion.length > 0 && (
        <div className="actionbar">
          <button className="btn" onClick={() => setAbierto(true)}>
            {todoJustificado
              ? `Cambiar justificación (${seleccion.length})`
              : `Justificar ${seleccion.length} ${nombreSeleccion}`}
          </button>
        </div>
      )}

      <JustifySheet abierto={abierto} onCerrar={() => setAbierto(false)}
        aplicaA={APLICA_A[vista]} quitar={todoJustificado}
        resumen={`${seleccion.length} ${nombreSeleccion} seleccionad${vista === 'atrasos' ? 'o' : 'a'}${seleccion.length === 1 ? '' : 's'}`}
        tramos={tramos} rut={alumno?.rut || decodeURIComponent(rut)}
        onGuardar={guardar} />

      {/* Adjuntar un documento a días ya justificados: con días elegidos, propone ese rango */}
      <JustifySheet abierto={adjuntando} onCerrar={() => setAdjuntando(false)} soloDocumento
        aplicaA={APLICA_A[vista]} rut={alumno?.rut || decodeURIComponent(rut)}
        resumen="El documento queda guardado como respaldo de esos días; la justificación no cambia."
        tramos={tramos.length ? [rangoDocumento(tramos)] : []}
        onGuardar={guardarDocumento} />

      <VistaPreviaArchivo abierta={Boolean(vistaDoc)} titulo="Documento adjunto" subtitulo={vistaDoc?.titulo}
        archivo={vistaDoc?.archivo} cargando={Boolean(vistaDoc) && !vistaDoc.archivo && !vistaDoc.error} textoCargando="Abriendo el documento…"
        error={vistaDoc?.error} onCerrar={() => setVistaDoc(null)} />

      <CitarApoderado solicitud={solicitudCita} onCerrar={() => setSolicitudCita(null)}
        onCreado={() => setRecargaCasos((n) => n + 1)} />

      {/* La vista previa está dentro de la app: al imprimir se oculta y sale solo FichaImpresion */}
      <VistaPreviaArchivo abierta={vistaImpresion} titulo="Vista previa de impresión"
        subtitulo={alumno ? `Ficha de ${alumno.nombres} ${alumno.apellidos}` : undefined}
        onCerrar={() => setVistaImpresion(false)}
        acciones={(
          <>
            <button type="button" className="btn ghost" onClick={descargarPdf} disabled={descargandoPdf} title="Descargar la ficha en PDF">
              <FileDown size={16} aria-hidden="true" /> {descargandoPdf ? 'Descargando…' : 'PDF'}
            </button>
            <button type="button" className="btn" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        )}>
        <div className="ficha-papel">
          <ContenidoFicha alumno={alumno} resumen={resumen} inasistencias={inasistencias} atrasos={atrasos} />
        </div>
      </VistaPreviaArchivo>

      <FichaImpresion alumno={alumno} resumen={resumen} inasistencias={inasistencias} atrasos={atrasos} />
    </>
  );
}
