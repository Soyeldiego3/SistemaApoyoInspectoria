import NumberFlow from '@number-flow/react';
import { Skeleton } from '../ui/Skeleton.jsx';
import { useFeriados, useVacaciones } from '../../hooks/feriados.js';
import Calendario from './Calendario.jsx';
import LeyendaPeriodos from './LeyendaPeriodos.jsx';
import { celdasRango } from './fechasCalendario.js';

// Opacidad de cada nivel de intensidad (también la usa la leyenda, así coinciden)
const NIVELES = [0.35, 0.55, 0.75, 1];

// Calendario de inasistencias (Gráficos): una fila por semana, color más intenso = más inasistencias.
// dias: [{ fecha, inasistencias }] solo con los días que tienen registro de asistencia.
// Los feriados y las vacaciones no tienen registros (el back no los guarda): la base los marca.
// onElegirDia(fecha): se llama al hacer clic en un día con inasistencias (abre la lista de alumnos).
export default function CalendarioInasistencias({ desde, hasta, dias = [], onElegirDia }) {
  const feriados = useFeriados(desde, hasta);
  const vacaciones = useVacaciones(desde, hasta);
  if (!dias.length || !desde || !hasta) return <Skeleton h={160} />;
  const porFecha = new Map(dias.map((d) => [d.fecha, d.inasistencias]));
  const maximo = Math.max(1, ...dias.map((d) => d.inasistencias));

  const renderDia = (iso, { etiqueta }) => {
    if (!porFecha.has(iso)) return null;
    const n = porFecha.get(iso);
    const nivel = n > 0 ? Math.min(3, Math.ceil(n / maximo * 4) - 1) : -1;
    const texto = `${etiqueta}: ${n} ${n === 1 ? 'inasistencia' : 'inasistencias'}`;
    // Solo los días con inasistencias se pueden abrir para ver los alumnos
    const abrible = n > 0 && onElegirDia;
    return {
      clase: nivel >= 2 ? 'oscuro' : '',
      titulo: abrible ? `${texto} · clic para ver alumnos` : texto,
      onClick: abrible ? () => onElegirDia(iso) : undefined,
      contenido: (
        <>
          {nivel >= 0 && <i className="intensidad" style={{ opacity: NIVELES[nivel] }} />}
          <b><NumberFlow value={n} /> <small className="calendario-unidad">inas.</small></b>
        </>
      ),
    };
  };

  return (
    <div>
      <Calendario celdas={celdasRango(desde, hasta)} feriados={feriados} vacaciones={vacaciones} renderDia={renderDia} />
      <div className="calendario-leyenda" aria-hidden="true">
        {/* Períodos sin clases del rango (vacaciones, receso…), con el color de su tipo */}
        <LeyendaPeriodos vacaciones={vacaciones} enRango={(iso) => iso >= desde && iso <= hasta} />
        <span className="calendario-leyenda-escala">
          Menos {NIVELES.map((o) => <i key={o} style={{ opacity: o }} />)} Más inasistencias
        </span>
      </div>
    </div>
  );
}
