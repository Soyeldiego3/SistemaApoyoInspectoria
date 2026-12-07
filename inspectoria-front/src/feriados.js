// Feriados nacionales de Chile para los calendarios y las citaciones. Los calcula el back
// (inspectoria-back/src/services/feriados.js); aquí se piden por año completo y se guardan mientras
// la app esté abierta, así cada año se consulta una sola vez.
import { useEffect, useState } from 'react';
import { getFeriados } from './api.js';

const porAnio = new Map(); // año → Map('YYYY-MM-DD' → nombre)
const pendientes = new Map(); // año → Promise (evita pedir el mismo año dos veces a la vez)
const VACIO = new Map();
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function cargarAnio(anio) {
  if (porAnio.has(anio)) return Promise.resolve(porAnio.get(anio));
  if (!pendientes.has(anio)) {
    pendientes.set(anio, getFeriados({ desde: `${anio}-01-01`, hasta: `${anio}-12-31` })
      .then(({ feriados }) => {
        const mapa = new Map((feriados || []).map((f) => [f.fecha, f.nombre]));
        porAnio.set(anio, mapa);
        return mapa;
      })
      .finally(() => pendientes.delete(anio)));
  }
  return pendientes.get(anio);
}

// Años que cubre el período (como máximo 5); vacío si las fechas no son válidas
function aniosDe(desde, hasta) {
  if (!FECHA.test(desde || '') || !FECHA.test(hasta || '') || desde > hasta) return [];
  const anios = [];
  for (let a = Number(desde.slice(0, 4)); a <= Number(hasta.slice(0, 4)) && anios.length < 5; a += 1) anios.push(a);
  return anios;
}

const juntar = (mapas) => new Map(mapas.flatMap((m) => [...m]));

// Feriados de los años del período → Map('YYYY-MM-DD' → nombre). Vacío mientras carga o si falla
// (en ese caso los calendarios se ven como antes).
export function useFeriados(desde, hasta) {
  const anios = aniosDe(desde, hasta);
  const clave = anios.join(',');
  const [feriados, setFeriados] = useState(() => (
    anios.length && anios.every((a) => porAnio.has(a)) ? juntar(anios.map((a) => porAnio.get(a))) : VACIO
  ));
  useEffect(() => {
    if (!anios.length) { setFeriados(VACIO); return undefined; }
    let activo = true;
    Promise.all(anios.map(cargarAnio))
      .then((mapas) => { if (activo) setFeriados(juntar(mapas)); })
      .catch(() => {});
    return () => { activo = false; };
  }, [clave]);
  return feriados;
}
