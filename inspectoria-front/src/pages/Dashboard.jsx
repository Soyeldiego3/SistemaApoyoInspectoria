import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight, CalendarPlus, ClipboardCheck, FileCheck2, User,
} from 'lucide-react';
import CitarApoderado from '../components/casos/CitarApoderado.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import TarjetaKpi from '../components/ui/TarjetaKpi.jsx';
import MiniBarras from '../components/graficos/MiniBarras.jsx';
import MiniLinea from '../components/graficos/MiniLinea.jsx';
import BarraSegmentada from '../components/graficos/BarraSegmentada.jsx';
import TablaGestion from '../components/ui/TablaGestion.jsx';
import {
  getAgendaCasos, getAuditoriaPrioridad, getCasos, getDashboard, getRiesgoAsistencia,
} from '../servicios/api.js';
import {
  AVISO_SIN_ALUMNO, ETIQUETA_SIN_ALUMNO, enDias, etiquetaDia, propuestaSegunFaltas, textoReincide,
} from '../logica/casos.js';
import { diaConMes, fechaCorta } from '../utilidades/fechas.js';
import { filasQueCaben } from '../utilidades/filasAuto.js';
import { useEscritorio } from '../hooks/pantalla.js';
import { useSemestres } from '../hooks/feriados.js';
import { memoriaAuditar } from '../logica/filtrosAuditar.js';
import { numeroSemestre, rangoPeriodo, semestreActual } from '../utilidades/periodos.js';
import { formatearRut, plural, textoRecuperar } from '../utilidades/texto.js';

// Inicio como bandeja de trabajo: cómo va el día, a quién atender, qué falta justificar este mes
// y los indicadores del proyecto (TSE, TADR con detectados y atendidos, RTO). La sincronización está en la sub-barra.

const NIVELES = {
  alta: { label: 'Alta', clase: 'bad', orden: 0 },
  media: { label: 'Media', clase: 'warn', orden: 1 },
  baja: { label: 'Baja', clase: '', orden: 2 },
};
const RETORNO = { returnTo: '/', returnLabel: 'Inicio' };
// Estado para abrir la ficha con la cola de la tabla ("3 de 15 ‹ ›" en la ficha)
const conCola = (ordenadas) => ({ ...RETORNO, cola: ordenadas.map((a) => a.rut) });
const fichaDe = (rut, consulta = '') => `/alumnos/${encodeURIComponent(rut)}${consulta}`;
const sinJustificar = (a) => a.componentes.inasistenciasSinJustificar + a.componentes.atrasosSinJustificar;
const valores = (lista, campo) => (lista || []).map((f) => f[campo]).filter((v) => v != null);
const MAX_CITAS = 5;
const MAX_REINCIDEN = 3;
const MAX_RIESGO = 5;
// KPI TADR: alumnos con 3+ atrasos sin justificar este mes (misma regla que Alumnos → Atrasos
// pendientes desde 3, y que la pestaña "Reincidentes" de Requiere atención)
const DETALLE_TADR = 'Detectados: alumnos con 3 o más atrasos sin justificar este mes que el sistema marcó como '
  + 'reincidentes (meta 100 %). Con caso o citación: de ellos, cuántos ya tienen un caso abierto o una citación este mes.';
const ALUMNOS_REINCIDENTES = '/alumnos?filtro=atrasos&min=3&periodo=mes';

// Texto bajo las cifras del TADR; el conteo de alumnos lleva a Alumnos con ese filtro
function AyudaTadr({ conteo }) {
  if (!conteo) return 'Meta 100%';
  const { elegibles, detectados } = conteo;
  if (!elegibles) return 'Ningún alumno con 3+ atrasos este mes · Meta 100%';
  const alumnos = detectados === elegibles
    ? plural(detectados, 'alumno')
    : `${detectados} de ${plural(elegibles, 'alumno')}`;
  return (
    <>
      <Link to={ALUMNOS_REINCIDENTES} state={RETORNO} className="tarjeta-kpi-enlace">{alumnos} con 3+ atrasos este mes</Link>
      {' · Meta 100%'}
    </>
  );
}

// Alerta temprana de asistencia: alumnos bajo el 85 % (mínimo para la promoción) y en riesgo
// (85–90 %) con la asistencia del año, del % más bajo al más alto (services/riesgo_asistencia.js).
// riesgo: respuesta de getRiesgoAsistencia, o null mientras carga.
const textoPct = (porcentaje) => String(porcentaje).replace('.', ',');
const margenCorto = (a) => (a.nivel === 'bajo'
  ? textoRecuperar(a, { corto: true })
  : `baja con ${plural(a.margen + 1, 'falta más', 'faltas más')}`);

// nombreSemestre: '2.º semestre' (el % es de ese semestre) o null (del año, en el verano)
function RiesgoAsistencia({ riesgo, nombreSemestre, onVerTodos }) {
  return (
    <section className="card inicio-riesgo">
      <div className="card-cab">
        <div>
          <h2>Riesgo por asistencia</h2>
          <p className="muted">Asistencia {nombreSemestre ? `del ${nombreSemestre}` : 'del año'} · mínimo 85 %</p>
        </div>
        <button type="button" className="linkbtn" onClick={onVerTodos}>Ver en Auditoría <ArrowRight size={14} /></button>
      </div>
      {!riesgo ? <p className="muted">Cargando…</p> : (
        <>
          <div className="tags start">
            <span className="tag bad">Bajo 85 %: {riesgo.resumen.bajo}</span>
            <span className="tag warn">En riesgo 85–90 %: {riesgo.resumen.riesgo}</span>
          </div>
          {riesgo.alumnos.length ? (
            <ul className="inicio-riesgo-lista">
              {riesgo.alumnos.slice(0, MAX_RIESGO).map((a) => (
                <li key={`${a.rut}::${a.curso}`}>
                  <Link to={fichaDe(a.rut, '?vista=inasistencias&ver=todas')} state={RETORNO} className="tabla-enlace">
                    <b>{a.nombres} {a.apellidos}</b>
                    <span className="muted">{a.curso} · {margenCorto(a)}</span>
                  </Link>
                  <span className={`tag ${a.nivel === 'bajo' ? 'bad' : 'warn'}`}>{textoPct(a.porcentaje)} %</span>
                </li>
              ))}
            </ul>
          ) : <p className="muted">Ningún alumno bajo el 90 % de asistencia{nombreSemestre ? ' este semestre' : ''}.</p>}
          {riesgo.alumnos.length > MAX_RIESGO && (
            <p className="muted">Y {plural(riesgo.alumnos.length - MAX_RIESGO, 'alumno más', 'alumnos más')}.</p>
          )}
          {riesgo.cobertura?.faltanMeses && riesgo.cobertura.desde && (
            <p className="muted">Calculado desde el {fechaCorta(riesgo.cobertura.desde)}; faltan meses por descargar.</p>
          )}
        </>
      )}
    </section>
  );
}

// Próximas citaciones (Fase 4): avisos de casos que reinciden, citaciones pasadas sin registrar
// y las citaciones de los próximos 7 días. citas: { citaciones, vencidas, reincidentes } | null.
function ProximasCitaciones({ citas }) {
  const casoDe = (id) => ({ to: `/casos/${id}`, state: RETORNO });
  return (
    <section className="card inicio-citas">
      <div className="card-cab">
        <div><h2>Próximas citaciones</h2><p className="muted">Próximos 7 días</p></div>
        <Link to="/casos?seccion=agenda" className="linkbtn">Ver agenda <ArrowRight size={14} /></Link>
      </div>
      {!citas ? <p className="muted">Cargando…</p> : (
        <>
          {citas.reincidentes.slice(0, MAX_REINCIDEN).map((c) => (
            <Link key={c.id_caso} {...casoDe(c.id_caso)} className="msg aviso inicio-reincide">
              <span><b>{c.nombres} {c.apellidos}</b> reincide: {textoReincide(c.reincide)}.</span>
            </Link>
          ))}
          {citas.reincidentes.length > MAX_REINCIDEN && (
            <p className="muted">Y {plural(citas.reincidentes.length - MAX_REINCIDEN, 'caso más', 'casos más')} que reinciden.</p>
          )}
          {citas.vencidas.length > 0 && (
            <Link to="/casos?seccion=agenda" className="tag warn inicio-vencidas">
              {plural(citas.vencidas.length, 'citación pendiente', 'citaciones pendientes')} de registrar
            </Link>
          )}
          {citas.citaciones.length ? (
            <ul className="inicio-citas-lista">
              {citas.citaciones.slice(0, MAX_CITAS).map((cit) => (
                <li key={cit.id_citacion}>
                  <span className="inicio-cita-hora"><b>{cit.hora}</b><span className="muted">{etiquetaDia(cit.fecha)}</span></span>
                  <Link {...casoDe(cit.id_caso)} className="tabla-enlace">
                    <b>{cit.nombres} {cit.apellidos}</b>
                    <span className="muted">{cit.curso} · {cit.lugar}</span>
                    {cit.enDatos === false && (
                      <span className="tag warn etiqueta-sin-alumno" title={AVISO_SIN_ALUMNO}>{ETIQUETA_SIN_ALUMNO}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="muted">No hay citaciones en los próximos 7 días.</p>}
          {citas.citaciones.length > MAX_CITAS && (
            <p className="muted">Y {plural(citas.citaciones.length - MAX_CITAS, 'citación más', 'citaciones más')}.</p>
          )}
        </>
      )}
    </section>
  );
}

// "Requiere atención" bajo 900 px: filas (tarjetas) por página con "Auto"
const FILAS_AUTO_TELEFONO = 5;

const NOMBRE_SEMESTRE = { 1: '1.er semestre', 2: '2.º semestre' };

// Escritorio: cuántas filas de "Requiere atención" caben hasta el alto de la columna derecha (mínimo
// 10). null en el teléfono (una columna) o mientras no hay filas que medir (la tabla usa 10).
// Solo se observa la columna derecha: la tarjeta cambia de alto con las filas y entraría en un ciclo.
// La tarjeta se estira al alto de la fila y el pie queda abajo (margin-top: auto): el hueco entre la
// tabla y el pie no es parte de lo fijo.
function useFilasQueCaben(refLateral, refTarjeta, hayFilas) {
  const [filas, setFilas] = useState(null);
  useEffect(() => {
    const lateral = refLateral.current;
    const tarjeta = refTarjeta.current;
    if (!lateral || !tarjeta || !hayFilas || typeof ResizeObserver === 'undefined') return undefined;
    const escritorio = window.matchMedia('(min-width: 900px)');
    const medir = () => {
      if (!escritorio.matches) { setFilas(null); return; }
      const cuerpo = tarjeta.querySelector('tbody');
      const pie = tarjeta.querySelector('.tabla-pie');
      const tabla = cuerpo?.closest('table');
      if (!cuerpo?.rows.length || !pie || !tabla) return; // sin filas visibles (búsqueda vacía): se mantiene
      // Desde el fin de la tabla hasta el pie: incluye el alto que ListaEstable deja libre
      const separacion = parseFloat(getComputedStyle(pie.parentElement).rowGap) || 0;
      const hueco = Math.max(0, pie.getBoundingClientRect().top - tabla.getBoundingClientRect().bottom - separacion);
      const altoCuerpo = cuerpo.getBoundingClientRect().height;
      setFilas(filasQueCaben({
        altoDisponible: lateral.getBoundingClientRect().height,
        altoFijo: tarjeta.getBoundingClientRect().height - hueco - altoCuerpo,
        altoFila: altoCuerpo / cuerpo.rows.length,
      }));
    };
    const observador = new ResizeObserver(medir);
    observador.observe(lateral);
    escritorio.addEventListener('change', medir);
    return () => {
      observador.disconnect();
      escritorio.removeEventListener('change', medir);
    };
  }, [refLateral, refTarjeta, hayFilas]);
  return filas;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [prioridad, setPrioridad] = useState(null);
  // Alerta temprana de asistencia (alumnos bajo el 85 % o en riesgo)
  const [riesgo, setRiesgo] = useState(null);
  // Próximas citaciones y casos que reinciden; se recargan después de citar desde la tabla
  const [citas, setCitas] = useState(null);
  const [recargaCasos, setRecargaCasos] = useState(0);
  const [solicitudCita, setSolicitudCita] = useState(null);
  // Fechas de los semestres de Ajustes → Año escolar (rangoPeriodo las usa al llegar)
  const versionSemestres = useSemestres();
  // Semestre en curso ('semestre2'). "Requiere atención" es una vista rápida del semestre: faltas,
  // atrasos, % y prioridad del semestre. En el verano (null) queda este mes con el % del año.
  const semestre = semestreActual();
  const numSemestre = numeroSemestre(semestre);
  const nombreSemestre = numSemestre ? NOMBRE_SEMESTRE[numSemestre] : null;
  const periodoAtencion = semestre || 'mes';

  useEffect(() => {
    let activo = true;
    Promise.all([getAgendaCasos({ hasta: enDias(7) }), getCasos({ estado: 'abiertos' })])
      .then(([agenda, respuesta]) => {
        if (!activo) return;
        setCitas({
          citaciones: agenda.citaciones || [],
          vencidas: agenda.vencidas || [],
          reincidentes: (respuesta.casos || []).filter((c) => c.reincide),
        });
      })
      // Si falla, la tarjeta queda vacía sin afectar al resto de Inicio
      .catch(() => { if (activo) setCitas({ citaciones: [], vencidas: [], reincidentes: [] }); });
    return () => { activo = false; };
  }, [recargaCasos]);

  useEffect(() => {
    let activo = true;
    getDashboard()
      .then((respuesta) => { if (activo) setDatos(respuesta); })
      .catch((e) => { if (activo) setError(e.message || 'No se pudieron cargar los datos de Inicio.'); });
    return () => { activo = false; };
  }, []);

  // "Requiere atención": prioridad de cada alumno (GET /auditoria/prioridad), del semestre en curso.
  // versionSemestres: al llegar las fechas de Ajustes se recalcula el rango.
  useEffect(() => {
    let activo = true;
    setPrioridad(null);
    getAuditoriaPrioridad({
      tipo: 'ambos', ...rangoPeriodo(periodoAtencion), ...(numSemestre ? { semestre: numSemestre } : {}),
    })
      .then((respuesta) => { if (activo) setPrioridad(respuesta); })
      .catch(() => { if (activo) setPrioridad({ alumnos: [] }); });
    return () => { activo = false; };
  }, [periodoAtencion, numSemestre, versionSemestres]);

  // Riesgo por asistencia, con el % del semestre. Si falla, la tarjeta queda vacía sin afectar al resto
  useEffect(() => {
    let activo = true;
    getRiesgoAsistencia(numSemestre ? { semestre: numSemestre } : {})
      .then((respuesta) => { if (activo) setRiesgo(respuesta); })
      .catch(() => { if (activo) setRiesgo({ alumnos: [], resumen: { bajo: 0, riesgo: 0 }, cobertura: {} }); });
    return () => { activo = false; };
  }, [numSemestre]);

  // "Ver en Auditoría" de la tarjeta de riesgo: Alertas con solo este tipo, atendidas incluidas
  const verRiesgoEnAuditoria = () => {
    memoriaAuditar.filtroAlertas = 'todas';
    memoriaAuditar.tipoAlerta = 'asistencia_riesgo';
    navigate(`/auditar?tab=alertas&periodo=${semestre || '30dias'}`);
  };

  // "Ver patrones": Auditoría → Alertas con todas las alertas del alumno (igual que en la ficha)
  const verPatrones = (rut) => {
    memoriaAuditar.filtroAlertas = 'todas';
    memoriaAuditar.tipoAlerta = 'todos';
    navigate(`/auditar?tab=alertas&rango=completo&q=${encodeURIComponent(rut)}`);
  };

  const hoy = datos?.hoy;
  const serie = datos?.serie || [];
  // Si hoy no hay clases se dice por qué: "Hoy es sábado · Último día con datos: Viernes 11-12"
  const sinClases = datos?.sinClasesHoy;
  const motivoHoy = !sinClases ? '' : sinClases.tipo === 'fin_de_semana' ? `Hoy es ${sinClases.nombre}`
    : sinClases.tipo === 'feriado' ? `Hoy es feriado (${sinClases.nombre})` : `Hoy no hay clases (${sinClases.nombre})`;
  const diaHoy = hoy && diaConMes(hoy.fecha);
  const tituloHoy = !hoy ? motivoHoy || 'Hoy'
    : hoy.esHoy ? `Hoy · ${diaHoy}`
      : motivoHoy ? `${motivoHoy} · Último día con datos: ${diaHoy}`
        : `Último día con datos · ${diaHoy}`;
  const resumenSerie = (campo, sufijo = '') => {
    const lista = valores(serie, campo);
    return lista.length ? `Últimos ${lista.length} días con datos, de ${Math.min(...lista)}${sufijo} a ${Math.max(...lista)}${sufijo}` : '';
  };

  // Alumnos que requieren atención: los de prioridad alta o media, o con algo sin justificar
  const filas = (prioridad?.alumnos || []).filter((a) => a.nivel !== 'baja' || sinJustificar(a) > 0);
  const refLateral = useRef(null);
  const refAtencion = useRef(null);
  const filasQueCabenEscritorio = useFilasQueCaben(refLateral, refAtencion, filas.length > 0);
  // Bajo 900 px (una columna, filas como tarjetas) "Auto" muestra 5
  const filasAuto = useEscritorio() ? filasQueCabenEscritorio : FILAS_AUTO_TELEFONO;
  const pendientes = datos?.pendientesMes;
  const kpis = datos?.kpis;
  const graficos = datos?.graficos;

  return (
    <div className="dash">
      <EncabezadoPagina titulo="Inicio" subtitulo="Lo que requiere tu atención hoy" />
      {error && <p className="msg error" role="alert">{error}</p>}

      {/* ── Cómo va el día ── */}
      <section className="card">
        <div className="card-cab"><h2>{tituloHoy}</h2></div>
        <div className="grupo-kpi">
          <TarjetaKpi etiqueta="Asistencia" valor={hoy?.asistencia ?? null} sufijo="%" formato={{ maximumFractionDigits: 1 }}
            variacion={hoy?.variacion?.asistencia ?? null} sufijoVariacion="%">
            <MiniBarras valores={valores(serie, 'asistencia')} umbrales={{ ok: 90, warn: 85 }} marcar={serie.length - 1}
              etiqueta={resumenSerie('asistencia', '%')} />
          </TarjetaKpi>
          <TarjetaKpi etiqueta="Inasistencias" valor={hoy?.inasistencias ?? null}
            variacion={hoy?.variacion?.inasistencias ?? null} invertir>
            <MiniLinea valores={valores(serie, 'inasistencias')} color="var(--graf-3)" etiqueta={resumenSerie('inasistencias')} />
          </TarjetaKpi>
          <TarjetaKpi etiqueta="Atrasos" valor={hoy?.atrasos ?? null}
            variacion={hoy?.variacion?.atrasos ?? null} invertir>
            <MiniBarras valores={valores(serie, 'atrasos')} marcar={serie.length - 1} etiqueta={resumenSerie('atrasos')} />
          </TarjetaKpi>
        </div>
      </section>

      <div className="inicio-grid">
        {/* ── A quién atender (prioridad: GET /auditoria/prioridad) ── */}
        <section className="card inicio-atencion" ref={refAtencion}>
          <div className="card-cab">
            <div>
              <h2>Requiere atención</h2>
              <p className="muted">{nombreSemestre || 'Este mes'} · ordenados por prioridad</p>
            </div>
            <Link to={`/alumnos?filtro=todos&min=1&periodo=${periodoAtencion}`} className="linkbtn">
              Ver en Alumnos <ArrowRight size={14} />
            </Link>
          </div>
          <TablaGestion
            etiqueta="Alumnos que requieren atención"
            filas={filas}
            filasAuto={filasAuto}
            clave={(a) => a.rut}
            buscar
            placeholder="Buscar alumno o curso"
            vacio={prioridad ? `Nadie requiere atención ${semestre ? 'este semestre' : 'este mes'}.` : 'Cargando…'}
            pestanas={[
              { id: 'todos', label: 'Todos' },
              { id: 'alta', label: 'Alta', filtro: (a) => a.nivel === 'alta' },
              { id: 'media', label: 'Media', filtro: (a) => a.nivel === 'media' },
              { id: 'reincidentes', label: 'Reincidentes', filtro: (a) => a.componentes.atrasosSinJustificar >= 3 },
            ]}
            columnas={[
              {
                id: 'alumno', titulo: 'Alumno', ordenable: true, valor: (a) => `${a.apellidos} ${a.nombres}`,
                render: (a, { ordenadas }) => (
                  <Link to={fichaDe(a.rut)} state={conCola(ordenadas)} className="tabla-enlace">
                    <b>{a.nombres} {a.apellidos}</b>
                    <span className="muted">{formatearRut(a.rut)}</span>
                  </Link>
                ),
              },
              { id: 'curso', titulo: 'Curso', ordenable: true, valor: (a) => a.curso },
              {
                id: 'nivel', titulo: 'Prioridad', ordenable: true, valor: (a) => NIVELES[a.nivel]?.orden ?? 3,
                // Bajo la etiqueta, el motivo principal en corto ("3 faltas seguidas"); todos los
                // motivos completos al pasar el mouse (los calcula el back junto con la prioridad)
                render: (a) => {
                  const cortos = a.motivosCortos || [];
                  return (
                    <span className="prioridad-celda" title={a.razonesNivel?.length ? a.razonesNivel.join(' · ') : undefined}>
                      <span className={`tag ${NIVELES[a.nivel]?.clase || ''}`}>{NIVELES[a.nivel]?.label || a.nivel}</span>
                      {cortos.length > 0 && (
                        <span className="prioridad-motivo">
                          {cortos[0]}{cortos.length > 1 ? ` +${cortos.length - 1}` : ''}
                        </span>
                      )}
                    </span>
                  );
                },
              },
              { id: 'inas', titulo: 'Inasist. s/j', ordenable: true, alinear: 'derecha', valor: (a) => a.componentes.inasistenciasSinJustificar },
              { id: 'atr', titulo: 'Atrasos s/j', ordenable: true, alinear: 'derecha', valor: (a) => a.componentes.atrasosSinJustificar },
              {
                // % del semestre (del año en el verano): el que define la prioridad
                id: 'pct', titulo: numSemestre ? 'Asist. sem.' : 'Asist. año', ordenable: true, alinear: 'derecha', valor: (a) => a.porcentajeAsistencia ?? -1,
                render: (a) => (a.porcentajeAsistencia == null ? '—'
                  : <span className={a.porcentajeAsistencia < 85 ? 'tag bad' : undefined}>{a.porcentajeAsistencia}%</span>),
              },
            ]}
            accionesFila={(a, { ordenadas }) => [
              { id: 'ficha', label: 'Ver ficha', Icono: User, onClick: () => navigate(fichaDe(a.rut), { state: conCola(ordenadas) }) },
              {
                id: 'justificar', label: 'Justificar inasistencias', Icono: FileCheck2,
                onClick: () => navigate(fichaDe(a.rut, '?vista=inasistencias&ver=pendientes'), { state: conCola(ordenadas) }),
              },
              { id: 'patrones', label: 'Ver patrones', Icono: ClipboardCheck, onClick: () => verPatrones(a.rut) },
              {
                // Motivo y descripción según lo que tiene sin justificar en el semestre
                id: 'citar', label: 'Citar apoderado', Icono: CalendarPlus,
                onClick: () => setSolicitudCita({
                  alumno: { rut: a.rut, nombres: a.nombres, apellidos: a.apellidos, curso: a.curso },
                  inicial: propuestaSegunFaltas({
                    inasistencias: a.componentes.inasistenciasSinJustificar,
                    atrasos: a.componentes.atrasosSinJustificar,
                  }, semestre ? 'Este semestre: ' : 'Este mes: '),
                }),
              },
            ]}
          />
        </section>

        {/* Columna derecha: pendientes del mes, riesgo por asistencia y próximas citaciones */}
        <div className="inicio-lateral" ref={refLateral}>
          {/* ── Qué falta justificar este mes ── */}
          <section className="card inicio-pendientes">
            <div className="card-cab"><div><h2>Pendientes del mes</h2><p className="muted">Inasistencias y atrasos</p></div></div>
            <BarraSegmentada conDetalle segmentos={[
              { id: 'just', etiqueta: 'Justificados', valor: pendientes?.justificadas ?? 0, color: 'var(--ok)' },
              { id: 'inas', etiqueta: 'Inasistencias sin justificar', valor: pendientes?.inasistenciasSinJustificar ?? 0, color: 'var(--bad)' },
              { id: 'atr', etiqueta: 'Atrasos sin justificar', valor: pendientes?.atrasosSinJustificar ?? 0, color: 'var(--warn)' },
            ]} />
            <div className="inicio-enlaces">
              <Link to="/alumnos?filtro=inasist&periodo=mes" className="linkbtn">Ver inasistencias pendientes <ArrowRight size={14} /></Link>
              <Link to="/alumnos?filtro=atrasos&periodo=mes" className="linkbtn">Ver atrasos pendientes <ArrowRight size={14} /></Link>
            </div>
          </section>

          {/* ── Alerta temprana de asistencia (85 %) ── */}
          <RiesgoAsistencia riesgo={riesgo} nombreSemestre={nombreSemestre} onVerTodos={verRiesgoEnAuditoria} />

          {/* ── Casos y citaciones (Fase 4) ── */}
          <ProximasCitaciones citas={citas} />
        </div>
      </div>

      {/* ── Indicadores del proyecto (informe: KPI TSE, TADR y RTO) ── */}
      <section className="card">
        <div className="card-cab"><div><h2>Indicadores del proyecto</h2><p className="muted">Metas del informe</p></div></div>
        <div className="grupo-kpi">
          <TarjetaKpi etiqueta="TSE · Sincronización exitosa" valor={kpis?.tse.valor ?? null} sufijo="%"
            formato={{ maximumFractionDigits: 1 }} ayuda={kpis?.tse.ayuda || 'Meta ≥ 95%'}>
            <MiniLinea valores={valores(graficos?.tse, 'tse')} color="var(--ok)" etiqueta="Sincronización exitosa por día" />
          </TarjetaKpi>
          <TarjetaKpi etiqueta="TADR · Reincidencia en atrasos (3+)" detalle={DETALLE_TADR}
            formato={{ maximumFractionDigits: 1 }}
            cifras={[
              { valor: kpis?.tadr.valor ?? null, sufijo: '%', rotulo: 'detectados' },
              // "1/3": de los detectados, cuántos tienen caso o citación (sin reincidentes, "—")
              {
                valor: kpis?.tadr.conteo.detectados ? kpis.tadr.conteo.atendidos : null,
                sufijo: `/${kpis?.tadr.conteo.detectados ?? 0}`,
                rotulo: 'con caso o citación',
              },
            ]}
            ayuda={<AyudaTadr conteo={kpis?.tadr.conteo} />}>
            <MiniLinea valores={valores(graficos?.tadr, 'atendidos')} etiqueta="Reincidentes con caso o citación, por mes" />
          </TarjetaKpi>
          <TarjetaKpi etiqueta="RTO · Tiempo por justificativo" valor={kpis?.rto.valor ?? null} sufijo=" s"
            formato={{ maximumFractionDigits: 2 }} ayuda={kpis?.rto.ayuda || 'Meta < 10 s'}>
            <MiniLinea valores={valores(graficos?.rto, 'rto')} color="var(--graf-2)" etiqueta="Tiempo promedio por justificativo, por mes" />
          </TarjetaKpi>
        </div>
      </section>

      <CitarApoderado solicitud={solicitudCita} onCerrar={() => setSolicitudCita(null)}
        onCreado={() => setRecargaCasos((n) => n + 1)} />
    </div>
  );
}
