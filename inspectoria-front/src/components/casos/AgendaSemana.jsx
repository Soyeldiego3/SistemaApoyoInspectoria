import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../ui/Skeleton.jsx';
import { getAgendaCasos } from '../../servicios/api.js';
import { useFeriados, useVacaciones } from '../../hooks/feriados.js';
import { etiquetaPeriodo } from '../../logica/calendarioEscolar.js';
import { etiquetaMotivo } from '../../logica/casos.js';
import { ESTADOS_AGENDA, estadoCitacion, grillaAgenda } from '../../logica/agenda.js';
import { diasHabiles } from '../../logica/claseAlumno.js';
import { diaSemana, fechaCorta, fechaLocal } from '../../utilidades/fechas.js';
import { plural } from '../../utilidades/texto.js';

// Casos → Agenda como calendario: bloques de 30 min (08:00 a 17:30) × lunes a viernes de una
// semana, como la asistencia por bloque de la ficha (ClaseAlumno.jsx). Trae la agenda con historial
// (agendadas, por registrar, realizadas y "no asistió"). Cada citación abre su caso, que tiene la
// carta y "Registrar resultado" (un menú dentro de la tabla quedaría cortado por su desplazamiento).
// La semana (desde/hasta) la maneja Cases.jsx, que también la exporta.

const diaCorto = (fecha) => `${diaSemana(fecha).slice(0, 3)} ${fecha.slice(8)}`;

export default function AgendaSemana({ desde, hasta, recarga = 0, rutaRetorno }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const feriados = useFeriados(desde, hasta);
  const vacaciones = useVacaciones(desde, hasta);

  useEffect(() => {
    let activo = true;
    setError('');
    getAgendaCasos({ desde, hasta, historial: true })
      .then((r) => { if (activo) setDatos(r); })
      .catch((e) => {
        if (!activo) return;
        setDatos(null);
        setError(e instanceof TypeError ? 'No hay conexión con el servidor local.' : (e.message || 'No se pudo cargar la agenda.'));
      });
    return () => { activo = false; };
  }, [desde, hasta, recarga]);

  if (error) return <p className="msg error" role="alert">{error}</p>;
  const vigentes = datos?.desde === desde && datos?.hasta === hasta ? datos : null;
  if (!vigentes) return <EmptyState texto="Cargando la semana…" filas={3} />;

  const hoy = fechaLocal(new Date());
  const dias = diasHabiles(desde, hasta);
  const filas = grillaAgenda(vigentes.citaciones, dias);
  const porEstado = (e) => vigentes.citaciones.filter((c) => estadoCitacion(c, hoy) === e).length;
  // Por qué un día no tiene clases (cabecera y columna atenuadas; igual se ven sus citaciones)
  const sinClases = (d) => {
    if (feriados.has(d)) return `Feriado: ${feriados.get(d)}`;
    const periodo = vacaciones.get(d);
    return periodo ? (periodo.nombre || etiquetaPeriodo(periodo.tipo)) : '';
  };
  // Total y, si hay más de un estado, cuántas de cada uno
  const desglose = [
    porEstado('agendada') > 0 && `${porEstado('agendada')} agendadas`,
    porEstado('vencida') > 0 && `${porEstado('vencida')} por registrar`,
    porEstado('realizada') > 0 && `${porEstado('realizada')} realizadas`,
    porEstado('no_asistio') > 0 && `${porEstado('no_asistio')} no asistió`,
  ].filter(Boolean);
  const resumen = [
    vigentes.citaciones.length ? plural(vigentes.citaciones.length, 'citación', 'citaciones') : 'Sin citaciones esta semana',
    ...(desglose.length > 1 ? desglose : []),
  ].join(' · ');

  return (
    <>
      <p className="ficha-clase-resumen"><b>{resumen}</b></p>
      <div className="card clase-tabla-caja agenda-semana-caja">
        <table className="clase-tabla agenda-semana-tabla" aria-label={`Citaciones del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`}>
          <colgroup>
            <col className="agenda-semana-col-hora" />
            {dias.map((d) => <col key={d} />)}
          </colgroup>
          <thead>
            <tr>
              <th>Hora</th>
              {dias.map((d) => {
                const motivo = sinClases(d);
                return (
                  <th key={d} className={[motivo && 'agenda-sin-clases', d === hoy && 'agenda-hoy'].filter(Boolean).join(' ') || undefined}
                    title={motivo || `${diaSemana(d)} ${fechaCorta(d)}`} aria-current={d === hoy ? 'date' : undefined}>
                    {diaCorto(d)}
                    {motivo && <span className="agenda-semana-motivo">{motivo}</span>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.hora}>
                <th scope="row">{f.hora}<span className="muted"> – {f.horaFin}</span></th>
                {f.celdas.map((lista, i) => {
                  const d = dias[i];
                  const clases = [sinClases(d) && 'agenda-sin-clases', d === hoy && 'agenda-hoy'].filter(Boolean).join(' ');
                  return (
                    <td key={d} className={clases || undefined}>
                      {lista.map((cit) => {
                        const estado = estadoCitacion(cit, hoy);
                        const detalle = `${cit.curso} · ${etiquetaMotivo(cit.motivo)}`;
                        return (
                          <Link key={cit.id_citacion} to={`/casos/${cit.id_caso}`}
                            state={{ returnTo: rutaRetorno, returnLabel: 'Agenda' }}
                            className={`agenda-cita estado-${estado}`}
                            title={`${diaSemana(d)} ${fechaCorta(d)}, ${cit.hora} · ${cit.apellidos}, ${cit.nombres} · ${detalle}`
                              + ` · ${cit.lugar}\n${ESTADOS_AGENDA[estado]?.label || estado} · Toca para abrir el caso`}>
                            <b>{cit.apellidos}, {cit.nombres}</b>
                            <span>{estado === 'agendada' ? detalle : `${cit.curso} · ${ESTADOS_AGENDA[estado]?.label || estado}`}</span>
                          </Link>
                        );
                      })}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="legend agenda-semana-leyenda">
        {['agendada', 'vencida', 'realizada', 'no_asistio'].map((e) => (
          <span key={e}><i className={`agenda-cita-muestra estado-${e}`} aria-hidden="true" /> {ESTADOS_AGENDA[e].label}</span>
        ))}
        <span>Toca una citación para abrir su caso (carta y resultado).</span>
      </p>
    </>
  );
}
