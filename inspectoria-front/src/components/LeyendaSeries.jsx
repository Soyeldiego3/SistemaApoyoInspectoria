import { Check } from 'lucide-react';

// Leyenda con casillas de color para mostrar u ocultar series de un gráfico (ej. Asistencia / Atrasos).
// series: [{ id, etiqueta, color }]; visibles: ids que se muestran; onCambiar(nuevosVisibles).
// Siempre queda al menos una serie visible, para que el gráfico no quede vacío.
export default function LeyendaSeries({ series = [], visibles = [], onCambiar }) {
  const alternar = (id) => {
    const activa = visibles.includes(id);
    if (activa && visibles.length === 1) return;
    onCambiar?.(activa ? visibles.filter((v) => v !== id) : [...visibles, id]);
  };
  return (
    <div className="leyenda-series" role="group" aria-label="Series del gráfico">
      {series.map((s) => {
        const activa = visibles.includes(s.id);
        return (
          <label key={s.id} className="leyenda-serie">
            <input type="checkbox" className="sr-solo" checked={activa} onChange={() => alternar(s.id)} />
            <span className="leyenda-casilla" aria-hidden="true"
              style={{ background: activa ? s.color : 'transparent', borderColor: s.color }}>
              {activa && <Check size={11} strokeWidth={3} />}
            </span>
            {s.etiqueta}
          </label>
        );
      })}
    </div>
  );
}
