import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ClipboardCheck, FileCheck2, User } from 'lucide-react';
import EncabezadoPagina from '../components/EncabezadoPagina.jsx';
import TarjetaKpi from '../components/TarjetaKpi.jsx';
import MiniBarras from '../components/MiniBarras.jsx';
import MiniLinea from '../components/MiniLinea.jsx';
import BarraSegmentada from '../components/BarraSegmentada.jsx';
import TablaGestion from '../components/TablaGestion.jsx';
import { getAuditoriaPrioridad, getDashboard } from '../api.js';
import { diaSemana, fechaCorta } from '../fechas.js';
import { memoriaAuditar } from '../filtrosAuditar.js';
import { rangoPeriodo } from '../periodos.js';
import { formatearRut } from '../texto.js';

// Inicio como bandeja de trabajo: cómo va el día, a quién atender, qué falta justificar este mes
// y los indicadores del proyecto (TSE, TADR, RTO). La sincronización está en la sub-barra.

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

export default function Dashboard() {
  const navigate = useNavigate();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [prioridad, setPrioridad] = useState(null);

  useEffect(() => {
    let activo = true;
    getDashboard()
      .then((respuesta) => { if (activo) setDatos(respuesta); })
      .catch((e) => { if (activo) setError(e.message || 'No se pudieron cargar los datos de Inicio.'); });
    // "Requiere atención": el mismo cálculo de Auditoría → A quién citar, de este mes
    getAuditoriaPrioridad({ tipo: 'ambos', ...rangoPeriodo('mes') })
      .then((respuesta) => { if (activo) setPrioridad(respuesta); })
      .catch(() => { if (activo) setPrioridad({ alumnos: [] }); });
    return () => { activo = false; };
  }, []);

  // "Ver patrones": Auditoría → Alertas con todas las alertas del alumno (igual que en la ficha)
  const verPatrones = (rut) => {
    memoriaAuditar.filtroAlertas = 'todas';
    memoriaAuditar.tipoAlerta = 'todos';
    memoriaAuditar.prioridadAlerta = 'todas';
    navigate(`/auditar?tab=alertas&rango=completo&q=${encodeURIComponent(rut)}`);
  };

  const hoy = datos?.hoy;
  const serie = datos?.serie || [];
  const tituloHoy = !hoy ? 'Hoy'
    : hoy.esHoy ? `Hoy · ${diaSemana(hoy.fecha)} ${fechaCorta(hoy.fecha).slice(0, 5)}`
      : `Último día con datos · ${diaSemana(hoy.fecha)} ${fechaCorta(hoy.fecha).slice(0, 5)}`;
  const resumenSerie = (campo, sufijo = '') => {
    const lista = valores(serie, campo);
    return lista.length ? `Últimos ${lista.length} días con datos, de ${Math.min(...lista)}${sufijo} a ${Math.max(...lista)}${sufijo}` : '';
  };

  // Alumnos que requieren atención: los de prioridad alta o media, o con algo sin justificar
  const filas = (prioridad?.alumnos || []).filter((a) => a.nivel !== 'baja' || sinJustificar(a) > 0);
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
        {/* ── A quién atender (mismo cálculo que Auditoría → A quién citar) ── */}
        <section className="card">
          <div className="card-cab">
            <div><h2>Requiere atención</h2><p className="muted">Este mes · ordenados por prioridad</p></div>
            <Link to="/auditar?tab=prioridad" className="linkbtn">Ver en Auditoría <ArrowRight size={14} /></Link>
          </div>
          <TablaGestion
            etiqueta="Alumnos que requieren atención"
            filas={filas}
            clave={(a) => a.rut}
            buscar
            placeholder="Buscar alumno o curso"
            vacio={prioridad ? 'Nadie requiere atención este mes.' : 'Cargando…'}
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
                render: (a) => <span className={`tag ${NIVELES[a.nivel]?.clase || ''}`}>{NIVELES[a.nivel]?.label || a.nivel}</span>,
              },
              { id: 'inas', titulo: 'Inasist. s/j', ordenable: true, alinear: 'derecha', valor: (a) => a.componentes.inasistenciasSinJustificar },
              { id: 'atr', titulo: 'Atrasos s/j', ordenable: true, alinear: 'derecha', valor: (a) => a.componentes.atrasosSinJustificar },
              {
                id: 'pct', titulo: 'Asist. año', ordenable: true, alinear: 'derecha', valor: (a) => a.porcentajeAsistencia ?? -1,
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
            ]}
          />
        </section>

        {/* ── Qué falta justificar este mes ── */}
        <section className="card inicio-pendientes">
          <div className="card-cab"><div><h2>Pendientes del mes</h2><p className="muted">Inasistencias y atrasos</p></div></div>
          <BarraSegmentada conDetalle segmentos={[
            { id: 'just', etiqueta: 'Justificados', valor: pendientes?.justificadas ?? 0, color: 'var(--ok)' },
            { id: 'inas', etiqueta: 'Inasistencias sin justificar', valor: pendientes?.inasistenciasSinJustificar ?? 0, color: 'var(--bad)' },
            { id: 'atr', etiqueta: 'Atrasos sin justificar', valor: pendientes?.atrasosSinJustificar ?? 0, color: 'var(--warn)' },
          ]} />
          <div className="inicio-enlaces">
            <Link to="/alumnos?filtro=inasist" className="linkbtn">Ver inasistencias pendientes <ArrowRight size={14} /></Link>
            <Link to="/alumnos?filtro=atrasos" className="linkbtn">Ver atrasos pendientes <ArrowRight size={14} /></Link>
          </div>
        </section>
      </div>

      {/* ── Indicadores del proyecto (informe: KPI TSE, TADR y RTO) ── */}
      <section className="card">
        <div className="card-cab"><div><h2>Indicadores del proyecto</h2><p className="muted">Metas del informe</p></div></div>
        <div className="grupo-kpi">
          <TarjetaKpi etiqueta="TSE · Sincronización exitosa" valor={kpis?.tse.valor ?? null} sufijo="%"
            formato={{ maximumFractionDigits: 1 }} ayuda={kpis?.tse.ayuda || 'Meta ≥ 95%'}>
            <MiniLinea valores={valores(graficos?.tse, 'tse')} color="var(--ok)" etiqueta="Sincronización exitosa por día" />
          </TarjetaKpi>
          <TarjetaKpi etiqueta="TADR · Detección de reincidencias" valor={kpis?.tadr.valor ?? null} sufijo="%"
            formato={{ maximumFractionDigits: 1 }} ayuda={kpis?.tadr.ayuda || 'Meta 100%'}>
            <MiniLinea valores={valores(graficos?.tadr, 'tadr')} etiqueta="Detección de reincidencias por mes" />
          </TarjetaKpi>
          <TarjetaKpi etiqueta="RTO · Tiempo por justificativo" valor={kpis?.rto.valor ?? null} sufijo=" s"
            formato={{ maximumFractionDigits: 2 }} ayuda={kpis?.rto.ayuda || 'Meta < 10 s'}>
            <MiniLinea valores={valores(graficos?.rto, 'rto')} color="var(--graf-2)" etiqueta="Tiempo promedio por justificativo, por mes" />
          </TarjetaKpi>
        </div>
      </section>
    </div>
  );
}
