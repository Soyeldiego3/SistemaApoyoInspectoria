import { CalendarDays, List } from 'lucide-react';

// Selector de tipo de vista con íconos (lista / calendario), como en una tienda. Lo usan la ficha
// del alumno (Inasistencias y Atrasos) y Casos → Agenda. modos: [{ id, label, Icono }]; label va
// en el title y el aria-label (el botón solo muestra el ícono).
export const MODOS_LISTA_CALENDARIO = [
  { id: 'lista', label: 'Ver como lista', Icono: List },
  { id: 'calendario', label: 'Ver como calendario', Icono: CalendarDays },
];

export default function ModoVista({ valor, onChange, modos = MODOS_LISTA_CALENDARIO, etiqueta = 'Tipo de vista' }) {
  return (
    <div className="modo-vista" role="group" aria-label={etiqueta}>
      {modos.map(({ id, label, Icono }) => (
        <button key={id} type="button" className={valor === id ? 'on' : ''} aria-pressed={valor === id}
          title={label} aria-label={label} onClick={() => onChange(id)}>
          <Icono size={18} />
        </button>
      ))}
    </div>
  );
}
