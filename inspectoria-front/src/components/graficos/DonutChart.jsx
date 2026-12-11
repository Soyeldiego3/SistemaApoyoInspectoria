import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { Skeleton } from '../ui/Skeleton.jsx';

// data: [{ name, value, color }]. Vacío => bloque gris.
// centro (opcional): { valor, etiqueta } en el centro en vez del total (p. ej. "62%" "justificadas").
// porcentajes (opcional): la leyenda muestra también el % de cada parte ("Justificadas 12 (40%)").
export default function DonutChart({ data = [], centro = null, porcentajes = false }) {
  if (!data.length) return <Skeleton h={170} />;
  const total = data.reduce((a, d) => a + d.value, 0);
  const pct = (valor) => (total ? Math.round((valor / total) * 100) : 0);
  return (
    <div>
      <div style={{ position: 'relative', height: 170 }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" innerRadius={52} outerRadius={78} paddingAngle={3} stroke="none">
              {data.map((d) => <Cell key={d.name} fill={d.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', textAlign: 'center' }}>
          <b style={{ fontSize: '1.8rem' }}>{centro ? centro.valor : total}</b>
          <span className="muted">{centro ? centro.etiqueta : 'total'}</span>
        </div>
      </div>
      <div className="legend">
        {data.map((d) => (
          <span key={d.name}>
            <i className="dot" style={{ background: d.color }} />
            {porcentajes ? `${d.name} ${d.value} (${pct(d.value)}%)` : `${d.name} (${d.value})`}
          </span>
        ))}
      </div>
    </div>
  );
}
