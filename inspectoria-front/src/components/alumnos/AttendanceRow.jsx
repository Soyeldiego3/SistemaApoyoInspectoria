import { Check, Paperclip } from 'lucide-react';
import { diaSemana, fechaCorta, partesFecha } from '../../utilidades/fechas.js';

// Fila de la ficha del alumno: calendario (día + mes), día de la semana y fecha,
// y a la derecha la hora (atrasos), el estado de justificación y el check de selección.
// Si está justificada con un motivo, la etiqueta verde muestra el motivo (ej. "✓ Licencia médica").
// adjunto: el día tiene un documento adjunto (evidencia) → clip.
// destacada: el día que se abrió desde Auditoría → Por clase (?fecha=): fondo y borde de acento.
export default function AttendanceRow({
  fecha, motivo, hora, justificado, textoJustificado = 'Justificado', adjunto = false,
  seleccionable, seleccionado, destacada = false, onClick,
}) {
  const { dia, mesCorto } = partesFecha(fecha);
  const detalle = fechaCorta(fecha);
  return (
    <button type="button" className={`item rowbtn${seleccionado ? ' sel' : ''}${destacada ? ' fila-destacada' : ''}`} onClick={onClick}
      aria-pressed={seleccionable ? seleccionado : undefined}>
      <div className="fila-fecha">
        <div className={`cal${justificado ? '' : ' pendiente'}`} aria-hidden="true">
          <b>{dia}</b><span>{mesCorto}</span>
        </div>
        <div>
          <b>{diaSemana(fecha)}</b>
          <span className="muted">{detalle}</span>
        </div>
      </div>
      <div className="tags">
        {hora && <span className="tag">{hora}</span>}
        {adjunto && (
          <span className="fila-adjunto" role="img" aria-label="Con documento adjunto" title="Con documento adjunto">
            <Paperclip size={15} aria-hidden="true" />
          </span>
        )}
        {justificado && motivo
          ? (
            <span className="tag ok tag-motivo" title={motivo}>
              <Check size={14} aria-hidden="true" /><span>{motivo}</span>
            </span>
          )
          : <span className={`tag ${justificado ? 'ok' : 'bad'}`}>{justificado ? textoJustificado : 'Sin justificar'}</span>}
        {seleccionable && <span className={`check${seleccionado ? ' on' : ''}`} aria-hidden />}
      </div>
    </button>
  );
}
