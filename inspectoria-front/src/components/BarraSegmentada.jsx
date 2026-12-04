// Barra de distribución por segmentos de color (ej. justificadas / pendientes / en revisión).
// segmentos: [{ id, etiqueta, valor, color }]. conDetalle: agrega debajo una lista con punto de color,
// nombre, valor y porcentaje (como "Costs by category" en la referencia).
// formatoValor: cómo mostrar cada valor (por defecto, tal cual).
export default function BarraSegmentada({ segmentos = [], conDetalle = false, formatoValor = (v) => v, etiqueta }) {
  const total = segmentos.reduce((suma, s) => suma + (s.valor || 0), 0);
  const pct = (v) => (total ? Math.round((v / total) * 100) : 0);
  const resumen = etiqueta || segmentos.map((s) => `${s.etiqueta}: ${formatoValor(s.valor)} (${pct(s.valor)}%)`).join(', ');
  return (
    <div className="barra-segmentada">
      <div className="barra-segmentada-pista" role="img" aria-label={resumen}>
        {total === 0
          ? <i style={{ background: 'var(--card-2)' }} />
          : segmentos.filter((s) => s.valor > 0).map((s) => (
            <i key={s.id} style={{ flexGrow: s.valor, background: s.color }}
              title={`${s.etiqueta}: ${formatoValor(s.valor)} (${pct(s.valor)}%)`} />
          ))}
      </div>
      {conDetalle && (
        <ul className="barra-segmentada-detalle">
          {segmentos.map((s) => (
            <li key={s.id}>
              <span className="dot" style={{ background: s.color }} aria-hidden="true" />
              <span className="barra-segmentada-nombre">{s.etiqueta}</span>
              <b>{formatoValor(s.valor)}</b>
              <span className="muted">{pct(s.valor)}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
