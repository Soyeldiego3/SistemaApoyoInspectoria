import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, X } from 'lucide-react';
import { getCalendarioEscolar, guardarCalendarioEscolar, restablecerCalendarioEscolar } from '../../servicios/api.js';
import { sincronizarPortal } from '../../servicios/portal.js';
import { olvidarDiasEscolares } from '../../hooks/feriados.js';
import { useDetalleSync } from '../../hooks/detalleSync.js';
import { fechaCorta } from '../../utilidades/fechas.js';
import { TIPOS_PERIODO, etiquetaPeriodo, tipoPeriodo } from '../../logica/calendarioEscolar.js';
import Desplegable from '../ui/Desplegable.jsx';
import { useAuth } from '../../contextos/auth.jsx';
import { useAvisos } from '../../contextos/avisos.jsx';

// Ajustes → Año escolar: último día de clases y períodos sin clases del año (services/calendario_escolar.js).
// Cada período tiene un tipo (Vacaciones, Receso, Interferiado, Suspensión de clases: se ve con su
// marca y color en los calendarios) y una descripción opcional.
// Con ellos el back cuenta los días de clases: los que quedan del año (riesgo por asistencia) y los
// que faltan descargar en Auditoría → Por clase. Además, lo que el portal traiga en vacaciones no
// se guarda ni cuenta: al agregar un receso, el back borra lo guardado en esos días; al quitarlo
// (o acortarlo), responde diasLiberados y aquí se ofrece volver a traer esos días del portal.
// Sin guardar se usan los valores por defecto (calendario MINEDUC de la Región Metropolitana).
// Solo un administrador lo cambia; el back valida.
const MAX_PERIODOS = 12; // mismo máximo que el back

export default function CalendarioEscolar() {
  const { esAdmin } = useAuth();
  const avisar = useAvisos();
  const navigate = useNavigate();
  const anio = new Date().getFullYear();
  const [calendario, setCalendario] = useState(null); // lo guardado (o por defecto)
  const [fin, setFin] = useState('');
  const [vacaciones, setVacaciones] = useState([]);
  const [ocupado, setOcupado] = useState(null); // null | 'guardar' | 'restablecer'
  const [error, setError] = useState('');
  const [liberados, setLiberados] = useState(null); // { desde, hasta }: días que volvieron a contar
  const [trayendo, setTrayendo] = useState(false);
  const detalle = useDetalleSync(trayendo);

  const mostrar = (c) => {
    setCalendario(c);
    setFin(c.fin);
    setVacaciones(c.vacaciones.map((v) => ({ ...v, tipo: tipoPeriodo(v.tipo), nombre: v.nombre || '' })));
  };

  useEffect(() => {
    let activo = true;
    getCalendarioEscolar(anio)
      .then(({ calendario: c }) => { if (activo) mostrar(c); })
      .catch((e) => { if (activo) setError(e.message || 'No se pudo cargar el año escolar.'); });
    return () => { activo = false; };
  }, [anio]);

  const cambiarPeriodo = (i, campo, valor) => {
    setVacaciones((lista) => lista.map((v, j) => {
      if (j !== i) return v;
      // Al elegir "Desde" sin "Hasta", termina el mismo día (un interferiado o una suspensión de un día)
      if (campo === 'desde' && valor && !v.hasta) return { ...v, desde: valor, hasta: valor };
      return { ...v, [campo]: valor };
    }));
  };
  // El primero suelen ser las vacaciones de invierno; los siguientes, recesos
  const agregarPeriodo = () => setVacaciones((lista) => [
    ...lista, { tipo: lista.length ? 'receso' : 'vacaciones', nombre: '', desde: '', hasta: '' },
  ]);
  const quitarPeriodo = (i) => setVacaciones((lista) => lista.filter((_, j) => j !== i));

  const hacer = async (accion, fn, texto) => {
    setOcupado(accion);
    setError('');
    try {
      const { calendario: c, diasLiberados } = await fn();
      olvidarDiasEscolares(); // Auditoría y los calendarios vuelven a preguntar qué días tienen clases
      mostrar(c);
      setLiberados(diasLiberados || null);
      avisar({ tipo: 'ok', texto });
    } catch (e) {
      setError(e.message || 'No se pudo guardar el año escolar.');
    } finally {
      setOcupado(null);
    }
  };

  const guardar = (e) => {
    e.preventDefault();
    hacer('guardar', () => guardarCalendarioEscolar({ anio, fin, vacaciones }), 'Año escolar guardado.');
  };
  const restablecer = () => {
    if (!window.confirm(`Se volverá a las fechas por defecto de ${anio} (calendario MINEDUC). ¿Continuar?`)) return;
    hacer('restablecer', () => restablecerCalendarioEscolar(anio), 'Se restablecieron las fechas por defecto.');
  };

  // Los días que dejaron de ser vacaciones se borraron cuando lo eran: se vuelven a pedir al portal
  // (sincronización por rango: solo la asistencia de esos meses, como en Auditoría)
  const traerDelPortal = async () => {
    setTrayendo(true);
    setError('');
    try {
      const respuesta = await sincronizarPortal({ navigate, cuerpo: liberados });
      // null = faltaban credenciales y se fue a Ajustes → Sincronización
      if (respuesta) {
        setLiberados(null);
        avisar({ tipo: 'ok', texto: 'Se trajo del portal la asistencia de esos días.' });
      }
    } catch (e) {
      setError(e.message || 'No se pudo traer la asistencia del portal.');
    } finally {
      setTrayendo(false);
    }
  };

  const bloqueado = !esAdmin || ocupado !== null || trayendo || !calendario;

  return (
    <section className="card calendario-escolar">
      <div className="card-cab">
        <div>
          <h2>Año escolar {anio}</h2>
          <p className="muted">
            Se usan para contar los días de clases: los que quedan del año (riesgo por asistencia) y los que faltan
            descargar en Auditoría → Por clase. La asistencia de los días sin clases (vacaciones, recesos,
            interferiados y suspensiones) no cuenta, aunque el portal la traiga. Revisa el calendario escolar del
            MINEDUC de tu región.
          </p>
        </div>
        {calendario?.porDefecto && <span className="tag">Valores por defecto</span>}
      </div>

      {!calendario && !error && <p className="muted">Cargando…</p>}

      {calendario && (
        <form onSubmit={guardar} className="calendario-escolar-form">
          <label className="field calendario-escolar-fin">
            <span>Último día de clases</span>
            <input className="input" type="date" required value={fin} disabled={bloqueado}
              min={`${anio}-10-01`} max={`${anio}-12-31`} onChange={(e) => setFin(e.target.value)} />
          </label>

          <fieldset className="calendario-escolar-vacaciones" disabled={bloqueado}>
            <legend>Vacaciones, recesos y días sin clases</legend>
            {vacaciones.length > 0 && (
              <div className="calendario-escolar-cab muted" aria-hidden="true">
                <span>Tipo</span><span>Descripción</span><span>Desde</span><span>Hasta</span><span />
              </div>
            )}
            {vacaciones.map((v, i) => (
              <div key={i} className="calendario-escolar-fila">
                <Desplegable valor={v.tipo} opciones={TIPOS_PERIODO} disabled={bloqueado}
                  etiqueta={`Tipo del período ${i + 1}`} onChange={(tipo) => cambiarPeriodo(i, 'tipo', tipo)} />
                <input className="input" type="text" maxLength={40} value={v.nombre}
                  aria-label={`Descripción del período ${i + 1} (opcional)`} placeholder="Descripción (opcional)"
                  onChange={(e) => cambiarPeriodo(i, 'nombre', e.target.value)} />
                <input className="input" type="date" required value={v.desde} min={`${anio}-01-01`} max={fin || undefined}
                  aria-label={`Desde (período ${i + 1})`} onChange={(e) => cambiarPeriodo(i, 'desde', e.target.value)} />
                <input className="input" type="date" required value={v.hasta} min={v.desde || `${anio}-01-01`} max={fin || undefined}
                  aria-label={`Hasta (período ${i + 1})`} onChange={(e) => cambiarPeriodo(i, 'hasta', e.target.value)} />
                <button type="button" className="btn ghost calendario-escolar-quitar" onClick={() => quitarPeriodo(i)}
                  aria-label={`Quitar ${v.nombre || etiquetaPeriodo(v.tipo)} (período ${i + 1})`} title="Quitar">
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            {!vacaciones.length && <p className="muted">Sin períodos: todos los días hábiles cuentan como días de clases.</p>}
            {vacaciones.length < MAX_PERIODOS && (
              <button type="button" className="linkbtn calendario-escolar-agregar" onClick={agregarPeriodo}>
                <Plus size={14} aria-hidden="true" /> Agregar período
              </button>
            )}
          </fieldset>

          {liberados && (
            <div className="msg aviso" role="status">
              <span>
                {liberados.desde === liberados.hasta
                  ? `El ${fechaCorta(liberados.desde)} vuelve a ser día de clases`
                  : `Del ${fechaCorta(liberados.desde)} al ${fechaCorta(liberados.hasta)} vuelven a ser días de clases`},
                pero su asistencia se quitó cuando no tenían clases. Tráela del portal para que cuente.
              </span>
              <button type="button" className="btn" disabled={trayendo} onClick={traerDelPortal}>
                {trayendo ? (detalle || 'Trayendo…') : 'Traer del portal'}
              </button>
            </div>
          )}
          {error && <p className="msg error" role="alert">{error}</p>}
          {!esAdmin && <p className="muted">Solo un administrador puede cambiarlo.</p>}

          {esAdmin && (
            <div className="calendario-escolar-acciones">
              <button type="button" className="btn ghost" disabled={bloqueado || calendario.porDefecto} onClick={restablecer}>
                {ocupado === 'restablecer' ? 'Restableciendo…' : 'Restablecer valores por defecto'}
              </button>
              <button type="submit" className="btn" disabled={bloqueado}>
                {ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          )}
        </form>
      )}
    </section>
  );
}
