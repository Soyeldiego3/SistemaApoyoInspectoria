import {
  useCallback, useEffect, useRef, useState,
} from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays, ChevronDown, ChevronLeft, ChevronRight, FileDown, FileText, Printer,
} from 'lucide-react';
import NumberFlow from '@number-flow/react';
import BarsChart from '../components/graficos/BarsChart.jsx';
import DonutChart from '../components/graficos/DonutChart.jsx';
import CalendarioInasistencias from '../components/calendario/CalendarioInasistencias.jsx';
import Desplegable from '../components/ui/Desplegable.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import InasistenciasDiaSheet from '../components/graficos/InasistenciasDiaSheet.jsx';
import Segmented from '../components/ui/Segmented.jsx';
import VistaPreviaArchivo from '../components/ui/VistaPreviaArchivo.jsx';
import InformeImpresion, { ContenidoInforme } from '../components/graficos/InformeMensual.jsx';
import CalendarioImpresion, { HojaCalendario } from '../components/graficos/CalendarioImpresion.jsx';
import MenuAcciones from '../components/ui/MenuAcciones.jsx';
import {
  getCalendarioImpresion, getCalendarioPdf, getCursos, getDatosInformeMensual, getGraficos, getInformeMensual,
} from '../servicios/api.js';
import { useAvisos } from '../contextos/avisos.jsx';
import { descargar } from '../servicios/descargas.js';
import { useTema } from '../contextos/tema.jsx';
import { fechaLocal } from '../utilidades/fechas.js';
import { semestresDe } from '../utilidades/periodos.js';
import { useSemestres } from '../hooks/feriados.js';

const CURSO_STORAGE_KEY = 'inspectoria.graficos.curso';
const ESCALA_STORAGE_KEY = 'inspectoria.graficos.escala';
const DESPLAZAMIENTO_STORAGE_KEY = 'inspectoria.graficos.desplazamiento';
const TOP_STORAGE_KEY = 'inspectoria.graficos.top';
const JUSTIFICACION_STORAGE_KEY = 'inspectoria.graficos.justificacion';
// "Justificados vs sin justificar": las dos categorías que se alternan con las flechas (como el Top 5)
const JUSTIFICACION = {
  inasistencias: { titulo: 'Inasistencias: justificadas vs sin justificar', justificados: 'Justificadas', centro: 'justificadas', vacio: 'Sin inasistencias en el período.', orden: 1 },
  atrasos: { titulo: 'Atrasos: justificados vs sin justificar', justificados: 'Justificados', centro: 'justificados', vacio: 'Sin atrasos en el período.', orden: 2 },
};
// Los dos rankings que se alternan con las flechas en la misma tarjeta
const TOPS = {
  atrasos: { titulo: 'Más atrasos sin justificar', campo: 'atrasos', datos: 'topAtrasos', color: 'var(--graf-2)', tag: 'warn', vista: 'atrasos', vacio: 'Sin atrasos sin justificar en el período.' },
  inasistencias: { titulo: 'Más inasistencias sin justificar', campo: 'inasistencias', datos: 'topInasistencias', color: 'var(--graf-3)', tag: 'bad', vista: 'inasistencias', vacio: 'Sin inasistencias sin justificar en el período.' },
};
const ESCALAS = [
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mes' },
  { id: 'semestre', label: 'Semestre' },
  { id: 'anio', label: 'Año' },
];
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const ETIQUETA_DESPLAZAR = {
  semana: ['Semana anterior', 'Semana siguiente'],
  mes: ['Mes anterior', 'Mes siguiente'],
  semestre: ['Semestre anterior', 'Semestre siguiente'],
  anio: ['Año anterior', 'Año siguiente'],
};

// Lee/guarda en sessionStorage sin romper la página si el navegador no lo permite
const leerSesion = (clave) => {
  try { return sessionStorage.getItem(clave); } catch { return null; }
};
const guardarSesion = (clave, valor) => {
  try { sessionStorage.setItem(clave, String(valor)); } catch { /* sin almacenamiento: solo se pierde al volver */ }
};

// "2026-11-03" -> "03-11"
const fechaCorta = (fecha) => (fecha ? `${fecha.slice(8, 10)}-${fecha.slice(5, 7)}` : '');
const textoPeriodo = (rango) => (rango?.desde ? `${fechaCorta(rango.desde)} a ${fechaCorta(rango.hasta)}` : 'sin datos');

// Semana (lunes a domingo), mes completo, semestre (Ajustes → Año escolar) o año escolar (marzo a
// diciembre); desplazamiento 0 = actual, -1 = anterior, etc.
function rangoDe(escala, desplazamiento) {
  const hoy = new Date();
  if (escala === 'semestre') {
    // Semestre actual: el 2.º desde que empieza; en las vacaciones de invierno, el 1.º; en enero y
    // febrero, el 2.º del año anterior. Cada paso es un semestre (cruza de año).
    const iso = fechaLocal(hoy);
    const [primero, segundo] = semestresDe(hoy.getFullYear());
    let actual = hoy.getFullYear() * 2 + 1; // índice: año·2 + (número − 1)
    if (iso < segundo.desde) actual -= 1;
    if (iso < primero.desde) actual -= 1;
    const indice = actual + desplazamiento;
    const anio = Math.floor(indice / 2);
    const numero = (indice % 2) + 1;
    const semestre = semestresDe(anio)[numero - 1];
    return { desde: semestre.desde, hasta: semestre.hasta, etiqueta: `${numero === 1 ? '1.er' : '2.º'} semestre ${anio}` };
  }
  if (escala === 'anio') {
    const anio = hoy.getFullYear() + desplazamiento;
    return { desde: `${anio}-03-01`, hasta: `${anio}-12-31`, etiqueta: `Año escolar ${anio}` };
  }
  if (escala === 'semana') {
    const lunes = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    lunes.setDate(lunes.getDate() - (hoy.getDay() === 0 ? 6 : hoy.getDay() - 1) + desplazamiento * 7);
    const domingo = new Date(lunes);
    domingo.setDate(lunes.getDate() + 6);
    const desde = fechaLocal(lunes);
    const hasta = fechaLocal(domingo);
    return { desde, hasta, etiqueta: `Semana del ${fechaCorta(desde)} al ${fechaCorta(hasta)}` };
  }
  const inicio = new Date(hoy.getFullYear(), hoy.getMonth() + desplazamiento, 1);
  const fin = new Date(inicio.getFullYear(), inicio.getMonth() + 1, 0);
  const mes = inicio.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
  return { desde: fechaLocal(inicio), hasta: fechaLocal(fin), etiqueta: mes.charAt(0).toUpperCase() + mes.slice(1) };
}

// Gráficos de los datos sincronizados, filtrables por semana o mes y por curso
export default function Charts() {
  const { colores } = useTema();
  // Escala y período se recuerdan en la sesión: al volver desde la ficha de un alumno se ve lo mismo
  const [escala, setEscala] = useState(() => (
    ESCALAS.some((e) => e.id === leerSesion(ESCALA_STORAGE_KEY)) ? leerSesion(ESCALA_STORAGE_KEY) : 'mes'
  ));
  const [desplazamiento, setDesplazamiento] = useState(() => {
    const guardado = Number(leerSesion(DESPLAZAMIENTO_STORAGE_KEY));
    return Number.isInteger(guardado) && guardado <= 0 ? guardado : 0;
  });
  // Semestres de este año y del que se ve (Ajustes → Año escolar): al llegar, se recalcula el rango
  useSemestres();
  const rango = rangoDe(escala, desplazamiento);
  useSemestres(Number(rango.desde.slice(0, 4)));

  useEffect(() => {
    guardarSesion(ESCALA_STORAGE_KEY, escala);
    guardarSesion(DESPLAZAMIENTO_STORAGE_KEY, desplazamiento);
  }, [escala, desplazamiento]);
  const [curso, setCurso] = useState(() => sessionStorage.getItem(CURSO_STORAGE_KEY) || '');
  const [cursos, setCursos] = useState([]);
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  // Día elegido en el calendario: abre el panel con los alumnos inasistentes
  const [diaElegido, setDiaElegido] = useState(null);
  const cerrarDia = useCallback(() => setDiaElegido(null), []);
  // Ranking visible en la tarjeta Top 5 (se recuerda al volver desde la ficha de un alumno)
  const [topTipo, setTopTipo] = useState(() => (TOPS[leerSesion(TOP_STORAGE_KEY)] ? leerSesion(TOP_STORAGE_KEY) : 'atrasos'));
  useEffect(() => { guardarSesion(TOP_STORAGE_KEY, topTipo); }, [topTipo]);
  const alternarTop = () => setTopTipo((t) => (t === 'atrasos' ? 'inasistencias' : 'atrasos'));
  // Categoría visible en "justificados vs sin justificar" (también se recuerda en la sesión)
  const [tipoJustificacion, setTipoJustificacion] = useState(() => (
    JUSTIFICACION[leerSesion(JUSTIFICACION_STORAGE_KEY)] ? leerSesion(JUSTIFICACION_STORAGE_KEY) : 'inasistencias'
  ));
  useEffect(() => { guardarSesion(JUSTIFICACION_STORAGE_KEY, tipoJustificacion); }, [tipoJustificacion]);
  const alternarJustificacion = () => setTipoJustificacion((t) => (t === 'inasistencias' ? 'atrasos' : 'inasistencias'));

  useEffect(() => {
    getCursos()
      .then((data) => setCursos(data.cursos.map((c) => c.curso)))
      .catch(() => setCursos([]));
  }, []);

  useEffect(() => {
    if (curso) sessionStorage.setItem(CURSO_STORAGE_KEY, curso);
    else sessionStorage.removeItem(CURSO_STORAGE_KEY);

    let activo = true;
    setCargando(true);
    setError('');
    getGraficos({ curso, desde: rango.desde, hasta: rango.hasta })
      .then((data) => { if (activo) setDatos(data); })
      .catch((e) => {
        if (activo) setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : (e.message || 'No se pudieron cargar los gráficos.'));
      })
      .finally(() => { if (activo) setCargando(false); });
    return () => { activo = false; };
  }, [curso, rango.desde, rango.hasta]);

  // Informe mensual para la dirección, del mes que se ve. La vista previa es la hoja en HTML
  // (InformeMensual.jsx, como la ficha del alumno), con "PDF" e "Imprimir". Parte con el curso del
  // filtro y en la vista previa se puede cambiar de curso (sin tocar el filtro de la página).
  // Si se cierra o se pide otro curso antes de que lleguen los datos, esa respuesta se descarta.
  const avisar = useAvisos();
  const [informe, setInforme] = useState(null); // { mes, etiqueta, curso, subtitulo, nombre, datos?, error? }
  const [descargandoInforme, setDescargandoInforme] = useState(false);
  const pedidoInforme = useRef(0);
  // mes y etiqueta: los del mes con que se abrió la vista previa (no cambian al cambiar de curso)
  const cargarInforme = async (cursoInforme, mes = rango.desde.slice(0, 7), etiqueta = rango.etiqueta) => {
    pedidoInforme.current += 1;
    const actual = pedidoInforme.current;
    const base = {
      mes,
      etiqueta,
      curso: cursoInforme,
      subtitulo: `${etiqueta} · ${cursoInforme || 'Todos los cursos'}`,
      nombre: `Informe mensual ${etiqueta}${cursoInforme ? ` ${cursoInforme}` : ''}.pdf`,
    };
    setInforme(base);
    try {
      const datos = await getDatosInformeMensual({ mes, curso: cursoInforme });
      if (actual === pedidoInforme.current) setInforme({ ...base, datos });
    } catch (e) {
      if (actual === pedidoInforme.current) {
        setInforme({ ...base, error: e instanceof TypeError ? 'No hay conexión con el servidor local.' : (e.message || 'No se pudo preparar el informe.') });
      }
    }
  };
  const abrirInforme = () => cargarInforme(curso);
  const cambiarCursoInforme = (nuevo) => cargarInforme(nuevo, informe.mes, informe.etiqueta);
  const cerrarInforme = useCallback(() => { pedidoInforme.current += 1; setInforme(null); }, []);
  const descargarInforme = async () => {
    setDescargandoInforme(true);
    try {
      const { blob } = await getInformeMensual({ mes: informe.mes, curso: informe.curso });
      descargar(blob, informe.nombre);
    } catch (e) {
      avisar({ tipo: 'error', texto: e.message || 'No se pudo descargar el informe en PDF.' });
    } finally {
      setDescargandoInforme(false);
    }
  };

  // Imprimir el calendario o el informe de inasistencias del período que se ve (semana o mes) y del
  // curso del filtro (CalendarioImpresion.jsx), con "PDF" e "Imprimir". En la vista previa se cambia
  // de uno a otro; si se cierra o se cambia antes de que lleguen los datos, esa respuesta se descarta.
  const [impresion, setImpresion] = useState(null); // { vista, desde, hasta, etiqueta, curso, nombre, datos?, error? }
  const [descargandoImpresion, setDescargandoImpresion] = useState(false);
  const pedidoImpresion = useRef(0);
  const cargarImpresion = async (vista, periodo) => {
    pedidoImpresion.current += 1;
    const actual = pedidoImpresion.current;
    const {
      desde, hasta, etiqueta, curso: cursoImpresion,
    } = periodo;
    const base = {
      vista,
      desde,
      hasta,
      etiqueta,
      curso: cursoImpresion,
      nombre: `${vista === 'informe' ? 'Informe' : 'Calendario'} de inasistencias ${etiqueta}${cursoImpresion ? ` ${cursoImpresion}` : ''}.pdf`,
    };
    setImpresion(base);
    try {
      const datosImpresion = await getCalendarioImpresion({
        desde, hasta, curso: cursoImpresion, vista,
      });
      if (actual === pedidoImpresion.current) setImpresion({ ...base, datos: datosImpresion });
    } catch (e) {
      if (actual === pedidoImpresion.current) {
        setImpresion({ ...base, error: e instanceof TypeError ? 'No hay conexión con el servidor local.' : (e.message || 'No se pudo preparar el documento.') });
      }
    }
  };
  const abrirImpresion = (vista) => cargarImpresion(vista, {
    desde: rango.desde, hasta: rango.hasta, etiqueta: rango.etiqueta, curso,
  });
  const cambiarVistaImpresion = (vista) => cargarImpresion(vista, impresion);
  const cerrarImpresion = useCallback(() => { pedidoImpresion.current += 1; setImpresion(null); }, []);
  const descargarImpresion = async () => {
    setDescargandoImpresion(true);
    try {
      const { blob } = await getCalendarioPdf({
        desde: impresion.desde, hasta: impresion.hasta, curso: impresion.curso, vista: impresion.vista,
      });
      descargar(blob, impresion.nombre);
    } catch (e) {
      avisar({ tipo: 'error', texto: e.message || 'No se pudo descargar el PDF.' });
    } finally {
      setDescargandoImpresion(false);
    }
  };

  // Clic en una barra de curso: filtra por ese curso; otro clic en el mismo vuelve a "Todos"
  const elegirCurso = (c) => setCurso((actual) => (actual === c ? '' : c));

  const cambiarEscala = (nueva) => {
    setEscala(nueva);
    setDesplazamiento(0);
  };
  // No se avanza al futuro ni se retrocede antes del dato más antiguo de la base
  const puedeRetroceder = Boolean(datos?.disponible?.desde) && rango.desde > datos.disponible.desde;
  const puedeAvanzar = desplazamiento < 0;

  const sinDatos = !cargando && !error && datos && !datos.periodo.asistencia.desde && !datos.periodo.atrasos.desde;
  const configJustificacion = JUSTIFICACION[tipoJustificacion];
  const { justificados = 0, sinJustificar = 0 } = datos?.justificacion?.[tipoJustificacion] || {};
  const totalJustificacion = justificados + sinJustificar;
  const torta = totalJustificacion
    ? [
      { name: configJustificacion.justificados, value: justificados, color: colores.ok },
      { name: 'Sin justificar', value: sinJustificar, color: colores.bad },
    ]
    : [];
  const pctJustificados = totalJustificacion ? Math.round((justificados / totalJustificacion) * 100) : 0;
  const configTop = TOPS[topTipo];
  const top = datos?.[configTop.datos] || [];
  const maxTop = top[0]?.[configTop.campo] || 1;
  const porAlumno = datos?.asistenciaPorAlumno || [];
  // Escalas Año y Semestre: total de inasistencias de cada mes del período (el año escolar va de marzo
  // a diciembre, igual que rangoDe; un semestre, sus meses)
  const porMesVisible = escala === 'anio' || escala === 'semestre';
  const primerMes = Number(rango.desde.slice(5, 7));
  const porMes = MESES.slice(primerMes - 1, Number(rango.hasta.slice(5, 7))).map((mes, i) => ({
    mes,
    inasistencias: (datos?.inasistenciasPorDia || [])
      .filter((d) => Number(d.fecha.slice(5, 7)) === primerMes + i)
      .reduce((suma, d) => suma + d.inasistencias, 0),
  }));

  return (
    <div className="dash">
      <EncabezadoPagina titulo="Gráficos"
        subtitulo={datos
          ? `Asistencia: ${textoPeriodo(datos.periodo.asistencia)} · Atrasos: ${textoPeriodo(datos.periodo.atrasos)}`
          : 'Cómo va la asistencia por período y por curso'}
        acciones={escala === 'mes' && (
          // El informe necesita asistencia descargada de ese mes
          <button type="button" className="btn ghost" onClick={abrirInforme}
            disabled={cargando || !datos?.periodo?.asistencia?.desde}
            title={`Informe en PDF de ${rango.etiqueta} (${curso || 'todos los cursos'}) para la dirección`}>
            <FileText size={16} aria-hidden="true" /> Informe mensual
          </button>
        )} />

      {/* Barra de herramientas: escala, período (‹ ›) y curso, en una fila en el PC */}
      <section className="card graficos-herramientas" aria-label="Período y curso">
        <Segmented opciones={ESCALAS} valor={escala} onChange={cambiarEscala} />
        <div className="graficos-periodo">
          <button type="button" className="iconbtn audit-sync" onClick={() => setDesplazamiento((d) => d - 1)}
            disabled={!puedeRetroceder || cargando} aria-label={ETIQUETA_DESPLAZAR[escala][0]}>
            <ChevronLeft size={20} />
          </button>
          <b>{rango.etiqueta}</b>
          <button type="button" className="iconbtn audit-sync" onClick={() => setDesplazamiento((d) => d + 1)}
            disabled={!puedeAvanzar || cargando} aria-label={ETIQUETA_DESPLAZAR[escala][1]}>
            <ChevronRight size={20} />
          </button>
        </div>
        <Desplegable className="curso" valor={curso} onChange={setCurso} disabled={!cursos.length} etiqueta="Filtrar por curso"
          opciones={[{ valor: '', label: 'Todos los cursos' }, ...cursos.map((c) => ({ valor: c, label: c }))]} />
      </section>

      {error && <p className="msg error" role="alert">{error}</p>}

      {sinDatos ? (
        <section className="card" role="status">
          <h2>No hay datos para este período</h2>
          <p className="muted" style={{ marginTop: 8 }}>Prueba otro período o sincroniza con el botón de la barra superior.</p>
        </section>
      ) : (
        <div className="charts">
          <section className="card">
            <h2>Asistencia por curso</h2>
            <p className="muted" style={{ marginBottom: 8 }}>% de registros presentes · toca un curso para filtrar</p>
            <BarsChart data={datos?.asistenciaPorCurso || []} dataKey="asistencia" ejeX="curso" horizontal valores sufijo="%" color="graf-1"
              resaltado={curso} onElegir={elegirCurso} />
          </section>
          <section className="card">
            <h2>Atrasos por curso</h2>
            <p className="muted" style={{ marginBottom: 8 }}>Cantidad en el período · toca un curso para filtrar</p>
            <BarsChart data={datos?.atrasosPorCurso || []} dataKey="atrasos" ejeX="curso" horizontal valores color="graf-2"
              resaltado={curso} onElegir={elegirCurso} />
          </section>
          {/* Inasistencias o atrasos (flechas, como el Top 5), con el % justificado al centro */}
          <section className="card">
            <div className="row">
              <button type="button" className="iconbtn audit-sync" onClick={alternarJustificacion} aria-label="Ver la otra categoría">
                <ChevronLeft size={20} />
              </button>
              <h2>{configJustificacion.titulo}</h2>
              <button type="button" className="iconbtn audit-sync" onClick={alternarJustificacion} aria-label="Ver la otra categoría">
                <ChevronRight size={20} />
              </button>
            </div>
            <p className="muted" style={{ margin: '6px 0 8px' }}>
              <NumberFlow value={totalJustificacion} /> en el período · <NumberFlow value={configJustificacion.orden} /> de 2
            </p>
            {torta.length || cargando ? (
              <DonutChart data={torta} porcentajes
                centro={totalJustificacion ? { valor: `${pctJustificados}%`, etiqueta: configJustificacion.centro } : null} />
            ) : (
              <p className="muted">{configJustificacion.vacio}</p>
            )}
          </section>
          {porMesVisible ? (
            <section className="card grafico-ancho">
              <h2>Inasistencias por mes</h2>
              <p className="muted" style={{ marginBottom: 8 }}>
                Total de cada mes {escala === 'semestre' ? 'del semestre' : 'del año escolar'}
              </p>
              <BarsChart data={porMes} dataKey="inasistencias" ejeX="mes" valores color="graf-3" />
            </section>
          ) : (
            <section className="card grafico-ancho">
              <div className="card-cab grafico-cab">
                <div>
                  <h2>Inasistencias día a día</h2>
                  <p className="muted">Cada día muestra su fecha (arriba) y la cantidad de inasistencias (abajo)</p>
                </div>
                {/* Se elige qué imprimir: la grilla del período o el informe con los alumnos */}
                {datos?.periodo?.asistencia?.desde && (
                  <MenuAcciones etiqueta="Imprimir el calendario o el informe del período"
                    boton={<span className="linkbtn"><Printer size={14} aria-hidden="true" /> Imprimir <ChevronDown size={14} aria-hidden="true" /></span>}
                    opciones={[
                      { id: 'calendario', label: 'Calendario', Icono: CalendarDays, onClick: () => abrirImpresion('calendario') },
                      { id: 'informe', label: 'Informe del período', Icono: FileText, onClick: () => abrirImpresion('informe') },
                    ]} />
                )}
              </div>
              <CalendarioInasistencias desde={rango.desde} hasta={rango.hasta} dias={datos?.inasistenciasPorDia || []} onElegirDia={setDiaElegido} />
            </section>
          )}
          <section className="card">
            <h2>Inasistencias por día de la semana</h2>
            <p className="muted" style={{ marginBottom: 8 }}>Total en el período</p>
            <BarsChart data={datos?.inasistenciasPorDiaSemana || []} dataKey="inasistencias" ejeX="dia" valores color="graf-3" />
          </section>
          {/* Se estira al alto de la fila (lo define el Top 5 de al lado); la lista llena el resto con scroll */}
          <section className="card grafico-ancho" style={{ display: 'flex', flexDirection: 'column' }}>
            <h2>Asistencia por alumno</h2>
            {!curso ? (
              <p className="muted" style={{ marginTop: 8 }}>Elige un curso en el selector o toca una barra de curso para ver la asistencia de cada alumno.</p>
            ) : (
              <>
                <p className="muted" style={{ marginBottom: 8 }}>{curso} · % de registros presentes, de menor a mayor</p>
                {porAlumno.length ? (
                  // Lista en posición absoluta: no aporta alto a la fila, solo ocupa el espacio que queda
                  <div style={{ flex: 1, position: 'relative', minHeight: 300 }}>
                    <div className="list" style={{ position: 'absolute', inset: 0, overflowY: 'auto', overscrollBehavior: 'contain', alignContent: 'start' }}>
                      {porAlumno.map((a) => (
                        <Link key={a.rut} to={`/alumnos/${encodeURIComponent(a.rut)}?vista=inasistencias`}
                          state={{ returnTo: '/graficos', returnLabel: 'Gráficos' }} className="item" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 6, background: 'var(--card-2)' }}>
                          <div className="row">
                            <b>{a.nombres} {a.apellidos}</b>
                            {/* 85 %: mínimo de asistencia para la promoción */}
                            <span className={`tag ${a.asistencia < 85 ? 'bad' : 'ok'}`}>
                              <NumberFlow value={a.asistencia} suffix="%" locales="en-US" format={{ maximumFractionDigits: 1 }} />
                            </span>
                          </div>
                          <div className="bar"><i style={{ width: `${a.asistencia}%`, background: 'var(--graf-1)' }} /></div>
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="muted">{cargando ? 'Cargando…' : 'Sin registros de asistencia en el período.'}</p>
                )}
              </>
            )}
          </section>
          <section className="card">
            <div className="row">
              <button type="button" className="iconbtn audit-sync" onClick={alternarTop} aria-label="Ver el otro ranking">
                <ChevronLeft size={20} />
              </button>
              <h2>{configTop.titulo}</h2>
              <button type="button" className="iconbtn audit-sync" onClick={alternarTop} aria-label="Ver el otro ranking">
                <ChevronRight size={20} />
              </button>
            </div>
            <p className="muted" style={{ margin: '6px 0 8px' }}>
              Top <NumberFlow value={top.length || 5} /> alumnos · <NumberFlow value={topTipo === 'atrasos' ? 1 : 2} /> de 2
            </p>
            {top.length ? (
              <div className="list">
                {top.map((a) => (
                  <Link key={a.rut} to={`/alumnos/${encodeURIComponent(a.rut)}?vista=${configTop.vista}`}
                    state={{ returnTo: '/graficos', returnLabel: 'Gráficos' }} className="item" style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 6, background: 'var(--card-2)' }}>
                    <div className="row">
                      <span><b>{a.nombres} {a.apellidos}</b><span className="muted">{a.curso}</span></span>
                      <span className={`tag ${configTop.tag}`}><NumberFlow value={a[configTop.campo]} /></span>
                    </div>
                    <div className="bar"><i style={{ width: `${a[configTop.campo] / maxTop * 100}%`, background: configTop.color }} /></div>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="muted">{cargando ? 'Cargando…' : configTop.vacio}</p>
            )}
          </section>
        </div>
      )}

      <InasistenciasDiaSheet fecha={diaElegido} curso={curso} onCerrar={cerrarDia} />

      {/* Igual que la ficha del alumno: al imprimir se oculta la vista previa y sale solo InformeImpresion */}
      <VistaPreviaArchivo abierta={Boolean(informe)} titulo="Informe mensual" subtitulo={informe?.subtitulo}
        cargando={Boolean(informe) && !informe.datos && !informe.error} textoCargando="Preparando el informe…"
        error={informe?.error} onCerrar={cerrarInforme}
        acciones={(
          <>
            {/* Curso del informe (a la izquierda del pie); no cambia el filtro de la página */}
            <Desplegable className="vista-previa-curso" valor={informe?.curso ?? ''} onChange={cambiarCursoInforme}
              disabled={!cursos.length} etiqueta="Curso del informe"
              opciones={[{ valor: '', label: 'Todos los cursos' }, ...cursos.map((c) => ({ valor: c, label: c }))]} />
            <button type="button" className="btn ghost" onClick={descargarInforme} disabled={!informe?.datos || descargandoInforme}
              title="Descargar el informe en PDF">
              <FileDown size={16} aria-hidden="true" /> {descargandoInforme ? 'Descargando…' : 'PDF'}
            </button>
            <button type="button" className="btn" onClick={() => window.print()} disabled={!informe?.datos}>
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        )}>
        {informe?.datos && (
          <div className="ficha-papel">
            <ContenidoInforme informe={informe.datos} />
          </div>
        )}
      </VistaPreviaArchivo>

      <InformeImpresion informe={informe?.datos} />

      {/* Calendario o informe del período: mismo esquema (hoja blanca, PDF e Imprimir) */}
      <VistaPreviaArchivo abierta={Boolean(impresion)}
        titulo={impresion?.vista === 'informe' ? 'Informe de inasistencias' : 'Calendario de inasistencias'}
        subtitulo={impresion ? `${impresion.etiqueta} · ${impresion.curso || 'Todos los cursos'}` : undefined}
        cargando={Boolean(impresion) && !impresion.datos && !impresion.error} textoCargando="Preparando el documento…"
        error={impresion?.error} onCerrar={cerrarImpresion}
        acciones={(
          <>
            {/* Qué imprimir (a la izquierda del pie) */}
            <Desplegable className="vista-previa-curso" valor={impresion?.vista ?? 'calendario'} onChange={cambiarVistaImpresion}
              etiqueta="Documento a imprimir"
              opciones={[{ valor: 'calendario', label: 'Calendario' }, { valor: 'informe', label: 'Informe del período' }]} />
            <button type="button" className="btn ghost" onClick={descargarImpresion} disabled={!impresion?.datos || descargandoImpresion}
              title="Descargar en PDF">
              <FileDown size={16} aria-hidden="true" /> {descargandoImpresion ? 'Descargando…' : 'PDF'}
            </button>
            <button type="button" className="btn" onClick={() => window.print()} disabled={!impresion?.datos}>
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
          </>
        )}>
        {impresion?.datos && (
          <div className="ficha-papel">
            <HojaCalendario datos={impresion.datos} />
          </div>
        )}
      </VistaPreviaArchivo>

      <CalendarioImpresion datos={impresion?.datos} />
    </div>
  );
}
