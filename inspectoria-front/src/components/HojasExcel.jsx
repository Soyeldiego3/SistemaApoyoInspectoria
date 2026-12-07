import { useEffect, useState } from 'react';
import Desplegable from './Desplegable.jsx';
import Subsecciones from './Subsecciones.jsx';

// Vista previa (solo lectura) de un Excel como tabla, con columnas A, B, C… y filas numeradas como
// en Excel. Se muestra el contenido, no el formato (colores, celdas combinadas, anchos).
// hojas: [{ nombre, filas: texto[][], totalFilas, totalColumnas, filaInicial, columnaInicial }]
// (services/vista_previa.js del back). Las hojas vacías no se listan (el Master trae una por alumno
// posible). archivos/archivo/onElegirArchivo: elegir otro Excel cuando el archivo es un ZIP.
const MAX_PESTANAS = 6;
const MAX_FILAS = 200;
const MAX_COLUMNAS = 40;

// 0 → A, 25 → Z, 26 → AA
function letraColumna(indice) {
  let n = indice + 1;
  let letras = '';
  while (n > 0) {
    const resto = (n - 1) % 26;
    letras = String.fromCharCode(65 + resto) + letras;
    n = Math.floor((n - 1) / 26);
  }
  return letras;
}

export default function HojasExcel({ hojas = [], totalHojas, archivos, archivo = 0, onElegirArchivo }) {
  const [elegida, setElegida] = useState(0);
  useEffect(() => { setElegida(0); }, [hojas]);

  const conDatos = hojas.filter((h) => h.filas.length > 0);
  const vacias = hojas.length - conDatos.length;
  const hoja = conDatos[Math.min(elegida, conDatos.length - 1)];
  const columnas = hoja ? hoja.filas[0]?.length || 0 : 0;
  const notas = [
    totalHojas > hojas.length && `Se revisaron las primeras ${hojas.length} de ${totalHojas} hojas.`,
    vacias > 0 && `${vacias} ${vacias === 1 ? 'hoja vacía no se muestra' : 'hojas vacías no se muestran'}.`,
    hoja && hoja.totalFilas > MAX_FILAS && `Se muestran ${MAX_FILAS} de ${hoja.totalFilas} filas.`,
    hoja && hoja.totalColumnas > MAX_COLUMNAS && `Se muestran las primeras ${MAX_COLUMNAS} de ${hoja.totalColumnas} columnas.`,
    'Vista del contenido: no se muestran colores ni celdas combinadas.',
  ].filter(Boolean);

  return (
    <div className="hojas">
      {(archivos?.length > 1 || conDatos.length > 1) && (
        <div className="hojas-selectores">
          {archivos?.length > 1 && (
            <Desplegable className="hojas-archivo" valor={String(archivo)} etiqueta="Archivo del ZIP"
              onChange={(v) => onElegirArchivo?.(Number(v))}
              opciones={archivos.map((nombre, i) => ({ valor: String(i), label: nombre }))} />
          )}
          {conDatos.length > 1 && (conDatos.length <= MAX_PESTANAS ? (
            <Subsecciones etiqueta="Hojas del archivo" valor={String(elegida)} onChange={(id) => setElegida(Number(id))}
              opciones={conDatos.map((h, i) => ({ id: String(i), label: h.nombre }))} />
          ) : (
            <Desplegable className="hojas-hoja" valor={String(elegida)} etiqueta="Hoja" onChange={(v) => setElegida(Number(v))}
              opciones={conDatos.map((h, i) => ({ valor: String(i), label: h.nombre }))} />
          ))}
        </div>
      )}

      {!hoja ? (
        <p className="muted vista-previa-centro">El archivo no tiene hojas con datos.</p>
      ) : (
        <div className="hojas-tabla-caja" tabIndex={0} aria-label={`Contenido de la hoja ${hoja.nombre}`}>
          <table className="hojas-tabla">
            <thead>
              <tr>
                <th aria-hidden="true" />
                {Array.from({ length: columnas }, (_, i) => <th key={i} scope="col">{letraColumna(hoja.columnaInicial + i)}</th>)}
              </tr>
            </thead>
            <tbody>
              {hoja.filas.map((fila, r) => (
                <tr key={r}>
                  <th scope="row">{hoja.filaInicial + r}</th>
                  {fila.map((celda, c) => <td key={c} title={celda.length > 24 ? celda : undefined}>{celda}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted hojas-nota">{notas.join(' ')}</p>
    </div>
  );
}
