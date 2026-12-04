import { useId } from 'react';

// Sparkline (mini gráfico de línea) en SVG: línea + área suave con el color de la paleta.
// valores: números (al menos 2). color: cualquier color CSS, por defecto el principal de la paleta.
// etiqueta: resumen para lectores de pantalla.
export default function MiniLinea({ valores = [], alto = 36, color = 'var(--graf-1)', etiqueta }) {
  // useId entrega ":r0:"; los ":" no sirven dentro de url(#…), por eso se quitan
  const idDegradado = `mini-linea-${useId().replace(/:/g, '')}`;
  if (valores.length < 2) return null;
  const ancho = 100;
  const minimo = Math.min(...valores);
  const rango = Math.max(...valores) - minimo || 1;
  const puntos = valores.map((v, i) => [
    (i / (valores.length - 1)) * ancho,
    alto - 3 - ((v - minimo) / rango) * (alto - 6),
  ]);
  const linea = puntos.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const resumen = etiqueta || `Tendencia de ${valores.length} valores, de ${valores[0]} a ${valores.at(-1)}`;
  return (
    <svg className="mini-linea" viewBox={`0 0 ${ancho} ${alto}`} preserveAspectRatio="none" height={alto}
      role="img" aria-label={resumen}>
      <defs>
        <linearGradient id={idDegradado} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: color, stopOpacity: 0.25 }} />
          <stop offset="1" style={{ stopColor: color, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <polygon points={`0,${alto} ${linea} ${ancho},${alto}`} fill={`url(#${idDegradado})`} />
      <polyline points={linea} fill="none" style={{ stroke: color }} strokeWidth="1.5"
        strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
