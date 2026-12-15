const API_BASE = '/api';
const API_URL = window.location.protocol === 'file:' ? 'http://localhost:3005' : window.location.origin;

// Sesión: el token que entrega el login se guarda en el navegador y se envía en cada petición.
export const getToken = () => localStorage.getItem('token');
export const cerrarSesion = () => localStorage.removeItem('token');

async function request(path, options = {}) {
  const token = getToken();
  const response = await fetch(`${API_URL}${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  // Solo una 401 de una ruta del sistema invalida la sesión.
  // Las rutas del portal y sincronización pueden reportar 422/502/503/504 sin cerrar sesión.
  const rutaPortal = path.startsWith('/portal/') || path.startsWith('/sync/');
  const rutaLogin = path === '/auth/login' || path === '/auth/qr';
  if (response.status === 401 && !rutaLogin && !rutaPortal && !data?.codigo) {
    cerrarSesion();
    window.location.hash = '#/login';
    throw new Error('Tu sesión venció. Inicia sesión de nuevo.');
  }

  if (!response.ok) {
    const message = typeof data === 'object' && (data?.mensaje || data?.error)
      ? data.mensaje || data.error
      : `Error de API (${response.status})`;
    const error = new Error(message);
    error.code = typeof data === 'object' ? (data?.codigo || data?.code) : undefined;
    error.datos = typeof data === 'object' ? data : undefined;
    throw error;
  }

  // Cualquier cambio de datos (sincronizar, justificar, gestionar o importar alertas…)
  // puede cambiar las alertas pendientes: se avisa al menú para actualizar su número
  const metodo = (options.method || 'GET').toUpperCase();
  if (metodo !== 'GET' && !path.startsWith('/auth/')) {
    window.dispatchEvent(new Event('alertas-actualizadas'));
  }

  return data;
}

export async function login(usuario, password) {
  const data = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ usuario, password }),
  });
  localStorage.setItem('token', data.token);
  return data;
}

// Canjea el código del QR (teléfono) por una sesión normal
export async function loginConQr(codigo) {
  const data = await request('/auth/qr', {
    method: 'POST',
    body: JSON.stringify({ codigo }),
  });
  localStorage.setItem('token', data.token);
  return data;
}

// Solo desde el PC: { codigo, url, expiraEnMs, usuario } para armar el QR con inicio de sesión
export function crearCodigoQr() {
  return request('/red/qr-login', { method: 'POST' });
}

export function getSetupEstado() {
  return request('/setup/estado');
}

export function crearAdministrador(datos) {
  return request('/setup/admin', {
    method: 'POST',
    body: JSON.stringify(datos),
  });
}

export function getCuenta() {
  return request('/cuenta');
}

export function cambiarPasswordCuenta(actual, nueva) {
  return request('/cuenta/password', {
    method: 'PUT',
    body: JSON.stringify({ actual, nueva }),
  });
}

// Pendientes por alumno; con desde/hasta (YYYY-MM-DD) cuenta solo ese rango
export function getAlumnos({ desde, hasta } = {}, options = {}) {
  const p = new URLSearchParams();
  if (desde) p.set('desde', desde);
  if (hasta) p.set('hasta', hasta);
  return request(`/asistencia/alumnos${p.toString() ? `?${p}` : ''}`, { signal: options.signal });
}

// Feriados nacionales de Chile entre dos fechas (los calcula el back) → { feriados: [{ fecha, nombre }] }
export function getFeriados({ desde, hasta }) {
  return request(`/feriados?${new URLSearchParams({ desde, hasta })}`);
}

// Semestres del año escolar (Ajustes → Año escolar) → { anio, semestres: [{ numero, desde, hasta }] }
export function getSemestres(anio) {
  return request(`/feriados/semestres?${new URLSearchParams({ anio })}`);
}

// ¿Hay clases ese día? → { fecha, sinClases: null | { tipo, nombre }, anteriorDeClases }
// (tipo: fin_de_semana, feriado, vacaciones o futuro; anteriorDeClases: el día de clases anterior)
export function getDiaEscolar(fecha) {
  return request(`/feriados/dia?${new URLSearchParams({ fecha })}`);
}

export function getDashboard() {
  return request('/dashboard');
}

export function getGraficos({ curso, desde, hasta } = {}) {
  const p = new URLSearchParams();
  if (curso) p.set('curso', curso);
  if (desde && hasta) { p.set('desde', desde); p.set('hasta', hasta); }
  return request(`/graficos${p.toString() ? `?${p}` : ''}`);
}

export function getInasistenciasDia({ fecha, curso }) {
  const p = new URLSearchParams({ fecha });
  if (curso) p.set('curso', curso);
  return request(`/graficos/dia?${p}`);
}

export function getCursos() {
  return request('/cursos');
}

export function getAuditoriaEstado(options = {}) {
  return request('/auditoria/estado', { signal: options.signal });
}

export function getAuditoriaPrioridad(params = {}, options = {}) {
  return request(`/auditoria/prioridad?${new URLSearchParams(params)}`, { signal: options.signal });
}

export function getAuditoriaCursos(params = {}, options = {}) {
  return request(`/auditoria/cursos?${new URLSearchParams(params)}`, { signal: options.signal });
}

export function getAlertas(params = {}, options = {}) {
  return request(`/auditoria/alertas?${new URLSearchParams(params)}`, { signal: options.signal });
}

// Alerta temprana de asistencia (Inicio): alumnos bajo el 85 % o en riesgo (85–90 %) con la
// asistencia del año → { alumnos, resumen: { bajo, riesgo }, cobertura: { desde, faltanMeses } }
// params.semestre (1 | 2): el % es del semestre de este año en vez del año (Inicio)
export function getRiesgoAsistencia(params = {}) {
  const consulta = new URLSearchParams(params).toString();
  return request(`/auditoria/riesgo-asistencia${consulta ? `?${consulta}` : ''}`);
}

export function getConteoAlertas(params = {}, options = {}) {
  return request(`/auditoria/alertas/conteo?${new URLSearchParams(params)}`, { signal: options.signal });
}

// estado: 'revisada' | 'citado' | 'descartada' | null (reabrir)
export async function gestionarAlerta(clave, datos) {
  const respuesta = await request(`/auditoria/alertas/${encodeURIComponent(clave)}`, {
    method: 'PUT',
    body: JSON.stringify(datos),
  });
  return respuesta;
}

export function getAlumno(rut) {
  return request(`/asistencia/alumnos/${encodeURIComponent(rut)}`);
}

// datos: { tipo, rangos: [{ desde, hasta }], duracionMs, aplicaA } (o desde/hasta: un solo rango)
export function crearJustificativo(rut, datos) {
  return request(`/asistencia/alumnos/${encodeURIComponent(rut)}/justificativos`, {
    method: 'POST',
    body: JSON.stringify(datos),
  });
}

// ---------- Documentos adjuntos al justificativo (evidencia) ----------
// archivo: Blob (imagen ya reducida por imagenes.js, o PDF). Se manda crudo, con el nombre en una cabecera.
const cabecerasArchivo = (nombre) => ({
  'Content-Type': 'application/octet-stream',
  ...(nombre ? { 'X-Nombre-Archivo': encodeURIComponent(nombre) } : {}),
});

// OCR local en el PC (no guarda nada) → { mime, datos: { tipo, rutAlumnoCoincide, medicoNombre,
// medicoRut, desde, hasta, diasReposo, hayTexto } }
export function leerEvidencia(archivo, rut) {
  const query = rut ? `?rut=${encodeURIComponent(rut)}` : '';
  return request(`/evidencias/leer${query}`, { method: 'POST', headers: cabecerasArchivo(), body: archivo });
}

// meta: { desde, hasta, tipo, aplicaA?, medicoNombre?, medicoRut? } → { evidencia, repetido? }
export function subirEvidencia(rut, archivo, nombre, meta) {
  const query = new URLSearchParams(Object.entries(meta).filter(([, v]) => v !== '' && v != null));
  return request(`/evidencias/alumno/${encodeURIComponent(rut)}?${query}`, {
    method: 'POST', headers: cabecerasArchivo(nombre), body: archivo,
  });
}

// Foto del acta de una reunión (OCR local en el PC; no guarda nada) →
// { mime, datos: { acuerdos, compromiso: true|false|null, revisarEl: 'YYYY-MM-DD'|null, hayTexto }, avisos: [texto] }
export function leerActa(idCitacion, archivo) {
  return request(`/evidencias/leer-acta?citacion=${encodeURIComponent(idCitacion)}`, {
    method: 'POST', headers: cabecerasArchivo(), body: archivo,
  });
}

// Guarda la foto del acta firmada de la citación (cifrada; una por citación, la nueva reemplaza a la anterior)
// → { evidencia, repetido? }
export function subirActa(idCitacion, archivo, nombre) {
  return request(`/evidencias/citacion/${encodeURIComponent(idCitacion)}`, {
    method: 'POST', headers: cabecerasArchivo(nombre), body: archivo,
  });
}

export function getEvidencias(rut) {
  return request(`/evidencias/alumno/${encodeURIComponent(rut)}`);
}

// El documento descifrado → { blob, nombre } (queda registrado en sistema.log quién lo vio)
export async function getArchivoEvidencia(id) {
  const token = getToken();
  const response = await fetch(`${API_URL}${API_BASE}/evidencias/${encodeURIComponent(id)}/archivo`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || data.mensaje || `Error de API (${response.status})`);
  }
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get('content-disposition') || '');
  return { blob: await response.blob(), nombre: utf8 ? decodeURIComponent(utf8[1]) : 'Documento' };
}

export function eliminarEvidencia(id) {
  return request(`/evidencias/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------- Exportar / importar (ventana "Exportar / Importar") ----------
export function getRangoDatos() {
  return request('/registro/rango');
}

// { documento: 'asistencia'|'atrasos'|'master', curso?, formato: 'excel'|'pdf', desde?, hasta? }
// Devuelve { blob, nombre, advertencias } para descargar el archivo
export async function exportarDocumento(params) {
  const token = getToken();
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  const response = await fetch(`${API_URL}${API_BASE}/exportar?${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Error de API (${response.status})`);
  }
  const disposicion = response.headers.get('content-disposition') || '';
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposicion);
  const simple = /filename="([^"]+)"/i.exec(disposicion);
  const nombre = utf8 ? decodeURIComponent(utf8[1]) : simple?.[1] || 'Exportación';
  let advertencias = [];
  try { advertencias = JSON.parse(decodeURIComponent(response.headers.get('x-advertencias') || '[]')); } catch { /* sin avisos */ }
  return { blob: await response.blob(), nombre, advertencias };
}

// Vista previa de un Excel o ZIP de la exportación (mismos parámetros que exportarDocumento + archivo
// = n° de Excel dentro del ZIP) → { nombreArchivo, advertencias, archivos?, archivo, hojas, totalHojas }
export function getVistaExportar(params) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null));
  return request(`/exportar/vista?${query}`);
}

// Importa un Master de registro o una Asistencia mensual. Sin curso, el backend lo detecta desde el archivo.
// simular: true → revisión sin guardar nada (mismo resumen + simulado: true y las hojas del archivo).
export function importarRegistro(archivo, curso, { simular = false } = {}) {
  const p = new URLSearchParams();
  if (curso) p.set('curso', curso);
  if (simular) p.set('simular', '1');
  const query = p.toString() ? `?${p}` : '';
  return request(`/registro/importar${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: archivo,
  });
}

// ---------- Respaldo de información (notas de alertas y justificativos) ----------
async function descargarArchivo(path, nombrePorDefecto) {
  const token = getToken();
  const response = await fetch(`${API_URL}${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || data.mensaje || `Error de API (${response.status})`);
  }
  const simple = /filename="([^"]+)"/i.exec(response.headers.get('content-disposition') || '');
  return {
    blob: await response.blob(),
    nombre: simple?.[1] || nombrePorDefecto,
    // 'app' | 'contrasena' | 'equipo' | 'plano': con 'equipo' (antiguos) solo se restaura en este PC
    clave: response.headers.get('x-respaldo-clave') || null,
  };
}

// Devuelve { blob, nombre, clave } con el respaldo cifrado (.inspbak)
export function descargarRespaldo() {
  return descargarArchivo('/respaldo', 'respaldo-inspectoria.inspbak');
}

// Devuelve { ok, resumen: { alertas: {nuevas, actualizadas, omitidas}, justificativos: {nuevos, omitidos} } }
// Si el respaldo tiene contraseña y falta o no corresponde, lanza un Error con code
// 'CLAVE_REQUERIDA' | 'CLAVE_INCORRECTA'.
export function restaurarRespaldo(archivo, contrasena) {
  return request('/respaldo/restaurar', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      // Un header solo admite ASCII: la contraseña va codificada
      ...(contrasena ? { 'X-Clave-Respaldo': encodeURIComponent(contrasena) } : {}),
    },
    body: archivo,
  });
}

// { conContrasena, carpetaExterna, minContrasena, intervaloMin, intervalos, proximoRespaldo,
//   ultimaRevision, ultimoResultado, selectorCarpeta } (solo desde el PC)
export function getConfigRespaldo() {
  return request('/respaldo/config');
}

// { contrasena? (null la quita), carpetaExterna? ('' la quita), intervaloMin? } → misma forma que getConfigRespaldo
export function setConfigRespaldo(cambios) {
  return request('/respaldo/config', { method: 'PUT', body: JSON.stringify(cambios) });
}

// Abre el diálogo de carpeta de la app de escritorio → configuración (con `cancelado: true` si se cerró)
export function elegirCarpetaRespaldo() {
  return request('/respaldo/elegir-carpeta', { method: 'POST' });
}

// ---------- Casos y citaciones (Fase 4) ----------
// estado: 'abiertos' | 'cerrado' | vacío (todos); rut: los casos de un alumno
export function getCasos(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
  return request(`/casos${query.toString() ? `?${query}` : ''}`);
}

// { desde, hasta, citaciones: [...], vencidas: [...] } (por defecto, de hoy a 14 días)
// historial: también las reuniones ya registradas del rango (vista semanal de la Agenda)
export function getAgendaCasos({ desde, hasta, historial } = {}) {
  const p = new URLSearchParams();
  if (desde) p.set('desde', desde);
  if (hasta) p.set('hasta', hasta);
  if (historial) p.set('historial', '1');
  return request(`/casos/agenda${p.toString() ? `?${p}` : ''}`);
}

// Agenda para imprimir (Casos → Agenda → Exportar). { desde, hasta, vista: 'dias' | 'calendario' }
// → datos de la hoja (components/casos/AgendaImpresion.jsx); y el mismo documento en PDF
const consultaAgenda = ({ desde, hasta, vista }) => new URLSearchParams({ desde, hasta, vista });
export function getAgendaImpresion(params) {
  return request(`/casos/agenda/impresion?${consultaAgenda(params)}`);
}
export function getAgendaPdf(params) {
  return descargarArchivo(`/casos/agenda.pdf?${consultaAgenda(params)}`, 'Agenda de citaciones.pdf');
}

export function getCaso(id) {
  return request(`/casos/${encodeURIComponent(id)}`);
}

// { rut, motivo, descripcion?, clave_alerta? } → { caso }
export function crearCaso(datos) {
  return request('/casos', { method: 'POST', body: JSON.stringify(datos) });
}

// { descripcion? } | { estado: 'cerrado', cierre? } | { estado: 'abierto' } → { caso }
export function actualizarCaso(id, datos) {
  return request(`/casos/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(datos) });
}

// { fecha, hora, lugar? } → { idCitacion, caso }. Si el caso nació de una alerta, la alerta queda
// como "Apoderado citado": se avisa al menú para actualizar el contador de alertas.
export async function crearCitacion(idCaso, datos) {
  const respuesta = await request(`/casos/${encodeURIComponent(idCaso)}/citaciones`, {
    method: 'POST',
    body: JSON.stringify(datos),
  });
  window.dispatchEvent(new Event('alertas-actualizadas'));
  return respuesta;
}

// { estado: 'realizada' | 'no_asistio' | 'cancelada', acuerdos?, compromiso?, revisar_el? } → { caso }
export function actualizarCitacion(idCitacion, datos) {
  return request(`/casos/citaciones/${encodeURIComponent(idCitacion)}`, { method: 'PUT', body: JSON.stringify(datos) });
}

// Contenido de la carta de citación → { contenido } (párrafos con tramos en negrita; ver
// services/carta_citacion.js del back). Con él se muestra, imprime, copia y arma el correo.
export function getContenidoCarta(idCitacion) {
  return request(`/casos/citaciones/${encodeURIComponent(idCitacion)}/contenido`);
}

// Ficha del alumno en PDF → { blob, nombre } (botón "PDF" de la vista previa de impresión).
// bitacora: true agrega la sección "Bitácora" (casilla "Incluir bitácora")
export function getFichaPdf(rut, { bitacora = false } = {}) {
  return descargarArchivo(`/asistencia/alumnos/${encodeURIComponent(rut)}/ficha.pdf${bitacora ? '?bitacora=1' : ''}`,
    'Ficha del alumno.pdf');
}

// Informe mensual (botón "Informe mensual" de Gráficos). mes: 'YYYY-MM'; curso: vacío = todo el colegio.
// Datos para la vista previa → { curso, mes, anterior } (ver services/informe_mensual.js del back)
export function getDatosInformeMensual({ mes, curso }) {
  const query = new URLSearchParams({ mes, ...(curso ? { curso } : {}) });
  return request(`/graficos/informe-mensual/datos?${query}`);
}

// El mismo informe en PDF → { blob, nombre } (botón "PDF" de la vista previa)
export function getInformeMensual({ mes, curso }) {
  const query = new URLSearchParams({ mes, ...(curso ? { curso } : {}) });
  return descargarArchivo(`/graficos/informe-mensual?${query}`, 'Informe mensual.pdf');
}

// Calendario o informe de inasistencias para imprimir (Gráficos → "Inasistencias día a día" →
// Imprimir). { desde, hasta, curso?, vista: 'calendario' | 'informe' } → datos de la hoja; y en PDF
const consultaCalendario = ({ desde, hasta, curso, vista }) => new URLSearchParams({
  desde, hasta, vista, ...(curso ? { curso } : {}),
});
export function getCalendarioImpresion(params) {
  return request(`/graficos/calendario?${consultaCalendario(params)}`);
}
export function getCalendarioPdf(params) {
  return descargarArchivo(`/graficos/calendario.pdf?${consultaCalendario(params)}`, 'Calendario de inasistencias.pdf');
}

// ---------- Bitácora del alumno ----------
// Línea de tiempo: entradas escritas + justificativos, documentos, casos y alertas → { linea }
export function getBitacora(rut) {
  return request(`/bitacora/${encodeURIComponent(rut)}`);
}

// { fecha: 'YYYY-MM-DD', tipo, texto } → { entrada }
export function crearEntradaBitacora(rut, datos) {
  return request(`/bitacora/${encodeURIComponent(rut)}`, { method: 'POST', body: JSON.stringify(datos) });
}

// Solo el autor de la entrada; mismos datos que al crearla → { entrada }
export function editarEntradaBitacora(id, datos) {
  return request(`/bitacora/entradas/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(datos) });
}

// Solo el administrador
export function eliminarEntradaBitacora(id) {
  return request(`/bitacora/entradas/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// Carta de citación en PDF → { blob, nombre } (botón "PDF" de la vista previa)
export function getCartaCitacion(idCitacion) {
  return descargarArchivo(`/casos/citaciones/${encodeURIComponent(idCitacion)}/carta`, 'Citación.pdf');
}

// Ficha del caso y acta de la reunión (services/documentos_caso.js del back): el contenido en bloques
// → { contenido } para la vista previa (components/casos/DocumentoCaso.jsx), y el mismo en PDF → { blob, nombre }
export function getContenidoFichaCaso(idCaso) {
  return request(`/casos/${encodeURIComponent(idCaso)}/ficha/contenido`);
}
export function getFichaCasoPdf(idCaso) {
  return descargarArchivo(`/casos/${encodeURIComponent(idCaso)}/ficha.pdf`, 'Ficha del caso.pdf');
}
export function getContenidoActa(idCitacion) {
  return request(`/casos/citaciones/${encodeURIComponent(idCitacion)}/acta/contenido`);
}
export function getActaPdf(idCitacion) {
  return descargarArchivo(`/casos/citaciones/${encodeURIComponent(idCitacion)}/acta.pdf`, 'Acta.pdf');
}

export function listarRespaldosAutomaticos() {
  return request('/respaldo/automaticos');
}

// "Guardar copia ahora" → { archivo, resultado: 'creado' | 'sin_cambios' }
export function guardarCopiaAhora() {
  return request('/respaldo/automaticos', { method: 'POST' });
}

// Recupera una copia de la lista; mismos errores y respuesta que restaurarRespaldo
export function recuperarCopiaGuardada(nombre, contrasena) {
  return request(`/respaldo/automaticos/${encodeURIComponent(nombre)}/restaurar`, {
    method: 'POST',
    headers: contrasena ? { 'X-Clave-Respaldo': encodeURIComponent(contrasena) } : {},
  });
}

export function iniciarSync(credenciales, options = {}) {
  return request('/sync/descargar-e-importar', {
    method: 'POST',
    body: JSON.stringify(credenciales || {}),
    signal: options.signal,
  });
}

// ---------- Asistencia por clase (bloques horarios) ----------
// Lee lo guardado en la BD: { curso, fecha, bloques: [{ hora_inicio, hora_fin, alumnos: [{ rut, apellidos, nombres, estado }] }] }
// Sin curso (todos los cursos): { fecha, cursos: [{ curso, bloques }] }
export function getAsistenciaClase({ curso, fecha }) {
  return request(`/asistencia/clase?${new URLSearchParams({ ...(curso ? { curso } : {}), fecha })}`);
}

// Varios días (vista semanal, máx. 14 días): { desde, hasta, dias, faltantes,
//   cursos: [{ curso, alumnos: [{ rut, apellidos, nombres, dias: { 'YYYY-MM-DD': [{ hora_inicio, hora_fin, estado }] } }] }] }
// dias = días de clases del rango hasta hoy; faltantes = los que aún no se traen del portal
export function getAsistenciaClaseSemana({ curso, desde, hasta, rut }) {
  return request(`/asistencia/clase?${new URLSearchParams({
    ...(curso ? { curso } : {}), desde, hasta, ...(rut ? { rut } : {}),
  })}`);
}

// Abre el portal una vez y trae la asistencia por clase de TODOS los cursos en esa fecha, o de los
// días que falten de un rango ({ desde, hasta }).
// Devuelve { fechas, cursos: string[], bloques, filas, advertencias, duracionMs }
const cuerpoClase = (dia) => (typeof dia === 'string' ? { fecha: dia } : { desde: dia.desde, hasta: dia.hasta });
export function extraerAsistenciaClase(dia, options = {}) {
  return request('/sync/asistencia-clase', {
    method: 'POST',
    body: JSON.stringify(cuerpoClase(dia)),
    signal: options.signal,
  });
}

// ---------- Sincronización como tarea en el PC (la usa el teléfono) ----------
// El PC responde al tiro { tarea } y extrae en segundo plano; el estado se consulta con getTareaSync.
// Tarea: { id, tipo: 'completa'|'clase', parametros, origen, estado: 'en_curso'|'ok'|'error', resultado, error }
export function iniciarTareaSync(cuerpo) {
  return request('/sync/descargar-e-importar', {
    method: 'POST',
    body: JSON.stringify({ ...(cuerpo || {}), segundoPlano: true }),
  });
}

export function iniciarTareaClase(dia) {
  return request('/sync/asistencia-clase', {
    method: 'POST',
    body: JSON.stringify({ ...cuerpoClase(dia), segundoPlano: true }),
  });
}

// Sin id: la tarea en curso o la última terminada ({ tarea: null } si no hay)
export function getTareaSync(id) {
  return request(id ? `/sync/tarea/${encodeURIComponent(id)}` : '/sync/tarea');
}

// ---------- Observaciones del libro de clases: se escriben EN EL PORTAL ----------
// Es la única escritura de la app en el portal. Abre el portal (unos segundos), guarda con su
// formulario y relee las observaciones del alumno. Responde { ok, accion, advertencias }.
// Con segundoPlano (el teléfono) el PC responde { tarea } y el resultado se consulta con getTareaSync.
// datos: { rut, fecha, ingresadaPor, asignatura, tipo, etapa, revisado, texto }. Al editar, sin rut ni
// ingresadaPor y con `original` ({ fecha, fecha_ingreso, texto } de la ficha): el back comprueba que el
// id siga siendo esa observación (los ids cambian al releer del portal).
const conSegundoPlano = (cuerpo, segundoPlano) => JSON.stringify(segundoPlano ? { ...cuerpo, segundoPlano: true } : cuerpo);

export function ingresarObservacion(datos, { segundoPlano = false } = {}) {
  return request('/sync/observaciones', { method: 'POST', body: conSegundoPlano(datos, segundoPlano) });
}

export function editarObservacion(id, datos, { segundoPlano = false } = {}) {
  return request(`/sync/observaciones/${encodeURIComponent(id)}`, { method: 'PUT', body: conSegundoPlano(datos, segundoPlano) });
}

export function eliminarObservacion(id, original, { segundoPlano = false } = {}) {
  return request(`/sync/observaciones/${encodeURIComponent(id)}/eliminar`, {
    method: 'POST', body: conSegundoPlano({ original }, segundoPlano),
  });
}

export function getCredencialesPortal() {
  return request('/portal/credenciales');
}

export function olvidarCredencialesPortal() {
  return request('/portal/credenciales', { method: 'DELETE' });
}

export function guardarCredencialesPortal(credenciales, options = {}) {
  return request('/portal/credenciales', {
    method: 'PUT',
    body: JSON.stringify(credenciales),
    signal: options.signal,
  });
}

export function probarCredencialesPortal(credenciales, options = {}) {
  return request('/portal/probar', {
    method: 'POST',
    body: JSON.stringify(credenciales || {}),
    signal: options.signal,
  });
}

// { activo: boolean } → { inicioWindows: { disponible, activo } } (admin, solo desde el PC)
export function setInicioWindows(activo) {
  return request('/ajustes/inicio-windows', {
    method: 'PUT',
    body: JSON.stringify({ activo }),
  });
}

// ---- Pantalla de error (components/ui/PantallaError.jsx) ----
// Usan fetch directo: la app ya falló, así que no se avisa a nadie (alertas-actualizadas) ni se
// redirige al login con un 401.
const pedidoDirecto = (path, cuerpo) => {
  const token = getToken();
  return fetch(`${API_URL}${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(cuerpo || {}),
  });
};

// Deja el error en sistema.log del PC ({ mensaje, componente, ruta, componentes }). Nunca lanza.
export async function reportarErrorInterfaz(datos) {
  try {
    await pedidoDirecto('/error-interfaz', datos);
  } catch { /* sin conexión: solo se pierde el registro */ }
}

// Cierra y vuelve a abrir la app de escritorio (solo PC). true si Electron lo aceptó;
// false fuera de Electron (desarrollo o navegador) o si falló.
export async function reiniciarApp() {
  try {
    const respuesta = await pedidoDirecto('/ajustes/reiniciar');
    return respuesta.ok;
  } catch {
    return false;
  }
}

// Estado del acceso desde el teléfono; `sesiones` = teléfonos conectados con el QR
export function getRedInfo() {
  return request('/red/info');
}

// Saca a un teléfono (su próxima acción lo lleva al login). Responde el estado, como getRedInfo
export function desconectarTelefono(id) {
  return request(`/red/sesiones/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// Al cerrar sesión: el teléfono sale de la lista de conectados del PC. Nunca lanza ni redirige
// (si la sesión ya había vencido, igual se cierra en este navegador).
export function avisarSalida() {
  if (!getToken()) return;
  pedidoDirecto('/auth/salir').catch(() => {});
}

// Acceso desde el teléfono: { activo?, modo?: 'tunel'|'lan', duracionHoras?, horaCierre?: 'HH:MM' }
export function setRedConfig(cambios) {
  return request('/red/config', {
    method: 'PUT',
    body: JSON.stringify(cambios),
  });
}

export function getAjustes() {
  return request('/ajustes');
}

export function setNavegadorHeadless(headless) {
  return request('/ajustes/navegador', {
    method: 'PUT',
    body: JSON.stringify({ headless }),
  });
}

// Año escolar (solo PC): último día de clases y vacaciones. → { calendario: { anio, fin,
// vacaciones: [{ nombre, desde, hasta }], porDefecto } }. Guardar y restablecer: solo admin.
export function getCalendarioEscolar(anio) {
  return request(`/ajustes/calendario?anio=${encodeURIComponent(anio)}`);
}

export function guardarCalendarioEscolar({ anio, fin, vacaciones }) {
  return request('/ajustes/calendario', {
    method: 'PUT',
    body: JSON.stringify({ anio, fin, vacaciones }),
  });
}

export function restablecerCalendarioEscolar(anio) {
  return request(`/ajustes/calendario?anio=${encodeURIComponent(anio)}`, { method: 'DELETE' });
}

// Datos de demostración (admin, solo PC). "Completar meses anteriores": deja pendiente solo lo de
// los últimos `meses` meses. { meses, alertas, casos, simular } → { corte, inasistencias:{justificativos, dias},
// atrasos:{justificativos, dias}, alertas:{revisadas, siguenPendientes}|null, citaciones|null, casos|null, respaldo }
export function completarMesesDemo({ meses, alertas = false, casos = false, simular = false }) {
  return request('/ajustes/demo/completar', {
    method: 'POST',
    body: JSON.stringify({ meses, alertas, casos, simular }),
  });
}

// Certificado médico de prueba de un alumno → { blob, nombre }
export function getCertificadoPrueba(rut) {
  return descargarArchivo(`/ajustes/demo/certificado?${new URLSearchParams({ rut })}`, 'Certificado de prueba.pdf');
}

// Revierte lo anterior. → { justificativos, alertas, citaciones, casos, simulado, respaldo }
export function deshacerMesesDemo({ simular = false } = {}) {
  return request('/ajustes/demo/deshacer', {
    method: 'POST',
    body: JSON.stringify({ simular }),
  });
}

export function getUsuarios() {
  return request('/usuarios');
}

export function crearUsuario(nombre, password, rol = 'inspector', activo = true) {
  return request('/usuarios', {
    method: 'POST',
    body: JSON.stringify({ nombre, password, rol, activo }),
  });
}

export function editarUsuario(nombre, cambios) {
  return request(`/usuarios/${encodeURIComponent(nombre)}`, {
    method: 'PUT',
    body: JSON.stringify(cambios),
  });
}

export function eliminarUsuario(nombre) {
  return request(`/usuarios/${encodeURIComponent(nombre)}`, {
    method: 'DELETE',
  });
}
