import { useEffect, useRef, useState } from 'react';
import { useParams, Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarPlus, ChevronLeft, ChevronRight, ClipboardCheck, FileDown, Printer,
} from 'lucide-react';
import AttendanceRow from '../components/alumnos/AttendanceRow.jsx';
import BitacoraAlumno from '../components/alumnos/BitacoraAlumno.jsx';
import ClaseAlumno from '../components/alumnos/ClaseAlumno.jsx';
import MesPlegable from '../components/alumnos/MesPlegable.jsx';
import ObservacionesAlumno from '../components/alumnos/ObservacionesAlumno.jsx';
import ObservacionSheet from '../components/alumnos/ObservacionSheet.jsx';
import EntradaBitacoraSheet from '../components/alumnos/EntradaBitacoraSheet.jsx';
import CitarApoderado from '../components/casos/CitarApoderado.jsx';
import FichaImpresion, { ContenidoFicha } from '../components/alumnos/FichaImpresion.jsx';
import VistaPreviaArchivo from '../components/ui/VistaPreviaArchivo.jsx';
import CalendarioAlumno from '../components/calendario/CalendarioAlumno.jsx';
import JustifySheet, { SIN_JUSTIFICAR, motivoCorto } from '../components/alumnos/JustifySheet.jsx';
import Chips from '../components/ui/Chips.jsx';
import Desplegable from '../components/ui/Desplegable.jsx';
import { SelectorRango } from '../components/calendario/SelectorFecha.jsx';
import ModoVista from '../components/ui/ModoVista.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import Subsecciones from '../components/ui/Subsecciones.jsx';
import TarjetaKpi from '../components/ui/TarjetaKpi.jsx';
import { EmptyState } from '../components/ui/Skeleton.jsx';
import {
  crearJustificativo, eliminarEntradaBitacora, eliminarEvidencia, eliminarObservacion, getAlumno, getArchivoEvidencia,
  getBitacora, getCasos, getEvidencias, getFichaPdf, subirEvidencia,
} from '../servicios/api.js';
import { sincronizarPortal } from '../servicios/portal.js';
import { avisoObservacion, observacionVista } from '../logica/observaciones.js';
import { rangoDocumento } from '../logica/evidencia.js';
import { useAvisos } from '../contextos/avisos.jsx';
import { descargar } from '../servicios/descargas.js';
import {
  ESTADOS_CASO, etiquetaMotivo, fechaDeIso, fechaHora, propuestaSegunFaltas,
} from '../logica/casos.js';
import {
  agruparPorMes, diaSemana, fechaCorta, mesesAbiertosPorDefecto,
} from '../utilidades/fechas.js';
import { formatearRut, textoJustificadas, textoRecuperar } from '../utilidades/texto.js';
import { llevarALaVista } from '../hooks/pantalla.js';
import { useSemestres } from '../hooks/feriados.js';
import { periodosAlumno, rangoPeriodo } from '../utilidades/periodos.js';
import { periodoDeFicha, resumenDelPeriodo, riesgoDelPeriodo } from '../logica/resumenFicha.js';

const mayuscula = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);
import { memoriaAuditar } from '../logica/filtrosAuditar.js';

// "Ver patrones": Alertas se abre con todas las alertas del alumno, también las ya atendidas
function prepararAuditoria() {
  memoriaAuditar.filtroAlertas = 'todas';
  memoriaAuditar.tipoAlerta = 'todos';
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

// 'observaciones': libro de clases del portal (ObservacionesAlumno.jsx); se ingresan, editan y eliminan
//   en el portal con ObservacionSheet.jsx
// 'bitacora': entradas escritas y línea de tiempo del alumno (components/alumnos/BitacoraAlumno.jsx)
// 'clase': asistencia por bloque de una semana (components/alumnos/ClaseAlumno.jsx, ?semana=)
const VISTAS = ['inasistencias', 'atrasos', 'clase', 'observaciones', 'bitacora'];
const VISTAS_REGISTROS = ['inasistencias', 'atrasos'];
const FILTROS_VER = ['pendientes', 'todas'];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const APLICA_A = { inasistencias: 'inasistencia', atrasos: 'atraso' };
const SIN_SELECCION = { inasistencias: [], atrasos: [] };

// Tipo de visualización (lista o calendario), recordado entre sesiones como en una tienda
const MODO_STORAGE_KEY = 'inspectoria.alumno.modo';
const leerModo = () => {
  try { return localStorage.getItem(MODO_STORAGE_KEY) === 'calendario' ? 'calendario' : 'lista'; } catch { return 'lista'; }
};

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

// Alerta temprana de asistencia (la calcula el back, del año o de cada semestre): bajo el 85 %
// (mínimo para la promoción) o en riesgo (85–90 %), con el margen que le queda. Bajo el 85 % del año,
// además cuántas faltas están justificadas (no suben el %, pero pesan si el director autoriza la
// promoción). Solo con un semestre o el año: en períodos cortos el margen no dice nada.
function AvisoRiesgo({ aviso, resumen }) {
  if (!aviso) return null;
  const { riesgo, de, cuando } = aviso;
  const pct = String(riesgo.porcentaje).replace('.', ',');
  if (riesgo.nivel === 'bajo') {
    const justificadas = de === 'del año' && textoJustificadas(
      resumen.inasistencias, resumen.inasistencias - resumen.inasistenciasSinJustificar, resumen.diasRegistrados,
    );
    return (
      <p className="msg error" role="status">
        <b>Asistencia {de} {pct} %, bajo el 85 %</b> (mínimo para la promoción).{' '}
        {mayuscula(textoRecuperar(riesgo, { cuando }))}.
        {justificadas && <><br />{justificadas}</>}
      </p>
    );
  }
  const faltas = riesgo.margen + 1;
  return (
    <p className="msg aviso" role="status">
      <span><b>Asistencia {de} {pct} %:</b> con {faltas} {faltas === 1 ? 'falta' : 'faltas'} más baja del 85 % (mínimo para la promoción).</span>
    </p>
  );
}

// resumen: cifras del período elegido (null mientras carga); el selector va en la misma tarjeta
function Resumen({
  resumen, periodo, desde, hasta, rango, onCambiar,
}) {
  const pct = resumen?.porcentajeAsistencia;
  const dias = resumen?.diasRegistrados ?? 0;
  const presentes = dias - (resumen?.inasistencias ?? 0);
  const reincidente = (resumen?.atrasosSinJustificar ?? 0) >= 3;
  const pendientes = (n, total, todoOk) => (total === 0
    ? <span className="tag ok">Sin registros</span>
    : <span className={`tag ${n > 0 ? 'bad' : 'ok'}`}>{n > 0 ? `${n} sin justificar` : todoOk}</span>);
  // Tres indicadores en una tarjeta (TarjetaKpi, cifras animadas con NumberFlow)
  return (
    <section className="card ficha-resumen">
      <div className="card-cab">
        <p className="muted">
          {rango.desde && rango.hasta ? `Del ${fechaCorta(rango.desde)} al ${fechaCorta(rango.hasta)}` : 'Elige las fechas'}
        </p>
        <Desplegable className="periodo" valor={periodo} etiqueta="Período del resumen"
          onChange={(p) => onCambiar(p === 'personalizado'
            ? { periodo: p, desde: rango.desde, hasta: rango.hasta }
            : { periodo: p, desde: null, hasta: null })}
          opciones={periodosAlumno().map((o) => ({ valor: o.id, label: o.label }))} />
      </div>
      {periodo === 'personalizado' && (
        <SelectorRango className="audit-custom-dates" desde={desde} hasta={hasta} etiquetas={['Fecha desde', 'Fecha hasta']}
          onChange={(r) => onCambiar({ periodo, desde: r.desde, hasta: r.hasta })} />
      )}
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
        {/* Un decimal truncado, como el aviso de abajo (riesgo_asistencia.porcentajeTruncado) */}
        <TarjetaKpi etiqueta="Asistencia" valor={pct == null ? null : Math.floor((presentes * 1000) / dias) / 10}
          sufijo="%" formato={{ maximumFractionDigits: 1 }}
          ayuda={dias > 0 ? `Asistió ${presentes} de ${dias} ${dias === 1 ? 'día' : 'días'} con registro` : undefined}>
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

// Ficha del alumno: resumen arriba y pestañas separadas (inasistencias / atrasos / bitácora).
// Cada pestaña de faltas justifica solo sus propios registros.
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
  const [observaciones, setObservaciones] = useState([]);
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
  // Casos del alumno y panel "Citar apoderado" (components/casos/CitarApoderado.jsx)
  const [casos, setCasos] = useState([]);
  const [recargaCasos, setRecargaCasos] = useState(0);
  const [solicitudCita, setSolicitudCita] = useState(null);
  // Vista previa de impresión de la ficha (botón "Imprimir"), con "PDF" para descargarla
  const [vistaImpresion, setVistaImpresion] = useState(false);
  // "Incluir bitácora" en la vista previa: desmarcada cada vez que se abre (Ley 19.628: lo mínimo necesario)
  const [incluirBitacora, setIncluirBitacora] = useState(false);
  const abrirImpresion = () => { setIncluirBitacora(false); setVistaImpresion(true); };
  const [descargandoPdf, setDescargandoPdf] = useState(false);
  const descargarPdf = async () => {
    setDescargandoPdf(true);
    try {
      const { blob, nombre } = await getFichaPdf(decodeURIComponent(rut), { bitacora: incluirBitacora });
      descargar(blob, alumno ? `Ficha ${alumno.apellidos} ${alumno.nombres}.pdf` : nombre);
    } catch (e) {
      avisar({ tipo: 'error', texto: e.message || 'No se pudo descargar la ficha en PDF.' });
    } finally {
      setDescargandoPdf(false);
    }
  };
  // Documentos adjuntos (evidencia; se ven en la Bitácora): lista, panel "Adjuntar documento" y vista previa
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
    await Promise.all([cargar(), cargarEvidencias(), cargarBitacora()]);
  };
  const guardarDocumento = (datos) => subirDocumento(datos)
    .then((r) => {
      avisar({ tipo: 'ok', texto: r?.repetido ? 'Ese documento ya estaba adjunto.' : 'Documento guardado.' });
      setAdjuntando(false);
      return Promise.all([cargar(), cargarEvidencias(), cargarBitacora()]);
    })
    .catch((e) => avisar({ tipo: 'error', texto: e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message }));

  // Bitácora: línea de tiempo (null mientras carga) y panel para escribir o editar una entrada.
  // Se recarga después de justificar, adjuntar o eliminar un documento y citar al apoderado.
  const [bitacora, setBitacora] = useState(null);
  const [errorBitacora, setErrorBitacora] = useState('');
  const [panelBitacora, setPanelBitacora] = useState(null); // { entrada: null (nueva) | hito escrito }
  const cargarBitacora = () => getBitacora(decodeURIComponent(rut))
    .then((r) => { setBitacora(r.linea || []); setErrorBitacora(''); })
    .catch((e) => setErrorBitacora(e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message || 'No se pudo cargar la bitácora.'));
  const entradaGuardada = () => {
    avisar({ tipo: 'ok', texto: panelBitacora?.entrada ? 'Entrada actualizada.' : 'Entrada guardada en la bitácora.' });
    setPanelBitacora(null);
    cargarBitacora();
  };
  const borrarEntrada = async (h) => {
    if (!window.confirm(`¿Borrar la entrada "${h.titulo}" del ${fechaCorta(h.fecha)}? No se puede recuperar.`)) return;
    try {
      await eliminarEntradaBitacora(h.idEntrada);
      avisar({ tipo: 'ok', texto: 'Entrada borrada.' });
    } catch (err) {
      avisar({ tipo: 'error', texto: err.message || 'No se pudo borrar la entrada.' });
    }
    cargarBitacora();
  };

  // Observaciones del libro de clases: se ingresan, editan y eliminan EN EL PORTAL (unos segundos).
  // Después de cada intento se recarga la ficha: el back relee las del alumno aunque falle.
  const [panelObservacion, setPanelObservacion] = useState(null); // { observacion: null (nueva) | la de la ficha }
  const [eliminandoObservacion, setEliminandoObservacion] = useState(null); // id
  const avisarObservacion = (respuesta) => avisar({
    tipo: respuesta?.advertencias?.length ? 'info' : 'ok', texto: avisoObservacion(respuesta),
  });
  const observacionGuardada = (respuesta) => {
    avisarObservacion(respuesta);
    setPanelObservacion(null);
  };
  const borrarObservacion = async (o) => {
    if (!window.confirm(`¿Eliminar del libro de clases del portal la observación del ${fechaCorta(o.fecha)} (${o.tipo})? No se puede deshacer.`)) return;
    setEliminandoObservacion(o.id);
    const vista = observacionVista(o);
    try {
      const respuesta = await sincronizarPortal({
        navigate,
        accion: () => eliminarObservacion(o.id, vista),
        tareaTelefono: {
          tipo: 'observacion', parametros: { accion: 'eliminar' }, iniciar: () => eliminarObservacion(o.id, vista, { segundoPlano: true }),
        },
      });
      if (respuesta) avisarObservacion(respuesta);
    } catch (err) {
      avisar({ tipo: 'error', texto: err.message || 'No se pudo eliminar la observación.', duracion: 8000 });
    } finally {
      setEliminandoObservacion(null);
      cargar();
    }
  };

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
        setObservaciones(data.observaciones || []);
      })
      .catch((e) => setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message))
      .finally(() => setCargando(false));
  };

  useEffect(() => {
    setSel(SIN_SELECCION); setMensaje(''); setMesesManual({}); setMesCal(null); setEvidencias([]);
    setBitacora(null); setErrorBitacora(''); setPanelBitacora(null); setPanelObservacion(null);
    cargar();
    cargarEvidencias();
    cargarBitacora();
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
  // Período del resumen (?periodo=): el de la lista de Alumnos desde la que se entró o, si no, el
  // semestre en curso. Solo cambia las cifras de arriba; los registros de abajo son todos.
  useSemestres(); // al llegar las fechas de los semestres se vuelve a calcular el rango
  const { periodo, desde, hasta } = periodoDeFicha(searchParams, location.state?.returnTo);
  const rango = rangoPeriodo(periodo, desde, hasta);
  const resumenPeriodo = resumen && resumenDelPeriodo({ inasistencias, atrasos, fechasRegistradas }, rango);
  // Para volver a esta ficha (desde un caso o la bitácora) con el mismo período
  const paramsRetorno = new URLSearchParams(searchParams);
  paramsRetorno.set('periodo', periodo);
  if (periodo === 'personalizado') { paramsRetorno.set('desde', desde); paramsRetorno.set('hasta', hasta); }
  const retorno = `${location.pathname}?${paramsRetorno}`;
  // Al cambiar de pestaña, el filtro vuelve a su valor por defecto para esa pestaña y se quita el día marcado
  const cambiarVista = (v) => cambiarParams({ vista: v, ver: null, fecha: null });

  // Registros de la pestaña actual y filtro "Sin justificar / Todas" (?ver=)
  const registros = vista === 'atrasos' ? atrasos : inasistencias;
  const pendientesVista = registros.filter((r) => !r.justificado).length;
  // ?fecha=: un día abierto desde Auditoría → Por clase (semana). Va marcado, con su mes abierto y a la
  // vista; si está justificado, el filtro parte en "Todas" para que se vea. En "Por clase" lo lee ClaseAlumno.
  const fechaUrl = searchParams.get('fecha') || '';
  const destacada = VISTAS_REGISTROS.includes(vista) && FECHA.test(fechaUrl) ? fechaUrl : '';
  const delDestacado = destacada ? registros.filter((r) => r.fecha === destacada) : [];
  const verUrl = searchParams.get('ver');
  const ver = FILTROS_VER.includes(verUrl) ? verUrl
    : delDestacado.length && delDestacado.every((r) => r.justificado) ? 'todas'
      : pendientesVista > 0 ? 'pendientes' : 'todas';
  // Si ese día no figura (la asistencia por bloque y la diaria no siempre coinciden), se avisa
  const avisoFecha = Boolean(destacada) && !cargando && !error && Boolean(alumno) && !delDestacado.length;
  const cambiarVer = (v) => {
    cambiarParams({ ver: v });
    setSel((s) => ({ ...s, [vista]: [] }));
  };
  const visibles = ver === 'pendientes' ? registros.filter((r) => !r.justificado) : registros;

  // Agrupados por mes, en el orden del backend (más reciente primero)
  const meses = agruparPorMes(visibles);
  // Totales por mes (de todos los registros de la pestaña, no solo los visibles)
  const totalesMes = {};
  for (const r of registros) {
    const t = (totalesMes[r.fecha.slice(0, 7)] ??= { total: 0, pendientes: 0 });
    t.total += 1;
    if (!r.justificado) t.pendientes += 1;
  }
  // Abiertos por defecto: el mes actual y el anterior (fechas.js), y el del día marcado (?fecha=);
  // lo que se abre o cierra a mano manda
  const abiertosPorDefecto = new Set([
    ...mesesAbiertosPorDefecto(meses.map((m) => m.clave)), ...(destacada ? [destacada.slice(0, 7)] : []),
  ]);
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
  const seleccion = sel[vista] || []; // en la pestaña Bitácora no hay selección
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
        cargarBitacora();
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
          avisar({ tipo: 'error', duracion: 10000, texto: 'Justificativo guardado, pero no se pudo guardar el documento. Puedes adjuntarlo desde la pestaña Bitácora.' });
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
    { id: 'clase', label: 'Por clase' },
    // En observaciones y bitácora el número es el total (en bitácora: lo escrito y los documentos)
    { id: 'observaciones', label: 'Observaciones', cantidad: pendientesDe(observaciones.length) },
    { id: 'bitacora', label: 'Bitácora', cantidad: pendientesDe(bitacora?.filter((h) => h.origen === 'escrita' || h.origen === 'documento').length) },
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
        seleccionado={seleccion.includes(r.id_atraso)} destacada={r.fecha === destacada}
        onClick={() => !r.justificado_portal && alternar(r.id_atraso)} />
    )
    : (
      <AttendanceRow key={r.fecha} fecha={r.fecha}
        justificado={Boolean(r.justificado)} motivo={motivoCorto(r.motivo)} adjunto={Boolean(r.adjunto)}
        seleccionable
        seleccionado={seleccion.includes(r.fecha)} destacada={r.fecha === destacada}
        onClick={() => alternar(r.fecha)} />
    ));

  // ?fecha=: una vez cargada la ficha, lleva a la vista ese día (o el aviso, si no figura). Una sola
  // vez por alumno, pestaña y día: después la página se mueve solo cuando el usuario quiere.
  const fechaLlevada = useRef('');
  useEffect(() => {
    if (!destacada || cargando) return;
    const clave = `${rut}|${vista}|${destacada}`;
    if (fechaLlevada.current === clave) return;
    const el = document.querySelector('.aviso-fecha')
      || document.querySelector(modo === 'calendario' ? '.calendario-alumno' : '.fila-destacada');
    if (!el) return;
    fechaLlevada.current = clave;
    llevarALaVista(el, modo === 'calendario' ? { block: 'start' } : {});
  });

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
            <button type="button" className="btn ghost" onClick={abrirImpresion} title="Ver e imprimir la ficha completa del alumno">
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        )} />

      <Resumen resumen={resumenPeriodo} periodo={periodo} desde={desde} hasta={hasta} rango={rango}
        onCambiar={cambiarParams} />
      <AvisoRiesgo aviso={riesgoDelPeriodo(resumen, periodo)} resumen={resumenPeriodo} />

      <CasosAlumno casos={casos} retorno={retorno} />

      <Subsecciones opciones={opciones} valor={vista} onChange={cambiarVista} etiqueta="Registros del alumno" />

      {VISTAS_REGISTROS.includes(vista) && (registros.length > 0 || fechasRegistradas.length > 0) && (
        <div className="vista-controles">
          {modo === 'lista' && registros.length > 0
            ? <Chips opciones={filtrosVer} valor={ver} onChange={cambiarVer} />
            : <span />}
          <ModoVista valor={modo} onChange={cambiarModo} />
        </div>
      )}

      {error && <p className="msg" role="alert" style={{ color: 'var(--bad)' }}>{error}</p>}
      {mensaje && <p className="msg" role="status">{mensaje}</p>}
      {avisoFecha && (
        <div className="msg aviso aviso-fecha" role="status">
          <p>
            El {diaSemana(destacada).toLowerCase()} {fechaCorta(destacada)} no figura como
            {vista === 'atrasos'
              ? ' atraso de llegada en lo que se trajo del portal: pudo llegar tarde solo a algún bloque.'
              : ' inasistencia del día en lo que se trajo del portal: pudo faltar solo a algunos bloques.'}
          </p>
          <button type="button" className="linkbtn" onClick={() => cambiarParams({ vista: 'clase', ver: null })}>
            Ver ese día por clase
          </button>
        </div>
      )}
      {vista === 'clase' ? (
        alumno ? <ClaseAlumno key={rut} rut={alumno.rut} curso={alumno.curso} /> : <EmptyState texto="Cargando…" filas={3} />
      ) : vista === 'observaciones' ? (
        <ObservacionesAlumno key={rut} observaciones={observaciones} cargando={cargando} ocupada={eliminandoObservacion}
          onNueva={() => setPanelObservacion({ observacion: null })}
          onEditar={(o) => setPanelObservacion({ observacion: o })} onEliminar={borrarObservacion} />
      ) : vista === 'bitacora' ? (
        <BitacoraAlumno linea={bitacora} error={errorBitacora} retorno={retorno}
          onNueva={() => setPanelBitacora({ entrada: null })} onEditar={(h) => setPanelBitacora({ entrada: h })}
          onBorrar={borrarEntrada} evidencias={evidencias} abriendo={abriendoDoc} onVerDocumento={verDocumento}
          onEliminarDocumento={eliminarDocumento} onAdjuntar={() => setAdjuntando(true)} />
      ) : modo === 'calendario' && (registros.length > 0 || fechasRegistradas.length > 0) ? (
        <CalendarioAlumno vista={vista} registros={registros} fechasRegistradas={fechasRegistradas}
          mes={mesCal ?? (destacada ? destacada.slice(0, 7) : null)} destacada={destacada}
          onCambiarMes={setMesCal} seleccion={seleccion} onElegir={elegirVarios}
          onSeleccionar={(nueva) => setSel((s) => ({ ...s, [vista]: nueva }))} />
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
              <MesPlegable key={clave} clave={clave} abierto={abiertoMes} onAlternar={() => alternarMes(clave)}
                detalle={(
                  <>
                    {total} {nombre}{' · '}
                    {pendientes > 0
                      ? <span style={{ color: 'var(--bad)' }}>{pendientes} sin justificar</span>
                      : todoOk}
                  </>
                )}>
                {filas.map(fila)}
              </MesPlegable>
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
      {/* Desde la pestaña Bitácora (sin tipo de falta) se propone "Inasistencias" */}
      <JustifySheet abierto={adjuntando} onCerrar={() => setAdjuntando(false)} soloDocumento
        aplicaA={APLICA_A[vista] || APLICA_A.inasistencias} rut={alumno?.rut || decodeURIComponent(rut)}
        resumen="El documento queda guardado como respaldo de esos días; la justificación no cambia."
        tramos={tramos.length ? [rangoDocumento(tramos)] : []}
        onGuardar={guardarDocumento} />

      <VistaPreviaArchivo abierta={Boolean(vistaDoc)} titulo="Documento adjunto" subtitulo={vistaDoc?.titulo}
        archivo={vistaDoc?.archivo} cargando={Boolean(vistaDoc) && !vistaDoc.archivo && !vistaDoc.error} textoCargando="Abriendo el documento…"
        error={vistaDoc?.error} onCerrar={() => setVistaDoc(null)} />

      <CitarApoderado solicitud={solicitudCita} onCerrar={() => setSolicitudCita(null)}
        onCreado={() => { setRecargaCasos((n) => n + 1); cargarBitacora(); }} />

      <ObservacionSheet abierto={Boolean(panelObservacion)} onCerrar={() => setPanelObservacion(null)}
        rut={alumno?.rut || decodeURIComponent(rut)} observacion={panelObservacion?.observacion || null}
        observaciones={observaciones} alumno={alumno ? `${alumno.nombres} ${alumno.apellidos}` : undefined}
        onGuardado={observacionGuardada} onIntentado={cargar} />

      <EntradaBitacoraSheet abierto={Boolean(panelBitacora)} onCerrar={() => setPanelBitacora(null)}
        rut={alumno?.rut || decodeURIComponent(rut)} entrada={panelBitacora?.entrada || null}
        alumno={alumno ? `${alumno.nombres} ${alumno.apellidos}` : undefined} onGuardado={entradaGuardada} />

      {/* La vista previa está dentro de la app: al imprimir se oculta y sale solo FichaImpresion */}
      <VistaPreviaArchivo abierta={vistaImpresion} titulo="Vista previa de impresión"
        subtitulo={alumno ? `Ficha de ${alumno.nombres} ${alumno.apellidos}` : undefined}
        onCerrar={() => setVistaImpresion(false)}
        acciones={(
          <>
            {/* La bitácora sale en la vista previa, al imprimir y en el PDF solo si se marca */}
            <label className="row caso-check vista-previa-check">
              <input type="checkbox" checked={incluirBitacora} disabled={!bitacora}
                onChange={(e) => setIncluirBitacora(e.target.checked)} />
              Incluir bitácora
            </label>
            <button type="button" className="btn ghost" onClick={descargarPdf} disabled={descargandoPdf} title="Descargar la ficha en PDF">
              <FileDown size={16} aria-hidden="true" /> {descargandoPdf ? 'Descargando…' : 'PDF'}
            </button>
            <button type="button" className="btn" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        )}>
        <div className="ficha-papel">
          <ContenidoFicha alumno={alumno} resumen={resumen} inasistencias={inasistencias} atrasos={atrasos}
            bitacora={incluirBitacora ? bitacora : null} />
        </div>
      </VistaPreviaArchivo>

      <FichaImpresion alumno={alumno} resumen={resumen} inasistencias={inasistencias} atrasos={atrasos}
        bitacora={incluirBitacora ? bitacora : null} />
    </>
  );
}
