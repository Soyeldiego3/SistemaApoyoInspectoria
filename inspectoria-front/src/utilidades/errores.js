// Resumen de un error de la interfaz para la pantalla de error (components/ui/PantallaError.jsx)
// y para dejarlo en sistema.log del PC. Puro: no toca el DOM ni la red.
//
// Nunca lleva datos de alumnos: los RUT (p. ej. en /alumnos/12345678-9) se reemplazan por ":rut".
// En la app instalada los nombres de componente y las líneas vienen minificados; aun así la
// posición (archivo:línea:columna) sirve para ubicar el error con un build con sourcemaps.

const MAX_MENSAJE = 300;
const MAX_LINEAS = 8;
const MAX_LINEA = 200;

const RUT = /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g;
export const sinRut = (texto) => String(texto ?? '').replace(RUT, ':rut');

const recortar = (texto, max) => (texto.length > max ? `${texto.slice(0, max - 1)}…` : texto);

// Quita el origen (http://127.0.0.1:3005, la URL del túnel…) para dejar solo /assets/x.js:1:2
const sinOrigen = (linea) => linea.replace(/(?:https?|file):\/\/[^/\s)]+/g, '');

// Primeras líneas útiles de un stack (de JS o de componentes de React)
export function lineasStack(stack, max = MAX_LINEAS) {
  return String(stack ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^(at|in) /.test(l))
    .slice(0, max)
    .map((l) => recortar(sinRut(sinOrigen(l)), MAX_LINEA));
}

// "at Alertas (…)" o "in Alertas (created by …)" → "Alertas"
export function primerComponente(componentStack) {
  for (const linea of lineasStack(componentStack, MAX_LINEAS)) {
    const nombre = linea.match(/^(?:at|in) ([A-Za-z_$][\w$.]*)/)?.[1];
    if (nombre && nombre !== 'div' && /^[A-Z_$]/.test(nombre)) return nombre;
  }
  return '';
}

// → { mensaje, componente, ruta, componentes: [..], stack: [..], texto }
// `texto` es lo que copia "Copiar detalles".
export function resumenError(error, componentStack, ruta) {
  const tipo = error?.name && error.name !== 'Error' ? `${error.name}: ` : '';
  const crudo = error?.message ?? (typeof error === 'string' ? error : '');
  const mensaje = recortar(sinRut(`${tipo}${crudo}`.trim() || 'Error desconocido'), MAX_MENSAJE);
  const componentes = lineasStack(componentStack);
  const stack = lineasStack(error?.stack);
  const componente = primerComponente(componentStack);
  const rutaLimpia = recortar(sinRut(ruta || '/'), MAX_LINEA);
  const texto = [
    `Error: ${mensaje}`,
    componente && `Componente: ${componente}`,
    `Pantalla: ${rutaLimpia}`,
    componentes.length > 0 && `Componentes:\n  ${componentes.join('\n  ')}`,
    stack.length > 0 && `Stack:\n  ${stack.join('\n  ')}`,
  ].filter(Boolean).join('\n');
  return {
    mensaje, componente, ruta: rutaLimpia, componentes, stack, texto,
  };
}
