// Vista previa (solo lectura) de archivos Excel y ZIP para la app: los convierte en hojas de texto
// que el front muestra como tabla (Exportar e Importar). Solo viaja texto, nunca HTML del archivo.
const XLSX = require('xlsx');
const JSZip = require('jszip');

// Límites para no cargar de más la respuesta (el Master trae una hoja por alumno)
const MAX_FILAS = 200;
const MAX_COLUMNAS = 40;
const MAX_HOJAS = 60;

const texto = (valor) => (valor == null ? '' : String(valor));
const vacia = (valor) => texto(valor).trim() === '';

// Una hoja → { nombre, filas: texto[][], totalFilas, totalColumnas, filaInicial, columnaInicial }.
// El texto es el que muestra Excel (con su formato, p. ej. fechas). Se quitan las filas y columnas
// vacías del final. filaInicial/columnaInicial: dónde empieza el rango usado (para numerar como Excel).
function convertirHoja(nombre, hoja) {
  if (!hoja?.['!ref']) return { nombre, filas: [], totalFilas: 0, totalColumnas: 0, filaInicial: 1, columnaInicial: 0 };
  const rango = XLSX.utils.decode_range(hoja['!ref']);
  const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: false, defval: '', blankrows: true });
  let ultima = filas.length - 1;
  while (ultima >= 0 && (filas[ultima] || []).every(vacia)) ultima -= 1;
  const usadas = filas.slice(0, ultima + 1);
  const totalColumnas = usadas.reduce((max, fila) => {
    let n = fila.length;
    while (n > 0 && vacia(fila[n - 1])) n -= 1;
    return Math.max(max, n);
  }, 0);
  const columnas = Math.min(totalColumnas, MAX_COLUMNAS);
  return {
    nombre,
    filas: usadas.slice(0, MAX_FILAS).map((fila) => Array.from({ length: columnas }, (_, i) => texto(fila[i]))),
    totalFilas: usadas.length,
    totalColumnas,
    filaInicial: rango.s.r + 1,
    columnaInicial: rango.s.c,
  };
}

// Libro ya leído con XLSX → { hojas, totalHojas } (como máximo 60 hojas)
function hojasDeLibro(wb) {
  return {
    hojas: wb.SheetNames.slice(0, MAX_HOJAS).map((nombre) => convertirHoja(nombre, wb.Sheets[nombre])),
    totalHojas: wb.SheetNames.length,
  };
}

// Archivo generado por la exportación ({ buffer, nombreArchivo, tipo }). Un ZIP devuelve la lista de
// sus Excel (archivos) y las hojas del archivo número `indice`; un Excel, sus hojas.
async function vistaDeArchivo({ buffer, nombreArchivo, tipo }, indice = 0) {
  if (tipo === 'application/zip' || /\.zip$/i.test(nombreArchivo || '')) {
    const zip = await JSZip.loadAsync(buffer);
    const archivos = Object.keys(zip.files).filter((n) => !zip.files[n].dir && /\.xlsx$/i.test(n));
    if (!archivos.length) return { archivos, archivo: 0, hojas: [], totalHojas: 0 };
    const elegido = Math.min(Math.max(0, indice), archivos.length - 1);
    const contenido = await zip.file(archivos[elegido]).async('nodebuffer');
    return { archivos, archivo: elegido, ...hojasDeLibro(XLSX.read(contenido, { type: 'buffer' })) };
  }
  return { archivo: 0, ...hojasDeLibro(XLSX.read(buffer, { type: 'buffer' })) };
}

module.exports = { hojasDeLibro, vistaDeArchivo };
