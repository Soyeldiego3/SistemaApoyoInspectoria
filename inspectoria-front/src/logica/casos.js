// Casos y citaciones (Fase 4): textos y utilidades compartidas entre Casos, el detalle del caso
// y los paneles. Los datos vienen de /api/casos (inspectoria-back/src/routes/casos.js).
import { useEffect, useRef, useState } from 'react';
import {
  getAgendaCasos, getContenidoActa, getContenidoCarta, getContenidoFichaCaso,
} from '../servicios/api.js';
import { diaSemana, fechaCorta, fechaLocal } from '../utilidades/fechas.js';

export const MOTIVOS = [
  { valor: 'inasistencias', label: 'Inasistencias' },
  { valor: 'atrasos', label: 'Atrasos' },
  { valor: 'patron', label: 'Patrón de inasistencias' },
  { valor: 'otro', label: 'Otro motivo' },
];
export const etiquetaMotivo = (motivo) => MOTIVOS.find((m) => m.valor === motivo)?.label || motivo;

// Caso cuyo alumno ya no figura en los datos sincronizados (caso.enDatos === false, lo calcula el
// back; null = sin datos sincronizados, no se marca). No se agendan nuevas citaciones.
export const ETIQUETA_SIN_ALUMNO = 'No figura en los datos';
export const AVISO_SIN_ALUMNO = 'El alumno no figura matriculado en los datos sincronizados del año (puede haberse retirado).';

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

// Fecha propuesta para citar: el primer día de lunes a viernes desde mañana que no sea feriado.
// feriados: Map('YYYY-MM-DD' → nombre) de useFeriados (feriados.js).
export const proximoDiaHabil = (feriados = new Map()) => {
  let n = 1;
  while (esFinDeSemana(enDias(n)) || feriados.has(enDias(n))) n += 1;
  return enDias(n);
};

// Horarios libres de una fecha: bloques de 30 minutos de 08:00 a 17:30, sin los que chocan con
// otra citación agendada y, si la fecha es hoy, sin las horas que ya pasaron
// (ninguno en fin de semana ni en feriado)
export function horariosDisponibles(fecha, ocupadas, feriados = new Map()) {
  if (esFinDeSemana(fecha) || feriados.has(fecha)) return [];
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

// ---- Carta de citación ----
// Vista de la carta de una citación: { abierta, cargando, contenido, idCitacion, error } + abrir/cerrar.
// Se usa con <VistaCarta> (components/casos/CartaCitacion.jsx). El contenido (párrafos con tramos en
// negrita) lo arma el back, el mismo que dibuja el PDF. Si se cierra (o se pide otra carta) antes de
// que llegue la respuesta, esa respuesta se descarta.
const SIN_CARTA = { abierta: false, cargando: false, contenido: null, idCitacion: null, error: '' };
export function useVistaCarta() {
  const [vista, setVista] = useState(SIN_CARTA);
  const pedido = useRef(0);
  const abrir = async (idCitacion) => {
    pedido.current += 1;
    const actual = pedido.current;
    setVista({ ...SIN_CARTA, abierta: true, cargando: true, idCitacion });
    try {
      const { contenido } = await getContenidoCarta(idCitacion);
      if (actual === pedido.current) setVista({ ...SIN_CARTA, abierta: true, contenido, idCitacion });
    } catch (e) {
      if (actual === pedido.current) {
        setVista({ ...SIN_CARTA, abierta: true, idCitacion, error: e.message || 'No se pudo preparar la carta.' });
      }
    }
  };
  const cerrar = () => {
    pedido.current += 1;
    setVista(SIN_CARTA);
  };
  return { ...vista, abrir, cerrar };
}

// Vista previa de la ficha del caso o del acta de una reunión: abrir('ficha', idCaso) o
// abrir('acta', idCitacion). Se usa con <VistaDocumentoCaso> (components/casos/DocumentoCaso.jsx).
// Igual que la carta: el contenido lo arma el back y se descartan las respuestas viejas.
const SIN_DOCUMENTO = {
  abierta: false, cargando: false, contenido: null, tipo: null, id: null, error: '',
};
export function useVistaDocumento() {
  const [vista, setVista] = useState(SIN_DOCUMENTO);
  const pedido = useRef(0);
  const abrir = async (tipo, id) => {
    pedido.current += 1;
    const actual = pedido.current;
    setVista({ ...SIN_DOCUMENTO, abierta: true, cargando: true, tipo, id });
    try {
      const { contenido } = await (tipo === 'acta' ? getContenidoActa(id) : getContenidoFichaCaso(id));
      if (actual === pedido.current) setVista({ ...SIN_DOCUMENTO, abierta: true, contenido, tipo, id });
    } catch (e) {
      if (actual === pedido.current) {
        setVista({ ...SIN_DOCUMENTO, abierta: true, tipo, id, error: e.message || 'No se pudo preparar el documento.' });
      }
    }
  };
  const cerrar = () => {
    pedido.current += 1;
    setVista(SIN_DOCUMENTO);
  };
  return { ...vista, abrir, cerrar };
}

const escaparHtml = (texto) => String(texto).replace(/[&<>"]/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
}[c]));

// Texto de la carta para copiar y para el correo (sin encabezado ni colilla): { texto, html }.
// El html conserva las negritas al pegar en Gmail o Word; el texto es para el correo (texto plano).
export function textoCarta(contenido) {
  const bloques = [
    contenido.destinatario,
    [{ texto: contenido.saludo }],
    ...contenido.parrafos,
    [{ texto: contenido.despedida }],
  ];
  const plano = (tramos) => tramos.map((t) => t.texto).join('');
  const enHtml = (tramos) => tramos.map((t) => (t.negrita ? `<b>${escaparHtml(t.texto)}</b>` : escaparHtml(t.texto))).join('');
  return {
    texto: [...bloques.map(plano), contenido.firma.join('\n')].join('\n\n'),
    html: [...bloques.map((b) => `<p>${enHtml(b)}</p>`), `<p>${contenido.firma.map(escaparHtml).join('<br>')}</p>`].join(''),
  };
}

// Redactar en Gmail (navegador) con asunto y cuerpo; el destinatario lo escribe el inspector
export const enlaceGmail = (asunto, texto) => (
  `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto)}`
);
// La app de correo del equipo o del teléfono (mailto usa saltos de línea \r\n)
const parametrosMailto = (asunto, texto) => (
  `subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto.replace(/\n/g, '\r\n'))}`
);
export const enlaceMailto = (asunto, texto) => `mailto:?${parametrosMailto(asunto, texto)}`;

// En el teléfono, "Gmail" abre la app de Gmail (en el navegador muchas veces no hay sesión de Gmail).
// Ninguno de estos enlaces está documentado oficialmente por Google: si dejan de funcionar, queda
// "Otra app de correo" o "Copiar". 'android' | 'ios' | null (PC y app de escritorio).
export function telefono() {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  // El iPad con iPadOS se presenta como Mac: se reconoce por la pantalla táctil
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  return null;
}
// Android (Chrome, Samsung Internet): enlace "intent" que entrega el mailto solo a la app de Gmail
// (com.google.android.gm). Si no está instalada, el navegador abre Gmail web (solo acepta http/https).
export const enlaceGmailAndroid = (asunto, texto) => (
  `intent:?${parametrosMailto(asunto, texto)}#Intent;scheme=mailto;package=com.google.android.gm;`
  + `S.browser_fallback_url=${encodeURIComponent(enlaceGmail(asunto, texto))};end`
);
// iPhone: esquema de la app de Gmail (si no está instalada, CartaCitacion.jsx abre el mailto)
export const enlaceGmailIos = (asunto, texto) => `googlegmail:///co?${parametrosMailto(asunto, texto)}`;
