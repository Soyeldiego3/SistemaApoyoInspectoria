// Observaciones del libro de clases (ficha → pestaña Observaciones): listas del formulario del
// portal, validación previa y valores por defecto. Se ingresan, editan y eliminan EN EL PORTAL
// (POST/PUT /api/sync/observaciones); la app relee las del alumno después de cada cambio.
import { limpiar } from '../utilidades/texto.js';

// Los mismos de services/observaciones.js (back). El portal los muestra en MAYÚSCULAS.
export const TIPOS_OBSERVACION = ['Anotación negativa', 'Anotación positiva', 'Observación general',
  'Citación apoderado', 'Entrevista estudiante', 'Entrevista apoderado'];
export const ETAPAS_OBSERVACION = ['Ingreso', 'En seguimiento', 'Cerrada'];
export const MAX_OBSERVACION = { asignatura: 120, ingresadaPor: 120, texto: 4000 };

// Sugerencias de asignatura (las del formulario del portal de prueba); el campo acepta cualquiera.
// "Inspectoría General" es la que usa el portal para las anotaciones de inspectoría (fuera de clases):
// va primero, porque quien usa la app es la Inspectoría.
export const ASIGNATURA_INSPECTORIA = 'Inspectoría General';
const JEFATURA_Y_APOYO = ['Profesor(a) Jefe', 'Orientación', 'UCE'];
const ASIGNATURAS_COMUNES = ['Lenguaje y Comunicación', 'Lengua y Literatura', 'Matemática',
  'Historia, Geografía y Ciencias Sociales', 'Ciencias Naturales', 'Biología', 'Física', 'Química', 'Filosofía',
  'Ciencias para la Ciudadanía', 'Idioma Extranjero: Inglés', 'Educación Física y Salud', 'Artes Visuales', 'Música',
  'Tecnología', 'Religión', 'Teatro'];

/**
 * Sugerencias de asignatura en grupos (CampoSugerencias): Inspectoría, Asignaturas (las comunes más
 * las que ya aparecen en las observaciones del alumno, sin repetir aunque cambien mayúsculas o
 * tildes) y Jefatura y apoyo.
 */
export function gruposAsignatura(observaciones = []) {
  const fijas = new Set([ASIGNATURA_INSPECTORIA, ...JEFATURA_Y_APOYO].map(limpiar));
  const asignaturas = new Map();
  for (const a of [...ASIGNATURAS_COMUNES, ...observaciones.map((o) => o.asignatura?.trim())]) {
    if (a && !fijas.has(limpiar(a)) && !asignaturas.has(limpiar(a))) asignaturas.set(limpiar(a), a);
  }
  return [
    { titulo: 'Inspectoría', opciones: [{ valor: ASIGNATURA_INSPECTORIA, detalle: 'Anotación de inspectoría, fuera de clases' }] },
    { titulo: 'Asignaturas', opciones: [...asignaturas.values()].sort((a, b) => a.localeCompare(b, 'es')).map((valor) => ({ valor })) },
    { titulo: 'Jefatura y apoyo', opciones: JEFATURA_Y_APOYO.map((valor) => ({ valor })) },
  ];
}

// Color según el tipo: rojo las negativas, verde las positivas
export const tono = (tipo) => (/negativ/i.test(tipo) ? 'bad' : /positiv/i.test(tipo) ? 'ok' : '');

// Quién la ingresa: lo último que se escribió en este equipo o, si no hay, el usuario de la app
// (`usuario` de useAuth: el nombre de usuario, un texto)
const CLAVE_AUTOR = 'inspectoria.observacion.autor';
export function autorPorDefecto(usuario) {
  try {
    const guardado = localStorage.getItem(CLAVE_AUTOR);
    if (guardado) return guardado;
  } catch { /* sin almacenamiento */ }
  return typeof usuario === 'string' ? usuario : '';
}
export function recordarAutor(nombre) {
  try {
    if (nombre?.trim()) localStorage.setItem(CLAVE_AUTOR, nombre.trim());
  } catch { /* sin almacenamiento: solo no se recuerda */ }
}

/** Valores del formulario: los de la observación que se edita, o los de una nueva (fecha = hoy). */
export function formularioInicial(observacion, { hoy, autor = '' } = {}) {
  if (observacion) {
    return {
      fecha: observacion.fecha,
      ingresadaPor: observacion.ingresada_por || '',
      asignatura: observacion.asignatura || '',
      tipo: TIPOS_OBSERVACION.find((t) => t.toLowerCase() === String(observacion.tipo || '').toLowerCase()) || TIPOS_OBSERVACION[2],
      etapa: ETAPAS_OBSERVACION.includes(observacion.etapa) ? observacion.etapa : ETAPAS_OBSERVACION[0],
      revisado: Boolean(observacion.revisado),
      texto: observacion.texto || '',
    };
  }
  return {
    fecha: hoy, ingresadaPor: autor, asignatura: '', tipo: TIPOS_OBSERVACION[0], etapa: ETAPAS_OBSERVACION[0], revisado: false, texto: '',
  };
}

/**
 * Lo mismo que revisa el back antes de abrir el portal (el día de clases lo avisa useDiaEscolar).
 * Devuelve el primer problema como texto, o '' si está todo bien.
 */
export function problemaObservacion(f, { hoy, nueva = true } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.fecha || '')) return 'Elige la fecha de la observación.';
  if (f.fecha > hoy) return 'La fecha no puede ser futura.';
  if (nueva && !f.ingresadaPor.trim()) return 'Indica quién ingresa la observación.';
  if (!f.asignatura.trim()) return 'Indica la asignatura.';
  if (!f.texto.trim()) return 'Escribe la observación.';
  if (f.ingresadaPor.trim().length > MAX_OBSERVACION.ingresadaPor) return `Quién la ingresa admite ${MAX_OBSERVACION.ingresadaPor} caracteres.`;
  if (f.asignatura.trim().length > MAX_OBSERVACION.asignatura) return `La asignatura admite ${MAX_OBSERVACION.asignatura} caracteres.`;
  if (f.texto.trim().length > MAX_OBSERVACION.texto) return `La observación admite ${MAX_OBSERVACION.texto} caracteres.`;
  return '';
}

/**
 * La observación tal como se ve en la ficha. Al editar o eliminar se manda junto con el id: los ids
 * cambian cada vez que se releen del portal y el back comprueba que el id siga siendo esta.
 */
export const observacionVista = (o) => ({ fecha: o.fecha, fecha_ingreso: o.fecha_ingreso ?? null, texto: o.texto });

/**
 * Cuerpo para el back. Al editar (con `original`, la de la ficha) no se manda el alumno ni quién la
 * ingresó, que no cambian.
 */
export function cuerpoObservacion(f, { rut, original = null } = {}) {
  const cuerpo = {
    fecha: f.fecha, asignatura: f.asignatura.trim(), tipo: f.tipo, etapa: f.etapa, revisado: Boolean(f.revisado), texto: f.texto.trim(),
  };
  return original ? { ...cuerpo, original: observacionVista(original) } : { rut, ingresadaPor: f.ingresadaPor.trim(), ...cuerpo };
}

const HECHOS = { ingresada: 'Observación guardada en el portal.', editada: 'Cambios guardados en el portal.', eliminada: 'Observación eliminada del portal.' };
/** Texto del aviso al terminar ({ accion, advertencias } de la respuesta). */
export function avisoObservacion(respuesta) {
  const base = HECHOS[respuesta?.accion] || 'Listo.';
  const advertencia = respuesta?.advertencias?.[0];
  return advertencia ? `${base} ${advertencia}` : base;
}
