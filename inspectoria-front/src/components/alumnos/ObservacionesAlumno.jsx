import { useState } from 'react';
import Chips from '../ui/Chips.jsx';
import { EmptyState } from '../ui/Skeleton.jsx';
import MesPlegable from './MesPlegable.jsx';
import { agruparPorMes, fechaCorta, mesesAbiertosPorDefecto, partesFecha } from '../../utilidades/fechas.js';
import { plural } from '../../utilidades/texto.js';

// Color según el tipo que trae el portal ("Anotación negativa", "Anotación positiva"…)
const tono = (tipo) => (/negativ/i.test(tipo) ? 'bad' : /positiv/i.test(tipo) ? 'ok' : '');

function Observacion({ o }) {
  const { dia, mesCorto } = partesFecha(o.fecha);
  return (
    <article className="item observacion">
      <div className="fila-fecha">
        <div className={`cal ${tono(o.tipo)}`} aria-hidden="true"><b>{dia}</b><span>{mesCorto}</span></div>
        <div>
          <b>{o.tipo}</b>
          <span className="muted">{[o.asignatura, fechaCorta(o.fecha)].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
      <p className="observacion-texto">{o.texto}</p>
      <div className="observacion-pie">
        <span className="muted">{o.ingresada_por ? `Ingresada por ${o.ingresada_por}` : 'Sin autor'}</span>
        {o.etapa && <span className="tag">{o.etapa}</span>}
      </div>
    </article>
  );
}

/** Pestaña "Observaciones" de la ficha: solo lectura de lo que los profesores ingresan en el portal. */
export default function ObservacionesAlumno({ observaciones, cargando }) {
  const [tipo, setTipo] = useState('todas');
  const [manual, setManual] = useState({});

  const conteo = {};
  for (const o of observaciones) conteo[o.tipo] = (conteo[o.tipo] || 0) + 1;
  const tipos = Object.keys(conteo).sort();
  const filtro = tipo in conteo ? tipo : 'todas';
  const opciones = [
    { id: 'todas', label: `Todas (${observaciones.length})` },
    ...tipos.map((t) => ({ id: t, label: `${t} (${conteo[t]})` })),
  ];
  const meses = agruparPorMes(filtro === 'todas' ? observaciones : observaciones.filter((o) => o.tipo === filtro));
  const porDefecto = mesesAbiertosPorDefecto(meses.map((m) => m.clave));
  const abierto = (clave) => (clave in manual ? manual[clave] : porDefecto.has(clave));

  if (cargando) return <EmptyState texto="Cargando…" filas={4} />;
  if (!observaciones.length) {
    return <EmptyState filas={0} texto="Este alumno no tiene observaciones en el libro de clases." />;
  }

  return (
    <>
      {tipos.length > 1 && <div className="vista-controles"><Chips opciones={opciones} valor={filtro} onChange={setTipo} /></div>}
      <div className="meses" role="tabpanel">
        {meses.map(({ clave, filas }) => (
          <MesPlegable key={clave} clave={clave} abierto={abierto(clave)} detalle={plural(filas.length, 'observación', 'observaciones')}
            onAlternar={() => setManual((m) => ({ ...m, [clave]: !abierto(clave) }))}>
            {filas.map((o) => <Observacion key={o.id} o={o} />)}
          </MesPlegable>
        ))}
      </div>
    </>
  );
}
