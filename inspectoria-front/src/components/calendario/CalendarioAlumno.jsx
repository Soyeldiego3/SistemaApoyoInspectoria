import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { fechaLocal, tituloMes } from '../../utilidades/fechas.js';
import { useFeriados, useVacaciones } from '../../hooks/feriados.js';
import Calendario from './Calendario.jsx';
import LeyendaPeriodos from './LeyendaPeriodos.jsx';
import { cuadriculaMes } from './fechasCalendario.js';

// '2026-05' → '2026-05-31'
const finDeMes = (clave) => {
  const [anio, m] = clave.split('-').map(Number);
  return fechaLocal(new Date(anio, m, 0));
};

// Meses ('YYYY-MM') con asistencia cargada o con registros, de más antiguo a más reciente
export function mesesConDatos(registros, fechasRegistradas) {
  const meses = new Set([...fechasRegistradas, ...registros.map((r) => r.fecha)].map((f) => f.slice(0, 7)));
  return [...meses].sort();
}

// En pantallas táctiles el arrastre empieza manteniendo presionado
const esTactil = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

// Ficha del alumno, vista calendario: un mes a la vez en 6 semanas fijas (siempre mide lo mismo).
// Sin justificar en rojo (atrasos en amarillo), justificado en verde como en la vista lista.
// Un clic elige un día para justificar; arrastrando (o Shift+clic) se eligen varios seguidos.
// onElegir(claves): alterna los registros de un día (un día puede tener varios atrasos).
// onSeleccionar(nueva): reemplaza la selección de la vista (arrastre).
// destacada: el día que se abrió desde Auditoría → Por clase (?fecha=), con un borde punteado.
export default function CalendarioAlumno({
  vista, registros, fechasRegistradas = [], mes, onCambiarMes, seleccion, onElegir, onSeleccionar, destacada = '',
}) {
  const meses = mesesConDatos(registros, fechasRegistradas);
  // Feriados y vacaciones de los meses con datos (se marcan con su nombre; no cuentan en la asistencia)
  const desde = meses[0] ? `${meses[0]}-01` : '';
  const hasta = meses.length ? finDeMes(meses.at(-1)) : '';
  const feriados = useFeriados(desde, hasta);
  const vacaciones = useVacaciones(desde, hasta);
  if (!meses.length) return null;
  const actual = meses.includes(mes) ? mes : meses.at(-1);
  const indice = meses.indexOf(actual);

  const esAtraso = vista === 'atrasos';
  const claveDe = (r) => (esAtraso ? r.id_atraso : r.fecha);
  const registradas = new Set(fechasRegistradas);
  const porFecha = new Map();
  for (const r of registros) {
    if (!porFecha.has(r.fecha)) porFecha.set(r.fecha, []);
    porFecha.get(r.fecha).push(r);
  }

  // Días que se pueden elegir: lo justificado en el portal no se cambia aquí (igual que en la vista lista)
  const seleccionables = new Map();
  for (const [iso, delDia] of porFecha) {
    const claves = delDia.filter((r) => !r.justificado_portal).map(claveDe);
    if (claves.length) seleccionables.set(iso, { claves, estado: delDia.some((r) => !r.justificado) ? 'pendiente' : 'justificado' });
  }

  const delMes = registros.filter((r) => r.fecha.startsWith(actual));
  const pendientesMes = delMes.filter((r) => !r.justificado).length;
  const nombre = esAtraso
    ? (delMes.length === 1 ? 'atraso' : 'atrasos')
    : (delMes.length === 1 ? 'inasistencia' : 'inasistencias');
  const haySeleccionables = [...seleccionables.keys()].some((iso) => iso.startsWith(actual));

  const renderDiaBase = (iso, { etiqueta }) => {
    const delDia = porFecha.get(iso);
    if (!delDia) {
      if (registradas.has(iso)) return { clase: 'presente', titulo: `${etiqueta}: ${esAtraso ? 'sin atrasos' : 'presente'}` };
      return null; // fin de semana, feriado, vacaciones o sin registro: lo dibuja la base
    }
    const pendiente = delDia.some((r) => !r.justificado);
    const estado = pendiente ? 'Sin just.' : 'Justif.';
    const motivos = [...new Set(delDia.map((r) => r.motivo).filter(Boolean))].join(', ');
    const titulo = `${etiqueta}: ${esAtraso ? (delDia.length === 1 ? 'atraso' : `${delDia.length} atrasos`) : 'inasistencia'}`
      + ` ${pendiente ? 'sin justificar' : 'justificada'}${motivos ? ` (${motivos})` : ''}`;
    // El ✓ de "justificado" se ve también en las celdas chicas, donde el texto se oculta
    const marca = !pendiente && <Check size={12} strokeWidth={3} aria-hidden="true" />;
    const contenido = esAtraso ? (
      <>
        <b className="calendario-estado">
          {delDia.length === 1 ? (delDia[0].hora_llegada || '').slice(0, 5) : `${delDia.length} atrasos`}
        </b>
        <small className="calendario-estado-sub">{marca}<span className="calendario-estado-texto">{estado}</span></small>
      </>
    ) : (
      <b className="calendario-estado">{marca}<span className="calendario-estado-texto">{estado}</span></b>
    );
    return {
      clase: `${esAtraso ? 'atraso' : 'inasistencia'} ${pendiente ? 'pendiente' : 'justificada'}`,
      titulo,
      contenido,
    };
  };
  // El día abierto desde Auditoría lleva además la clase `destacada` (solo si tiene datos: si no, la
  // ficha muestra un aviso)
  const renderDia = (iso, info) => {
    const dia = renderDiaBase(iso, info);
    return dia && iso === destacada ? { ...dia, clase: `${dia.clase} destacada` } : dia;
  };

  return (
    <section className="card calendario-alumno" role="tabpanel">
      <div className="row">
        <button type="button" className="iconbtn audit-sync" onClick={() => onCambiarMes(meses[indice - 1])}
          disabled={indice === 0} aria-label="Mes anterior">
          <ChevronLeft size={20} />
        </button>
        <div className="calendario-alumno-titulo">
          <b>{tituloMes(actual)}</b>
          <span className="muted">
            {delMes.length ? `${delMes.length} ${nombre}` : `Sin ${esAtraso ? 'atrasos' : 'inasistencias'}`}
            {pendientesMes > 0 && <> · <span style={{ color: 'var(--bad)' }}>{pendientesMes} sin justificar</span></>}
          </span>
        </div>
        <button type="button" className="iconbtn audit-sync" onClick={() => onCambiarMes(meses[indice + 1])}
          disabled={indice === meses.length - 1} aria-label="Mes siguiente">
          <ChevronRight size={20} />
        </button>
      </div>

      <Calendario celdas={cuadriculaMes(actual)} feriados={feriados} vacaciones={vacaciones} renderDia={renderDia}
        seleccionables={seleccionables} seleccion={seleccion} onAlternar={onElegir} onSeleccionar={onSeleccionar} />

      <div className="calendario-alumno-pie">
        <div className="calendario-alumno-leyenda" aria-hidden="true">
          <span><i className={`${esAtraso ? 'atraso' : 'inasistencia'} pendiente`} />Sin justificar</span>
          <span><i className="justificada" />Justificad{esAtraso ? 'o' : 'a'}</span>
          <span><i className="presente" />{esAtraso ? 'Sin atrasos' : 'Presente'}</span>
          <span><i className="sin-registro" />Sin registro</span>
          <LeyendaPeriodos vacaciones={vacaciones} enRango={(iso) => iso.startsWith(actual)} />
        </div>
        {haySeleccionables && onSeleccionar && (
          <p className="calendario-alumno-ayuda muted">
            {esTactil() ? 'Mantén presionado y desliza para elegir varios días' : 'Arrastra o usa Shift+clic para elegir varios días'}
          </p>
        )}
      </div>
    </section>
  );
}
