import NumberFlow from '@number-flow/react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

// Indicador del sistema de diseño: etiqueta en MAYÚSCULAS, cifra animada (NumberFlow), variación
// respecto del período anterior y, debajo, un mini gráfico opcional (children: MiniBarras, MiniLinea…).
// Varias juntas se agrupan con <div className="grupo-kpi">, separadas por líneas verticales.
// valor=null muestra "—". variacion: número (positivo = subió); invertir: subir es malo (ej. atrasos).
// formato: opciones de Intl.NumberFormat (ej. { maximumFractionDigits: 1 }).
// cifras?: [{ valor, sufijo?, formato?, rotulo }] para mostrar varias cifras lado a lado, cada una
//   con su rótulo pequeño debajo (ej. "100 % detectados · 67 % atendidos"); reemplaza a valor.
// detalle?: texto al pasar el mouse por la etiqueta (qué mide el indicador). ayuda: texto o nodo.
export default function TarjetaKpi({
  etiqueta, valor = null, sufijo = '', formato, locales = 'es-CL',
  variacion = null, sufijoVariacion = '', invertir = false, ayuda, cifras, detalle, children,
}) {
  const hayVariacion = variacion != null && variacion !== 0;
  const sube = variacion > 0;
  const buena = sube !== invertir;
  const numero = (v, suf, fmt) => (v == null ? '—' : <NumberFlow value={v} suffix={suf} format={fmt} locales={locales} />);
  return (
    <div className="tarjeta-kpi">
      <span className="etiqueta" title={detalle}>{etiqueta}</span>
      {cifras ? (
        <div className="tarjeta-kpi-cifras">
          {cifras.map((c) => (
            <div key={c.rotulo}>
              <span className="cifra">{numero(c.valor, c.sufijo ?? '', c.formato ?? formato)}</span>
              <span className="tarjeta-kpi-rotulo">{c.rotulo}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="tarjeta-kpi-valor">
          <span className="cifra">{numero(valor, sufijo, formato)}</span>
          {hayVariacion && (
            <span className={`tarjeta-kpi-variacion ${buena ? 'ok' : 'bad'}`} title="Respecto del período anterior">
              {sube ? <ArrowUpRight size={14} aria-hidden="true" /> : <ArrowDownRight size={14} aria-hidden="true" />}
              {Math.abs(variacion)}{sufijoVariacion}
              <span className="sr-solo">{sube ? ' más' : ' menos'} que el período anterior</span>
            </span>
          )}
        </div>
      )}
      {ayuda && <p className="muted">{ayuda}</p>}
      {children && <div className="tarjeta-kpi-grafico">{children}</div>}
    </div>
  );
}
