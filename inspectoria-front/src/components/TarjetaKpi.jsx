import NumberFlow from '@number-flow/react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

// Indicador del sistema de diseño: etiqueta en MAYÚSCULAS, cifra animada (NumberFlow), variación
// respecto del período anterior y, debajo, un mini gráfico opcional (children: MiniBarras, MiniLinea…).
// Varias juntas se agrupan con <div className="grupo-kpi">, separadas por líneas verticales.
// valor=null muestra "—". variacion: número (positivo = subió); invertir: subir es malo (ej. atrasos).
// formato: opciones de Intl.NumberFormat (ej. { maximumFractionDigits: 1 }).
export default function TarjetaKpi({
  etiqueta, valor = null, sufijo = '', formato, locales = 'es-CL',
  variacion = null, sufijoVariacion = '', invertir = false, ayuda, children,
}) {
  const hayVariacion = variacion != null && variacion !== 0;
  const sube = variacion > 0;
  const buena = sube !== invertir;
  return (
    <div className="tarjeta-kpi">
      <span className="etiqueta">{etiqueta}</span>
      <div className="tarjeta-kpi-valor">
        <span className="cifra">
          {valor == null ? '—' : <NumberFlow value={valor} suffix={sufijo} format={formato} locales={locales} />}
        </span>
        {hayVariacion && (
          <span className={`tarjeta-kpi-variacion ${buena ? 'ok' : 'bad'}`} title="Respecto del período anterior">
            {sube ? <ArrowUpRight size={14} aria-hidden="true" /> : <ArrowDownRight size={14} aria-hidden="true" />}
            {Math.abs(variacion)}{sufijoVariacion}
            <span className="sr-solo">{sube ? ' más' : ' menos'} que el período anterior</span>
          </span>
        )}
      </div>
      {ayuda && <p className="muted">{ayuda}</p>}
      {children && <div className="tarjeta-kpi-grafico">{children}</div>}
    </div>
  );
}
