import { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDownUp, CalendarX, Clock, MessageSquareText, RefreshCw, Search, X,
} from 'lucide-react';
import BotonOrden from '../components/ui/BotonOrden.jsx';
import Chips from '../components/ui/Chips.jsx';
import Desplegable from '../components/ui/Desplegable.jsx';
import { SelectorRango } from '../components/calendario/SelectorFecha.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import ExportarImportarSheet from '../components/alumnos/ExportarImportarSheet.jsx';
import Paginacion from '../components/ui/Paginacion.jsx';
import ListaEstable from '../components/ui/ListaEstable.jsx';
import { volverAlInicioSiHaceFalta } from '../hooks/pantalla.js';
import RangoSlider from '../components/ui/RangoSlider.jsx';
import { EmptyState } from '../components/ui/Skeleton.jsx';
import { getAlumnos } from '../servicios/api.js';
import { fechaCorta, tituloMes } from '../utilidades/fechas.js';
import { paginar } from '../logica/filtrosAuditar.js';
import { PERIODOS, rangoPeriodo, semestreIniciado } from '../utilidades/periodos.js';
import { useSemestres } from '../hooks/feriados.js';
import {
  cantidadPara, conteosChips, esSentido, estaAlDia, opcionesOrden, ordenarAlumnos,
} from '../logica/ordenAlumnos.js';
import { sincronizarPortal } from '../servicios/portal.js';
import { coincide, formatearRut, plural } from '../utilidades/texto.js';

// Forma esperada de cada alumno (la API la entregará):
// { rut, nombres, apellidos, curso, atrasos, pendientes, atrasosTotal, pendientesTotal,
//   observaciones, observacionesNegativas }
//   atrasos    = atrasos sin justificar del período elegido
//   pendientes = inasistencias sin justificar del período elegido
//   atrasosTotal / pendientesTotal = lo mismo, pero de todo el año descargado (los usa la búsqueda rápida)
//   observaciones / observacionesNegativas = libro de clases del período (chip "Observaciones")
// "Al día" = nada sin justificar en el período elegido (estaAlDia, ordenAlumnos.js); con
// un semestre, nada pendiente en ese semestre.
// Período: por defecto "Este mes" (igual que "Reincidencias" en Inicio); así los números no
// suman todo el año. "Todos" muestra a todos los alumnos del período, también a los que están al día.
// En la URL: ?periodo=mes o ?periodo=personalizado&desde=&hasta=
// Filtro = estado (chips, con cuántos alumnos hay en cada uno). La barra sobre la lista tiene un
// rango de cantidad (slider) según el chip: pendientes (inasistencias + atrasos), inasistencias o
// atrasos (cantidadPara; con "Todos" parte en 0 para no dejar fuera a nadie); en "Al día" se ve
// deshabilitado. En la URL: ?filtro=atrasos&min=3&max=20
const CHIPS = [
  { id: 'todos', label: 'Todos' },
  { id: 'inasist', label: 'Inasistencias' },
  { id: 'atrasos', label: 'Atrasos' },
  { id: 'obs', label: 'Observaciones' },
  { id: 'ok', label: 'Al día' },
];
const UNIDAD_RANGO = { todos: ['pendiente', 'pendientes'], inasist: ['inasistencia', 'inasistencias'], atrasos: ['atraso', 'atrasos'], obs: ['observación', 'observaciones'] };
// desde 0 = desde el mínimo del chip (0 en "Todos", 1 en los demás); hasta null = hasta el máximo
const RANGO_INICIAL = { desde: 0, hasta: null };

// Filtros antiguos: 'reinc' (reincidentes) y el sufijo '3' de "Solo 3 o más" (ej. 'atrasos3')
function leerFiltro(f) {
  if (f === 'reinc') return { filtro: 'atrasos', desde: 3 };
  const base = (f || '').replace(/3$/, '');
  if (!CHIPS.some((o) => o.id === base)) return null;
  return { filtro: base, desde: f.endsWith('3') ? 3 : 0 };
}
const entero = (v) => (/^\d+$/.test(v || '') ? Number(v) : null);
// Con un filtro de inasistencias o atrasos, la ficha se abre directo en esa pestaña
const VISTA_POR_FILTRO = { inasist: 'inasistencias', atrasos: 'atrasos', obs: 'observaciones' };

const CURSO_STORAGE_KEY = 'inspectoria.alumnos.curso';
const FILTRO_STORAGE_KEY = 'inspectoria.alumnos.filtro';
const BUSQUEDA_STORAGE_KEY = 'inspectoria.alumnos.busqueda';
const RANGO_STORAGE_KEY = 'inspectoria.alumnos.rango';
const PERIODO_STORAGE_KEY = 'inspectoria.alumnos.periodo';
const ORDEN_STORAGE_KEY = 'inspectoria.alumnos.orden';
const PAGINA_STORAGE_KEY = 'inspectoria.alumnos.pagina';
// 30 se reparte parejo en 3, 2 o 1 columnas (escritorio, tablet, teléfono)
const POR_PAGINA = 30;

// El 2.º semestre no se ofrece hasta que empieza (semestreIniciado)
const periodosAlumnos = () => PERIODOS.filter((o) => (
  ['mes', 'mesAnterior', '30dias', 'semestre1', 'semestre2', 'anio', 'personalizado'].includes(o.id) && semestreIniciado(o.id)));
const PERIODO_INICIAL = 'mes';
// ['2026-03', '2026-07'] → 'marzo a julio' (aviso de meses sin descargar)
function describirMeses(meses = []) {
  const nombre = (clave) => tituloMes(clave).split(' ')[0].toLowerCase();
  if (!meses.length) return '';
  return meses.length === 1 ? nombre(meses[0]) : `${nombre(meses[0])} a ${nombre(meses.at(-1))}`;
}
const fechaValida = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
// { periodo, desde, hasta } (desde/hasta solo cuentan con 'personalizado'), o null si no es válido
function leerPeriodo(periodo, desde, hasta) {
  if (!periodosAlumnos().some((o) => o.id === periodo)) return null;
  return { periodo, desde: fechaValida(desde), hasta: fechaValida(hasta) };
}
function periodoGuardado() {
  try {
    const g = JSON.parse(sessionStorage.getItem(PERIODO_STORAGE_KEY) || 'null');
    return g ? leerPeriodo(g.periodo, g.desde, g.hasta) : null;
  } catch {
    return null;
  }
}

function rangoGuardado() {
  try {
    const r = JSON.parse(sessionStorage.getItem(RANGO_STORAGE_KEY) || 'null');
    if (r && Number.isInteger(r.desde) && (r.hasta === null || Number.isInteger(r.hasta))) return r;
  } catch { /* sin almacenamiento */ }
  return null;
}

// Sin alumnos que mostrar con los filtros actuales: mensaje según el chip elegido
// (con búsqueda o curso, el mensaje general y el botón para limpiar)
const SIN_RESULTADOS = {
  ok: ['Nadie está al día', 'Todos los alumnos tienen al menos una inasistencia o un atraso sin justificar en este período.'],
  inasist: ['Nadie tiene inasistencias pendientes', 'No hay inasistencias sin justificar en este período.'],
  atrasos: ['Nadie tiene atrasos pendientes', 'No hay atrasos sin justificar en este período.'],
  obs: ['Nadie tiene observaciones', 'No hay observaciones del libro de clases en este período.'],
};
function SinResultados({ base, buscando, onLimpiar }) {
  const [titulo, detalle] = (!buscando && SIN_RESULTADOS[base])
    || ['Ningún alumno coincide', 'Prueba con otra búsqueda, curso o filtro.'];
  return (
    <section className="card" role="status">
      <h2>{titulo}</h2>
      <p className="muted" style={{ marginTop: 8 }}>{detalle}</p>
      <button type="button" className="linkbtn" style={{ marginTop: 10 }} onClick={onLimpiar}>
        <X size={14} /> Limpiar filtros
      </button>
    </section>
  );
}

export default function Students() {
  const location = useLocation();
  const navigate = useNavigate();
  const parametros = new URLSearchParams(location.search);
  // Si la URL trae filtros (ej. desde Inicio → Reincidencias), mandan ellos y no lo guardado
  const urlConFiltros = parametros.has('filtro') || parametros.has('curso') || parametros.has('periodo');
  const [q, setQ] = useState(() => {
    if (urlConFiltros) return '';
    try { return sessionStorage.getItem(BUSQUEDA_STORAGE_KEY) || ''; } catch { return ''; }
  });
  useEffect(() => {
    try { sessionStorage.setItem(BUSQUEDA_STORAGE_KEY, q); } catch { /* sin almacenamiento */ }
  }, [q]);
  const [inicial] = useState(() => {
    if (urlConFiltros) {
      const leido = leerFiltro(parametros.get('filtro')) || { filtro: 'todos', desde: 0 };
      return {
        filtro: leido.filtro,
        rango: { desde: entero(parametros.get('min')) || leido.desde, hasta: entero(parametros.get('max')) },
      };
    }
    const leido = leerFiltro(sessionStorage.getItem(FILTRO_STORAGE_KEY)) || { filtro: 'todos', desde: 0 };
    return { filtro: leido.filtro, rango: rangoGuardado() || { ...RANGO_INICIAL, desde: leido.desde } };
  });
  const [filtro, setFiltroEstado] = useState(inicial.filtro);
  const [rango, setRango] = useState(inicial.rango);
  // Al cambiar de estado el rango vuelve a "1 hasta el máximo"
  const setFiltro = (nuevo) => {
    setFiltroEstado(nuevo);
    if (nuevo !== filtro) setRango(RANGO_INICIAL);
  };
  const [curso, setCurso] = useState(() => (
    urlConFiltros
      ? parametros.get('curso') || ''
      : sessionStorage.getItem(CURSO_STORAGE_KEY) || ''
  ));
  const [periodoInicial] = useState(() => (urlConFiltros
    ? leerPeriodo(parametros.get('periodo'), parametros.get('desde'), parametros.get('hasta'))
    : periodoGuardado()) || { periodo: PERIODO_INICIAL, desde: '', hasta: '' });
  const [periodo, setPeriodoEstado] = useState(periodoInicial.periodo);
  const [desdeP, setDesdeP] = useState(periodoInicial.desde);
  const [hastaP, setHastaP] = useState(periodoInicial.hasta);
  // "Elegir fechas…" parte con las fechas del período que estaba elegido
  const setPeriodo = (nuevo) => {
    if (nuevo === 'personalizado' && periodo !== 'personalizado') {
      const actual = rangoPeriodo(periodo);
      setDesdeP(actual.desde);
      setHastaP(actual.hasta);
    }
    setPeriodoEstado(nuevo);
  };
  // versionSemestres: al llegar las fechas de los semestres (Ajustes → Año escolar) se recalcula el rango
  const versionSemestres = useSemestres();
  const fechas = useMemo(() => rangoPeriodo(periodo, desdeP, hastaP), [periodo, desdeP, hastaP, versionSemestres]);
  // Botón de orden (ordenAlumnos.js): '' por curso → 'desc' más primero → 'asc' menos primero
  const [orden, setOrden] = useState(() => {
    const leido = urlConFiltros ? parametros.get('orden') : sessionStorage.getItem(ORDEN_STORAGE_KEY);
    return esSentido(leido) ? leido : '';
  });
  // Cuenta los cambios de orden: re-monta la lista para la animación de reordenar
  const [reordenes, setReordenes] = useState(0);
  const cambiarOrden = (nuevo) => {
    setOrden(nuevo);
    setReordenes((n) => n + 1);
    // La lista cambia entera: se olvida la página (si no, al repetir un orden volvía a la de antes)
    setPaginaGuardada({});
    try { sessionStorage.removeItem(PAGINA_STORAGE_KEY); } catch { /* sin almacenamiento */ }
  };
  useEffect(() => {
    try {
      if (orden) sessionStorage.setItem(ORDEN_STORAGE_KEY, orden);
      else sessionStorage.removeItem(ORDEN_STORAGE_KEY);
    } catch { /* sin almacenamiento */ }
  }, [orden]);
  useEffect(() => {
    try {
      sessionStorage.setItem(PERIODO_STORAGE_KEY, JSON.stringify({ periodo, desde: desdeP, hasta: hastaP }));
    } catch { /* sin almacenamiento */ }
  }, [periodo, desdeP, hastaP]);
  const [alumnos, setAlumnos] = useState([]);
  // Meses del período sin asistencia descargada ({ meses, desde, hasta } o null): se ofrece bajarlos
  const [faltantes, setFaltantes] = useState(null);
  const [descargando, setDescargando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [sincronizando, setSincronizando] = useState(false);
  const [error, setError] = useState('');
  const [exportarAbierto, setExportarAbierto] = useState(false);
  const cerrarExportar = useCallback(() => setExportarAbierto(false), []);

  // Solo vale la respuesta de la última consulta (al cambiar de período rápido)
  const consultaRef = useRef(0);
  const cargarAlumnos = async () => {
    const consulta = ++consultaRef.current;
    setCargando(true);
    setError('');
    try {
      const data = await getAlumnos(fechas);
      if (consulta === consultaRef.current) {
        setAlumnos(data.alumnos);
        setFaltantes(data.faltantes || null);
      }
    } catch (e) {
      if (consulta === consultaRef.current) {
        setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message);
      }
    } finally {
      if (consulta === consultaRef.current) setCargando(false);
    }
  };

  useEffect(() => {
    cargarAlumnos();
  }, [fechas.desde, fechas.hasta]);

  const sincronizar = async () => {
    setSincronizando(true);
    setError('');
    try {
      // null = faltaban credenciales y se fue a Ajustes
      if (await sincronizarPortal({ navigate })) await cargarAlumnos();
    } catch (e) {
      setError(e.message);
    } finally {
      setSincronizando(false);
    }
  };

  // Descarga aparte solo la asistencia de los meses que faltan del período (p. ej. "1.er semestre"),
  // como el aviso de Auditoría; en el teléfono se le pide al PC
  const descargarFaltantes = async () => {
    setDescargando(true);
    setError('');
    try {
      const cuerpo = { desde: faltantes.desde, hasta: faltantes.hasta, soloFaltantes: true };
      if (await sincronizarPortal({ navigate, cuerpo })) await cargarAlumnos();
    } catch (e) {
      setError(e.message);
    } finally {
      setDescargando(false);
    }
  };

  const cursos = useMemo(() => [...new Set(alumnos.map((a) => a.curso))].sort(), [alumnos]);

  useEffect(() => {
    if (curso) sessionStorage.setItem(CURSO_STORAGE_KEY, curso);
    else sessionStorage.removeItem(CURSO_STORAGE_KEY);
  }, [curso]);

  useEffect(() => {
    try {
      if (filtro !== 'todos') sessionStorage.setItem(FILTRO_STORAGE_KEY, filtro);
      else sessionStorage.removeItem(FILTRO_STORAGE_KEY);
      sessionStorage.setItem(RANGO_STORAGE_KEY, JSON.stringify(rango));
    } catch { /* sin almacenamiento */ }
  }, [filtro, rango]);

  const base = filtro;
  // "Al día" no tiene cantidades: el slider se ve deshabilitado
  const conRango = base !== 'ok';
  // Límites del slider: desde 0 en "Todos" por curso (incluye a los al día) o 1 en los demás, hasta la mayor
  // cantidad del chip en el curso elegido
  // Al ordenar por cantidad ("Más/Menos primero") los al día no se muestran: parte en 1
  const minimo = base === 'todos' && !orden ? 0 : 1;
  const maximo = useMemo(() => {
    if (!conRango) return 1;
    return Math.max(1, ...alumnos.filter((a) => !curso || a.curso === curso).map((a) => cantidadPara(a, base)));
  }, [alumnos, base, conRango, curso]);
  const desde = Math.min(Math.max(rango.desde, minimo), maximo);
  const hasta = rango.hasta == null ? maximo : Math.min(Math.max(rango.hasta, desde), maximo);
  const rangoCambiado = conRango && (desde > minimo || hasta < maximo);
  // Si se deja la manija en el máximo, sigue al máximo aunque cambien los datos o el curso
  const cambiarRango = (r) => setRango({ desde: r.desde, hasta: r.hasta >= maximo ? null : r.hasta });

  const rutaRetorno = useMemo(() => {
    const retorno = new URLSearchParams();
    if (curso) retorno.set('curso', curso);
    if (filtro !== 'todos') retorno.set('filtro', filtro);
    if (conRango && rango.desde > minimo) retorno.set('min', rango.desde);
    if (conRango && rango.hasta != null) retorno.set('max', rango.hasta);
    if (orden) retorno.set('orden', orden);
    // Siempre lleva el período, para volver al mismo desde la ficha
    retorno.set('periodo', periodo);
    if (periodo === 'personalizado') {
      if (desdeP) retorno.set('desde', desdeP);
      if (hastaP) retorno.set('hasta', hastaP);
    }
    return `/alumnos?${retorno}`;
  }, [curso, filtro, conRango, rango, periodo, desdeP, hastaP, orden]);

  // Se recalcula en cada tecla; no necesita ir al back. Búsqueda + curso: de ahí salen las
  // cantidades de los chips (sin el rango); luego el chip y el rango del slider.
  const buscados = useMemo(() => alumnos.filter((a) =>
    coincide(q, a.rut, a.nombres, a.apellidos, a.curso) && (!curso || a.curso === curso)), [alumnos, q, curso]);
  const conteos = useMemo(() => conteosChips(buscados), [buscados]);
  const lista = useMemo(() => {
    const cantidad = (a) => cantidadPara(a, base);
    return ordenarAlumnos(buscados.filter((a) => (base === 'ok'
      ? estaAlDia(a)
      : cantidad(a) >= desde && cantidad(a) <= hasta)), orden, base);
  }, [buscados, base, desde, hasta, orden]);
  const chips = CHIPS.map((o) => ({ ...o, label: `${o.label} (${conteos[o.id]})` }));
  // Cola de la ficha: la lista completa (no solo la página), en el mismo orden ("3 de 15 ‹ ›")
  const cola = useMemo(() => lista.map((a) => a.rut), [lista]);

  // Página: se guarda en sessionStorage junto con los filtros que la generaron (al volver de la
  // ficha queda igual) y vuelve a 1 si cambia la búsqueda, el curso, el chip, el rango, el orden
  // o el período. La clave usa el estado (no el rango ajustado al máximo, que cambia al cargar).
  const clavePagina = JSON.stringify([q, curso, filtro, rango.desde, rango.hasta, orden, periodo, desdeP, hastaP]);
  const [paginaGuardada, setPaginaGuardada] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(PAGINA_STORAGE_KEY)) || {}; } catch { return {}; }
  });
  const paginaPedida = paginaGuardada.clave === clavePagina ? paginaGuardada.pagina : 1;
  const { items: visibles, pagina, total: totalPaginas } = paginar(lista, paginaPedida, POR_PAGINA);
  const primero = (pagina - 1) * POR_PAGINA + 1;
  const barraRef = useRef(null);
  const cambiarPagina = (nueva) => {
    const guardada = { clave: clavePagina, pagina: nueva };
    try { sessionStorage.setItem(PAGINA_STORAGE_KEY, JSON.stringify(guardada)); } catch { /* sin almacenamiento */ }
    setPaginaGuardada(guardada);
    setReordenes((n) => n + 1);
    // Bajo 900 px, si la barra sobre la lista quedó arriba de la pantalla, vuelve a ella
    // (scroll-margin-top deja el espacio de la barra superior fija)
    volverAlInicioSiHaceFalta(barraRef.current, 60);
  };

  // Con un filtro activo, cada tarjeta muestra solo el dato de ese filtro
  const verInasist = base === 'todos' || base === 'inasist';
  const verAtrasos = base === 'todos' || base === 'atrasos';

  const hayFiltros = q || curso || filtro !== 'todos' || rangoCambiado || periodo !== PERIODO_INICIAL;
  const limpiarTodo = () => {
    setQ('');
    setCurso('');
    setFiltro('todos');
    setRango(RANGO_INICIAL);
    setPeriodo(PERIODO_INICIAL);
  };

  return (
    <>
      <EncabezadoPagina titulo="Alumnos" subtitulo="Busca, filtra y abre la ficha de cada alumno"
        acciones={(
          <button type="button" className="btn ghost" onClick={() => setExportarAbierto(true)}>
            <ArrowDownUp size={16} aria-hidden="true" />Exportar / Importar
          </button>
        )} />
      {/* Tras importar justificaciones cambian los pendientes: se recarga la lista */}
      <ExportarImportarSheet abierto={exportarAbierto} onCerrar={cerrarExportar} onImportado={cargarAlumnos} />

      {error && !cargando && <p className="msg error" role="alert">{error}</p>}
      {/* Sin alumnos todavía ya aparece "Sincronizar ahora" */}
      {faltantes && !cargando && alumnos.length > 0 && (
        // Texto y botón en la misma línea (el botón baja si no cabe)
        <div className="msg aviso en-linea" role="status">
          <p>Falta descargar la asistencia de {describirMeses(faltantes.meses)}: las cantidades de ese período están incompletas.</p>
          <button className="btn" type="button" disabled={descargando}
            title="Descarga solo la asistencia de esos meses (sin atrasos ni asistencia por clase)"
            onClick={descargarFaltantes}>
            <RefreshCw size={16} style={{ verticalAlign: -3, marginRight: 8 }} />
            {descargando ? 'Descargando… puede tardar unos minutos' : `Descargar asistencia de ${describirMeses(faltantes.meses)}`}
          </button>
        </div>
      )}
      <div className="searchbox">
        <Search size={18} />
        <input className="input" type="search" placeholder="RUT, nombre o curso" value={q}
          onChange={(e) => setQ(e.target.value)} aria-label="Buscar alumno" />
      </div>

      {/* En escritorio se ven los chips; en el teléfono, un desplegable (los chips no caben) */}
      <div className="filterbar con-select">
        <Chips opciones={chips} valor={base} onChange={setFiltro} />
        <Desplegable className="filtro-select" valor={filtro} onChange={setFiltro} etiqueta="Filtrar por estado"
          opciones={chips.map((o) => ({ valor: o.id, label: o.label }))} />
        <Desplegable className="curso" valor={curso} onChange={setCurso} disabled={!cursos.length} etiqueta="Filtrar por curso"
          opciones={[{ valor: '', label: 'Todos los cursos' }, ...cursos.map((c) => ({ valor: c, label: c }))]} />
        <Desplegable className="periodo" valor={periodo} onChange={setPeriodo} etiqueta="Período"
          opciones={periodosAlumnos().map((o) => ({ valor: o.id, label: o.label }))} />
      </div>
      {periodo === 'personalizado' && (
        <SelectorRango className="audit-custom-dates" desde={desdeP} hasta={hastaP} etiquetas={['Fecha desde', 'Fecha hasta']}
          onChange={(r) => { setDesdeP(r.desde); setHastaP(r.hasta); }} />
      )}

      {/* Barra sobre la lista: conteo y período (+ limpiar) · cantidad (slider) · orden. Bajo 900 px
          el conteo va en su fila y debajo el slider junto al orden. "Al día" no tiene cantidades:
          slider y orden en gris */}
      <div className="alumnos-barra" ref={barraRef}>
        <div className="alumnos-barra-conteo">
          <span className="muted">
            {plural(lista.length, 'alumno')}
            {fechas.desde && fechas.hasta
              && ` · ${{ todos: orden ? 'con pendientes ' : '', ok: 'sin nada pendiente ', obs: 'observaciones ' }[base] ?? 'pendientes '}del ${fechaCorta(fechas.desde)} al ${fechaCorta(fechas.hasta)}`}
          </span>
          {hayFiltros && <button className="linkbtn" type="button" onClick={limpiarTodo}><X size={14} /> Limpiar filtros</button>}
        </div>
        {alumnos.length > 0 && (
          <div className="alumnos-barra-rango">
            {conRango ? (
              <RangoSlider compacto min={minimo} max={maximo} desde={desde} hasta={hasta} onChange={cambiarRango}
                etiqueta="Cantidad" unidad={UNIDAD_RANGO[base][hasta === 1 ? 0 : 1]} />
            ) : (
              <RangoSlider compacto deshabilitado min={0} max={0} desde={0} hasta={0} onChange={() => {}}
                etiqueta="Cantidad" unidad="pendientes" titulo="Al día: sin pendientes en el período" />
            )}
          </div>
        )}
        <div className="alumnos-barra-acciones">
          <BotonOrden opciones={opcionesOrden(base)} valor={base === 'ok' ? '' : orden} onChange={cambiarOrden}
            deshabilitado={base === 'ok'} titulo={base === 'ok' ? 'Al día: no hay cantidades que ordenar' : undefined} />
        </div>
      </div>

      {lista.length === 0
        ? cargando
          ? <EmptyState texto="Cargando alumnos…" />
          : !alumnos.length
            ? (
              <section className="card" role="status">
                <h2>Aún no hay alumnos</h2>
                <p className="muted" style={{ margin: '8px 0 14px' }}>
                  Sincroniza el portal para cargar los cursos y alumnos.
                </p>
                <button className="btn" type="button" onClick={sincronizar} disabled={sincronizando}
                  title="Sincronización completa: asistencia del mes anterior y el actual, atrasos y asistencia por clase de hoy, de todos los cursos">
                  <RefreshCw size={16} style={{ verticalAlign: -3, marginRight: 8 }} />
                  {sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'}
                </button>
              </section>
            )
            : error
              ? <EmptyState texto={error} filas={3} />
              : <SinResultados base={base} buscando={Boolean(q || curso || rangoCambiado)} onLimpiar={limpiarTodo} />
        : <>
          <ListaEstable clave={`${clavePagina}|${lista.length}`} activa={totalPaginas > 1}>
          <div key={reordenes}
            className={`list cols alumnos-lista${reordenes ? ' reordenada' : ''}`}>{visibles.map((a) => (
            <Link key={a.rut}
              to={`/alumnos/${encodeURIComponent(a.rut)}${VISTA_POR_FILTRO[base] ? `?vista=${VISTA_POR_FILTRO[base]}` : ''}`}
              state={{ returnTo: rutaRetorno, cola }}
              className="item alumno">
              <div><b>{a.nombres} {a.apellidos}</b><span className="muted">{a.curso} · {formatearRut(a.rut)}</span></div>
              <div className="tags">
                {/* Rojo con 3 o más (el detalle va en el tooltip) */}
                {verInasist && a.pendientes > 0 && (
                  <span className={`tag ${a.pendientes >= 3 ? 'bad' : 'warn'}`}
                    title={`Inasistencias sin justificar${a.pendientes >= 3 ? ': 3 o más' : ''}`}>
                    <CalendarX size={13} aria-hidden />{plural(a.pendientes, 'inasistencia')}
                  </span>
                )}
                {verAtrasos && a.atrasos > 0 && (
                  <span className={`tag ${a.atrasos >= 3 ? 'bad' : 'warn'}`}
                    title={`Atrasos sin justificar${a.atrasos >= 3 ? ': 3 o más (reincidente)' : ''}`}>
                    <Clock size={13} aria-hidden />{plural(a.atrasos, 'atraso')}
                  </span>
                )}
                {base === 'obs' && a.observaciones > 0 && (
                  <span className={`tag ${a.observacionesNegativas >= 3 ? 'bad' : 'warn'}`}
                    title={`${plural(a.observacionesNegativas || 0, 'anotación negativa', 'anotaciones negativas')} en el período`}>
                    <MessageSquareText size={13} aria-hidden />{plural(a.observaciones, 'observación', 'observaciones')}
                  </span>
                )}
                {base !== 'obs' && estaAlDia(a) && <span className="tag ok">Al día</span>}
              </div>
            </Link>))}</div>
          </ListaEstable>
          {totalPaginas > 1 && (
            <div className="alertas-pie">
              <span className="muted">{primero}–{primero + visibles.length - 1} de {lista.length}</span>
              <Paginacion pagina={pagina} total={totalPaginas} onCambiar={cambiarPagina} etiqueta="Páginas de alumnos" />
            </div>
          )}
        </>}
    </>
  );
}
