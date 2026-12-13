import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, ClipboardCheck, FileText, Plus, UserRound } from 'lucide-react';
import CitacionSheet from '../components/casos/CitacionSheet.jsx';
import CitarApoderado from '../components/casos/CitarApoderado.jsx';
import Desplegable from '../components/ui/Desplegable.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import { EmptyState } from '../components/ui/Skeleton.jsx';
import ListaEstable from '../components/ui/ListaEstable.jsx';
import Paginacion from '../components/ui/Paginacion.jsx';
import Subsecciones from '../components/ui/Subsecciones.jsx';
import TablaGestion, { POR_PAGINA } from '../components/ui/TablaGestion.jsx';
import VistaCarta from '../components/casos/CartaCitacion.jsx';
import { getAgendaCasos, getCasos } from '../servicios/api.js';
import { useAvisos } from '../contextos/avisos.jsx';
import { volverAlInicioSiHaceFalta } from '../hooks/pantalla.js';
import { paginar } from '../logica/filtrosAuditar.js';
import {
  AVISO_SIN_ALUMNO, ESTADOS_CASO, ETIQUETA_SIN_ALUMNO, enDias, etiquetaMotivo, fechaDeIso, fechaHora, textoReincide,
  useVistaCarta,
} from '../logica/casos.js';
import { diaSemana, fechaCorta } from '../utilidades/fechas.js';
import { formatearRut } from '../utilidades/texto.js';

// Casos y citaciones (Fase 4): Abiertos (tabla), Agenda (citaciones por día) y Cerrados.
// La subsección va en la URL (?seccion=) para volver al mismo lugar desde un caso o una ficha.
const SECCIONES = [
  { id: 'abiertos', label: 'Abiertos' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'cerrados', label: 'Cerrados' },
];

const nombreDe = (fila) => `${fila.nombres} ${fila.apellidos}`;

// Nombre del alumno que abre el caso (con curso y RUT debajo). Si el alumno ya no figura en los
// datos sincronizados (enDatos === false), se marca (no en los casos cerrados: ya no importa)
function EnlaceCaso({ fila, idCaso }) {
  return (
    <Link to={`/casos/${idCaso}`} className="tabla-enlace">
      <b>{nombreDe(fila)}</b>
      <span className="muted">{fila.curso} · {formatearRut(fila.rut)}</span>
      {fila.enDatos === false && fila.estado !== 'cerrado' && (
        <span className="tag warn etiqueta-sin-alumno" title={AVISO_SIN_ALUMNO}>{ETIQUETA_SIN_ALUMNO}</span>
      )}
    </Link>
  );
}

// Una citación de la agenda: hora (y día si no es hoy ni mañana), alumno, motivo · lugar y acciones.
// Se ve como una fila de la tabla de Casos abiertos (mismo tamaño de texto y alto de fila).
function ItemAgenda({ cit, conFecha, onCarta, onResultado }) {
  return (
    <div className="item agenda-item">
      <div className="agenda-hora">
        <b>{cit.hora}</b>
        {conFecha && <span className="muted">{diaSemana(cit.fecha).slice(0, 3)} {fechaCorta(cit.fecha)}</span>}
      </div>
      <div className="agenda-datos">
        <EnlaceCaso fila={cit} idCaso={cit.id_caso} />
      </div>
      <span className="muted agenda-motivo">{etiquetaMotivo(cit.motivo)} · {cit.lugar}</span>
      <div className="agenda-acciones">
        <button type="button" className="linkbtn" onClick={() => onCarta(cit)}>
          <FileText size={15} aria-hidden="true" /> Carta
        </button>
        <button type="button" className="linkbtn" onClick={() => onResultado(cit)}>
          <ClipboardCheck size={15} aria-hidden="true" /> Registrar resultado
        </button>
      </div>
    </div>
  );
}

// Un grupo de la agenda (Pendientes, Hoy, Mañana, Próximos días), paginado como Casos abiertos:
// de a 10 (10/25/50) con su propio pie, que solo aparece si el grupo tiene más de 10 citaciones.
function GrupoAgenda({ titulo, nota, citaciones, conFecha, onCarta, onResultado, aviso }) {
  const tarjeta = useRef(null);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(POR_PAGINA[0]);
  if (!citaciones.length) return null;
  // paginar acota la página si el grupo se achica (p. ej. al registrar un resultado)
  const { items, pagina: actual, total } = paginar(citaciones, pagina, porPagina);
  const cambiarPagina = (n) => {
    setPagina(n);
    volverAlInicioSiHaceFalta(tarjeta.current);
  };
  return (
    <section ref={tarjeta} className="card agenda-grupo">
      <div className="card-cab">
        <div>
          <h2>{titulo}</h2>
          {nota && <p className="muted">{nota}</p>}
        </div>
        <span className={`tag ${aviso ? 'warn' : ''}`}>{citaciones.length}</span>
      </div>
      {/* No se achica al pasar de página: el pie queda en su lugar */}
      <ListaEstable clave={`${porPagina}|${citaciones.length}`} activa={total > 1}>
        <div className="list">
          {items.map((cit) => (
            <ItemAgenda key={cit.id_citacion} cit={cit} conFecha={conFecha} onCarta={onCarta} onResultado={onResultado} />
          ))}
        </div>
      </ListaEstable>
      {citaciones.length > POR_PAGINA[0] && (
        <div className="tabla-pie">
          <div className="muted tabla-por-pagina">
            Mostrar
            <Desplegable valor={porPagina} etiqueta="Citaciones por página"
              onChange={(n) => { setPorPagina(Number(n)); setPagina(1); }}
              opciones={POR_PAGINA.map((n) => ({ valor: n, label: String(n) }))} />
          </div>
          <Paginacion pagina={actual} total={total} onCambiar={cambiarPagina} etiqueta={`Páginas de ${titulo}`} />
        </div>
      )}
    </section>
  );
}

function Agenda({ agenda, onCarta, onResultado }) {
  const hoy = enDias(0);
  const manana = enDias(1);
  const delDia = (dia) => agenda.citaciones.filter((c) => c.fecha === dia);
  const proximas = agenda.citaciones.filter((c) => c.fecha > manana);
  const props = { onCarta, onResultado };
  if (!agenda.citaciones.length && !agenda.vencidas.length) {
    return (
      <section className="card" role="status">
        <h2>Sin citaciones</h2>
        <p className="muted" style={{ marginTop: 8 }}>No hay citaciones agendadas para los próximos 14 días.</p>
      </section>
    );
  }
  return (
    <>
      <GrupoAgenda titulo="Pendientes de registrar" nota="Ya pasó la fecha: registra si el apoderado asistió."
        citaciones={agenda.vencidas} conFecha aviso {...props} />
      <GrupoAgenda titulo="Hoy" citaciones={delDia(hoy)} {...props} />
      <GrupoAgenda titulo="Mañana" citaciones={delDia(manana)} {...props} />
      <GrupoAgenda titulo="Próximos días" nota={`Hasta el ${fechaCorta(agenda.hasta)}`} citaciones={proximas} conFecha {...props} />
    </>
  );
}

export default function Cases() {
  const avisar = useAvisos();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const pedida = searchParams.get('seccion');
  const seccion = SECCIONES.some((s) => s.id === pedida) ? pedida : 'abiertos';
  const cambiarSeccion = (id) => setSearchParams({ seccion: id }, { replace: true });
  const rutaRetorno = `/casos?seccion=${seccion}`;

  const [casos, setCasos] = useState(null);
  const [agenda, setAgenda] = useState(null);
  const [error, setError] = useState('');
  const [recarga, setRecarga] = useState(0);
  const [nuevoCaso, setNuevoCaso] = useState(false);
  // Panel de citación: { modo: 'nueva', caso } | { modo: 'resultado', citacion, alumno }
  const [panel, setPanel] = useState(null);
  const carta = useVistaCarta();

  useEffect(() => {
    let activo = true;
    Promise.all([getCasos(), getAgendaCasos()])
      .then(([respuesta, datosAgenda]) => {
        if (!activo) return;
        setCasos(respuesta.casos || []);
        setAgenda(datosAgenda);
        setError('');
      })
      .catch((e) => { if (activo) setError(e.message || 'No se pudieron cargar los casos.'); });
    return () => { activo = false; };
  }, [recarga]);

  const recargar = () => setRecarga((n) => n + 1);
  const abiertos = (casos || []).filter((c) => c.estado !== 'cerrado');
  const cerrados = (casos || []).filter((c) => c.estado === 'cerrado');
  const enAgenda = agenda ? agenda.citaciones.length + agenda.vencidas.length : null;
  const opcionesSeccion = SECCIONES.map((s) => ({
    ...s,
    cantidad: { abiertos: casos && abiertos.length, agenda: enAgenda, cerrados: casos && cerrados.length }[s.id],
  }));

  const fichaDe = (fila) => ({
    to: `/alumnos/${encodeURIComponent(fila.rut)}`,
    state: { returnTo: rutaRetorno, returnLabel: 'Casos' },
  });
  const verFicha = (fila) => { const { to, state } = fichaDe(fila); navigate(to, { state }); };
  const verCarta = (cit) => carta.abrir(cit.id_citacion);
  const registrarResultado = (cit, fila = cit) => setPanel({ modo: 'resultado', citacion: cit, alumno: nombreDe(fila) });

  const citacionGuardada = ({ caso, idCitacion }) => {
    const modo = panel?.modo;
    setPanel(null);
    recargar();
    avisar(modo === 'nueva'
      ? { tipo: 'ok', texto: `Apoderado de ${nombreDe(caso)} citado.`, accion: { label: 'Ver carta', onClick: () => carta.abrir(idCitacion) } }
      : { tipo: 'ok', texto: `Resultado guardado. El caso quedó "${ESTADOS_CASO[caso.estado]?.label || caso.estado}".` });
  };

  const columnaAlumno = {
    id: 'alumno', titulo: 'Alumno', ordenable: true,
    valor: (c) => `${c.apellidos} ${c.nombres} ${c.curso} ${c.rut}`,
    render: (c) => <EnlaceCaso fila={c} idCaso={c.id_caso} />,
  };
  const columnaMotivo = { id: 'motivo', titulo: 'Motivo', ordenable: true, valor: (c) => etiquetaMotivo(c.motivo) };

  return (
    <>
      <EncabezadoPagina titulo="Casos" subtitulo="Seguimiento de alumnos y citaciones al apoderado"
        acciones={(
          <button type="button" className="btn" onClick={() => setNuevoCaso(true)}>
            <Plus size={16} aria-hidden="true" /> Nuevo caso
          </button>
        )}>
        <Subsecciones opciones={opcionesSeccion} valor={seccion} onChange={cambiarSeccion} etiqueta="Secciones de Casos" />
      </EncabezadoPagina>
      {error && <p className="msg error" role="alert">{error}</p>}

      {!casos || !agenda ? (
        !error && <EmptyState texto="Cargando casos…" filas={3} />
      ) : seccion === 'agenda' ? (
        <Agenda agenda={agenda} onCarta={verCarta} onResultado={registrarResultado} />
      ) : seccion === 'cerrados' ? (
        <section className="card">
          <TablaGestion
            etiqueta="Casos cerrados"
            filas={cerrados}
            clave={(c) => c.id_caso}
            buscar
            placeholder="Buscar alumno, curso o motivo"
            vacio="No hay casos cerrados."
            columnas={[
              columnaAlumno,
              columnaMotivo,
              { id: 'cerrado', titulo: 'Cerrado el', ordenable: true, valor: (c) => c.cerrado_en || '', render: (c) => fechaDeIso(c.cerrado_en) },
              { id: 'cierre', titulo: 'Comentario', valor: (c) => c.cierre || '', render: (c) => c.cierre || <span className="muted">—</span> },
            ]}
            accionesFila={(c) => [
              { id: 'caso', label: 'Ver caso', Icono: FileText, onClick: () => navigate(`/casos/${c.id_caso}`) },
              { id: 'ficha', label: 'Ver ficha del alumno', Icono: UserRound, onClick: () => verFicha(c) },
            ]}
          />
        </section>
      ) : (
        <>
          <section className="card">
            <TablaGestion
              etiqueta="Casos abiertos"
              filas={abiertos}
              clave={(c) => c.id_caso}
              buscar
              placeholder="Buscar alumno, curso o motivo"
              vacio={abiertos.length ? 'Ningún caso coincide.' : 'No hay casos abiertos. Usa "Nuevo caso" para abrir uno.'}
              pestanas={[
                { id: 'todos', label: 'Todos' },
                { id: 'sin-citar', label: 'Sin citar', filtro: (c) => c.estado === 'abierto' },
                { id: 'citados', label: 'Citados', filtro: (c) => c.estado === 'citado' },
                { id: 'seguimiento', label: 'En seguimiento', filtro: (c) => c.estado === 'seguimiento' },
                { id: 'reincide', label: 'Reincide', filtro: (c) => Boolean(c.reincide) },
              ]}
              columnas={[
                columnaAlumno,
                columnaMotivo,
                {
                  id: 'estado', titulo: 'Estado', ordenable: true, valor: (c) => ESTADOS_CASO[c.estado]?.label || c.estado,
                  render: (c) => (
                    <span className="tags start">
                      <span className={`tag ${ESTADOS_CASO[c.estado]?.clase || ''}`}>{ESTADOS_CASO[c.estado]?.label || c.estado}</span>
                      {c.reincide && <span className="tag bad" title={textoReincide(c.reincide)}>Reincide</span>}
                    </span>
                  ),
                },
                {
                  id: 'proxima', titulo: 'Próxima citación', ordenable: true,
                  valor: (c) => (c.proximaCitacion ? `${c.proximaCitacion.fecha} ${c.proximaCitacion.hora}` : ''),
                  render: (c) => (c.proximaCitacion ? fechaHora(c.proximaCitacion) : <span className="muted">—</span>),
                },
                { id: 'abierto', titulo: 'Abierto el', ordenable: true, valor: (c) => c.creado_en, render: (c) => fechaDeIso(c.creado_en) },
              ]}
              accionesFila={(c) => [
                { id: 'caso', label: 'Ver caso', Icono: FileText, onClick: () => navigate(`/casos/${c.id_caso}`) },
                // Si el alumno ya no figura en los datos, no se agendan citaciones (el back también lo impide)
                !c.proximaCitacion && {
                  id: 'citar', label: 'Nueva citación', Icono: CalendarPlus, disabled: c.enDatos === false,
                  onClick: () => setPanel({ modo: 'nueva', caso: c }),
                },
                c.proximaCitacion && { id: 'carta', label: 'Ver carta', Icono: FileText, onClick: () => verCarta(c.proximaCitacion) },
                c.proximaCitacion && { id: 'resultado', label: 'Registrar resultado', Icono: ClipboardCheck, onClick: () => registrarResultado(c.proximaCitacion, c) },
                { id: 'ficha', label: 'Ver ficha del alumno', Icono: UserRound, onClick: () => verFicha(c) },
              ]}
            />
          </section>
          <p className="muted">"Reincide": faltas o atrasos sin justificar después de la reunión, según los datos sincronizados.</p>
        </>
      )}

      {/* Panel "Nuevo caso" con el aviso y la carta (components/casos/CitarApoderado.jsx) */}
      <CitarApoderado solicitud={nuevoCaso ? {} : null} onCerrar={() => setNuevoCaso(false)} onCreado={recargar} />
      <CitacionSheet abierto={Boolean(panel)} onCerrar={() => setPanel(null)} modo={panel?.modo}
        idCaso={panel?.caso?.id_caso} citacion={panel?.citacion}
        alumno={panel?.caso ? nombreDe(panel.caso) : panel?.alumno} onGuardado={citacionGuardada} />
      <VistaCarta carta={carta} />
    </>
  );
}
