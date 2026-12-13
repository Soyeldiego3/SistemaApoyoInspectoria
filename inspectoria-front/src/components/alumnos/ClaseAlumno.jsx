import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { EmptyState } from '../ui/Skeleton.jsx';
import { Leyenda } from '../auditoria/PorClase.jsx';
import { extraerAsistenciaClase, getAsistenciaClaseSemana, iniciarTareaClase } from '../../servicios/api.js';
import { MENSAJES_PORTAL, sincronizarPortal } from '../../servicios/portal.js';
import { useDetalleSync } from '../../hooks/detalleSync.js';
import { useFeriados, useVacaciones } from '../../hooks/feriados.js';
import {
  ESTADOS_CLASE, diasConRegreso, diasHabiles, etiquetaBloque, grillaAlumno, resumenSemanaAlumno,
} from '../../logica/claseAlumno.js';
import { etiquetaPeriodo } from '../../logica/calendarioEscolar.js';
import { diaSemana, fechaCorta, fechaLocal } from '../../utilidades/fechas.js';
import { inicioAnioEscolar, rangoSemana, semanaDeFecha } from '../../utilidades/periodos.js';
import { plural } from '../../utilidades/texto.js';
import { llevarALaVista } from '../../hooks/pantalla.js';

// Pestaña "Por clase" de la ficha: asistencia por bloque horario del alumno en una semana
// (bloques × lunes a viernes). La semana va en la URL (?semana=0 esta, -1 la anterior…). Con
// ?fecha= (un día abierto desde Auditoría → Por clase, semana) y sin ?semana=, se abre la semana de
// ese día, con su columna marcada y a la vista; al cambiar de semana se quita la fecha.
// Por bloque solo hay lo que se trajo del portal (hoy en la sincronización completa y las semanas
// traídas a mano), y se borra al cerrar la app si "limpiar al cerrar" está activo: los días sin
// datos muestran "·" y "Traer la semana" descarga los que faltan (todos los cursos, como en
// Auditoría → Por clase; en el teléfono se le pide al PC).

const diaCorto = (fecha) => `${diaSemana(fecha).slice(0, 3)} ${fecha.slice(8)}`;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// ?semana=: 0 o negativo (no se mira el futuro)
const leerSemana = (valor) => {
  const n = Number.parseInt(valor, 10);
  return Number.isFinite(n) && n < 0 ? n : 0;
};

export default function ClaseAlumno({ rut, curso }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fechaUrl = searchParams.get('fecha') || '';
  const fecha = FECHA.test(fechaUrl) ? fechaUrl : '';
  const semana = searchParams.has('semana') || !fecha
    ? leerSemana(searchParams.get('semana'))
    : Math.min(0, semanaDeFecha(fecha));
  const { desde, hasta } = rangoSemana(semana);
  // No se retrocede a semanas que terminan antes del inicio del año escolar (marzo)
  const hayAnterior = rangoSemana(semana - 1).hasta >= inicioAnioEscolar();
  const cambiarSemana = (n) => {
    const params = new URLSearchParams(searchParams);
    params.delete('fecha');
    if (n === 0) params.delete('semana'); else params.set('semana', String(n));
    setSearchParams(params, { replace: true, state: location.state });
  };

  const [datos, setDatos] = useState(null); // respuesta de GET /asistencia/clase (solo este alumno)
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [avisos, setAvisos] = useState([]);
  const [trayendo, setTrayendo] = useState(false);
  const detalle = useDetalleSync(trayendo);
  const consulta = useRef(0);
  const controller = useRef(null);

  const feriados = useFeriados(desde, hasta);
  const vacaciones = useVacaciones(desde, hasta);

  const cargar = useCallback(async () => {
    const n = ++consulta.current;
    setCargando(true);
    setError('');
    try {
      const respuesta = await getAsistenciaClaseSemana({ curso, desde, hasta, rut });
      if (n === consulta.current) setDatos(respuesta);
    } catch (e) {
      if (n !== consulta.current) return;
      setDatos(null);
      setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : e.message);
    } finally {
      if (n === consulta.current) setCargando(false);
    }
  }, [curso, desde, hasta, rut]);

  useEffect(() => {
    setAvisos([]);
    cargar();
  }, [cargar]);

  useEffect(() => {
    controller.current = new AbortController();
    return () => controller.current?.abort();
  }, []);

  const traerSemana = async () => {
    setTrayendo(true);
    setError('');
    setAvisos([]);
    const rango = { desde, hasta };
    try {
      const respuesta = await sincronizarPortal({
        navigate,
        signal: controller.current?.signal,
        accion: () => extraerAsistenciaClase(rango),
        tareaTelefono: { tipo: 'clase', parametros: rango, iniciar: () => iniciarTareaClase(rango) },
      });
      if (respuesta) {
        setAvisos(respuesta.advertencias || []);
        await cargar();
      }
    } catch (e) {
      if (e.name !== 'AbortError') setError(MENSAJES_PORTAL[e.code] || e.message);
    } finally {
      if (!controller.current?.signal.aborted) setTrayendo(false);
    }
  };

  const vigentes = datos?.desde === desde ? datos : null;
  const columnas = diasHabiles(desde, hasta);
  const deClases = new Set(vigentes?.dias || []);
  const faltantes = vigentes?.faltantes || [];
  const dias = vigentes?.cursos?.[0]?.alumnos?.[0]?.dias || {};
  const filas = grillaAlumno(dias, columnas);
  const regresos = diasConRegreso(dias);
  const resumen = resumenSemanaAlumno(dias);
  const hoy = fechaLocal(new Date());

  // El día abierto desde Auditoría (?fecha=), si está en la semana que se ve: su columna va marcada
  const destacada = fecha && columnas.includes(fecha) ? fecha : '';
  const conDestacada = (clase, d) => [clase, d === destacada && 'ficha-clase-destacada'].filter(Boolean).join(' ') || undefined;
  const panel = useRef(null);
  const columnaDestacada = useRef(null);
  const llevada = useRef('');
  // Una vez cargada la semana, la tabla queda a la vista y, si se desplaza a lo ancho (teléfono),
  // con la columna del día al centro
  useEffect(() => {
    if (!destacada || !vigentes || llevada.current === destacada) return;
    llevada.current = destacada;
    const th = columnaDestacada.current;
    const caja = th?.closest('.clase-tabla-caja');
    if (caja && caja.scrollWidth > caja.clientWidth) {
      caja.scrollLeft = th.offsetLeft + (th.offsetWidth - caja.clientWidth) / 2;
    }
    llevarALaVista(panel.current, { block: 'start' });
  }, [destacada, vigentes]);

  // Por qué un día no tiene clases (cabecera atenuada)
  const motivoSinClases = (d) => {
    if (feriados.has(d)) return `Feriado: ${feriados.get(d)}`;
    const periodo = vacaciones.get(d);
    if (periodo) return periodo.nombre || etiquetaPeriodo(periodo.tipo);
    if (d > hoy) return 'Día que aún no llega';
    return 'Sin clases';
  };

  const textoResumen = !resumen.diasConDatos ? null
    : resumen.faltas || resumen.atrasos
      ? [
        resumen.faltas > 0 && `${plural(resumen.faltas, 'bloque')} ausente`,
        resumen.atrasos > 0 && plural(resumen.atrasos, 'atraso'),
        resumen.diasPerdidos > 0 && `faltó y volvió ${plural(resumen.diasPerdidos, 'día')}`,
      ].filter(Boolean).join(' · ')
      : 'Sin faltas ni atrasos en los días con datos';

  let contenido;
  if (cargando && !vigentes) {
    contenido = <EmptyState texto="Cargando…" filas={3} />;
  } else if (vigentes && !deClases.size) {
    contenido = (
      <section className="card" role="status">
        <h2>Semana sin clases</h2>
        <p className="muted" style={{ marginTop: 8 }}>No hay días de clases entre el {fechaCorta(desde)} y el {fechaCorta(hasta)}.</p>
      </section>
    );
  } else if (vigentes && !filas.length) {
    contenido = (
      <section className="card" role="status">
        <h2>Sin datos por bloque</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Esta semana todavía no se trae la asistencia por clase del portal. Usa "Traer la semana".
        </p>
      </section>
    );
  } else if (vigentes) {
    contenido = (
      <div className="card clase-tabla-caja ficha-clase-caja">
        <table className="clase-tabla ficha-clase-tabla" aria-label={`Asistencia por bloque del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`}>
          <colgroup>
            <col className="ficha-clase-col-bloque" />
            {columnas.map((d) => <col key={d} />)}
          </colgroup>
          <thead>
            <tr>
              <th>Bloque</th>
              {columnas.map((d) => (
                <th key={d} className={conDestacada(deClases.has(d) ? '' : 'clase-dia-fuera', d)}
                  ref={d === destacada ? columnaDestacada : undefined}
                  title={deClases.has(d) ? `${diaSemana(d)} ${fechaCorta(d)}` : motivoSinClases(d)}>
                  {diaCorto(d)}
                  {regresos.has(d) && (
                    <span className="tag bad clase-parcial ficha-clase-regreso"
                      title="Faltó a un bloque y volvió a uno posterior">Faltó y volvió</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={`${f.hora_inicio}|${f.hora_fin}`}>
                <th scope="row">{f.hora_inicio}<span className="muted"> – {f.hora_fin}</span></th>
                {f.celdas.map((estado, i) => {
                  const d = columnas[i];
                  if (!deClases.has(d)) return <td key={d} className={conDestacada('clase-dia-fuera', d)} />;
                  if (!dias[d]) return <td key={d} className={conDestacada('', d)} title="Sin datos de este día">·</td>;
                  return (
                    <td key={d} className={conDestacada(estado ? `estado-${estado}` : '', d)}
                      title={`${diaCorto(d)} · ${etiquetaBloque(f)}: ${estado ? ESTADOS_CLASE[estado]?.texto || estado : 'Sin registro'}`}>
                      {estado || '–'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="ficha-clase" role="tabpanel" ref={panel}>
      <div className="ficha-clase-cab">
        <div className="ficha-clase-semana" role="group" aria-label="Semana">
          <button type="button" className="iconbtn" aria-label="Semana anterior" disabled={!hayAnterior}
            onClick={() => cambiarSemana(semana - 1)}><ChevronLeft size={18} /></button>
          <span aria-live="polite">
            {semana === 0 ? 'Esta semana' : semana === -1 ? 'Semana anterior' : 'Semana'}
            <span className="muted"> · {fechaCorta(desde)} al {fechaCorta(hasta)}</span>
          </span>
          <button type="button" className="iconbtn" aria-label="Semana siguiente" disabled={semana >= 0}
            onClick={() => cambiarSemana(semana + 1)}><ChevronRight size={18} /></button>
        </div>
        {faltantes.length > 0 && (
          <button type="button" className="btn ghost" onClick={traerSemana} disabled={trayendo}
            title="Descarga la asistencia por clase de todos los cursos en los días que faltan de esta semana">
            <RefreshCw size={16} className={trayendo ? 'audit-spin' : undefined} aria-hidden="true" />
            {trayendo ? (detalle || 'Trayendo…') : `Traer la semana (${plural(faltantes.length, 'día')})`}
          </button>
        )}
      </div>

      {textoResumen && (
        <p className="ficha-clase-resumen">
          <b>{textoResumen}</b>
          {faltantes.length > 0 && <span className="muted"> · faltan datos de {faltantes.map(diaCorto).join(', ')}</span>}
        </p>
      )}
      {error && <p className="msg error" role="alert">{error}</p>}
      {avisos.map((a) => <p key={a} className="msg aviso">{a}</p>)}
      {contenido}
      {filas.length > 0 && <Leyenda />}
    </div>
  );
}
