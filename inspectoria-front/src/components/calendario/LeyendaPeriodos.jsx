import { TIPOS_PERIODO } from '../../logica/calendarioEscolar.js';

// Entradas de leyenda de los períodos sin clases (Ajustes → Año escolar) que aparecen en los días
// visibles, cada una con el color de su tipo (.periodo-<tipo> en index.css).
// vacaciones: Map(iso → { tipo, nombre }) de useVacaciones · enRango(iso): si el día se ve.
export default function LeyendaPeriodos({ vacaciones, enRango = () => true }) {
  const presentes = new Set();
  vacaciones?.forEach((v, iso) => { if (enRango(iso)) presentes.add(v.tipo); });
  return TIPOS_PERIODO.filter((t) => presentes.has(t.valor)).map((t) => (
    <span key={t.valor} className="leyenda-periodo"><i className={`vacaciones periodo-${t.valor}`} />{t.corto}</span>
  ));
}
