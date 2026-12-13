import { diaSemana, fechaCorta, fechaLocal } from '../../utilidades/fechas.js';
import { etiquetaPeriodo } from '../../logica/calendarioEscolar.js';

const TITULOS = {
  fin_de_semana: 'Fin de semana', feriado: 'Feriado', vacaciones: 'Vacaciones', futuro: 'Día que todavía no ocurre',
};

// Título de la tarjeta: en un período de Ajustes → Año escolar, su tipo ("Receso", "Interferiado"…)
export function tituloSinClases({ tipo, periodo }) {
  if (tipo === 'vacaciones' && periodo) return etiquetaPeriodo(periodo);
  return TITULOS[tipo] || 'Sin clases';
}

// Texto de por qué ese día no hay clases ("Hoy es sábado (12-12-2026): no hay clases.")
export function textoSinClases(fecha, { tipo, nombre }, hoy = fechaLocal(new Date())) {
  const esHoy = fecha === hoy;
  const dia = `${diaSemana(fecha).toLowerCase()} ${fechaCorta(fecha)}`;
  if (tipo === 'fin_de_semana') return esHoy ? `Hoy es ${nombre} (${fechaCorta(fecha)}): no hay clases.` : `El ${dia} no hay clases.`;
  if (tipo === 'feriado') return `${esHoy ? 'Hoy' : `El ${dia}`} es feriado (${nombre}): no hay clases.`;
  if (tipo === 'vacaciones') return `${esHoy ? 'Hoy' : `El ${dia}`} no hay clases: ${nombre} (Ajustes → Año escolar).`;
  return `El ${dia} todavía no ocurre.`;
}

// Tarjeta para un día sin clases (fin de semana, feriado, vacaciones o futuro) con un botón al día de
// clases anterior. sinClases y anterior vienen de useDiaEscolar (feriados.js). La usan Auditoría y Por clase.
export default function SinClases({ fecha, sinClases, anterior, onVer }) {
  return (
    <section className="card" role="status">
      <h2>{tituloSinClases(sinClases)}</h2>
      <p className="muted" style={{ margin: `8px 0 ${anterior ? 14 : 0}px` }}>{textoSinClases(fecha, sinClases)}</p>
      {anterior && (
        <button className="btn" type="button" onClick={() => onVer(anterior)}>
          Ver el {diaSemana(anterior).toLowerCase()} {fechaCorta(anterior)}
        </button>
      )}
    </section>
  );
}
