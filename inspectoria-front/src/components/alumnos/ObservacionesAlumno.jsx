import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import Chips from '../ui/Chips.jsx';
import MenuAcciones from '../ui/MenuAcciones.jsx';
import { EmptyState } from '../ui/Skeleton.jsx';
import MesPlegable from './MesPlegable.jsx';
import { agruparPorMes, fechaCorta, mesesAbiertosPorDefecto, partesFecha } from '../../utilidades/fechas.js';
import { plural } from '../../utilidades/texto.js';
import { tono } from '../../logica/observaciones.js';

function Observacion({ o, onEditar, onEliminar, ocupada }) {
  const { dia, mesCorto } = partesFecha(o.fecha);
  return (
    <article className={`item observacion${ocupada ? ' ocupada' : ''}`} aria-busy={ocupada || undefined}>
      <div className="fila-fecha">
        <div className={`cal ${tono(o.tipo)}`} aria-hidden="true"><b>{dia}</b><span>{mesCorto}</span></div>
        <div>
          <b>{o.tipo}</b>
          <span className="muted">{[o.asignatura, fechaCorta(o.fecha)].filter(Boolean).join(' · ')}</span>
        </div>
        {(onEditar || onEliminar) && (
          <MenuAcciones etiqueta="Acciones de la observación" opciones={[
            onEditar && { id: 'editar', label: 'Editar', Icono: Pencil, onClick: () => onEditar(o), disabled: ocupada },
            onEliminar && { id: 'eliminar', label: 'Eliminar', Icono: Trash2, peligro: true, onClick: () => onEliminar(o), disabled: ocupada },
          ]} />
        )}
      </div>
      <p className="observacion-texto">{o.texto}</p>
      <div className="observacion-pie">
        <span className="muted">
          {ocupada ? 'Eliminando del portal…' : o.ingresada_por ? `Ingresada por ${o.ingresada_por}` : 'Sin autor'}
        </span>
        <span className="observacion-etiquetas">
          {o.revisado ? <span className="tag ok">Revisada</span> : null}
          {o.etapa && <span className="tag">{o.etapa}</span>}
        </span>
      </div>
    </article>
  );
}

/**
 * Pestaña "Observaciones" de la ficha: el libro de clases del portal. "Nueva observación", Editar y
 * Eliminar escriben EN EL PORTAL (ObservacionSheet / StudentDetail); la lista es la copia local, que
 * se relee del portal después de cada cambio y en cada sincronización.
 * ocupada: id de la observación que se está eliminando (su menú queda deshabilitado).
 */
export default function ObservacionesAlumno({
  observaciones, cargando, onNueva, onEditar, onEliminar, ocupada = null,
}) {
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

  const nueva = onNueva && (
    <button type="button" className="btn bitacora-nueva" onClick={onNueva}>
      <Plus size={16} aria-hidden="true" /> Nueva observación
    </button>
  );

  if (cargando) return <EmptyState texto="Cargando…" filas={4} />;
  if (!observaciones.length) {
    return (
      <>
        {nueva && <div className="vista-controles observaciones-controles"><span />{nueva}</div>}
        <EmptyState filas={0} texto="Este alumno no tiene observaciones en el libro de clases." />
      </>
    );
  }

  return (
    <>
      {(tipos.length > 1 || nueva) && (
        <div className="vista-controles observaciones-controles">
          {/* Si los tipos no caben al lado de "Nueva observación", pasan a un desplegable */}
          {tipos.length > 1 ? (
            <Chips opciones={opciones} valor={filtro} onChange={setTipo} etiqueta="Filtrar por tipo" desplegableSiNoCaben />
          ) : <span />}
          {nueva}
        </div>
      )}
      <div className="meses" role="tabpanel">
        {meses.map(({ clave, filas }) => (
          <MesPlegable key={clave} clave={clave} abierto={abierto(clave)} detalle={plural(filas.length, 'observación', 'observaciones')}
            onAlternar={() => setManual((m) => ({ ...m, [clave]: !abierto(clave) }))}>
            {filas.map((o) => (
              <Observacion key={o.id} o={o} onEditar={onEditar} onEliminar={onEliminar} ocupada={ocupada === o.id} />
            ))}
          </MesPlegable>
        ))}
      </div>
    </>
  );
}
