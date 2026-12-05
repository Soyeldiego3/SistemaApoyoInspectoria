// Casos y citaciones (Fase 4): textos y utilidades compartidas entre Casos, el detalle del caso
// y los paneles. Los datos vienen de /api/casos (inspectoria-back/src/routes/casos.js).
import { useEffect, useRef, useState } from 'react';
import { getAgendaCasos, getCartaCitacion } from './api.js';
import { diaSemana, fechaCorta, fechaLocal } from './fechas.js';

export const MOTIVOS = [
  { valor: 'inasistencias', label: 'Inasistencias' },
  { valor: 'atrasos', label: 'Atrasos' },
  { valor: 'patron', label: 'Patrón de inasistencias' },
  { valor: 'otro', label: 'Otro motivo' },
];
export const etiquetaMotivo = (motivo) => MOTIVOS.find((m) => m.valor === motivo)?.label || motivo;

// Estados del caso: texto y color de la etiqueta
export const ESTADOS_CASO = {
  abierto: { label: 'Sin citar', clase: 'warn' },
  citado: { label: 'Citado', clase: '' },
  seguimiento: { label: 'En seguimiento', clase: 'ok' },
  cerrado: { label: 'Cerrado', clase: '' },
};

export const ESTADOS_CITACION = {
  agendada: { label: 'Agendada', clase: 'warn' },
  realizada: { label: 'Realizada', clase: 'ok' },
  no_asistio: { label: 'No asistió', clase: 'bad' },
  cancelada: { label: 'Cancelada', clase: '' },
};

export const LUGAR_POR_DEFECTO = 'Oficina de Inspectoría';

// Fecha 'YYYY-MM-DD' de hoy más n días (n = 1 → mañana)
export const enDias = (n) => {
  const f = new Date();
  f.setDate(f.getDate() + n);
  return fechaLocal(f);
};

// ---- Horario de citaciones ----
// Cada citación ocupa 30 minutos de Inspectoría; horario de 08:00 a 17:30 (la última termina a
// las 18:00). La misma regla la valida el back (services/casos.js).
const BLOQUE_MINUTOS = 30;
const HORARIO_DESDE = 8 * 60;
const HORARIO_HASTA = 17 * 60 + 30;
const aMinutos = (hora) => {
  const [h, m] = String(hora).split(':').map(Number);
  return h * 60 + m;
};
const aHora = (minutos) => `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
const choca = (hora, ocupadas) => ocupadas.some((o) => Math.abs(aMinutos(o.hora) - aMinutos(hora)) < BLOQUE_MINUTOS);

// true si la fecha 'YYYY-MM-DD' cae sábado o domingo (las citaciones son de lunes a viernes)
export const esFinDeSemana = (fecha) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return false;
  const [a, m, d] = fecha.split('-').map(Number);
  const dia = new Date(a, m - 1, d).getDay();
  return dia === 0 || dia === 6;
};

// Fecha propuesta para citar: el primer día de lunes a viernes desde mañana
export const proximoDiaHabil = () => {
  let n = 1;
  while (esFinDeSemana(enDias(n))) n += 1;
  return enDias(n);
};

// Horarios libres de una fecha: bloques de 30 minutos de 08:00 a 17:30, sin los que chocan con
// otra citación agendada y, si la fecha es hoy, sin las horas que ya pasaron (ninguno en fin de semana)
export function horariosDisponibles(fecha, ocupadas) {
  if (esFinDeSemana(fecha)) return [];
  const ahora = new Date();
  const minimo = fecha === enDias(0) ? ahora.getHours() * 60 + ahora.getMinutes() : -1;
  const lista = [];
  for (let m = HORARIO_DESDE; m <= HORARIO_HASTA; m += BLOQUE_MINUTOS) {
    if (m > minimo && !choca(aHora(m), ocupadas)) lista.push(aHora(m));
  }
  return lista;
}

// Hora propuesta: la primera libre desde las 10:00; si no hay, la primera del día ('' si no queda ninguna)
export const horaPropuesta = (disponibles) => disponibles.find((h) => h >= '10:00') || disponibles[0] || '';

// Citaciones agendadas de una fecha (para mostrar las horas ocupadas). Lista vacía si falla.
export function useHorasOcupadas(fecha, activo) {
  const [ocupadas, setOcupadas] = useState([]);
  useEffect(() => {
    setOcupadas([]);
    if (!activo || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return undefined;
    let vigente = true;
    getAgendaCasos({ desde: fecha, hasta: fecha })
      .then((r) => { if (vigente) setOcupadas(r.citaciones || []); })
      .catch(() => {});
    return () => { vigente = false; };
  }, [fecha, activo]);
  return ocupadas;
}

// 'YYYY-MM-DD' → "Hoy" | "Mañana" | "Lun 07-12"
export const etiquetaDia = (fecha) => {
  if (fecha === enDias(0)) return 'Hoy';
  if (fecha === enDias(1)) return 'Mañana';
  return `${diaSemana(fecha).slice(0, 3)} ${fechaCorta(fecha).slice(0, 5)}`;
};

// Fecha ISO completa (creado_en, cerrado_en) → '25-11-2026'
export const fechaDeIso = (iso) => (iso ? fechaCorta(fechaLocal(new Date(iso))) : '');

// "09-12-2026 10:30"
export const fechaHora = (citacion) => (citacion ? `${fechaCorta(citacion.fecha)} ${citacion.hora}` : '—');

// { inasistencias: 2, atrasos: 1 } → "2 inasistencias y 1 atraso" ('' si no hay ninguna)
export function textoFaltas({ inasistencias = 0, atrasos = 0 } = {}) {
  const partes = [];
  if (inasistencias) partes.push(`${inasistencias} ${inasistencias === 1 ? 'inasistencia' : 'inasistencias'}`);
  if (atrasos) partes.push(`${atrasos} ${atrasos === 1 ? 'atraso' : 'atrasos'}`);
  return partes.join(' y ');
}

// "1 inasistencia y 2 atrasos sin justificar después de la reunión"
export function textoReincide(reincide) {
  if (!reincide) return '';
  return `${textoFaltas(reincide)} sin justificar después de la reunión`;
}

// Motivo y descripción propuestos al citar según lo pendiente: { inasistencias, atrasos } sin justificar.
// prefijo: "Este mes: " (Inicio) o '' (ficha, con todos los datos cargados).
export function propuestaSegunFaltas(faltas, prefijo = '') {
  const texto = textoFaltas(faltas);
  return {
    motivo: !faltas?.inasistencias && faltas?.atrasos ? 'atrasos' : 'inasistencias',
    descripcion: texto ? `${prefijo}${texto} sin justificar.` : '',
  };
}

// Vista previa de la carta de una citación: { abierta, cargando, archivo, error } + abrir/cerrar.
// Se usa con <VistaPreviaArchivo>. Si se cierra (o se pide otra carta) antes de que llegue el PDF,
// la respuesta anterior se descarta.
export function useVistaCarta() {
  const [vista, setVista] = useState({ abierta: false, cargando: false, archivo: null, error: '' });
  const pedido = useRef(0);
  const abrir = async (idCitacion) => {
    pedido.current += 1;
    const actual = pedido.current;
    setVista({ abierta: true, cargando: true, archivo: null, error: '' });
    try {
      const archivo = await getCartaCitacion(idCitacion);
      if (actual === pedido.current) setVista({ abierta: true, cargando: false, archivo, error: '' });
    } catch (e) {
      if (actual === pedido.current) {
        setVista({ abierta: true, cargando: false, archivo: null, error: e.message || 'No se pudo generar la carta.' });
      }
    }
  };
  const cerrar = () => {
    pedido.current += 1;
    setVista({ abierta: false, cargando: false, archivo: null, error: '' });
  };
  return { ...vista, abrir, cerrar };
}
