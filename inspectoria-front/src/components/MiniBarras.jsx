// Mini gráfico de barras finas, hecho con <i> (sin Recharts): para tarjetas de indicadores.
// valores: números. umbrales { ok, warn }: pinta cada barra verde / amarilla / roja
// (valor >= ok verde, >= warn amarillo, si no rojo); con invertir, los valores bajos son los buenos (ej. atrasos).
// Sin umbrales usa el color principal de la paleta. marcar: índice de la barra destacada (▼ encima, ej. hoy).
// etiqueta: resumen para lectores de pantalla (ej. "Asistencia de los últimos 20 días, de 82% a 97%").
export default function MiniBarras({ valores = [], umbrales, invertir = false, marcar = null, alto = 36, etiqueta }) {
  if (!valores.length) return null;
  const maximo = Math.max(...valores, 1);
  const color = (v) => {
    if (!umbrales) return 'var(--graf-1)';
    const { ok, warn } = umbrales;
    if (invertir) return v <= ok ? 'var(--ok)' : v <= warn ? 'var(--warn)' : 'var(--bad)';
    return v >= ok ? 'var(--ok)' : v >= warn ? 'var(--warn)' : 'var(--bad)';
  };
  const resumen = etiqueta || `${valores.length} valores, de ${Math.min(...valores)} a ${Math.max(...valores)}`;
  return (
    <div className="mini-barras" style={{ height: alto }} role="img" aria-label={resumen}>
      {valores.map((v, i) => (
        // El índice sirve de clave: la lista es fija y no se reordena.
        // --i escalona la animación de entrada (cada barra crece un poco después que la anterior).
        <i key={i} className={i === marcar ? 'marcada' : undefined}
          style={{ height: `${Math.max(8, (v / maximo) * 100)}%`, background: color(v), '--i': i }} />
      ))}
    </div>
  );
}
