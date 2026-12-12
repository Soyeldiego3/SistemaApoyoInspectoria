import Desplegable from './Desplegable.jsx';
import { esFinDeSemana } from '../../logica/casos.js';
import { diaSemana } from '../../utilidades/fechas.js';
import { plural } from '../../utilidades/texto.js';

// Campo "Hora" de una citación (NuevoCasoSheet, CitacionSheet): lista solo con los horarios libres
// de la fecha elegida (bloques de 30 minutos de 08:00 a 17:30; ver horariosDisponibles en casos.js).
// disponibles: horas libres. hora: la elegida. onChange(hora).
export default function SelectorHora({ id, hora, disponibles, onChange }) {
  return (
    <div className="field">
      <label htmlFor={id}>Hora</label>
      <Desplegable id={id} valor={hora} onChange={onChange} etiqueta="Hora de la citación"
        placeholder="Sin horarios" disabled={!disponibles.length}
        opciones={disponibles.map((h) => ({ valor: h, label: h }))} />
    </div>
  );
}

// Nota bajo la fecha y la hora: fin de semana o feriado (no se cita), cuántos horarios están
// ocupados ese día, o que no queda ninguno. feriados: Map de useFeriados (feriados.js).
export function NotaHorarios({ fecha, disponibles, ocupadas, feriados = new Map() }) {
  if (feriados.has(fecha)) {
    return (
      <p className="msg error" role="alert">
        Ese día es feriado ({feriados.get(fecha)}): elige otro día.
      </p>
    );
  }
  if (esFinDeSemana(fecha)) {
    return (
      <p className="msg error" role="alert">
        Ese día es {diaSemana(fecha).toLowerCase()}: las citaciones se agendan de lunes a viernes.
      </p>
    );
  }
  if (!disponibles.length) {
    return <p className="msg error" role="alert">No quedan horarios disponibles ese día: elige otra fecha.</p>;
  }
  if (!ocupadas.length) return null;
  return (
    <p className="muted">
      {plural(ocupadas.length, 'horario ocupado', 'horarios ocupados')} ese día: la lista muestra solo los libres (08:00 a 17:30).
    </p>
  );
}
