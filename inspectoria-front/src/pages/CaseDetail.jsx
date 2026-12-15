import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  CalendarPlus, ChevronLeft, ChevronRight, ClipboardCheck, FileSignature, FileText, Lock, Paperclip, Printer, RotateCcw, Trash2, UserRound,
} from 'lucide-react';
import CitacionSheet from '../components/casos/CitacionSheet.jsx';
import VistaDocumentoCaso from '../components/casos/DocumentoCaso.jsx';
import EncabezadoPagina from '../components/ui/EncabezadoPagina.jsx';
import MenuAcciones from '../components/ui/MenuAcciones.jsx';
import { EmptyState } from '../components/ui/Skeleton.jsx';
import VistaCarta from '../components/casos/CartaCitacion.jsx';
import VistaPreviaArchivo from '../components/ui/VistaPreviaArchivo.jsx';
import {
  actualizarCaso, eliminarEvidencia, getArchivoEvidencia, getCaso,
} from '../servicios/api.js';
import { useAvisos } from '../contextos/avisos.jsx';
import {
  AVISO_SIN_ALUMNO, ESTADOS_CASO, ESTADOS_CITACION, ETIQUETA_SIN_ALUMNO, etiquetaMotivo, fechaDeIso, fechaHora,
  textoReincide, useVistaCarta, useVistaDocumento,
} from '../logica/casos.js';
import { fechaCorta } from '../utilidades/fechas.js';
import { formatearRut } from '../utilidades/texto.js';

// Pausa para ver el caso antes de que la carta lo tape
export const ESPERA_CARTA_MS = 800;

// Detalle de un caso (Fase 4): resumen, aviso si reincide, cierre con comentario y la línea de
// tiempo (caso abierto → citaciones con su carta y resultado → cierre).
export default function CaseDetail() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const avisar = useAvisos();
  const [caso, setCaso] = useState(null);
  const [error, setError] = useState('');
  // Panel de citación: { modo: 'nueva' } | { modo: 'resultado', citacion }
  const [panel, setPanel] = useState(null);
  const [cerrando, setCerrando] = useState(false);
  const [comentario, setComentario] = useState('');
  const [guardando, setGuardando] = useState(false);
  // Foto del acta firmada abierta: { titulo, archivo?, error? } (el archivo se descifra al abrirla y queda en el log)
  const [vistaActa, setVistaActa] = useState(null);
  const carta = useVistaCarta();
  // Ficha del caso ("Imprimir") y acta de cada reunión ("Acta"), con PDF e Imprimir
  const documento = useVistaDocumento();

  useEffect(() => {
    let activo = true;
    setCaso(null);
    setError('');
    getCaso(id)
      .then((respuesta) => { if (activo) setCaso(respuesta.caso); })
      .catch((e) => { if (activo) setError(e.message || 'No se pudo cargar el caso.'); });
    return () => { activo = false; };
  }, [id]);

  // Recién citado (CitarApoderado): cuando el caso ya se ve, se abre la carta. Se quita del
  // historial para que no vuelva a abrirse al regresar o recargar
  const abrirCarta = location.state?.abrirCarta;
  const casoVisible = String(caso?.id_caso) === id;
  useEffect(() => {
    if (!abrirCarta || !casoVisible) return undefined;
    const espera = setTimeout(() => {
      const { abrirCarta: _, ...resto } = location.state;
      navigate(`${location.pathname}${location.search}`, { replace: true, state: resto });
      carta.abrir(abrirCarta);
    }, ESPERA_CARTA_MS);
    return () => clearTimeout(espera);
  }, [abrirCarta, casoVisible]); // eslint-disable-line react-hooks/exhaustive-deps
  // La pantalla de origen pudo quedar desplazada: el caso se ve desde arriba
  useEffect(() => { if (location.state?.abrirCarta) window.scrollTo(0, 0); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const volver = { to: location.state?.returnTo || '/casos', label: location.state?.returnLabel || 'Casos' };
  const nombre = caso ? `${caso.nombres} ${caso.apellidos}` : 'Caso';
  const cerrado = caso?.estado === 'cerrado';
  const estado = caso && ESTADOS_CASO[caso.estado];
  // El alumno ya no figura en los datos sincronizados: no se agendan nuevas citaciones (el back
  // también lo impide); sí se registran resultados y se cierra el caso
  const sinAlumno = caso?.enDatos === false;
  const puedeCitar = !cerrado && !sinAlumno;
  // La ficha vuelve a este caso (y el menú sigue resaltando "Casos")
  const ficha = caso && {
    to: `/alumnos/${encodeURIComponent(caso.rut)}`,
    state: { returnTo: `/casos/${caso.id_caso}`, returnLabel: 'Caso' },
  };

  const cambiarEstado = async (nuevo) => {
    setGuardando(true);
    setError('');
    try {
      const respuesta = await actualizarCaso(caso.id_caso, nuevo === 'cerrado' ? { estado: nuevo, cierre: comentario } : { estado: nuevo });
      setCaso(respuesta.caso);
      setCerrando(false);
      setComentario('');
      avisar({ tipo: 'ok', texto: nuevo === 'cerrado' ? 'Caso cerrado.' : 'Caso reabierto.' });
    } catch (e) {
      setError(e.message || 'No se pudo guardar el caso.');
    } finally {
      setGuardando(false);
    }
  };

  const verActa = async (cit) => {
    const titulo = `Acta de la reunión del ${fechaCorta(cit.fecha)}`;
    setVistaActa({ titulo });
    try {
      setVistaActa({ titulo, archivo: await getArchivoEvidencia(cit.id_acta) });
    } catch (e) {
      setVistaActa({ titulo, error: e.message || 'No se pudo abrir la foto del acta.' });
    }
  };

  const quitarActa = async (cit) => {
    if (!window.confirm('¿Quitar la foto del acta firmada? Se borra del equipo y no se puede recuperar. El resultado de la reunión no cambia.')) return;
    try {
      await eliminarEvidencia(cit.id_acta);
      setCaso((await getCaso(id)).caso);
      avisar({ tipo: 'ok', texto: 'Foto del acta eliminada.' });
    } catch (e) {
      avisar({ tipo: 'error', texto: e.message || 'No se pudo eliminar la foto del acta.' });
    }
  };

  const citacionGuardada = ({ caso: actualizado, idCitacion, actaFallo }) => {
    const modo = panel?.modo;
    setPanel(null);
    setCaso(actualizado);
    // Al citar, la carta se abre sola para imprimirla, descargarla o enviarla
    if (modo === 'nueva' && idCitacion) carta.abrir(idCitacion);
    avisar(modo === 'nueva'
      ? { tipo: 'ok', texto: 'Apoderado citado.' }
      : { tipo: 'ok', texto: `Resultado guardado. El caso quedó "${ESTADOS_CASO[actualizado.estado]?.label || actualizado.estado}".` });
    if (actaFallo) avisar({ tipo: 'error', texto: `El resultado se guardó, pero la foto del acta no: ${actaFallo}` });
  };

  return (
    <>
      {/* Migas: "Casos › Nombre"; el primer tramo vuelve a donde se estaba */}
      <nav className="migas" aria-label="Ruta de navegación">
        <Link to={volver.to}><ChevronLeft size={16} aria-hidden="true" />{volver.label}</Link>
        <ChevronRight size={14} className="migas-separador" aria-hidden="true" />
        <span aria-current="page">{nombre}</span>
      </nav>
      <EncabezadoPagina titulo={nombre}
        subtitulo={caso ? `${caso.curso || 'Sin curso'} · ${formatearRut(caso.rut)} · Caso N° ${caso.id_caso}` : undefined}
        acciones={caso && (
          <>
            {puedeCitar && !caso.proximaCitacion && (
              <button type="button" className="btn" onClick={() => setPanel({ modo: 'nueva' })}>
                <CalendarPlus size={16} aria-hidden="true" /> Nueva citación
              </button>
            )}
            {/* Con una citación agendada, su carta queda a mano (también está en el historial) */}
            {caso.proximaCitacion && (
              <button type="button" className="btn" onClick={() => carta.abrir(caso.proximaCitacion.id_citacion)}
                title={`Ver, imprimir o enviar la carta de la citación del ${fechaHora(caso.proximaCitacion)}`}>
                <FileText size={16} aria-hidden="true" /> Ver carta
              </button>
            )}
            <Link className="btn ghost" {...ficha}><UserRound size={16} aria-hidden="true" /> Ver ficha</Link>
            <button type="button" className="btn ghost" onClick={() => documento.abrir('ficha', caso.id_caso)}
              title="Ver e imprimir la ficha del caso (datos, asistencia, citaciones y cierre)">
              <Printer size={16} aria-hidden="true" /> Imprimir
            </button>
            <MenuAcciones etiqueta="Más acciones del caso" opciones={[
              !cerrado && { id: 'cerrar', label: 'Cerrar caso', Icono: Lock, onClick: () => setCerrando(true) },
              cerrado && { id: 'reabrir', label: guardando ? 'Reabriendo…' : 'Reabrir caso', Icono: RotateCcw, disabled: guardando, onClick: () => cambiarEstado('abierto') },
            ]} />
          </>
        )} />
      {error && <p className="msg error" role="alert">{error}</p>}
      {!caso && !error && <EmptyState texto="Cargando el caso…" filas={2} />}

      {caso && (
        <>
          {sinAlumno && !cerrado && (
            <p className="msg aviso" role="status">
              <span>
                <b>{AVISO_SIN_ALUMNO}</b> No se pueden agendar nuevas citaciones: registra el resultado de las pendientes o cierra el caso.
              </span>
            </p>
          )}

          {caso.reincide && !cerrado && (
            <div className="msg aviso" role="status">
              <p>
                <b>Reincide:</b> {textoReincide(caso.reincide)} del {fechaCorta(caso.ultimaReunion.fecha)}, según los datos sincronizados.
              </p>
              {puedeCitar && !caso.proximaCitacion && (
                <button type="button" className="btn" onClick={() => setPanel({ modo: 'nueva' })}>Nueva citación</button>
              )}
            </div>
          )}

          {cerrando && (
            <section className="card form" aria-label="Cerrar caso">
              <h2>Cerrar caso</h2>
              <div className="field">
                <label htmlFor="caso-cierre">Comentario de cierre (opcional)</label>
                <textarea id="caso-cierre" className="input" rows={3} maxLength={1000} value={comentario} autoFocus
                  onChange={(e) => setComentario(e.target.value)} placeholder="Ej.: la asistencia mejoró después del compromiso" />
              </div>
              {caso.proximaCitacion && (
                <p className="muted">
                  La citación del {fechaHora(caso.proximaCitacion)} sigue agendada. Si ya no se hará, regístrala como cancelada.
                </p>
              )}
              <div className="row">
                <button type="button" className="btn" disabled={guardando} onClick={() => cambiarEstado('cerrado')}>
                  {guardando ? 'Guardando…' : 'Cerrar caso'}
                </button>
                <button type="button" className="btn ghost" disabled={guardando} onClick={() => setCerrando(false)}>Cancelar</button>
              </div>
            </section>
          )}

          {/* Resumen */}
          <section className="card">
            <div className="caso-resumen">
              <div className="caso-dato">
                <span className="etiqueta">Estado</span>
                <span className="tags start">
                  <span className={`tag ${estado?.clase || ''}`}>{estado?.label || caso.estado}</span>
                  {caso.reincide && !cerrado && <span className="tag bad">Reincide</span>}
                  {sinAlumno && !cerrado && <span className="tag warn" title={AVISO_SIN_ALUMNO}>{ETIQUETA_SIN_ALUMNO}</span>}
                </span>
              </div>
              <div className="caso-dato">
                <span className="etiqueta">Motivo</span>
                <b>{etiquetaMotivo(caso.motivo)}</b>
              </div>
              <div className="caso-dato">
                <span className="etiqueta">Abierto el</span>
                <b>{fechaDeIso(caso.creado_en)}</b>
                {caso.creado_por && <span className="muted">por {caso.creado_por}</span>}
              </div>
              <div className="caso-dato">
                <span className="etiqueta">Próxima citación</span>
                <b>{caso.proximaCitacion ? fechaHora(caso.proximaCitacion) : '—'}</b>
                {caso.proximaCitacion?.lugar && <span className="muted">{caso.proximaCitacion.lugar}</span>}
              </div>
              {(caso.descripcion || caso.clave_alerta) && (
                <div className="caso-dato caso-descripcion">
                  <span className="etiqueta">Descripción</span>
                  {caso.descripcion && <p>{caso.descripcion}</p>}
                  {caso.clave_alerta && <span className="muted">Abierto desde una alerta de Auditoría.</span>}
                </div>
              )}
            </div>
          </section>

          {/* Línea de tiempo */}
          <section className="card">
            <div className="card-cab"><h2>Historial</h2></div>
            <ol className="linea-tiempo">
              <li>
                <div className="linea-tiempo-cab">
                  <b>Caso abierto {fechaDeIso(caso.creado_en)}</b>
                  <span className="muted">{caso.creado_por ? ` · ${caso.creado_por}` : ''}</span>
                </div>
                <p className="muted">Motivo: {etiquetaMotivo(caso.motivo)}</p>
              </li>
              {caso.citaciones.map((cit) => {
                const estadoCit = ESTADOS_CITACION[cit.estado];
                return (
                  <li key={cit.id_citacion} className={estadoCit?.clase || undefined}>
                    <div className="linea-tiempo-cab">
                      <b>Citación {fechaHora(cit)}</b>
                      <span className={`tag ${estadoCit?.clase || ''}`}>{estadoCit?.label || cit.estado}</span>
                    </div>
                    {cit.lugar && <p className="muted">{cit.lugar}</p>}
                    {cit.estado === 'realizada' && (
                      <>
                        {cit.acuerdos && <p>{cit.acuerdos}</p>}
                        <p className="muted">
                          {cit.compromiso ? 'Firmó compromiso' : 'Sin compromiso firmado'}
                          {cit.revisar_el ? ` · Revisar el ${fechaCorta(cit.revisar_el)}` : ''}
                        </p>
                      </>
                    )}
                    <div className="linea-tiempo-acciones">
                      {cit.estado !== 'cancelada' && (
                        <button type="button" className="linkbtn" onClick={() => carta.abrir(cit.id_citacion)}>
                          <FileText size={15} aria-hidden="true" /> Ver carta
                        </button>
                      )}
                      {/* Acta para firmar: antes de la reunión, para llenar a mano; después, con lo registrado */}
                      {(cit.estado === 'agendada' || cit.estado === 'realizada') && (
                        <button type="button" className="linkbtn" onClick={() => documento.abrir('acta', cit.id_citacion)}>
                          <FileSignature size={15} aria-hidden="true" /> Acta
                        </button>
                      )}
                      {cit.id_acta && (
                        <>
                          <button type="button" className="linkbtn" onClick={() => verActa(cit)}>
                            <Paperclip size={15} aria-hidden="true" /> Ver acta firmada
                          </button>
                          <button type="button" className="linkbtn peligro" onClick={() => quitarActa(cit)}>
                            <Trash2 size={15} aria-hidden="true" /> Quitar foto
                          </button>
                        </>
                      )}
                      <button type="button" className="linkbtn" onClick={() => setPanel({ modo: 'resultado', citacion: cit })}>
                        <ClipboardCheck size={15} aria-hidden="true" /> {cit.estado === 'agendada' ? 'Registrar resultado' : 'Cambiar resultado'}
                      </button>
                    </div>
                  </li>
                );
              })}
              {cerrado && (
                <li className="cerrado">
                  <div className="linea-tiempo-cab">
                    <b>Caso cerrado</b>
                    <span className="muted">{fechaDeIso(caso.cerrado_en)}</span>
                  </div>
                  {caso.cierre && <p>{caso.cierre}</p>}
                </li>
              )}
            </ol>
          </section>
        </>
      )}

      <CitacionSheet abierto={Boolean(panel)} onCerrar={() => setPanel(null)} modo={panel?.modo}
        idCaso={caso?.id_caso} citacion={panel?.citacion} alumno={nombre} onGuardado={citacionGuardada} />
      <VistaCarta carta={carta} />
      <VistaDocumentoCaso documento={documento} />
      <VistaPreviaArchivo abierta={Boolean(vistaActa)} titulo="Acta firmada" subtitulo={vistaActa?.titulo}
        archivo={vistaActa?.archivo} cargando={Boolean(vistaActa) && !vistaActa.archivo && !vistaActa.error}
        textoCargando="Abriendo la foto del acta…" error={vistaActa?.error} onCerrar={() => setVistaActa(null)} />
    </>
  );
}
