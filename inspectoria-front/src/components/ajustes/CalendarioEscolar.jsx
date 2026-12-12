import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { getCalendarioEscolar, guardarCalendarioEscolar, restablecerCalendarioEscolar } from '../../servicios/api.js';
import { olvidarDiasEscolares } from '../../hooks/feriados.js';
import { useAuth } from '../../contextos/auth.jsx';
import { useAvisos } from '../../contextos/avisos.jsx';

// Ajustes → Año escolar: último día de clases y vacaciones del año (services/calendario_escolar.js).
// Con ellos el back cuenta los días de clases: los que quedan del año (riesgo por asistencia) y los
// que faltan descargar en Auditoría → Por clase. Sin guardar se usan los valores por defecto
// (calendario MINEDUC de la Región Metropolitana). Solo un administrador lo cambia; el back valida.
const MAX_PERIODOS = 6;

export default function CalendarioEscolar() {
  const { esAdmin } = useAuth();
  const avisar = useAvisos();
  const anio = new Date().getFullYear();
  const [calendario, setCalendario] = useState(null); // lo guardado (o por defecto)
  const [fin, setFin] = useState('');
  const [vacaciones, setVacaciones] = useState([]);
  const [ocupado, setOcupado] = useState(null); // null | 'guardar' | 'restablecer'
  const [error, setError] = useState('');

  const mostrar = (c) => {
    setCalendario(c);
    setFin(c.fin);
    setVacaciones(c.vacaciones.map((v) => ({ ...v })));
  };

  useEffect(() => {
    let activo = true;
    getCalendarioEscolar(anio)
      .then(({ calendario: c }) => { if (activo) mostrar(c); })
      .catch((e) => { if (activo) setError(e.message || 'No se pudo cargar el año escolar.'); });
    return () => { activo = false; };
  }, [anio]);

  const cambiarPeriodo = (i, campo, valor) => {
    setVacaciones((lista) => lista.map((v, j) => (j === i ? { ...v, [campo]: valor } : v)));
  };
  const agregarPeriodo = () => setVacaciones((lista) => [
    ...lista, { nombre: lista.length ? '' : 'Vacaciones de invierno', desde: '', hasta: '' },
  ]);
  const quitarPeriodo = (i) => setVacaciones((lista) => lista.filter((_, j) => j !== i));

  const hacer = async (accion, fn, texto) => {
    setOcupado(accion);
    setError('');
    try {
      const { calendario: c } = await fn();
      olvidarDiasEscolares(); // Auditoría vuelve a preguntar qué días tienen clases
      mostrar(c);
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

  const bloqueado = !esAdmin || ocupado !== null || !calendario;

  return (
    <section className="card calendario-escolar">
      <div className="card-cab">
        <div>
          <h2>Año escolar {anio}</h2>
          <p className="muted">
            Se usan para contar los días de clases: los que quedan del año (riesgo por asistencia) y los que faltan
            descargar en Auditoría → Por clase. Revisa el calendario escolar del MINEDUC de tu región.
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
            <legend>Vacaciones y recesos</legend>
            {vacaciones.length > 0 && (
              <div className="calendario-escolar-cab muted" aria-hidden="true">
                <span>Nombre</span><span>Desde</span><span>Hasta</span><span />
              </div>
            )}
            {vacaciones.map((v, i) => (
              <div key={i} className="calendario-escolar-fila">
                <input className="input" type="text" required maxLength={40} value={v.nombre}
                  aria-label={`Nombre del período ${i + 1}`} placeholder="Ej.: Receso de septiembre"
                  onChange={(e) => cambiarPeriodo(i, 'nombre', e.target.value)} />
                <input className="input" type="date" required value={v.desde} min={`${anio}-01-01`} max={fin || undefined}
                  aria-label={`Desde (período ${i + 1})`} onChange={(e) => cambiarPeriodo(i, 'desde', e.target.value)} />
                <input className="input" type="date" required value={v.hasta} min={v.desde || `${anio}-01-01`} max={fin || undefined}
                  aria-label={`Hasta (período ${i + 1})`} onChange={(e) => cambiarPeriodo(i, 'hasta', e.target.value)} />
                <button type="button" className="btn ghost calendario-escolar-quitar" onClick={() => quitarPeriodo(i)}
                  aria-label={`Quitar ${v.nombre || `el período ${i + 1}`}`} title="Quitar">
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
            {!vacaciones.length && <p className="muted">Sin vacaciones: todos los días hábiles cuentan como días de clases.</p>}
            {vacaciones.length < MAX_PERIODOS && (
              <button type="button" className="linkbtn calendario-escolar-agregar" onClick={agregarPeriodo}>
                <Plus size={14} aria-hidden="true" /> Agregar período
              </button>
            )}
          </fieldset>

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
